import test from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_SHIPPING_SETTINGS,validateShippingSettings} from '../lib/shipping-settings.js';
import {calculateShipping} from '../lib/shipping-engine.js';
import {parcelCandidates} from '../lib/parcel-planner.js';
import {carrierPostage,verifiedFallback,publishedInternationalPostage} from '../lib/auspost.js';
import {cleanCart} from '../lib/commerce.js';
const sku='wildborn-paperback',now=Date.parse('2026-12-03T00:00:00Z');
const cart=(q=1,s=sku)=>cleanCart({items:[{sku:s,quantity:q}]});
// SYNTHETIC TEST FIXTURES: these measurements/rates must never seed production.
function config(){const c=structuredClone(DEFAULT_SHIPPING_SETTINGS);c.originPostcode='2000';c.countries.GB.enabled=true;c.countries.GB.customs='prepaid';c.zonos.audToGbp=0.51;c.zonos.gbpVerifiedAt='2026-12-03T00:00:00Z';for(const p of Object.values(c.products)){p.dimensionsMm=[203,127,20];p.customs=[{description:'Printed fiction book',hs:'490199',usHts:'4901990093',origin:'AU',valueBps:10000,destinations:{US:{dutyBps:0,taxBps:0,otherCents:0,taxBase:'goods',source:'Synthetic test fixture',verifiedUntil:'2026-12-31'},GB:{dutyBps:0,taxBps:0,otherCents:0,taxBase:'goods',source:'Synthetic test fixture',verifiedUntil:'2026-12-31'}}}];}c.packaging=[{id:'test-carton',name:'Synthetic carton',enabled:true,innerMm:[410,260,210],outerMm:[430,280,230],tareGrams:500,maxGrams:21000,costCents:100},{id:'test-mailer',name:'Synthetic mailer',enabled:true,innerMm:[210,140,90],outerMm:[220,150,100],tareGrams:100,maxGrams:1500,costCents:50}];c.zonos.audToUsd=0.7;c.zonos.fxVerifiedAt='2026-12-03T00:00:00Z';return c;}
const postage=async p=>({cents:2000+Math.ceil(p.grams/1000)*200,source:'synthetic test carrier'});
const quote=(q=1,country='AU',c=config(),s=sku)=>calculateShipping({cart:cart(q,s),country,postcode:'3000',config:c,version:'test',now,getPostage:postage});
test('new default settings are valid but do not invent dimensions or postage rates',()=>{validateShippingSettings(DEFAULT_SHIPPING_SETTINGS);assert.equal(DEFAULT_SHIPPING_SETTINGS.packaging.length,3);assert.equal(DEFAULT_SHIPPING_SETTINGS.products[sku].dimensionsMm,null);assert.equal(DEFAULT_SHIPPING_SETTINGS.countries.US.enabled,true);});
for(const q of [1,2,3])test(`${q} physical books have $12.95 domestic shipping`,async()=>assert.equal((await quote(q)).shippingCents,1295));
for(const q of [4,10,20,30,50,100])test(`${q} books get carrier-priced compliant parcels within the automatic checkout limit`,async()=>{const r=await quote(q);assert.equal(r.parcels.flatMap(p=>p.contents).reduce((n,l)=>n+l.quantity,0),q);assert.ok(r.shippingCents>=1295);assert.ok(r.parcels.every(p=>p.grams<=21000));if(q===100)assert.ok(r.parcels.length>1);});
test('bulk domestic prices never go below flat rate',async()=>{const r=await calculateShipping({cart:cart(4),country:'AU',postcode:'3000',config:config(),version:'t',now,getPostage:async()=>({cents:100,source:'test'})});assert.equal(r.shippingCents,1295);});
test('Special Packs count as books, include added weight, and retain shared inventory',async()=>{const r=await quote(3,'AU',config(),'wildborn-special-pack');assert.equal(r.books,3);assert.equal(r.shippingCents,1295);assert.equal(r.parcels.reduce((n,p)=>n+p.grams-p.tareGrams,0),1020);});
test('official international brackets recover packaging and estimated prepaid clearance',async()=>{for(const [country,cents] of [['NZ',2300],['JP',2800],['US',3300],['GB',3900],['LV',4500]]){const r=await quote(1,country);assert.equal(r.shippingCents,cents);assert.equal(r.prepaidCents,0);assert.equal(r.customs.absorbedClearanceCents,['US','GB'].includes(country)?169:0);}});
test('Beneath Falling Leaves plus mailer reaches 600g and US $47',async()=>{assert.equal((await quote(1,'US',config(),'beneath-falling-leaves-paperback')).shippingCents,4700);});
test('100-book international order uses multiple compliant cartons and clearance per carton',async()=>{const r=await quote(100,'US');assert.ok(r.parcels.length>1);assert.ok(r.parcels.every(p=>p.grams<=19000));assert.equal(r.customs.absorbedClearanceCents,169*r.parcels.length);assert.equal(r.parcels.flatMap(p=>p.contents).reduce((n,l)=>n+l.quantity,0),100);});
test('published carrier rate applies to larger parcels without old fixed-price floor',async()=>{const c=config();c.packaging=c.packaging.filter(p=>p.id==='test-carton');const r=await calculateShipping({cart:cart(10),country:'NZ',config:c,version:'t',now,getPostage:async()=>({cents:100,source:'test'})});assert.equal(r.shippingCents,5500);});
test('digital-only orders bypass physical metadata, customs and carrier',async()=>assert.equal(await calculateShipping({cart:cart(1,'wildborn-ebook'),country:'US',config:DEFAULT_SHIPPING_SETTINGS,version:'t',getPostage:()=>{throw Error('must not call');}}),null));
test('mixed ebook does not change parcel weight',async()=>{const c=config(),a=await quote();const b=await calculateShipping({cart:cleanCart({items:[{sku,quantity:1},{sku:'wildborn-ebook',quantity:1}]}),country:'AU',postcode:'3000',config:c,version:'t',now,getPostage:postage});assert.equal(a.grams,b.grams);});
test('missing product measurements and customs fail closed',async()=>{const missing=structuredClone(DEFAULT_SHIPPING_SETTINGS);missing.packaging=[];await assert.rejects(quote(1,'AU',missing),/fit|dimensions/);const c=config();c.products[sku].customs=[];await assert.rejects(quote(1,'US',c),/Customs|cleared/);});
test('dimensions prevent volume-only false fit',()=>{const c=config();c.products[sku].dimensionsMm=[1000,10,10];assert.throws(()=>parcelCandidates(cart(),'AU',c),/fit safely/);});
test('unknown countries, expired FX and shipment-level customs threshold fail closed',async()=>{await assert.rejects(quote(1,'ZZ'),/supported/);const c=config();c.zonos.fxVerifiedAt='2020-01-01';await assert.rejects(quote(1,'US',c),/exchange|cleared/);c.zonos.fxVerifiedAt='2026-12-03';await assert.rejects(quote(200,'US',c),/value limit|cleared/);});
test('nonzero duties and processing are separate from absorbed clearance',async()=>{const c=config();c.products[sku].customs[0].destinations.US.dutyBps=1000;const r=await quote(1,'US',c);assert.equal(r.customs.dutyCents,180);assert.equal(r.customs.processingCents,18);assert.equal(r.prepaidCents,198);assert.equal(r.shippingCents,3300);});
test('PAC key stays in header, actual dimensions sent and decimal price parsed',async()=>{const c=config(),p=parcelCandidates(cart(4),'AU',c)[0][0];const r=await carrierPostage(p,'AU','3000',c,{AUSPOST_PAC_API_KEY:'test-secret'},async(url,opts)=>{assert.ok(!url.includes('test-secret'));assert.equal(opts.headers['AUTH-KEY'],'test-secret');assert.equal(opts.redirect,'manual');assert.equal(new URL(url).searchParams.get('length'),String(p.dimensionsMm[0]/10));return Response.json({postage_result:{total_cost:'24.95',service:'Parcel Post'}});});assert.equal(r.cents,2495);});
test('fallback respects postcode routes, cubic weight, validity and missing rates',async()=>{const c=config(),p={grams:1000,cubicGrams:4000,dimensionsMm:[400,400,100]};c.fallbackRates=[{country:'AU',fromPostcode:'2000',toPostcodes:['3000'],maxGrams:2000,cents:1500,source:'test',effectiveDate:'2026-01-01',validUntil:'2027-01-01'}];assert.equal(verifiedFallback(p,'AU','3000',c,now),null);c.fallbackRates[0].maxGrams=5000;assert.equal(verifiedFallback(p,'AU','3000',c,now).cents,1500);assert.equal(verifiedFallback(p,'AU','4000',c,now),null);await assert.rejects(carrierPostage(p,'AU','4000',c,{}),/unavailable/);await assert.rejects(carrierPostage(p,'AU','bad',c,{}),/postcode/);});
test('invalid and decreasing prices are rejected',()=>{const c=config();c.regions[1].rates=[2500,1000,4100];assert.throws(()=>validateShippingSettings(c),/non-decreasing/);});

