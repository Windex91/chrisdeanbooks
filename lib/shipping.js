import {mixedPreorder} from './preorders.js';
import {COUNTRIES} from './shipping-countries.js';
import {STANDARD_AVAILABLE} from './shipping-destinations.js';
import {SHIPPING_CONFIG} from './shipping-config.js';
import {verifyShippingSession as verifyLegacy} from './shipping-legacy.js';
export const RATE_VERSION=SHIPPING_CONFIG.version;
export const REGIONS=SHIPPING_CONFIG.regions;
export const BOOK_WEIGHTS=SHIPPING_CONFIG.weights;
export function destinationRestriction(country,config=SHIPPING_CONFIG){
 if(country==='AU')return '';
 return config.disabled[country]||(!COUNTRIES[country]?'This destination is not supported for physical delivery.':STANDARD_AVAILABLE[country]!==true?'Australia Post International Standard is currently unavailable for this destination.':'');
}
export function parcelForCart(cart,config=SHIPPING_CONFIG){
 let quantity=0,grams=0,packs=0;const lines=[];
 for(const {sku,quantity:q,item} of cart){
  if(!item.physical)continue;
  if(!Number.isSafeInteger(q)||q<1)throw Error('Invalid cart quantity');
  const weight=config.weights[item.stockSku||sku];if(!Number.isSafeInteger(weight)||weight<=0)throw Error('Physical product weight is not configured');
  const pack=item.format==='Special Pack';quantity+=q;packs+=pack?q:0;grams+=(weight+(pack?config.specialPackGrams:0))*q;lines.push(sku+':'+q);
 }
 grams+=quantity?config.packagingGrams:0;
 if(!Number.isSafeInteger(grams)||!Number.isSafeInteger(quantity))throw Error('Invalid cart weight');
 return {quantity,packs,grams,signature:lines.sort().join('|')};
}
export function internationalRate(grams,zone,config=SHIPPING_CONFIG){
 const index=config.brackets.findIndex(max=>grams<=max),cents=config.regions[zone]?.rates[index];
 return index<0||!Number.isSafeInteger(cents)||cents<0?null:{cents,maxGrams:config.brackets[index]};
}
export function shippingForCart(cart,country='AU',config=SHIPPING_CONFIG){
 const parcel=parcelForCart(cart,config);if(!parcel.quantity)return null;
 const base={...parcel,country,allowed:false};
 if(typeof country!=='string'||!/^[A-Z]{2}$/.test(country))return {...base,code:'country',message:'Please select a supported delivery country.'};
 if(country==='AU')return {...parcel,country,allowed:true,cents:config.domesticCents,version:config.version,zone:'AU',region:'Australia',displayName:'Australia Post tracked delivery — flat rate'};
 const message=destinationRestriction(country,config);if(message)return {...base,code:'unsupported',message};
 const zone=COUNTRIES[country].zone,region=config.regions[zone],rate=internationalRate(parcel.grams,zone,config);
 if(!rate)return {...base,code:'overweight',message:`Automatic international shipping is available up to ${config.brackets.at(-1)/1000}kg per order, including packaging. Please reduce the physical items in your bag.`};
 return {...parcel,country,allowed:true,...rate,version:config.version,zone,region:region.name,displayName:'Australia Post International Standard tracked — '+region.name};
}
export function verifyShippingSession(session,items){
 const meta=session.metadata||{};
 if(meta.shipping_version!==RATE_VERSION){
  if(meta.shipping_version&&meta.shipping_version!=='20261111')throw Error('Unknown shipping version');
  return verifyLegacy(session,items);
 }
 const cart=items.map(x=>({...x,item:{physical:x.physical,stockSku:x.sku.endsWith('-special-pack')?x.sku.replace('-special-pack','-paperback'):x.sku,format:x.format}}));
 const parcel=parcelForCart(cart),address=session.collected_information?.shipping_details||session.shipping_details;
 if(!parcel.quantity)throw Error('Unexpected digital shipping metadata');
 if(address?.address?.country!==meta.shipping_country)throw Error('Shipping destination mismatch');
 if(String(parcel.grams)!==meta.shipping_grams)throw Error('Shipping weight mismatch');
 const zone=meta.shipping_country==='AU'?'AU':COUNTRIES[meta.shipping_country]?.zone;
 if(!zone||String(zone)!==meta.shipping_zone)throw Error('Shipping zone mismatch');
 // Do not reapply current destination suspensions to an already-paid historical order.
 let cents=zone==='AU'?SHIPPING_CONFIG.domesticCents:internationalRate(parcel.grams,zone)?.cents;
 if(!Number.isSafeInteger(cents))throw Error('Invalid international shipping weight');
 if(meta.shipping_plan_version!=='1'||!['together','split'].includes(meta.shipping_plan))throw Error('Invalid shipping plan');
 if(meta.shipping_plan==='split'){
  if(zone!=='AU'||!Number.isInteger(session.created)||!mixedPreorder(cart,session.created*1000))throw Error('Invalid split delivery');
  cents=Math.round(cents*1.5);
 }
 if(String(cents)!==meta.shipping_cents||session.total_details?.amount_shipping!==cents)throw Error('Shipping amount mismatch');
}
export function shippingRecord(session){
 const snapshot=session.verified_shipping_snapshot;
 if(snapshot){const q=snapshot.quote;return {...snapshot.address,shipping_country:q.country,shipping_zone:q.zone,shipping_region:q.region,parcel_grams:q.grams,shipping_cents:q.cents,shipping_version:'v2',config_version:q.configVersion,parcels:q.parcels,customs:q.customs,prepaid_cents:q.prepaidCents,postage_cents:q.shippingCents,delivery_plan:q.plan};}

 const address=session.collected_information?.shipping_details||session.shipping_details;
 if(!address)return null;
 const m=session.metadata||{};
 return {...address,shipping_country:address.address?.country,shipping_zone:m.shipping_zone||null,shipping_region:m.shipping_region||null,parcel_grams:m.shipping_grams?Number(m.shipping_grams):null,shipping_cents:session.total_details?.amount_shipping||0,shipping_version:m.shipping_version||null};
}
