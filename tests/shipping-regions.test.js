import test from 'node:test';
import assert from 'node:assert/strict';
import {cleanCart,purchasedSkus,priceId,ITEMS} from '../lib/commerce.js';
import {parcelForCart,shippingForCart,verifyShippingSession,RATE_VERSION,REGIONS,internationalRate,shippingRecord} from '../lib/shipping.js';
import {COUNTRIES} from '../lib/shipping-countries.js';
import {onRequestPost as quote} from '../functions/api/shipping-quote.js';
import {onRequestPost as checkout} from '../functions/api/checkout.js';
const cart=(...skus)=>cleanCart({items:skus.map(sku=>({sku,quantity:1}))});
const wb='wildborn-paperback',bfl='beneath-falling-leaves-paperback',glass='the-glass-tapestry-paperback',pack='beneath-falling-leaves-special-pack',ebook='wildborn-ebook';
const env={SHOP_ENABLED:'true',STRIPE_MODE:'sandbox',STRIPE_SECRET_KEY:'sk_test_fixture',SITE_URL:'https://sandbox.example.com'};
const req=(body,origin=env.SITE_URL)=>new Request(env.SITE_URL+'/api/shipping-quote',{method:'POST',headers:{Origin:origin},body:JSON.stringify(body)});
test('measured weights plus order packaging and per-pack extras, never ebooks',()=>{
 for(const [items,weight] of [[cart(wb),340],[cart(bfl),600],[cart(wb,bfl,glass),1170],[cart(pack),700],[cart(pack,ebook),700],[cart('wildborn-special-pack'),440],[cart(ebook),0]])assert.equal(parcelForCart(items).grams,weight);
 assert.equal(parcelForCart(cleanCart({items:[{sku:pack,quantity:2}]})).grams,1300);
});
test('Australian shipping once per order regardless of quantity; digital-only zero',()=>{
 for(const items of [cart(wb),cart(wb,bfl,glass),cart(pack),cleanCart({items:[{sku:wb,quantity:100}]})])assert.equal(shippingForCart(items,'AU').cents,1295);
 assert.equal(shippingForCart(cart(ebook),'US'),null);
});
test('all configured regional brackets match the requested AUD rates',()=>{
 assert.deepEqual(Object.values(REGIONS).map(x=>x.rates),[[2500,3400,4100],[3000,4400,5700],[3400,4900,6300],[4000,5500,7000],[4900,6800,8700]]);
 // Automatic rates apply without a manual packing approval.
 for(const [items,country,cents] of [[cart(wb),'NZ',2500],[cart(bfl),'NZ',3400],[cart(wb,bfl,glass),'NZ',4100],[cart(pack),'GB',5500],[cart(wb,bfl,glass),'FR',7000],[cart(wb),'JP',3000],[cart(wb),'CA',3400],[cart(wb),'MX',4900]])assert.equal(shippingForCart(items,country).cents,cents);
});
test('country mapping uses actual parcel zones rather than geography',()=>{
 assert.equal(COUNTRIES.NZ.zone,1);assert.equal(COUNTRIES.CA.zone,3);assert.equal(COUNTRIES.BR.zone,4);assert.equal(COUNTRIES.LV.zone,5);
});
test('unsupported services, prepaid customs destinations and >1.5kg fail closed',()=>{
 for(const country of ['US','DE','RU','IT','TV','AF','BO','ZZ','OTHER'])assert.equal(shippingForCart(cart(wb),country).allowed,false,country);
 assert.equal(shippingForCart(cleanCart({items:[{sku:bfl,quantity:3}]}),'NZ').code,'overweight');
 assert.equal(internationalRate(600,3).cents,4900);
});
test('all five zones use inclusive gram boundaries without rounding down',()=>{
 for(const zone of [1,2,3,4,5])for(const [grams,index] of [[1,0],[500,0],[501,1],[1000,1],[1001,2],[1500,2]])assert.equal(internationalRate(grams,zone).cents,REGIONS[zone].rates[index]);
 assert.equal(internationalRate(1501,1),null);
});
test('quote ignores visitor amounts, weight, region and approvals; rejects foreign origin',async()=>{
 const body={items:[{sku:wb,quantity:1,price:1,weight:0}],country:'AU',shipping:0,region:1,approvals:{countries:['US']}};
 const data=await (await quote({request:req(body),env})).json();assert.equal(data.shipping.cents,1295);assert.equal(data.shipping.grams,340);assert.equal(data.total,3094);
 assert.equal((await quote({request:req(body,'https://evil.invalid'),env})).status,403);
 body.country='US';assert.equal((await (await quote({request:req(body),env})).json()).shipping.allowed,false);
 body.items=[{sku:ebook,quantity:1}];const digital=await (await quote({request:req(body),env})).json();assert.equal(digital.shipping,null);assert.equal(digital.total,299);
});
test('signed fulfilment still rejects changed country, shipping amount and weight',()=>{
 const items=[{sku:wb,physical:true,format:'Paperback',quantity:1}];
 const session={metadata:{shipping_version:RATE_VERSION,shipping_zone:'AU',shipping_plan_version:'1',shipping_plan:'together',shipping_country:'AU',shipping_grams:'340',shipping_cents:'1295'},total_details:{amount_shipping:1295},collected_information:{shipping_details:{address:{country:'AU'}}}};
 assert.doesNotThrow(()=>verifyShippingSession(session,items));
 session.collected_information.shipping_details.address.country='NZ';assert.throws(()=>verifyShippingSession(session,items),/destination/);
 session.collected_information.shipping_details.address.country='AU';session.total_details.amount_shipping=0;assert.throws(()=>verifyShippingSession(session,items),/amount/);
 session.total_details.amount_shipping=1295;session.metadata.shipping_grams='0';assert.throws(()=>verifyShippingSession(session,items),/weight/);
});
test('legacy Australian orders remain fulfilable, and old pack prices remain recognisable',()=>{
 assert.doesNotThrow(()=>verifyShippingSession({metadata:{},shipping_details:{address:{country:'AU'}},total_details:{amount_shipping:1300}},[{physical:true}]));
 const e={STRIPE_MODE:'live',STRIPE_PRICE_BENEATH_FALLING_LEAVES_SPECIAL_PACK:'price_old_pack'};
 for(const id of ['price_old_pack',priceId(e,pack)])assert.equal(purchasedSkus(e,[{price:{id},quantity:1}])[0].sku,pack);
});
test('Glass EPUB is available independently of physical stock, with no Special Pack',()=>{
 assert.doesNotThrow(()=>cart('the-glass-tapestry-ebook'));
 assert.equal(ITEMS['the-glass-tapestry-ebook'].saleDisabled,undefined);
 assert.equal(ITEMS['the-glass-tapestry-special-pack'],undefined);
});

test('international quote updates for country/quantity and ignores client-supplied prices',async()=>{
 for(const [country,quantity,cents,grams] of [['NZ',1,2500,340],['NZ',2,3400,580],['JP',1,3000,340],['CA',1,3400,340],['GB',1,4000,340],['MX',1,4900,340]]){
  const response=await quote({request:req({items:[{sku:wb,quantity}],country,shipping:1,grams:1,zone:1}),env});
  const data=await response.json();assert.equal(data.shipping.cents,cents);assert.equal(data.shipping.grams,grams);assert.equal(data.total,1799*quantity+cents);
 }
});
test('order shipping snapshot preserves address, zone, weight and AUD postage',()=>{
 const session={metadata:{shipping_zone:'1',shipping_region:'New Zealand',shipping_grams:'600',shipping_version:RATE_VERSION},total_details:{amount_shipping:3400},shipping_details:{name:'Reader',address:{line1:'1 Test Street',city:'Auckland',country:'NZ'}}};
 const record=shippingRecord(session);assert.equal(record.shipping_country,'NZ');assert.equal(record.shipping_zone,'1');assert.equal(record.parcel_grams,600);assert.equal(record.shipping_cents,3400);assert.equal(record.address.line1,'1 Test Street');
});
