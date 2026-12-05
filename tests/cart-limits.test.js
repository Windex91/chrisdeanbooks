import test from 'node:test';
import assert from 'node:assert/strict';
import {MAX_PHYSICAL_UNITS} from '../lib/cart-limits.js';
import {cleanCart,ITEMS} from '../lib/commerce.js';
import {parcelCandidates} from '../lib/parcel-planner.js';
import {calculateShipping} from '../lib/shipping-engine.js';
import {DEFAULT_SHIPPING_SETTINGS} from '../lib/shipping-settings.js';
import {onRequestPost as quote} from '../functions/api/shipping-quote.js';
import {onRequestPost as checkout} from '../functions/api/checkout.js';

const wb='wildborn-paperback',pack='wildborn-special-pack',bfl='beneath-falling-leaves-paperback',ebook='wildborn-ebook';
const body=(...items)=>({country:'AU',postcode:'2000',items:items.map(([sku,quantity])=>({sku,quantity}))});
test('physical total is bounded across titles, packs and duplicate lines, not ebooks',()=>{
 const limit=MAX_PHYSICAL_UNITS;
 for(const items of [[[wb,Number.MAX_SAFE_INTEGER]],[[wb,limit+1]],[[wb,limit],[pack,1]],[[wb,limit-1],[wb,2]],[[wb,limit],[bfl,1]]])assert.throws(()=>cleanCart(body(...items)),/Maximum quantity exceeded/);
 for(const q of [20,30,100,limit])assert.equal(cleanCart(body([wb,q]))[0].quantity,q);
 assert.deepEqual(cleanCart(body([wb,100],[pack,100],[ebook,1])).map(l=>l.quantity),[100,100,1]);
 assert.throws(()=>cleanCart(body([ebook,2])),/Maximum quantity exceeded/);
});
test('direct parcel planner rejects oversized and duplicate lines before allocation',()=>{
 const line={sku:wb,item:ITEMS[wb],quantity:Number.MAX_SAFE_INTEGER};
 assert.throws(()=>parcelCandidates([line],'AU',DEFAULT_SHIPPING_SETTINGS),/Maximum quantity/);
 assert.throws(()=>parcelCandidates([{...line,quantity:1},{...line,quantity:1}],'AU',DEFAULT_SHIPPING_SETTINGS),/Invalid physical cart/);
});
const env={SHOP_ENABLED:'true',STRIPE_MODE:'sandbox',STRIPE_SECRET_KEY:'sk_test_fixture',SITE_URL:'https://sandbox.example.com',SHIPPING_ENGINE_V2:'true',STRIPE_WEBHOOK_SECRET:'test',RESEND_API_KEY:'test',RESEND_FROM_ADDRESS:'test@example.com',SHOP_OWNER_EMAIL:'owner@example.com',DOWNLOAD_TOKEN_SECRET:'x'.repeat(32),ORDERS:{prepare(){throw Error('Must reject before database access');}}};
const request=(route,data)=>new Request(env.SITE_URL+'/api/'+route,{method:'POST',headers:{Origin:env.SITE_URL,'Content-Type':'application/json'},body:JSON.stringify(data)});
test('oversized shipping quotes and checkout requests fail before database or carrier work',async()=>{
 for(const data of [body([wb,Number.MAX_SAFE_INTEGER]),body([wb,MAX_PHYSICAL_UNITS],[pack,1])]){
  for(const [route,handler] of [['shipping-quote',quote],['checkout',checkout]]){
   const res=await handler({request:request(route,data),env});assert.equal(res.status,400);assert.match((await res.json()).error,/Maximum quantity exceeded/);
  }
 }
});
test('actual configured mailer capacities support large mixed carts with bounded mock carrier calls',async()=>{
 const now=Date.parse('2026-12-06T00:00:00Z');
 for(const country of ['AU','NZ','US'])for(const q of [20,30,100]){
  const cart=cleanCart(body([wb,q-5],[bfl,3],[pack,2],[ebook,1]));
  let calls=0;
  const result=await calculateShipping({cart,country,postcode:'2000',config:DEFAULT_SHIPPING_SETTINGS,now,getPostage:async()=>{calls++;return {cents:2500,source:'Synthetic test price, not a live quote'};}});
  assert.equal(result.books,q);
  assert.ok(result.parcels.every(p=>p.books<=4));
  assert.equal(result.parcels.reduce((n,p)=>n+p.books,0),q);
  assert.ok(result.shippingCents>0);
  assert.ok(calls<=q,'Identical carrier requests should be cached');
 }
});

test('public shipping quote omits private cost and customs details but retains checkout price',async()=>{
 const safeEnv={...env,ORDERS:{prepare(){return {async first(){return null;}};}}};
 const res=await quote({request:request('shipping-quote',body([wb,1])),env:safeEnv});
 assert.equal(res.status,200);
 const data=await res.json();
 assert.equal(data.total,3094);assert.equal(data.shipping.cents,1295);assert.equal(data.shipping.grams,340);
 assert.deepEqual(data.shipping.customs,{arrangement:'domestic'});
 for(const key of ['estimatedSurplusCents','postageCents','parcels','configVersion'])assert.ok(!Object.hasOwn(data.shipping,key),key);
});
test('expired US customs rules reject before requesting carrier prices',async()=>{
 const c=structuredClone(DEFAULT_SHIPPING_SETTINGS),now=Date.parse('2026-12-06T00:00:00Z');
 c.products[wb].customs[0].destinations.US.verifiedUntil='2026-12-01';
 let calls=0;
 await assert.rejects(calculateShipping({cart:cleanCart(body([wb,100])),country:'US',config:c,now,getPostage:async()=>{calls++;throw Error('Must not call carrier');}}),/Verified prepaid import charges/);
 assert.equal(calls,0);
});
