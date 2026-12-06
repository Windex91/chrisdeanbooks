// RBA publishes foreign-currency units per AUD. Used only for the US customs
// ceiling, never to change AUD selling prices. Keep a dated fallback for outages.
export const RBA_FX_URL='https://www.rba.gov.au/rss/rss-cb-exchange-rates.xml';
const MAX_AGE=7*86400000;
let cached=null;
export function usableFx(fx,now=Date.now()){
 const age=now-Date.parse(fx?.fxVerifiedAt||'');
 return Number.isFinite(fx?.audToUsd)&&fx.audToUsd>0&&fx.audToUsd<10&&Number.isFinite(age)&&age>=0&&age<=MAX_AGE;
}
export function parseRbaUsd(xml,now=Date.now()){
 if(typeof xml!=='string'||xml.length>200000)throw Error('Invalid exchange feed');
 const items=xml.match(/<item\b[^>]*>[\s\S]*?<\/item>/g)||[];
 const item=items.find(s=>/<cb:targetCurrency>USD<\/cb:targetCurrency>/.test(s)&&/<cb:baseCurrency>AUD<\/cb:baseCurrency>/.test(s));
 const value=item?.match(/<cb:value>([0-9.]+)<\/cb:value>/)?.[1];
 const date=item?.match(/<dc:date>([^<]+)<\/dc:date>/)?.[1];
 const fx={audToUsd:Number(value),fxVerifiedAt:date,fxSource:RBA_FX_URL};
 if(!usableFx(fx,now))throw Error('Stale or invalid exchange rate');
 return fx;
}
export async function shippingFx(fallback,now=Date.now(),fetcher=fetch){
 if(fetcher===fetch&&cached&&now-cached.fetchedAt<3600000&&usableFx(cached,now))return cached;
 try{
  const response=await fetcher(RBA_FX_URL,{redirect:'manual',signal:AbortSignal.timeout(5000),cf:{cacheTtl:3600,cacheEverything:true}});
  if(!response.ok)throw Error('Exchange feed unavailable');
  const fx={...parseRbaUsd(await response.text(),now),fetchedAt:now};
  if(fetcher===fetch)cached=fx;
  return fx;
 }catch{
  if(usableFx(cached,now))return cached;
  if(usableFx(fallback,now))return {audToUsd:fallback.audToUsd,fxVerifiedAt:fallback.fxVerifiedAt,fxSource:fallback.fxSource||'Administrator verified rate'};
  return {audToUsd:null,fxVerifiedAt:null};
 }
}

let gbpCache=null;
const usableGbp=(fx,now)=>{const age=now-Date.parse(fx?.gbpVerifiedAt||'');return Number.isFinite(fx?.audToGbp)&&fx.audToGbp>0&&fx.audToGbp<1&&Number.isFinite(age)&&age>=0&&age<=MAX_AGE;};
export function parseRbaGbp(xml,now=Date.now()){
 if(typeof xml!=='string'||xml.length>200000)throw Error('Invalid exchange feed');
 const item=(xml.match(/<item\b[^>]*>[\s\S]*?<\/item>/g)||[]).find(s=>/<cb:targetCurrency>GBP<\/cb:targetCurrency>/.test(s)&&/<cb:baseCurrency>AUD<\/cb:baseCurrency>/.test(s));
 const fx={audToGbp:Number(item?.match(/<cb:value>([0-9.]+)<\/cb:value>/)?.[1]),gbpVerifiedAt:item?.match(/<dc:date>([^<]+)<\/dc:date>/)?.[1],gbpFxSource:RBA_FX_URL};
 if(!usableGbp(fx,now))throw Error('Stale or invalid GBP reference rate');
 return fx;
}
export async function shippingGbpFx(fallback,now=Date.now(),fetcher=fetch){
 if(fetcher===fetch&&gbpCache&&now-gbpCache.fetchedAt<3600000&&usableGbp(gbpCache,now))return gbpCache;
 try{const res=await fetcher(RBA_FX_URL,{redirect:'manual',signal:AbortSignal.timeout(5000),cf:{cacheTtl:3600,cacheEverything:true}});if(!res.ok)throw Error('Feed unavailable');const fx={...parseRbaGbp(await res.text(),now),fetchedAt:now};if(fetcher===fetch)gbpCache=fx;return fx;}
 catch{if(usableGbp(gbpCache,now))return gbpCache;if(usableGbp(fallback,now))return {audToGbp:fallback.audToGbp,gbpVerifiedAt:fallback.gbpVerifiedAt,gbpFxSource:fallback.gbpFxSource};return {audToGbp:null,gbpVerifiedAt:null};}
}
