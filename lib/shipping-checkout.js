import {shippingFx,shippingGbpFx} from './shipping-fx.js';
import {calculateShipping} from './shipping-engine.js';
import {loadShippingSettings,ShippingError} from './shipping-settings.js';
import {quoteDelivery} from './preorder-shipping.js';
import {mixedPreorder} from './preorders.js';
import {stripeGet} from './commerce.js';
export const shippingV2=env=>env.SHIPPING_ENGINE_V2==='true';
export async function checkoutDelivery(env,cart,body,now=Date.now()){
 if(!shippingV2(env))return quoteDelivery(cart,body.country||'AU',body.shippingPlan,now);
 if(!cart.some(x=>x.item.physical))return null;
 const mixed=mixedPreorder(cart,now),plan=mixed?body.shippingPlan:'together';
 if(mixed&&!['together','split'].includes(plan))return {allowed:false,mixed:true,code:'delivery_choice',message:'Choose whether to ship your physical books together or separately.'};
 if(plan==='split'&&body.country!=='AU')return {allowed:false,mixed:true,code:'split_unavailable',message:'Select ship together for international delivery.'};
 try{
  const settings=await loadShippingSettings(env.ORDERS);
  if(body.country==='US')Object.assign(settings.config.zonos,await shippingFx(settings.config.zonos,now));
  if(body.country==='GB')Object.assign(settings.config.zonos,await shippingGbpFx(settings.config.zonos,now));
  const quote=await calculateShipping({cart,country:body.country||'AU',postcode:body.postcode||'',config:settings.config,version:settings.version||'defaults-20261204',env,now});
  // Do not collect a possibly excessive customs amount when a Stripe promo code
  // could change the declaration value after this quote. Zero-duty books are unaffected.
  if(quote.prepaidCents>0)throw new ShippingError('Discount-aware prepaid import charges are not available for these items yet.','customs');
  if(plan==='split'){
   // The existing 50% supplement is supported only for the original small order
   // arrangement. Multiple carrier-priced dispatches need separate parcel quotes.
   if(quote.books>settings.config.domesticFlatBooks)throw new ShippingError('Separate dispatches are currently supported for up to three physical books. Select ship together.','split_unavailable');
   quote.shippingCents=Math.round(quote.shippingCents*1.5);quote.totalDeliveryCents=quote.shippingCents+quote.prepaidCents;
  }
  return {...quote,cents:quote.totalDeliveryCents,allowed:true,mixed,plan,version:'v2',configVersion:quote.version,displayName:quote.service+(plan==='split'?' — separate dispatches (+50%)':'')};
 }catch(e){if(e instanceof ShippingError)return {allowed:false,mixed,plan,code:e.code,message:e.message};throw e;}
}
const clean=(value,label,required=true,max=150)=>{if(typeof value!=='string'||value.length>max||/[\u0000-\u001f\u007f]/.test(value))throw new ShippingError('Check '+label+'.','address');const v=value.trim();if(required&&!v)throw new ShippingError('Enter '+label+'.','address');return v;};
export function deliveryAddress(body,shipping){
 const d=body.delivery;if(!d||typeof d!=='object'||Array.isArray(d))throw new ShippingError('Enter your delivery address in your bag.','address');
 const address={line1:clean(d.line1,'street address'),line2:clean(d.line2||'','address line 2',false),city:clean(d.city,'suburb or city'),state:clean(d.state||'','state or region',shipping.country==='AU',80),postal_code:clean(body.postcode||'','postcode',['AU','US','GB'].includes(shipping.country),20),country:shipping.country};
 if(shipping.country==='AU'&&!/^\d{4}$/.test(address.postal_code))throw new ShippingError('Enter a four-digit Australian postcode.','postcode');
 if(address.postal_code!==shipping.postcode)throw new ShippingError('Delivery postcode changed. Please refresh the shipping quote.','postcode');
 return {name:clean(d.name,'recipient name',true,100),address};
}
export async function saveShippingSnapshot(db,reservationId,expiresAt,cart,shipping,address){
 const id=crypto.randomUUID(),snapshot={schema:1,items:cart.map(({sku,quantity})=>({sku,quantity})),quote:shipping,address};
 await db.prepare('INSERT INTO shipping_quotes (id,reservation_id,snapshot_json,expires_at) VALUES (?,?,?,?)').bind(id,reservationId,JSON.stringify(snapshot),expiresAt).run();return id;
}
export async function attachShippingSnapshot(db,id,sessionId){
 const r=await db.prepare('UPDATE shipping_quotes SET session_id=? WHERE id=? AND session_id IS NULL').bind(sessionId,id).run();if(r.meta?.changes!==1)throw Error('Shipping quote attachment failed');
}
export function applyFixedDelivery(params,address){
 // Collect delivery details in the bag, before calculating postcode-based postage.
 // Hosted Checkout must not offer a second editable shipping address.
 params.delete('shipping_address_collection[allowed_countries][0]');
 params.delete('custom_text[shipping_address][message]');
 params.set('payment_intent_data[shipping][name]',address.name);
 for(const [k,v] of Object.entries(address.address))if(v)params.set(`payment_intent_data[shipping][address][${k}]`,v);
 const previous=params.get('custom_text[submit][message]')||'';
 params.set('custom_text[submit][message]',('Deliver to: '+address.name+', '+Object.values(address.address).filter(Boolean).join(', ')+'. To change delivery details, return to your bag. '+previous).slice(0,1200));
}
const signature=items=>items.map(x=>x.sku+':'+x.quantity).sort().join('|');
export async function verifyShippingSnapshot(env,session,items){
 const row=await env.ORDERS.prepare('SELECT * FROM shipping_quotes WHERE id=? AND session_id=? AND reservation_id=?').bind(session.metadata.shipping_quote_id,session.id,session.metadata.reservation_id).first();
 if(!row)throw Error('Shipping snapshot missing');const snapshot=JSON.parse(row.snapshot_json),q=snapshot.quote;
 if(snapshot.schema!==1||signature(items)!==signature(snapshot.items)||session.currency!=='aud'||!Number.isInteger(q.cents)||session.total_details?.amount_shipping!==q.cents||String(q.cents)!==session.metadata.shipping_cents||q.country!==snapshot.address.address.country||q.postcode!==snapshot.address.address.postal_code)throw Error('Shipping snapshot mismatch');
 if(session.metadata.shipping_country!==q.country||session.metadata.shipping_grams!==String(q.grams)||session.metadata.shipping_plan!==q.plan)throw Error('Shipping metadata mismatch');
 if(session.created>row.expires_at)throw Error('Expired shipping snapshot');
 if(session.shipping_address_collection||session.collected_information?.shipping_details||session.shipping_details)throw Error('Unexpected editable shipping address');
 if(session.payment_intent){const payment=await stripeGet(env,'/payment_intents/'+encodeURIComponent(session.payment_intent));
  if(payment.shipping?.name!==snapshot.address.name||Object.entries(snapshot.address.address).some(([k,v])=>(payment.shipping?.address?.[k]||'')!==v))throw Error('Payment shipping address mismatch');
 }
 return {...session,shipping_details:snapshot.address,verified_shipping_snapshot:snapshot};
}