test('official table covers each 500g bracket through 20kg in all five zones',()=>{const c=config();for(const rates of Object.values(c.internationalCarrierRates.rates)){assert.equal(rates.length,40);assert.ok(rates.every((n,i)=>Number.isInteger(n)&&(!i||n>=rates[i-1])));}assert.equal(c.internationalCarrierRates.rates[3][0],2995);assert.equal(c.internationalCarrierRates.rates[3][39],35895);});
test('changed Special Pack allowance updates parcel weight centrally',async()=>{const c=config();c.specialPackGrams=200;const r=await quote(1,'AU',c,'wildborn-special-pack');assert.equal(r.parcels[0].grams-r.parcels[0].tareGrams,440);});

test('shipping settings versions persist, reject stale writes, preserve old versions and require authenticated CSRF requests',async()=>{
 const {DatabaseSync}=await import('node:sqlite'),{readFileSync}=await import('node:fs'),{loadShippingSettings,saveShippingSettings}=await import('../lib/shipping-settings.js'),{adminApi}=await import('../lib/admin.js');
 const sql=new DatabaseSync(':memory:');sql.exec(readFileSync(new URL('../db_schema.sql',import.meta.url),'utf8'));sql.exec(readFileSync(new URL('../migrations/20261203_shipping.sql',import.meta.url),'utf8'));
 const db={prepare(query){return {bind(...args){this.args=args;return this;},async first(){return sql.prepare(query).get(...this.args||[])||null;},async run(){return {meta:{changes:sql.prepare(query).run(...this.args||[]).changes}};}};},async batch(statements){sql.exec('BEGIN');try{const result=[];for(const s of statements)result.push(await s.run());sql.exec('COMMIT');return result;}catch(e){sql.exec('ROLLBACK');throw e;}}};
 assert.equal((await loadShippingSettings(db)).version,null);
 const c=config(),v=await saveShippingSettings(db,{expectedVersion:null,config:c},'owner@example.com');assert.equal((await loadShippingSettings(db)).version,v);
 c.domesticFlatCents=1395;await assert.rejects(saveShippingSettings(db,{expectedVersion:null,config:c},'owner@example.com'),/changed/);
 const v2=await saveShippingSettings(db,{expectedVersion:v,config:c},'owner@example.com');assert.notEqual(v,v2);assert.equal(JSON.parse(sql.prepare('SELECT config_json FROM shipping_config_versions WHERE version=?').get(v).config_json).domesticFlatCents,1295);
 const request=new Request('https://chrisdeanbooks.com/api/admin/shipping-settings',{method:'POST',headers:{Origin:'https://evil.example','Content-Type':'application/json','X-Admin-Request':'1'},body:JSON.stringify({expectedVersion:v2,config:c})});
 assert.equal((await adminApi({request,env:{ORDERS:db,SITE_URL:'https://chrisdeanbooks.com'},data:{adminEmail:'owner@example.com'}})).status,403);
 assert.equal((await adminApi({request:new Request('https://chrisdeanbooks.com/api/admin/shipping-settings'),env:{ORDERS:db},data:{}})).status,403);sql.close();
});

