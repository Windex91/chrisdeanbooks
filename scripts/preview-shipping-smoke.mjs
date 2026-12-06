// Read-only deployed preview smoke test. No checkout, payments, or inventory writes.
import assert from 'node:assert/strict';
const origin='https://complete-automated-shipping.christopherdeanbooks.pages.dev';
const sku='wildborn-paperback';
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function request(path,body){
 const response=await fetch(origin+path,{redirect:'error',signal:AbortSignal.timeout(60000),headers:{Origin:origin,'Content-Type':'application/json'},...(body?{method:'POST',body:JSON.stringify(body)}:{})});
 const data=await response.json();return {status:response.status,data};
}
async function quote(country,postcode,items){return request('/api/shipping-quote',{country,postcode,items});}
const items=(quantity,s=sku)=>[{sku:s,quantity}];
let ready=false;
for(let i=0;i<12;i++){
 try{const {status,data}=await request('/api/shipping-quote');if(status===200&&data.addressRequired===true&&data.countries?.some(c=>c.code==='GB'&&c.available)){const q=await quote('GB','SW1A 1AA',items(1));if(q.status===200&&q.data.shipping?.allowed&&q.data.shipping.cents===3900&&!Object.hasOwn(q.data.shipping,'parcels')){ready=true;break;}}}catch{}
 if(i<11)await sleep(5000);
}
assert.ok(ready,'V2 preview with customer-only quote data did not become reachable');
const results=[];
async function check(country,postcode,quantity,expected,s=sku){
 const {status,data}=await quote(country,postcode,items(quantity,s));
 assert.equal(status,200,country+' '+quantity+' HTTP status');
 assert.equal(data.shipping?.allowed,true,country+' '+quantity+': '+(data.shipping?.message||'quote blocked'));
 assert.ok(Number.isSafeInteger(data.shipping.cents)&&data.shipping.cents>=0);
 if(expected!==null)assert.equal(data.shipping.cents,expected,country+' '+quantity);
 assert.equal(data.total,data.subtotal+data.shipping.cents);
 assert.ok(!Object.hasOwn(data.shipping,'parcels')&&!Object.hasOwn(data.shipping,'postageCents'));
 results.push({country,postcode,quantity,sku:s,shippingAUD:data.shipping.cents/100,totalAUD:data.total/100});
 return data.shipping.cents;
}
for(const q of [1,3])await check('AU','2000',q,1295);
assert.ok(await check('AU','2000',4,null)>1295,'Bulk postage must exceed the flat rate for this route');
for(const q of [20,30,100])await check('AU','2000',q,null);
await check('AU','3000',4,null);
await check('NZ','1010',1,2300);
await check('CA','M5V 2T6',1,3100);
await check('US','10001',1,3300);
await check('US','10001',1,3300,'wildborn-special-pack');
await check('JP','100-0001',1,2800);
await check('NZ','1010',100,null);
const digital=await quote('US','',items(1,'wildborn-ebook'));assert.equal(digital.status,200);assert.equal(digital.data.shipping,null);assert.equal(digital.data.total,299);
const mixed=await quote('AU','2000',[...items(1),...items(1,'wildborn-ebook')]);assert.equal(mixed.data.shipping?.cents,1295);assert.equal(mixed.data.total,3393);
await check('GB','SW1A 1AA',1,3900);await check('GB','SW1A 1AA',1,5300,'beneath-falling-leaves-paperback');
const gbPack=await quote('GB','SW1A 1AA',items(1,'wildborn-special-pack'));assert.equal(gbPack.data.shipping?.allowed,false);assert.equal(gbPack.data.total,null);
const gbLarge=await quote('GB','SW1A 1AA',items(10));assert.equal(gbLarge.data.shipping?.allowed,false);
for(const country of ['DE','DK','SE']){const q=await quote(country,'10001',items(1));assert.equal(q.status,200);assert.equal(q.data.shipping?.allowed,false);assert.equal(q.data.total,null);}
const oversized=await quote('AU','2000',items(201));assert.equal(oversized.status,400);
console.table(results);
console.log('Preview shipping quotes passed. No payment or inventory changes made.');
