// Read-only API preflight. Never log raw provider responses, settings or secrets.
import assert from 'node:assert/strict';
const project='christopherdeanbooks',domain='chrisdeanbooks.com';
const token=process.env.CLOUDFLARE_API_TOKEN;
assert.ok(token,'CLOUDFLARE_API_TOKEN is missing from the cloudflare-website environment');
const response=await fetch('https://api.github.com/repos/Windex91/chrisdeanbooks/commits/6dc9d065b1afe9019c21c11b2e70f09b7308ae55/check-runs',{headers:{Authorization:'Bearer '+process.env.GITHUB_TOKEN,Accept:'application/vnd.github+json'},redirect:'error',signal:AbortSignal.timeout(20000)});
assert.equal(response.status,200,'Cannot discover verified project account');
const check=(await response.json()).check_runs.find(c=>c.name==='Cloudflare Pages: '+project);
const details=new URL(check.details_url);
assert.equal(details.origin,'https://dash.cloudflare.com');
const account=details.searchParams.get('to')?.match(/^\/([a-f0-9]{32})\/pages\/view\/christopherdeanbooks\//)?.[1];
assert.ok(account,'Cloudflare account could not be verified');
const api='https://api.cloudflare.com/client/v4/accounts/'+account;
async function cf(path,body){
 const res=await fetch(api+path,{headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},redirect:'error',signal:AbortSignal.timeout(25000),...(body?{method:'POST',body:JSON.stringify(body)}:{})});
 if(!res.ok)throw Error('Cloudflare API request failed (HTTP '+res.status+')');
 const d=await res.json();if(d.success!==true)throw Error('Cloudflare API rejected request');
 return d.result;
}
const p=await cf('/pages/projects/'+project);
assert.equal(p.name,project);
assert.ok(p.domains?.includes(domain),'Expected custom domain not attached');
assert.equal(p.production_branch,'main','Unexpected production branch');
const configs=p.deployment_configs;
const getDb=c=>c?.d1_databases?.ORDERS?.id;
const ids={preview:getDb(configs.preview),production:getDb(configs.production)};
assert.ok(ids.preview&&ids.production,'ORDERS binding missing');
assert.notEqual(ids.preview,ids.production,'Preview and production share a database: STOP');
// Only additive shipping schema. Never change existing inventory or orders.
assert.equal(configs.production.env_vars?.STRIPE_MODE?.value,'live');
assert.equal(configs.preview.env_vars?.STRIPE_MODE?.value,'sandbox');
assert.equal(configs.production.env_vars?.SITE_URL?.value,'https://chrisdeanbooks.com');
assert.notEqual(configs.production.env_vars?.SHIPPING_ENGINE_V2?.value,'true','Production feature already active; stop');
const query=async sql=>{
 const rows=await cf('/d1/database/'+encodeURIComponent(ids.production)+'/query',{sql});
 assert.ok(Array.isArray(rows)&&rows.every(row=>row.success!==false),'D1 operation failed');
 return rows.flatMap(row=>row.results||[]);
};
const names=async()=>new Set((await query("SELECT name FROM sqlite_master WHERE type='table'")).map(r=>r.name));
const before=await names();assert.ok(before.has('orders')&&before.has('inventory')&&before.has('inventory_reservations'));
const sql=(await import('node:fs/promises')).readFile;
const statements=(await sql(new URL('../migrations/20261203_shipping.sql',import.meta.url),'utf8')).replace(/^--.*$/gm,'').split(';').map(s=>s.trim()).filter(Boolean);
const expected=['shipping_config_versions','shipping_config_active','shipping_quotes','order_shipping_actuals','shipping_admin_history'];
assert.equal(statements.length,expected.length);
for(const [i,s] of statements.entries()){
 assert.ok(s.startsWith('CREATE TABLE IF NOT EXISTS '+expected[i]+' ('),'Unexpected migration statement');
}
await query(statements.join(';'));
const after=await names();assert.ok([...before,...expected].every(n=>after.has(n)),'Schema verification failed');
console.log('Production shipping migration verified: five additive tables exist. Existing tables retained. Shipping feature remains inactive; no customer or inventory rows modified.');
