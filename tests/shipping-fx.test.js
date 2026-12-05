import test from 'node:test';
import assert from 'node:assert/strict';
import {parseRbaUsd,shippingFx} from '../lib/shipping-fx.js';
const now=Date.parse('2026-12-05T00:00:00Z');
const xml='<item><cb:targetCurrency>USD</cb:targetCurrency><cb:baseCurrency>AUD</cb:baseCurrency><cb:value>0.6604</cb:value><dc:date>2026-12-04T16:50:00+11:00</dc:date></item>';
test('RBA parser requires dated AUD to USD observation',()=>{
 assert.equal(parseRbaUsd(xml,now).audToUsd,0.6604);
 for(const bad of [xml.replace('USD','EUR'),xml.replace('2026-12-04','2026-10-04'),xml.replace('0.6604','NaN'),xml.replace('2026-12-04','2026-12-06')])assert.throws(()=>parseRbaUsd(bad,now));
});
test('FX refresh uses official feed and only a fresh dated fallback on failure',async()=>{
 const rate=await shippingFx({},now,async(url,options)=>{assert.match(url,/^https:\/\/www.rba.gov.au\//);assert.equal(options.redirect,'manual');return new Response(xml);});
 assert.equal(rate.audToUsd,0.6604);
 const failed=async()=>{throw Error('offline');};
 assert.equal((await shippingFx(rate,now,failed)).audToUsd,0.6604);
 assert.equal((await shippingFx(rate,now+8*86400000,failed)).audToUsd,null);
});
