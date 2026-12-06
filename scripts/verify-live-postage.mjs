// Public read-only quote tests; never create a real payment or reserve inventory.
import assert from 'node:assert/strict';
const origin='https://chrisdeanbooks.com', sku='wildborn-paperback';
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function quote(country,postcode,quantity=1,item=sku){
 const response=await fetch(origin+'/api/shipping-quote',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({country,postcode,items:[{sku:item,quantity}]}),redirect:'error',signal:AbortSignal.timeout(45000)});
 assert.equal(response.status,200);return response.json();
}
let ready=false;
for(let i=0;i<40;i++){try{const data=await quote('GB','SW1A 1AA');if(data.addressRequired===true&&data.shipping?.allowed&&data.shipping.cents===3900){ready=true;break;}}catch{}await pause(5000);}
assert.ok(ready,'Updated production rates did not become reachable');
for(const [country,postcode,qty,expected,item] of [['AU','2000',1,1295,sku],['AU','2000',3,1295,sku],['US','10001',1,3300,sku],['US','10001',1,3300,'wildborn-special-pack'],['GB','SW1A 1AA',1,3900,sku],['GB','SW1A 1AA',1,5300,'beneath-falling-leaves-paperback'],['NZ','1010',1,2300,sku],['CA','M5V 2T6',1,3100,sku],['JP','100-0001',1,2800,sku],['PL','00-001',1,3700,sku]]){
 const data=await quote(country,postcode,qty,item);assert.equal(data.addressRequired,true);assert.equal(data.shipping?.allowed,true,country);assert.equal(data.shipping.cents,expected,country+' '+item);assert.equal(data.total,data.subtotal+expected);
 console.log('Live quote verified: '+country+' '+item+' x '+qty+' AUD '+(expected/100).toFixed(2));
}
const ebook=await quote('US','',1,'wildborn-ebook');assert.equal(ebook.shipping,null);assert.equal(ebook.total,299);
const pack=await quote('GB','SW1A 1AA',1,'wildborn-special-pack');assert.equal(pack.shipping?.allowed,false);assert.equal(pack.total,null);
const bulk=await quote('NZ','1010',100);assert.equal(bulk.shipping?.allowed,true);assert.equal(bulk.total,bulk.subtotal+bulk.shipping.cents);
console.log('PASS: updated postage verified on production; no orders or payments created.');