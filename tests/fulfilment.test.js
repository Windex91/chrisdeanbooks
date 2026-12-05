import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {ITEMS,priceId,checkoutAllowed,shippingForCart,cleanCart,isNoCostOrder} from '../lib/commerce.js';
import {onRequestPost as checkout} from '../functions/api/checkout.js';
import {onRequestPost as webhook} from '../functions/api/webhook.js';
import {onRequestGet as download} from '../functions/api/download.js';
import {onRequestGet as order} from '../functions/api/order.js';
import {deliverOrderEmail} from '../lib/fulfilment.js';

// Execute the real schema/SQL with SQLite transactions; only external provider
// transports and R2 bytes are simulated. This is NOT a deployed sandbox payment.
function database(){
 const sql=new DatabaseSync(':memory:');sql.exec(readFileSync(new URL('../db_schema.sql',import.meta.url),'utf8'));
 const db={sql,prepare(query){return {args:[],bind(...args){this.args=args;return this;},async first(){return sql.prepare(query).get(...this.args)||null;},async all(){return {results:sql.prepare(query).all(...this.args)};},async run(){return this.execute();},execute(){return {meta:{changes:Number(sql.prepare(query).run(...this.args).changes)}};}};},async batch(stmts){sql.exec('BEGIN');try{const out=stmts.map(s=>s.execute());sql.exec('COMMIT');return out;}catch(e){sql.exec('ROLLBACK');throw e;}}};return db;
}
function setup(v2=false){
 const db=database();db.sql.exec("UPDATE inventory SET on_hand=5");
 if(v2)db.sql.exec(readFileSync(new URL('../migrations/20261203_shipping.sql',import.meta.url),'utf8'));
 const env={SHIPPING_ENGINE_V2:String(v2),ORDERS:db,SHOP_ENABLED:'true',STRIPE_MODE:'sandbox',GST_TREATMENT:'not_registered',SITE_URL:'https://sandbox.example.com',STRIPE_SECRET_KEY:'sk_test_fixture',STRIPE_WEBHOOK_SECRET:'whsec_fixture',RESEND_API_KEY:'re_fixture',RESEND_FROM_ADDRESS:'orders@example.com',SHOP_OWNER_EMAIL:'author@example.com',DOWNLOAD_TOKEN_SECRET:'fixture-only-012345678901234567890123456789',EBOOKS:{head:async()=>({}),get:async key=>({body:new Blob(['private EPUB '+key])})}};
 for(const [sku,item] of Object.entries(ITEMS))env[item.priceVariable]='price_'+sku;
 const state={emails:new Map(),created:null,refunded:false,failOwner:false};
 const response=data=>new Response(JSON.stringify(data));
 const fetch=async(url,options={})=>{
  if(url.startsWith('https://api.resend.com/')){
   const body=JSON.parse(options.body),key=options.headers['Idempotency-Key'];assert.ok(key);
   if(state.failOwner&&body.to[0]==='author@example.com')return new Response('{}',{status:503});
   if(state.emails.has(key))assert.deepEqual(body,state.emails.get(key));else state.emails.set(key,body);
   return response({id:'email_'+key});
  }
  if(url.includes('/prices/')){
   const id=new URL(url).pathname.split('/').pop(),sku=Object.keys(ITEMS).find(k=>priceId(env,k)===id),item=ITEMS[sku];
   return response({active:true,livemode:false,type:'one_time',currency:'aud',unit_amount:item.expectedCents,product:{active:true,metadata:{site_sku:sku}}});
  }
  if(url.includes('/payment_intents/'))return response({shipping:state.paymentShipping,status:'succeeded',livemode:false,latest_charge:{paid:true,refunded:state.refunded,disputed:false,amount_refunded:state.refunded?299:0}});
  if(options.method==='POST'&&url.endsWith('/checkout/sessions')){
   const p=new URLSearchParams(options.body);assert.equal(p.has('payment_method_types[0]'),false);assert.equal(p.get('allow_promotion_codes'),'true');assert.equal(p.has('automatic_tax[enabled]'),false);
   state.params=p;state.created={id:'cs_test_integration123456',livemode:false,created:Math.floor(Date.now()/1000),metadata:{store:p.get('metadata[store]'),gst_treatment:p.get('metadata[gst_treatment]'),reservation_id:p.get('metadata[reservation_id]'),...Object.fromEntries([...p].filter(([k])=>k.startsWith('metadata[shipping_')).map(([k,v])=>[k.slice(9,-1),v]))},mode:'payment',payment_status:'paid',payment_intent:'pi_test_integration',currency:'aud',amount_total:8792,total_details:{amount_shipping:1295,amount_tax:0},customer_details:{email:'reader@example.com',name:'Test Reader'},collected_information:{shipping_details:{name:'Test Reader',address:{line1:'Sandbox address',country:'AU',postal_code:'2000'}}}};
   if(v2){state.created.collected_information=null;state.created.total_details.amount_shipping=Number(p.get('metadata[shipping_cents]'));state.paymentShipping={name:p.get('payment_intent_data[shipping][name]'),address:Object.fromEntries(['line1','line2','city','state','postal_code','country'].map(k=>[k,p.get('payment_intent_data[shipping][address]['+k+']')||'']))};}
   return response({...state.created,url:'https://checkout.stripe.com/c/pay/test'});
  }
  if(url.includes('/line_items'))return response({data:state.lines||[{price:{id:env.STRIPE_PRICE_BENEATH_FALLING_LEAVES_SPECIAL_PACK},quantity:2},{price:{id:env.STRIPE_PRICE_WILDBORN_EBOOK},quantity:1}]});
  if(url.includes('/checkout/sessions/'))return response(state.created);
  throw Error('Unexpected request '+url);
 };
 return {env,state,fetch,db};
}
async function eventRequest(env,event){
 const body=JSON.stringify(event),t=Math.floor(Date.now()/1000),encoder=new TextEncoder();
 const key=await crypto.subtle.importKey('raw',encoder.encode(env.STRIPE_WEBHOOK_SECRET),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const sig=Buffer.from(await crypto.subtle.sign('HMAC',key,encoder.encode(t+'.'+body))).toString('hex');
 return new Request(env.SITE_URL+'/api/webhook',{method:'POST',headers:{'stripe-signature':`t=${t},v1=${sig}`},body});
}
async function openCheckout(env){return checkout({env,request:new Request(env.SITE_URL+'/api/checkout',{method:'POST',headers:{Origin:env.SITE_URL},body:JSON.stringify({items:[{sku:'beneath-falling-leaves-special-pack',quantity:2},{sku:'wildborn-ebook',quantity:1}]})})});}

test('mixed order: checkout, signed webhook, SQLite stock/order, both emails, private EPUB and refund denial',async()=>{
 const {env,state,fetch,db}=setup(),original=globalThis.fetch;globalThis.fetch=fetch;
 try{
  assert.equal((await openCheckout(env)).status,200);
  assert.equal(state.params.get('line_items[0][price]'),priceId(env,'beneath-falling-leaves-special-pack'));
  assert.equal(state.params.get('line_items[0][quantity]'),'2');
  assert.equal(state.params.has('line_items[2][price]'),false);
  assert.equal(state.params.get('shipping_options[0][shipping_rate_data][fixed_amount][amount]'),'1295');
  const event={id:'evt_fixture',type:'checkout.session.completed',livemode:false,data:{object:state.created}};
  // Fail one recipient, then replay; the customer email must not duplicate.
  state.failOwner=true;
  assert.equal((await webhook({env,request:await eventRequest(env,event)})).status,500);
  state.failOwner=false;
  assert.equal((await webhook({env,request:await eventRequest(env,event)})).status,200);
  assert.equal((await webhook({env,request:await eventRequest(env,event)})).status,200);
  assert.equal(state.emails.size,2);
  const stock=db.sql.prepare("SELECT on_hand,reserved,sold FROM inventory WHERE sku='beneath-falling-leaves-paperback'").get();
  assert.deepEqual({...stock},{on_hand:3,reserved:0,sold:2});
  const stored=db.sql.prepare('SELECT * FROM orders').get();assert.equal(stored.customer_notified,1);assert.equal(stored.owner_notified,1);assert.equal(JSON.parse(stored.items_json)[0].quantity,2);
  assert.equal(db.sql.prepare('SELECT amount_total FROM order_payments').get().amount_total,8792);
  const email=state.emails.get(state.created.id+'/customer/v1');assert.match(email.html,/GST not charged/);assert.match(email.html,/Beneath Falling Leaves — Special Pack × 2/);
  const link=new URL(email.html.match(/href="([^"]+)"/)[1]),token=link.searchParams.get('access');
  const req=sku=>new Request(env.SITE_URL+'/api/download?access='+token+'&sku='+sku);
  const downloaded=await download({env,request:req('wildborn-ebook')});assert.equal(downloaded.status,200);assert.match(await downloaded.text(),/private EPUB ebooks\/wildborn.epub/);
  assert.equal((await download({env,request:req('the-glass-tapestry-ebook')})).status,403);
  const summary=await order({env,request:new Request(env.SITE_URL+'/api/order?access='+token)});assert.equal((await summary.json()).hasPhysical,true);
  state.refunded=true;assert.equal((await download({env,request:req('wildborn-ebook')})).status,403);
  const refund={id:'evt_refund',type:'charge.refunded',livemode:false,data:{object:{payment_intent:'pi_test_integration'}}};
  assert.equal((await webhook({env,request:await eventRequest(env,refund)})).status,200);
  state.refunded=false;assert.equal((await download({env,request:req('wildborn-ebook')})).status,403);
 }finally{globalThis.fetch=original;db.sql.close();}
});

test('live checkout fails closed without every approval; sandbox cannot run on production origin',()=>{
 const {env,db}=setup();
 assert.equal(checkoutAllowed({...env,SITE_URL:'https://chrisdeanbooks.com'}),false);
 const live={...env,STRIPE_MODE:'live',STRIPE_SECRET_KEY:'rk_live_fixture',GST_TREATMENT:'not_registered'};
 assert.equal(checkoutAllowed(live),false);
 const approved={...live,LIVE_LAUNCH_APPROVED:'true',SHIPPING_APPROVED:'true',GST_APPROVED:'true',POLICIES_APPROVED:'true',FULFILMENT_TESTS_PASSED:'true'};
 assert.equal(checkoutAllowed(approved),true);
 for(const key of ['LIVE_LAUNCH_APPROVED','SHIPPING_APPROVED','GST_APPROVED','POLICIES_APPROVED','FULFILMENT_TESTS_PASSED'])assert.equal(checkoutAllowed({...approved,[key]:'false'}),false);
 assert.throws(()=>checkoutAllowed({...approved,STRIPE_SECRET_KEY:'rk_test_fixture'}),/mismatch/);
 assert.equal(shippingForCart(cleanCart({items:[{sku:'wildborn-paperback',quantity:1}]}),'AU').cents,1295);
 db.sql.close();
});

test('uncertain email retries older than deduplication window stop for reconciliation',async()=>{
 const {env,db}=setup();
 db.sql.prepare('INSERT INTO email_outbox (id,payload_json,first_attempt) VALUES (?,?,?)').run('old','{}',Math.floor(Date.now()/1000)-24*3600);
 await assert.rejects(()=>deliverOrderEmail(env,'old','reader@example.com','Subject','Body'),/reconciliation/);db.sql.close();
});

test('invalid signatures and wrong-mode webhooks cannot write orders',async()=>{
 const {env,db}=setup();
 assert.equal((await webhook({env,request:new Request(env.SITE_URL+'/api/webhook',{method:'POST',body:'{}'})})).status,400);
 assert.equal((await webhook({env,request:await eventRequest(env,{livemode:true,type:'checkout.session.completed'})})).status,400);
 assert.equal(db.sql.prepare('SELECT COUNT(*) AS n FROM orders').get().n,0);db.sql.close();
});

test('confirmed starting stock is seeded once and never resets existing sales',()=>{
 const db=database();
 assert.deepEqual(db.sql.prepare('SELECT sku,on_hand FROM inventory ORDER BY sku').all().map(r=>[r.sku,r.on_hand]),[['beneath-falling-leaves-paperback',10],['the-glass-tapestry-paperback',1],['wildborn-paperback',10]]);
 db.sql.exec("UPDATE inventory SET on_hand=9,sold=1 WHERE sku='wildborn-paperback'");
 db.sql.exec(readFileSync(new URL('../db_schema.sql',import.meta.url),'utf8'));
 assert.equal(db.sql.prepare("SELECT on_hand FROM inventory WHERE sku='wildborn-paperback'").get().on_hand,9);
 db.sql.close();
});


test('discounted order preserves variants, stock and actual total in records and emails',async()=>{
 const {env,state,fetch,db}=setup(),original=globalThis.fetch;globalThis.fetch=fetch;
 try{
  assert.equal((await openCheckout(env)).status,200);
  state.created.amount_total=7687;state.created.total_details.amount_discount=710;
  const event={id:'evt_discount',type:'checkout.session.completed',livemode:false,data:{object:state.created}};
  assert.equal((await webhook({env,request:await eventRequest(env,event)})).status,200);
  assert.equal(db.sql.prepare('SELECT amount_total FROM order_payments').get().amount_total,7687);
  const email=state.emails.get(state.created.id+'/customer/v1');
  assert.match(email.html,/Discount: A\$7.10/);assert.match(email.html,/Shipping: A\$12.95/);
  assert.match(email.html,/Special Pack × 2/);
 }finally{globalThis.fetch=original;db.sql.close();}
});

test('fully discounted ebook completes, sends one pair of emails and allows private download',async()=>{
 const {env,state,fetch,db}=setup(),original=globalThis.fetch;globalThis.fetch=fetch;
 try{
  const response=await checkout({env,request:new Request(env.SITE_URL+'/api/checkout',{method:'POST',headers:{Origin:env.SITE_URL},body:JSON.stringify({items:[{sku:'wildborn-ebook',quantity:1}]})})});
  assert.equal(response.status,200);assert.equal(state.params.has('shipping_address_collection[allowed_countries][0]'),false);
  Object.assign(state.created,{status:'complete',payment_status:'no_payment_required',payment_intent:null,amount_total:0,collected_information:null,total_details:{amount_shipping:0,amount_tax:0,amount_discount:299}});
  state.lines=[{price:{id:env.STRIPE_PRICE_WILDBORN_EBOOK},quantity:1}];
  const event={id:'evt_free',type:'checkout.session.completed',livemode:false,data:{object:state.created}};
  for(let i=0;i<2;i++)assert.equal((await webhook({env,request:await eventRequest(env,event)})).status,200);
  assert.equal(state.emails.size,2);assert.equal(db.sql.prepare('SELECT amount_total FROM order_payments').get().amount_total,0);
  const email=state.emails.get(state.created.id+'/customer/v1'),link=new URL(email.html.match(/href="([^"]+)"/)[1]),token=link.searchParams.get('access');
  assert.equal((await download({env,request:new Request(env.SITE_URL+'/api/download?access='+token+'&sku=wildborn-ebook')})).status,200);
  assert.equal((await (await order({env,request:new Request(env.SITE_URL+'/api/order?access='+token)})).json()).paid,true);
  assert.equal(db.sql.prepare('SELECT SUM(sold) AS n FROM inventory').get().n,0);
  for(const changed of [{status:'open'},{amount_total:299},{payment_status:'unpaid'},{payment_intent:'pi_fake'},{metadata:{store:'other'}}])assert.equal(isNoCostOrder({...state.created,...changed}),false);
 }finally{globalThis.fetch=original;db.sql.close();}
});

for(const country of ['NZ','JP','CA','GB','MX'])test(`international ${country}: Stripe parameters, paid webhook, database and confirmation`,async()=>{
 const {env,state,fetch,db}=setup(),original=globalThis.fetch;globalThis.fetch=fetch;
 try{
  const amounts={NZ:4100,JP:5700,CA:6300,GB:7000,MX:8700};
  const response=await checkout({env,request:new Request(env.SITE_URL+'/api/checkout',{method:'POST',headers:{Origin:env.SITE_URL},body:JSON.stringify({country,items:[{sku:'beneath-falling-leaves-special-pack',quantity:2},{sku:'wildborn-ebook',quantity:1}],shipping:1,zone:1,grams:0})})});
  assert.equal(response.status,200);
  assert.equal(state.params.get('shipping_options[0][shipping_rate_data][fixed_amount][amount]'),String(amounts[country]));
  assert.deepEqual([...state.params].filter(([k])=>k.startsWith('shipping_address_collection')), [['shipping_address_collection[allowed_countries][0]',country]]);
  assert.equal(state.params.get('metadata[shipping_grams]'),'1300');
  state.created.total_details.amount_shipping=amounts[country];state.created.amount_total=7497+amounts[country];state.created.collected_information.shipping_details.address.country=country;
  const event={id:'evt_international',type:'checkout.session.completed',livemode:false,data:{object:state.created}};
  // A changed final address is rejected BEFORE stock settlement or order creation.
  state.created.collected_information.shipping_details.address.country='AU';
  assert.equal((await webhook({env,request:await eventRequest(env,event)})).status,500);
  assert.equal(db.sql.prepare('SELECT count(*) n FROM orders').get().n,0);
  state.created.collected_information.shipping_details.address.country=country;
  assert.equal((await webhook({env,request:await eventRequest(env,event)})).status,200);
  assert.equal((await webhook({env,request:await eventRequest(env,event)})).status,200);
  const stored=JSON.parse(db.sql.prepare('SELECT shipping_json FROM orders').get().shipping_json);
  assert.equal(stored.shipping_country,country);assert.equal(stored.parcel_grams,1300);assert.equal(stored.shipping_cents,amounts[country]);assert.ok(stored.shipping_zone);assert.equal(stored.address.line1,'Sandbox address');
  assert.equal(db.sql.prepare('SELECT shipping_total FROM order_payments').get().shipping_total,amounts[country]);
  assert.equal(state.emails.size,2);const html=state.emails.get(state.created.id+'/customer/v1').html;
  assert.match(html,/Calculated packed weight: 1300g/);assert.match(html,/Sandbox address/);assert.match(html,/customs duties/);
 }finally{globalThis.fetch=original;db.sql.close();}
});
for(const type of ['checkout.session.expired','checkout.session.async_payment_failed'])test(`international ${type}: release reservations without paid records or emails`,async()=>{
 const {env,state,fetch,db}=setup(),original=globalThis.fetch;globalThis.fetch=fetch;
 try{
  const response=await checkout({env,request:new Request(env.SITE_URL+'/api/checkout',{method:'POST',headers:{Origin:env.SITE_URL},body:JSON.stringify({country:'NZ',items:[{sku:'beneath-falling-leaves-special-pack',quantity:2}]})})});assert.equal(response.status,200);
  state.created.payment_status='unpaid';
  const event={id:'evt_unpaid',type,livemode:false,data:{object:state.created}};
  assert.equal((await webhook({env,request:await eventRequest(env,event)})).status,200);
  assert.equal(db.sql.prepare('SELECT count(*) n FROM orders').get().n,0);assert.equal(state.emails.size,0);
  assert.equal(db.sql.prepare("SELECT reserved FROM inventory WHERE sku='beneath-falling-leaves-paperback'").get().reserved,0);
  assert.equal(db.sql.prepare("SELECT on_hand FROM inventory WHERE sku='beneath-falling-leaves-paperback'").get().on_hand,5);
 }finally{globalThis.fetch=original;db.sql.close();}
});

const v2Body=()=>({items:[{sku:'beneath-falling-leaves-special-pack',quantity:2},{sku:'wildborn-ebook',quantity:1}],country:'AU',postcode:'2000',quotedDeliveryCents:1295,delivery:{name:'Test Reader',line1:'1 Test Street',city:'Sydney',state:'NSW'}});
async function openV2(env,body=v2Body()){return checkout({env,request:new Request(env.SITE_URL+'/api/checkout',{method:'POST',headers:{Origin:env.SITE_URL},body:JSON.stringify(body)})});}
test('v2 delivery snapshot survives checkout, paid webhook and email with shared stock',async()=>{
 const {env,state,fetch,db}=setup(true),original=globalThis.fetch;globalThis.fetch=fetch;
 try{
  const r=await openV2(env);assert.equal(r.status,200,await r.text());
  assert.equal(state.params.has('shipping_address_collection[allowed_countries][0]'),false);
  assert.equal(state.params.get('payment_intent_data[shipping][address][postal_code]'),'2000');
  assert.equal(db.sql.prepare('SELECT COUNT(*) n FROM orders').get().n,0);
  const snapshot=JSON.parse(db.sql.prepare('SELECT snapshot_json FROM shipping_quotes').get().snapshot_json);
  assert.equal(snapshot.quote.grams,1300);assert.equal(snapshot.address.address.country,'AU');
  const event={id:'evt_v2',type:'checkout.session.completed',livemode:false,data:{object:state.created}};
  assert.equal((await webhook({env,request:await eventRequest(env,event)})).status,200);
  const shipping=JSON.parse(db.sql.prepare('SELECT shipping_json FROM orders').get().shipping_json);
  assert.equal(shipping.address.postal_code,'2000');assert.equal(shipping.shipping_cents,1295);
  assert.equal(state.emails.size,2);assert.match(state.emails.get(state.created.id+'/customer/v1').html,/1 Test Street/);
  assert.equal(db.sql.prepare("SELECT reserved FROM inventory WHERE sku='beneath-falling-leaves-paperback'").get().reserved,0);
 }finally{globalThis.fetch=original;db.sql.close();}
});
test('v2 rejects forged postage and incomplete address before reserving stock',async()=>{
 const {env,state,fetch,db}=setup(true),original=globalThis.fetch;globalThis.fetch=fetch;
 try{
  assert.equal((await openV2(env,{...v2Body(),quotedDeliveryCents:1})).status,409);
  assert.equal((await openV2(env,{...v2Body(),delivery:{}})).status,422);
  assert.equal(state.created,null);assert.equal(db.sql.prepare('SELECT SUM(reserved) n FROM inventory').get().n,0);
 }finally{globalThis.fetch=original;db.sql.close();}
});
test('v2 refuses fulfilment when payment delivery differs from priced address',async()=>{
 const {env,state,fetch,db}=setup(true),original=globalThis.fetch;globalThis.fetch=fetch;
 try{
  assert.equal((await openV2(env)).status,200);state.paymentShipping.address.country='US';
  const event={id:'evt_v2_bad_address',type:'checkout.session.completed',livemode:false,data:{object:state.created}};
  assert.equal((await webhook({env,request:await eventRequest(env,event)})).status,500);
  assert.equal(db.sql.prepare('SELECT COUNT(*) n FROM orders').get().n,0);assert.equal(state.emails.size,0);
 }finally{globalThis.fetch=original;db.sql.close();}
});
