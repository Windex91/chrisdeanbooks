import {INTERNATIONAL_STANDARD} from './auspost-rates-20260901.js';
import {SHIPPING_CONFIG} from './shipping-config.js';
import {COUNTRIES} from './shipping-countries.js';
import {STANDARD_AVAILABLE} from './shipping-destinations.js';
export const DEFAULT_SHIPPING_SETTINGS={
 schema:2,effectiveDate:'2026-12-03',source:'Owner selling rates; carrier costs must be verified independently',
 originPostcode:'2330',domesticFlatCents:1295,domesticFlatBooks:3,allowanceBps:1000,
 domesticMaxGrams:21000,internationalMaxGrams:19000,
 zonos:{clearanceCents:169,processingBps:1000,usVerified:true,usValueLimitUsdCents:250000,audToUsd:0.6604,fxVerifiedAt:'2026-12-04T16:50:00+11:00',fxSource:'https://www.rba.gov.au/rss/rss-cb-exchange-rates.xml'},
 brackets:[500,1000,1500],regions:structuredClone(SHIPPING_CONFIG.regions),
 countries:Object.fromEntries(Object.entries(COUNTRIES).map(([code,c])=>[code,{...c,enabled:STANDARD_AVAILABLE[code]===true&&!SHIPPING_CONFIG.disabled[code],maxGrams:20000,customs:code==='US'?'prepaid':'recipient',note:SHIPPING_CONFIG.disabled[code]||''}])),
 products:Object.fromEntries(Object.entries(SHIPPING_CONFIG.weights).map(([sku,grams])=>[sku,{grams,dimensionsMm:null,book:true,customs:[]}])) ,
 specialPackGrams:100,packaging:[
  // Owner-confirmed mailer sizes; inches converted to mm and rounded up.
  // 64mm is the conservative 2.5-inch maximum packed depth, not book thickness.
  ...[['small',1,[204,280,64]],['medium',2,[280,356,64]],['large',4,[356,559,64]]].map(([size,maxBooks,outerMm])=>({id:'owner-'+size+'-mailer',name:'Australia Post '+size+' padded mailer',enabled:true,fitMethod:'book_count',maxBooks,innerMm:null,outerMm,tareGrams:100,maxGrams:19000,costCents:0}))
 ],fallbackRates:[],internationalCarrierRates:structuredClone(INTERNATIONAL_STANDARD),carrierRatesValidUntil:'2027-01-31'
};
// US eligibility is checked per product, not disabled for the whole country.
DEFAULT_SHIPPING_SETTINGS.countries.US.enabled=true;
DEFAULT_SHIPPING_SETTINGS.countries.US.note='Prepaid customs; verified product classifications required.';
DEFAULT_SHIPPING_SETTINGS.countries.DK.enabled=false;
DEFAULT_SHIPPING_SETTINGS.countries.DK.customs='prepaid';
DEFAULT_SHIPPING_SETTINGS.countries.DK.note='Prepaid import arrangements must be configured.';
for(const sku of ['beneath-falling-leaves-special-pack','wildborn-special-pack'])DEFAULT_SHIPPING_SETTINGS.products[sku]={grams:SHIPPING_CONFIG.weights[sku.replace('-special-pack','-paperback')]+100,dimensionsMm:null,book:true,customs:[]};
// Zonos Item Quoter checked all four paperbacks and both complete gift sets
// on 5 December 2026. Owner confirmed every pack component is made in Australia.
for(const [sku,p] of Object.entries(DEFAULT_SHIPPING_SETTINGS.products))p.customs=[{
 description:sku.endsWith('-special-pack')?'Printed paperback book set with signed cover card, bookmark, original hand-drawn character artwork and gift wrapping':'Printed paperback fiction book',
 hs:'490199',usHts:'4901990075',origin:'AU',valueBps:10000,
 destinations:{US:{dutyBps:0,taxBps:0,otherCents:0,taxBase:'goods',source:'Zonos Item Quoter: high-confidence 4901.99.0075, duty-exempt general rate; verified 2026-12-05',verifiedUntil:'2027-01-04'}}
}];
// These destinations require prepaid import arrangements beyond the US setup.
for(const code of ['SE']){DEFAULT_SHIPPING_SETTINGS.countries[code].enabled=false;DEFAULT_SHIPPING_SETTINGS.countries[code].customs='prepaid';DEFAULT_SHIPPING_SETTINGS.countries[code].note='Delivery is unavailable until sender-paid import charges are configured.';}
// Zonos Verified Account handles eligible low-value UK postal shipments.
DEFAULT_SHIPPING_SETTINGS.countries.GB.enabled=true;
DEFAULT_SHIPPING_SETTINGS.countries.GB.customs='prepaid';
DEFAULT_SHIPPING_SETTINGS.countries.GB.note='Tracked UK paperback delivery; Special Packs are not yet available.';
for(const [sku,p] of Object.entries(DEFAULT_SHIPPING_SETTINGS.products)){
 if(sku.endsWith('-paperback'))p.customs[0].destinations.GB={dutyBps:0,taxBps:0,otherCents:0,taxBase:'goods',source:'HMRC VAT Notice 701/10 literary works zero-rated; Zonos Verified Account low-value UK prepaid route; reviewed 2026-12-06',verifiedUntil:'2027-01-04'};
}
export class ShippingError extends Error{constructor(message,code='configuration'){super(message);this.name='ShippingError';this.code=code;this.status=422;}}
const bad=m=>{throw new ShippingError(m);};
const integer=(n,min=0,max=Number.MAX_SAFE_INTEGER)=>Number.isSafeInteger(n)&&n>=min&&n<=max;
const dimensions=x=>Array.isArray(x)&&x.length===3&&x.every(n=>integer(n,1,1050));
const plain=x=>x&&typeof x==='object'&&!Array.isArray(x);
export function validateShippingSettings(c){
 if(!plain(c)||c.schema!==2||!/^\d{4}-\d{2}-\d{2}$/.test(c.effectiveDate)||typeof c.source!=='string'||c.source.length>500)bad('Invalid shipping configuration.');
 if(c.originPostcode!==''&&!/^\d{4}$/.test(c.originPostcode))bad('Dispatch postcode must contain four digits.');
 for(const k of ['domesticFlatCents','domesticFlatBooks','allowanceBps','specialPackGrams'])if(!integer(c[k],0,k==='allowanceBps'?10000:100000))bad('Invalid '+k);
 if(!integer(c.domesticMaxGrams,1,22000)||!integer(c.internationalMaxGrams,1,20000))bad('Working weights exceed carrier limits.');
 if(!Array.isArray(c.brackets)||!c.brackets.length||c.brackets.some((n,i)=>!integer(n,1,20000)||(i&&n<=c.brackets[i-1])))bad('Weight brackets must increase.');
 if(!plain(c.regions)||!plain(c.countries)||!plain(c.products))bad('Shipping tables are missing.');
 for(const z of Object.values(c.regions))if(typeof z.name!=='string'||z.name.length>100||!Array.isArray(z.rates)||z.rates.length!==c.brackets.length||z.rates.some((n,i)=>!integer(n,0,10000000)||(i&&n<z.rates[i-1])))bad('Region rates must be non-decreasing AUD cents.');
 for(const [code,d] of Object.entries(c.countries))if(!/^[A-Z]{2}$/.test(code)||!plain(d)||typeof d.name!=='string'||d.name.length>100||typeof d.enabled!=='boolean'||!Object.hasOwn(c.regions,d.zone)||!integer(d.maxGrams,1,20000)||!['recipient','prepaid','blocked'].includes(d.customs)||typeof d.note!=='string'||d.note.length>500)bad('Invalid destination '+code);
 if(!plain(c.zonos)||!integer(c.zonos.clearanceCents,0,100000)||!integer(c.zonos.processingBps,0,10000)||typeof c.zonos.usVerified!=='boolean'||!integer(c.zonos.usValueLimitUsdCents,1,250000)||(c.zonos.audToUsd!==null&&(!Number.isFinite(c.zonos.audToUsd)||c.zonos.audToUsd<=0||c.zonos.audToUsd>10)))bad('Invalid Zonos settings.');
 for(const [sku,p] of Object.entries(c.products)){
  if(!/^[a-z0-9-]{1,100}$/.test(sku)||!plain(p)||!integer(p.grams,1,22000)||typeof p.book!=='boolean'||(p.dimensionsMm!==null&&!dimensions(p.dimensionsMm))||!Array.isArray(p.customs))bad('Invalid physical product '+sku);
  for(const x of p.customs){
   if(!plain(x)||typeof x.description!=='string'||!x.description.trim()||x.description.length>200||!/^\d{6}$/.test(x.hs)||!/^\d{10}$/.test(x.usHts)||! /^[A-Z]{2}$/.test(x.origin)||!integer(x.valueBps,1,10000)||!plain(x.destinations))bad('Invalid customs component for '+sku);
   for(const [country,r] of Object.entries(x.destinations))if(!/^[A-Z]{2}$/.test(country)||!plain(r)||!integer(r.dutyBps,0,100000)||!integer(r.taxBps,0,100000)||!integer(r.otherCents,0,10000000)||!['goods','goods_plus_duty','landed'].includes(r.taxBase)||typeof r.source!=='string'||!r.source.trim()||r.source.length>500||!/^\d{4}-\d{2}-\d{2}$/.test(r.verifiedUntil))bad('Invalid verified customs rule.');
  }
  if(p.customs.length&&p.customs.reduce((n,x)=>n+x.valueBps,0)!==10000)bad('Customs component values must total 100%.');
 }
 if(!plain(c.internationalCarrierRates)||!plain(c.internationalCarrierRates.rates)||Object.values(c.internationalCarrierRates.rates).some(r=>!Array.isArray(r)||r.length!==40||r.some((n,i)=>!integer(n,1,10000000)||(i&&n<r[i-1]))))bad('Invalid international carrier table.');
 if(c.carrierRatesValidUntil!==''&&!/^\d{4}-\d{2}-\d{2}$/.test(c.carrierRatesValidUntil))bad('Invalid carrier rate review date.');
 if(!Array.isArray(c.packaging)||!Array.isArray(c.fallbackRates))bad('Packaging and fallback tables are required.');
 const ids=new Set();for(const p of c.packaging){if(!plain(p)||! /^[a-z0-9-]{1,60}$/.test(p.id)||ids.has(p.id)||typeof p.name!=='string'||p.name.length>100||typeof p.enabled!=='boolean'||(p.fitMethod==='book_count'?(!integer(p.maxBooks,1,4)||(p.innerMm!==null&&!dimensions(p.innerMm))||(p.outerMm!==null&&!dimensions(p.outerMm))):((p.fitMethod!==undefined&&p.fitMethod!=='dimensions')||!dimensions(p.innerMm)||!dimensions(p.outerMm)||p.innerMm.some((n,i)=>n>p.outerMm[i])))||!integer(p.tareGrams,1,10000)||!integer(p.maxGrams,1,22000)||!integer(p.costCents,0,100000))bad('Invalid packaging dimensions, weight or identifier.');ids.add(p.id);}
 for(const r of c.fallbackRates)if(!plain(r)||! /^[A-Z]{2}$/.test(r.country)||!integer(r.maxGrams,1,22000)||!integer(r.cents,0,10000000)||typeof r.source!=='string'||!r.source.trim()||!/^\d{4}-\d{2}-\d{2}$/.test(r.validUntil)||!/^\d{4}-\d{2}-\d{2}$/.test(r.effectiveDate)||(r.country==='AU'&&(!/^\d{4}$/.test(r.fromPostcode)||!Array.isArray(r.toPostcodes)||!r.toPostcodes.length||r.toPostcodes.some(p=>!/^\d{4}$/.test(p)))))bad('Fallback rates require verified dates, source and domestic postcode coverage.');
 return c;
}
export async function loadShippingSettings(db){
 const row=await db.prepare('SELECT v.version,v.config_json FROM shipping_config_active a JOIN shipping_config_versions v ON v.version=a.version WHERE a.id=1').first();
 return row?{version:row.version,config:validateShippingSettings(JSON.parse(row.config_json))}:{version:null,config:structuredClone(DEFAULT_SHIPPING_SETTINGS)};
}
export async function saveShippingSettings(db,body,actor){
 validateShippingSettings(body.config);if(body.expectedVersion!==null&&typeof body.expectedVersion!=='string')bad('Invalid settings version.');
 const version=crypto.randomUUID(),current=await loadShippingSettings(db);if(current.version!==body.expectedVersion)throw Object.assign(new Error('Shipping settings changed. Refresh before saving.'),{status:409});
 // Versions are immutable; the active pointer is a compare-and-swap.
 const r=await db.batch([
  db.prepare('INSERT INTO shipping_config_versions(version,config_json,actor) VALUES(?,?,?)').bind(version,JSON.stringify(body.config),actor),
  db.prepare('INSERT INTO shipping_config_active(id,version) SELECT 1,? WHERE NOT EXISTS(SELECT 1 FROM shipping_config_active) AND ? IS NULL ON CONFLICT(id) DO NOTHING').bind(version,body.expectedVersion),
  db.prepare('UPDATE shipping_config_active SET version=? WHERE id=1 AND version=?').bind(version,body.expectedVersion)
 ]);
 if(r[1].meta.changes+r[2].meta.changes!==1)throw Object.assign(new Error('Shipping settings changed. Refresh before saving.'),{status:409});
 return version;
}
