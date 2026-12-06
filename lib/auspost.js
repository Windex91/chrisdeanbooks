import {ShippingError} from './shipping-settings.js';
const decimalCents=s=>{if(!/^\d+(\.\d{1,2})?$/.test(String(s)))throw new Error('Invalid carrier price');const [a,b='']=String(s).split('.');const n=Number(a)*100+Number(b.padEnd(2,'0'));if(!Number.isSafeInteger(n)||n<=0)throw new Error('Invalid carrier price');return n;};
// Published retail International Standard own-packaging price, valid until review.
export function publishedInternationalPostage(parcel,country,config,now=Date.now()){
 const day=new Date(now).toISOString().slice(0,10),table=config.internationalCarrierRates,weight=parcel.grams,zone=config.countries[country]?.zone;
 if(country==='AU'||!Number.isSafeInteger(weight)||weight<1||weight>20000||!table||table.effectiveDate>day||!config.carrierRatesValidUntil||config.carrierRatesValidUntil<day)return null;
 const cents=weight<=250?table.upTo250g?.[zone]:table.rates[zone]?.[Math.ceil(weight/500)-1];
 return Number.isSafeInteger(cents)&&cents>0?{cents,source:table.source,method:'verified-table',effectiveDate:table.effectiveDate}:null;
}
export function verifiedFallback(parcel,country,postcode,config,now=Date.now()){
 if(country==='AU'&&(!parcel.dimensionsMm||!Number.isFinite(parcel.cubicGrams)))return null;
 const day=new Date(now).toISOString().slice(0,10),weight=country==='AU'?Math.max(parcel.grams,parcel.cubicGrams):parcel.grams;
 const rows=config.fallbackRates.filter(r=>r.country===country&&r.effectiveDate<=day&&r.validUntil>=day&&r.maxGrams>=weight&&(country!=='AU'||(r.fromPostcode===config.originPostcode&&r.toPostcodes.includes(postcode))));
 if(!rows.length&&country!=='AU')return publishedInternationalPostage(parcel,country,config,now);
 rows.sort((a,b)=>a.maxGrams-b.maxGrams);return rows[0]?{cents:rows[0].cents,source:rows[0].source,method:'verified-table',effectiveDate:rows[0].effectiveDate}:null;
}
export async function carrierPostage(parcel,country,postcode,config,env,fetcher=fetch){
 if(country==='AU'&&(!/^\d{4}$/.test(postcode)||!/^\d{4}$/.test(config.originPostcode)))throw new ShippingError('A valid dispatch and delivery postcode is required.','postcode');
 if(country==='AU'&&!parcel.dimensionsMm)throw new ShippingError('Packed mailer dimensions are required for carrier-priced Australian orders. No payment has been taken.','packaging');
 if(env.AUSPOST_PAC_API_KEY){try{
  const domestic=country==='AU',query=new URLSearchParams({weight:String(parcel.grams/1000),service_code:domestic?'AUS_PARCEL_REGULAR':'INT_PARCEL_STD_OWN_PACKAGING'});
  if(domestic){query.set('from_postcode',config.originPostcode);query.set('to_postcode',postcode);['length','width','height'].forEach((k,i)=>query.set(k,String(parcel.dimensionsMm[i]/10)));}else query.set('country_code',country);
  const result=await fetcher('https://digitalapi.auspost.com.au/postage/parcel/'+(domestic?'domestic':'international')+'/calculate.json?'+query,{headers:{'AUTH-KEY':env.AUSPOST_PAC_API_KEY,Accept:'application/json'},redirect:'manual',signal:AbortSignal.timeout(8000)});
  if(result.ok){const data=await result.json();return {cents:decimalCents(data.postage_result?.total_cost),source:'Australia Post PAC',method:'pac',service:data.postage_result.service};}
  console.warn('PAC_QUOTE_FAILURE',JSON.stringify({kind:'http',status:result.status,domestic}));
 }catch(e){console.warn('PAC_QUOTE_FAILURE',JSON.stringify({kind:e?.name==='TimeoutError'?'timeout':'request_or_response',errorType:['TypeError','SyntaxError','RangeError'].includes(e?.name)?e.name:'Other',domestic:country==='AU'}));}}else{console.warn('PAC_QUOTE_FAILURE',JSON.stringify({kind:'missing_key',domestic:country==='AU'}));}
 const fallback=verifiedFallback(parcel,country,postcode,config);if(fallback)return fallback;
 throw new ShippingError('Reliable postage is temporarily unavailable for this destination. No payment has been taken.','carrier_unavailable');
}
