// Retained to fulfil Checkout sessions issued before the automated rates deployment.
import {mixedPreorder} from './preorders.js';
import {COUNTRIES} from './shipping-countries.js';
// Rates in AUD cents; immutable version stored on each Checkout session.
export const RATE_VERSION='20261111';
export const REGIONS={1:{name:'New Zealand',rates:[2500,3400,4100],postage:[2160,2900,3640]},2:{name:'Asia Pacific',rates:[3000,4400,5700],postage:[2685,3940,5195]},3:{name:'USA & Canada',rates:[3400,4900,6300],postage:[2995,4360,5740]},4:{name:'UK & Europe / Australia Post Zone 4',rates:[4000,5500,7000],postage:[3555,4990,6420]},5:{name:'Rest of World',rates:[4900,6800,8700],postage:[4380,6250,8115]}};
export const BOOK_WEIGHTS={'a-dragons-tale-paperback':300,'beneath-falling-leaves-paperback':500,'wildborn-paperback':240,'the-glass-tapestry-paperback':330};
export function parcelForCart(cart){
 let quantity=0,grams=0,packs=0;const lines=[];
 for(const {sku,quantity:q,item} of cart){
  if(!item.physical)continue;
  const weight=BOOK_WEIGHTS[item.stockSku||sku];if(!weight)throw Error('Physical product weight is not configured');
  const pack=item.format==='Special Pack';quantity+=q;packs+=pack?q:0;grams+=(weight+(pack?100:0))*q;lines.push(sku+':'+q);
 }
 if(!Number.isSafeInteger(grams)||!Number.isSafeInteger(quantity))throw Error('Invalid cart weight');
 return {quantity,packs,grams:quantity?grams+100:0,signature:lines.sort().join('|')};
}
export function verifyShippingSession(session,items){
 const physical=items.some(x=>x.physical),address=session.collected_information?.shipping_details||session.shipping_details;
 if(!physical){if((session.total_details?.amount_shipping||0)!==0)throw Error('Unexpected digital postage');return;}
 const meta=session.metadata||{};
 // Honour pre-migration sessions at the previously approved Australian rate.
 if(!meta.shipping_version){if(address?.address?.country!=='AU')throw Error('Missing Australian shipping address');return;}
 if(meta.shipping_version!==RATE_VERSION||address?.address?.country!==meta.shipping_country)throw Error('Shipping destination mismatch');
 const cart=items.map(x=>({...x,item:{physical:x.physical,stockSku:x.sku.endsWith('-special-pack')?x.sku.replace('-special-pack','-paperback'):x.sku,format:x.format}}));
 const parcel=parcelForCart(cart);if(String(parcel.grams)!==meta.shipping_grams)throw Error('Shipping weight mismatch');
 let cents=1295;
 if(meta.shipping_country!=='AU'){
  const zone=COUNTRIES[meta.shipping_country]?.zone;if(!zone||parcel.grams>1500)throw Error('Invalid international shipping');
  cents=REGIONS[zone].rates[parcel.grams<=500?0:parcel.grams<=1000?1:2];
 }
 if(meta.shipping_plan_version){
  if(meta.shipping_plan_version!=='1'||!['together','split'].includes(meta.shipping_plan))throw Error('Invalid shipping plan');
  if(meta.shipping_plan==='split'){
   if(meta.shipping_country!=='AU'||!Number.isInteger(session.created)||!mixedPreorder(cart,session.created*1000))throw Error('Invalid split delivery');
   cents=Math.round(cents*1.5);
  }
 }
 if(String(cents)!==meta.shipping_cents||(session.total_details?.amount_shipping||0)!==cents)throw Error('Shipping amount mismatch');
}
