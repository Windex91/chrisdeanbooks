import {ShippingError,validateShippingSettings} from './shipping-settings.js';
import {parcelCandidates} from './parcel-planner.js';
import {carrierPostage,publishedInternationalPostage} from './auspost.js';
const ceilPercent=(c,bps)=>Math.ceil(c*bps/10000);
function customsForOrder(cart,parcels,country,config,now){
 if(country==='AU')return {dutyCents:0,taxCents:0,otherCents:0,processingCents:0,absorbedClearanceCents:0,components:[],arrangement:'domestic'};
 const destination=config.countries[country],prepaid=destination.customs==='prepaid',day=new Date(now).toISOString().slice(0,10);
 const goods=cart.filter(l=>l.item.physical).reduce((n,l)=>n+l.quantity*l.item.expectedCents,0);
 if(country==='US'){
  if(!config.zonos.usVerified)throw new ShippingError('US prepaid customs setup is incomplete.','customs');
  const age=now-Date.parse(config.zonos.fxVerifiedAt||'');
  if(!config.zonos.audToUsd||!Number.isFinite(age)||age<0||age>86400000*7)throw new ShippingError('The exchange rate needed to verify the US customs value limit is unavailable.','customs');
  if(Math.ceil(goods*config.zonos.audToUsd)>config.zonos.usValueLimitUsdCents)throw new ShippingError('This order exceeds the supported US postal customs value limit.','customs_limit');
 }
 if(country==='GB'){
  if(!prepaid)throw new ShippingError('UK prepaid customs must be used.','customs');
  if(cart.some(l=>l.item.physical&&!l.sku.endsWith('-paperback')))throw new ShippingError('UK delivery is currently available for paperbacks only. Please remove Special Packs from your bag.','customs');
  const age=now-Date.parse(config.zonos.gbpVerifiedAt||'');
  if(!Number.isFinite(config.zonos.audToGbp)||config.zonos.audToGbp<=0||config.zonos.audToGbp>=1||!Number.isFinite(age)||age<0||age>86400000*7)throw new ShippingError('The exchange rate needed to verify UK customs eligibility is unavailable.','customs');
  if(goods>15000||Math.ceil(goods*config.zonos.audToGbp)>12000)throw new ShippingError('UK paperback orders are currently limited to A$150 of physical books. Please reduce your bag.','customs_limit');
 }
 let dutyCents=0,taxCents=0,otherCents=0;const components=[];
 for(const line of cart.filter(l=>l.item.physical)){
  const cs=config.products[line.sku].customs;if(!cs.length)throw new ShippingError('Customs information is not complete for '+line.item.title+' — '+line.item.format+'.','customs');
  let remainder=line.quantity*line.item.expectedCents;
  cs.forEach((component,index)=>{
   const value=index===cs.length-1?remainder:Math.floor(line.quantity*line.item.expectedCents*component.valueBps/10000);remainder-=value;
   const record={sku:line.sku,quantity:line.quantity,description:component.description,hs:component.hs,usHts:component.usHts,origin:component.origin,valueCents:value};
   if(prepaid){const r=component.destinations[country];if(!r||r.verifiedUntil<day)throw new ShippingError('Verified prepaid import charges are not configured for '+line.item.title+'.','customs');
    // Landed-value tax bases require postage apportionment; fail closed until implemented.
    if(r.taxBase==='landed')throw new ShippingError('This destination requires a landed-value customs calculation that is not configured.','customs');
    const duty=ceilPercent(value,r.dutyBps),tax=ceilPercent(value+(r.taxBase==='goods_plus_duty'?duty:0),r.taxBps),other=r.otherCents*line.quantity;
    dutyCents+=duty;taxCents+=tax;otherCents+=other;Object.assign(record,{dutyCents:duty,taxCents:tax,otherCents:other,source:r.source});
   }
   components.push(record);
  });
 }
 // Only US clearance is authorised as absorbed. Other DDP plans need their own fees.
 if(prepaid&&!['US','GB'].includes(country))throw new ShippingError('Prepaid import arrangements for this destination are not configured.','customs');
 const absorbedClearanceCents=['US','GB'].includes(country)?parcels.length*config.zonos.clearanceCents:0;
 // The confirmed clearance is absorbed; duty-related processing is separately collected.
 // Any additional clearance-related processing fee needs confirmation before activation.
 const processingCents=country==='US'?ceilPercent(dutyCents+taxCents+otherCents,config.zonos.processingBps):0;
 return {dutyCents,taxCents,otherCents,processingCents,absorbedClearanceCents,components,...(country==='US'?{exchangeRate:{audToUsd:config.zonos.audToUsd,verifiedAt:config.zonos.fxVerifiedAt,source:config.zonos.fxSource||'Configured rate'}}:{}),...(country==='GB'?{exchangeRate:{audToGbp:config.zonos.audToGbp,verifiedAt:config.zonos.gbpVerifiedAt,source:config.zonos.gbpFxSource||'RBA reference rate'},dispatchInstruction:'Sender – Pay using a Zonos Verified Account; verify actual landed costs and use Zonos-provided UK tax ID at label creation.'}:{}),arrangement:prepaid?'prepaid':'recipient'};
}
export async function calculateShipping({cart,country='AU',postcode='',config,version,env={},now=Date.now(),getPostage=carrierPostage}){
 validateShippingSettings(config);
 config=structuredClone(config);
 for(const [sku,p] of Object.entries(config.products))if(sku.endsWith('-special-pack')){const book=config.products[sku.replace('-special-pack','-paperback')];if(book)p.grams=book.grams+config.specialPackGrams;}
 const physical=cart.filter(l=>l.item.physical);if(!physical.length)return null;
 if(!/^[A-Z]{2}$/.test(country))throw new ShippingError('Select a delivery country.','country');
 if(country!=='AU'&&(!config.countries[country]?.enabled||config.countries[country].customs==='blocked'))throw new ShippingError(config.countries[country]?.note||'Tracked delivery is not supported for this destination.','destination');
 if(typeof postcode!=='string'||postcode.length>20)throw new ShippingError('Check your delivery postcode.','postcode');
 for(const l of physical)if(!Number.isSafeInteger(l.quantity)||l.quantity<1||!config.products[l.sku])throw new ShippingError('Invalid physical product.','product');
 const books=physical.reduce((n,l)=>n+(config.products[l.sku].book?l.quantity:0),0),flat=country==='AU'&&books<=config.domesticFlatBooks&&physical.every(l=>config.products[l.sku].book);
 const plans=parcelCandidates(cart,country,config),priced=[],cache=new Map();
 // Reject unsupported customs arrangements and value limits before carrier calls.
 const baseCustoms=customsForOrder(cart,[],country,config,now);
 for(const parcels of plans){try{
  let postageCents=0,postageKnown=true,shippingCents=0;const out=[];
  for(const p of parcels){
   let expense=null;
   // Use the reviewed official tariff for international parcels; fall back to PAC
   // when the tariff is out of date or the required weight bracket is unavailable.
   if(!flat){
    expense=publishedInternationalPostage(p,country,config,now);
    if(!expense){const key=JSON.stringify([p.grams,p.dimensionsMm,country,postcode]);if(!cache.has(key))cache.set(key,getPostage(p,country,postcode,config,env));expense=await cache.get(key);}
   }
   // A$1 minimum packaging allowance per international parcel (or configured
   // packaging expense if higher); recover estimated prepaid clearance and round up.
   const packagingAllowance=country==='AU'?0:Math.max(100,p.packagingCostCents);
   const clearance=['US','GB'].includes(country)?config.zonos.clearanceCents:0;
   const cents=flat?0:country==='AU'?expense.cents:Math.ceil((expense.cents+packagingAllowance+clearance)/100)*100;
   shippingCents+=cents;if(expense)postageCents+=expense.cents;else postageKnown=false;
   out.push({...p,shippingCents:cents,postageCents:expense?.cents??null,rateSource:expense?.source||'Owner fixed selling rate'});
  }
  shippingCents=flat?config.domesticFlatCents:country==='AU'?Math.max(config.domesticFlatCents,shippingCents):shippingCents;
  const customs={...baseCustoms,absorbedClearanceCents:['US','GB'].includes(country)?out.length*config.zonos.clearanceCents:0},prepaidCents=customs.dutyCents+customs.taxCents+customs.otherCents+customs.processingCents;
  priced.push({version,country,postcode,zone:country==='AU'?'AU':config.countries[country].zone,region:country==='AU'?'Australia':config.regions[config.countries[country].zone].name,service:country==='AU'?'Australia Post Parcel Post':'Australia Post International Standard',books,grams:out.reduce((n,p)=>n+p.grams,0),parcels:out,shippingCents,prepaidCents,totalDeliveryCents:shippingCents+prepaidCents,postageCents:postageKnown?postageCents:null,customs,estimatedSurplusCents:postageKnown?shippingCents-postageCents-customs.absorbedClearanceCents-out.reduce((n,p)=>n+p.packagingCostCents,0):null,createdAt:new Date(now).toISOString()});
 }catch(e){if(!(e instanceof ShippingError))throw e;if(plans.length===1)throw e;}}
 if(!priced.length)throw new ShippingError('No configured parcel plan can be reliably priced and cleared for this order.','unavailable');
 priced.sort((a,b)=>a.totalDeliveryCents-b.totalDeliveryCents||a.parcels.length-b.parcels.length);return priced[0];
}