for(const [quantity,size] of [[1,'small'],[2,'medium'],[3,'large'],[4,'large']])test(`owner-confirmed ${quantity}-book fit uses ${size} mailer without thickness`,async()=>{
 const c=structuredClone(DEFAULT_SHIPPING_SETTINGS),plans=parcelCandidates(cart(quantity),'AU',c);
 const one=plans.filter(p=>p.length===1);assert.ok(one.some(p=>p[0].packagingId===`owner-${size}-mailer`));
 if(quantity<=3){const q=await quote(quantity,'AU',c);assert.equal(q.shippingCents,1295);assert.equal(q.parcels.length,1);assert.equal(q.grams,quantity*240+100);}
});
test('confirmed mailer capacities never exceed four books and exclude ebooks',()=>{
 const c=structuredClone(DEFAULT_SHIPPING_SETTINGS),mixed=cleanCart({items:[{sku,quantity:9},{sku:'wildborn-ebook',quantity:1}]});
 for(const plan of parcelCandidates(mixed,'NZ',c)){assert.equal(plan.reduce((n,p)=>n+p.books,0),9);assert.ok(plan.every(p=>p.books<=4));assert.ok(plan.every(p=>p.dimensionsMm.length===3&&p.cubicGrams>0));}
});
test('unknown domestic parcel dimensions cannot be replaced by a cheap fallback',async()=>{
 const c=config(),p={grams:500,cubicGrams:null,dimensionsMm:null};c.fallbackRates=[{country:'AU',fromPostcode:'2000',toPostcodes:['3000'],maxGrams:1000,cents:100,source:'test',effectiveDate:'2026-01-01',validUntil:'2027-01-01'}];
 assert.equal(verifiedFallback(p,'AU','3000',c,now),null);await assert.rejects(carrierPostage(p,'AU','3000',c,{AUSPOST_PAC_API_KEY:'test'},()=>{throw Error('must not request guessed dimensions');}),/mailer dimensions/);
});
test('confirmed Special Pack mailer fit keeps the extra 100g per pack',async()=>{
 const q=await quote(2,'AU',structuredClone(DEFAULT_SHIPPING_SETTINGS),'wildborn-special-pack');assert.equal(q.grams,780);assert.equal(q.books,2);assert.equal(q.parcels.length,1);
});

