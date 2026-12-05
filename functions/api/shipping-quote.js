import {dragonAvailable,isPending,DRAGON_EBOOK} from '../../lib/preorders.js';
import {checkoutDelivery,shippingV2} from '../../lib/shipping-checkout.js';
import {loadShippingSettings} from '../../lib/shipping-settings.js';
import {cleanCart,checkoutAllowed,checkoutOriginAllowed,json} from '../../lib/commerce.js';
import {destinationRestriction} from '../../lib/shipping.js';
import {COUNTRIES} from '../../lib/shipping-countries.js';
// The public bag needs prices and delivery status, not internal carrier costs,
// margin estimates, exchange-rate records or full customs/packing configuration.
function publicQuote(shipping){
 if(!shipping||!shipping.allowed||shipping.version!=='v2')return shipping;
 const {allowed,cents,grams,country,region,zone,plan,mixed,displayName,shippingCents,prepaidCents}=shipping;
 return {allowed,cents,grams,country,region,zone,plan,mixed,displayName,shippingCents,prepaidCents,customs:{arrangement:shipping.customs.arrangement}};
}
export async function onRequestGet({env}={}){
 if(shippingV2(env||{})){try{const {config}=await loadShippingSettings(env.ORDERS);return json({addressRequired:true,countries:[{code:'AU',name:'Australia'},...Object.entries(config.countries).map(([code,c])=>({code,name:c.name,available:c.enabled,reason:c.note})).sort((a,b)=>a.name.localeCompare(b.name))]});}catch{return json({error:'Shipping settings unavailable'},503);}}
 return json({addressRequired:false,countries:[{code:'AU',name:'Australia'},...Object.entries(COUNTRIES).map(([code,c])=>({code,name:c.name,available:!destinationRestriction(code),reason:destinationRestriction(code)})).sort((a,b)=>a.name.localeCompare(b.name))]});
}
export async function onRequestPost({request,env}){
 if(!checkoutAllowed(env))return json({error:'Checkout is unavailable'},503);
 if(!checkoutOriginAllowed(env,request.headers.get('Origin')))return json({error:'Origin not allowed'},403);
 try{
  const raw=await request.text();if(raw.length>8000)return json({error:'Cart request too large'},413);
  const body=JSON.parse(raw),cart=cleanCart(body),shipping=await checkoutDelivery(env,cart,body);
  for(const entry of cart)if(!await dragonAvailable(env,entry.sku))return json({error:'This pre-order is not available yet.'},503);
  const subtotal=cart.reduce((n,e)=>n+e.item.expectedCents*e.quantity,0);
  return json({addressRequired:shippingV2(env),currency:'AUD',subtotal,shipping:publicQuote(shipping),total:shipping&&!shipping.allowed?null:subtotal+(shipping?.cents||0)});
 }catch(e){return json({error:e?.message?.startsWith('Maximum quantity exceeded')?e.message:'Please check your bag and delivery country.'},400);}
}