test('confirmed mailer dimensions use maximum packed depth for cubic quotes',()=>{
 const c=structuredClone(DEFAULT_SHIPPING_SETTINGS);
 assert.deepEqual(c.packaging.map(p=>p.outerMm),[[204,280,64],[280,356,64],[356,559,64]]);
 const p=parcelCandidates(cart(4),'AU',c).find(plan=>plan.length===1)[0];
 assert.deepEqual(p.dimensionsMm,[356,559,64]);assert.ok(p.cubicGrams>p.grams);
});

test('verified launch customs covers all six editions and preserves US example brackets',async()=>{
 const c=structuredClone(DEFAULT_SHIPPING_SETTINGS),date=Date.parse('2026-12-05T00:00:00Z');
 for(const [s,expected] of [['wildborn-paperback',3300],['beneath-falling-leaves-paperback',4700],['the-glass-tapestry-paperback',3300],['a-dragons-tale-paperback',3300],['wildborn-special-pack',3300],['beneath-falling-leaves-special-pack',4700]]){
  const q=await calculateShipping({cart:cart(1,s),country:'US',config:c,now:date,getPostage:postage});
  assert.equal(q.shippingCents,expected);assert.equal(q.prepaidCents,0);assert.equal(q.customs.components[0].origin,'AU');assert.equal(q.customs.components[0].usHts,'4901990075');
 }
 for(const country of ['DE','DK','SE'])await assert.rejects(calculateShipping({cart:cart(),country,config:c,now:date}),/unavailable|configured/);
});

test('UK launch supports only verified low-value prepaid paperbacks',async()=>{
 const c=structuredClone(DEFAULT_SHIPPING_SETTINGS),date=Date.parse('2026-12-06T00:00:00Z');c.zonos.audToGbp=0.51;c.zonos.gbpVerifiedAt='2026-12-05T00:00:00Z';
 const gb=(q,s=sku,cfg=c)=>calculateShipping({cart:cart(q,s),country:'GB',postcode:'SW1A 1AA',config:cfg,now:date,getPostage:postage});
 const x=await gb(1);assert.equal(x.shippingCents,3900);assert.equal(x.prepaidCents,0);assert.equal(x.customs.arrangement,'prepaid');assert.ok(x.customs.dispatchInstruction.includes('Zonos'));
 assert.equal((await gb(1,'beneath-falling-leaves-paperback')).shippingCents,5300);
 await assert.rejects(gb(1,'wildborn-special-pack'),/paperbacks only/);
 await assert.rejects(gb(10),/A\$150/);
 const stale=structuredClone(c);stale.zonos.gbpVerifiedAt='2026-11-01';await assert.rejects(gb(1,sku,stale),/exchange rate/);
 const bad=structuredClone(c);bad.countries.GB.customs='recipient';await assert.rejects(gb(1,sku,bad),/prepaid customs/);
});

test('published international tariff uses exact weight bracket and review date',()=>{const c=structuredClone(DEFAULT_SHIPPING_SETTINGS);const check=(grams,country)=>publishedInternationalPostage({grams},country,c,now)?.cents;assert.equal(check(250,'GB'),2840);assert.equal(check(251,'GB'),3555);assert.equal(check(500,'US'),2995);assert.equal(check(501,'US'),4360);assert.equal(check(20000,'NZ'),22610);assert.equal(check(20001,'NZ'),undefined);assert.equal(publishedInternationalPostage({grams:340},'GB',c,Date.parse('2027-02-01')),null);assert.equal(publishedInternationalPostage({grams:340},'AU',c,now),null);});
test('minimum packaging allowance per international parcel and clearance are recovered, digital weight excluded',async()=>{const c=structuredClone(DEFAULT_SHIPPING_SETTINGS);const date=Date.parse('2026-12-06T00:00:00Z');c.zonos.audToGbp=0.51;c.zonos.gbpVerifiedAt='2026-12-05';for(const [country,cents,postage] of [['NZ',2300,2160],['CA',3100,2995],['GB',3900,3555],['PL',3700,3555]]){const x=await calculateShipping({cart:cart(),country,postcode:'SW1A 1AA',config:c,now:date,getPostage:()=>{throw Error('Published rates should not need PAC');}});assert.equal(x.shippingCents,cents);assert.equal(x.postageCents,postage);assert.equal(x.parcels.length,1);}});
