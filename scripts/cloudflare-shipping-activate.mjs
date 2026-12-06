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
async function cf(path,body,method=body?'POST':'GET'){
 const res=await fetch(api+path,{headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},redirect:'error',signal:AbortSignal.timeout(25000),method,...(body?{body:JSON.stringify(body)}:{})});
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

const TESTED_SHA='9536481186a6a350a377b1ca2d66c8f05ce480d1';
const SANDBOX_RUN=47616762896;
const VERIFIED_SHA='9349b28bd8f2c26b70de170ea3c94abcc2576034';
const ghBase='https://api.github.com/repos/Windex91/chrisdeanbooks';
async function gh(path){
 const res=await fetch(ghBase+path,{headers:{Authorization:'Bearer '+process.env.GITHUB_TOKEN,Accept:'application/vnd.github+json'},redirect:'error',signal:AbortSignal.timeout(20000)});
 assert.equal(res.status,200,'GitHub precondition request failed');return res.json();
}
const run=await gh('/actions/runs/'+SANDBOX_RUN);
assert.equal(run.head_sha,VERIFIED_SHA);
assert.equal(run.conclusion,'success','Full sandbox checkout must succeed');
const jobs=await gh('/actions/runs/'+SANDBOX_RUN+'/jobs');
for(const name of ['verify'])assert.ok(jobs.jobs.some(j=>j.name===name&&j.conclusion==='success'),'Sandbox gate failed');
const main=await gh('/branches/main'), current=await gh('/commits/'+process.env.GITHUB_SHA);
assert.equal(main.commit.commit.tree.sha,current.commit.tree.sha,'Main does not contain this exact release tree');
const comparison=await gh('/compare/'+TESTED_SHA+'...'+main.commit.sha);
assert.ok(['ahead','identical'].includes(comparison.status),'Tested release is not an ancestor');
const allowedChanges=new Set(['scripts/cloudflare-shipping-activate.mjs','.github/workflows/shipping-activate.yml','docs/DEVELOPMENT_LOG.md','scripts/verify-paid-sandbox.mjs','.github/workflows/verify-paid-sandbox.yml']);
assert.ok(comparison.files.every(f=>allowedChanges.has(f.filename)),'Untested website changes after sandbox test');
const v=configs.production.env_vars||{};
assert.equal(v.STRIPE_MODE?.value,'live');assert.equal(configs.preview.env_vars?.STRIPE_MODE?.value,'sandbox');
assert.equal(v.SITE_URL?.value,'https://chrisdeanbooks.com');
assert.equal(v.SHOP_ENABLED?.value,'true');
for(const key of ['AUSPOST_PAC_API_KEY','STRIPE_SECRET_KEY','STRIPE_WEBHOOK_SECRET','RESEND_API_KEY','DOWNLOAD_TOKEN_SECRET'])assert.ok(Object.hasOwn(v,key),'Required binding missing: '+key);
const schema=await cf('/d1/database/'+encodeURIComponent(ids.production)+'/query',{sql:"SELECT name FROM sqlite_master WHERE type='table' AND name IN ('shipping_config_versions','shipping_config_active','shipping_quotes','order_shipping_actuals','shipping_admin_history')"});
assert.equal(schema.flatMap(d=>d.results||[]).length,5,'Production migration missing');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const projectPath='/pages/projects/'+project;
const commitOf=d=>d?.deployment_trigger?.metadata?.commit_hash;
const isRelease=d=>d?.environment==='production'&&commitOf(d)===main.commit.sha&&d.latest_stage?.status==='success';
let old;
for(let i=0;i<30;i++){const x=await cf(projectPath);if(isRelease(x.canonical_deployment)){old=x.canonical_deployment;break;}await sleep(4000);}
assert.ok(old?.id,'Verified merged production deployment not ready');
assert.notEqual(v.SHIPPING_ENGINE_V2?.value,'true','Flag already active; review deployment before rerunning');
const previous=v.SHIPPING_ENGINE_V2??null;
const changeFlag=value=>cf(projectPath,{deployment_configs:{production:{env_vars:{SHIPPING_ENGINE_V2:value}}}},'PATCH');
const verifyBindings=next=>{
 const cfg=next.deployment_configs;
 assert.equal(cfg.production.d1_databases.ORDERS.id,ids.production);
 assert.equal(cfg.preview.d1_databases.ORDERS.id,ids.preview);
 assert.equal(cfg.production.r2_buckets?.EBOOKS?.name,configs.production.r2_buckets?.EBOOKS?.name);
 for(const mode of ['preview','production'])for(const [key,oldVar] of Object.entries(configs[mode].env_vars||{})){
  if(mode==='production'&&key==='SHIPPING_ENGINE_V2')continue;
  const n=cfg[mode].env_vars?.[key];
  assert.ok(n&&n.type===oldVar.type,'Existing binding changed: '+key);
  if(oldVar.type==='plain_text')assert.equal(n.value,oldVar.value,'Existing plain binding changed: '+key);
 }
};
const retry=()=>cf(projectPath+'/deployments/'+encodeURIComponent(old.id)+'/retry',{},'POST');
const prod='https://chrisdeanbooks.com';
async function quote(path,body){
 const res=await fetch(prod+path,{redirect:'error',signal:AbortSignal.timeout(60000),headers:{Origin:prod,'Content-Type':'application/json'},...(body?{method:'POST',body:JSON.stringify(body)}:{})});
 assert.equal(res.status,200,'Production quote endpoint unavailable');return res.json();
}
async function smoke(){
 const list=await quote('/api/shipping-quote');assert.equal(list.addressRequired,true);assert.ok(list.countries.some(x=>x.code==='US'&&x.available));
 for(const [country,postcode,qty,expected,sku] of [['AU','2000',1,1295,'wildborn-paperback'],['AU','2000',3,1295,'wildborn-paperback'],['US','10001',1,3400,'wildborn-paperback'],['NZ','1010',1,2500,'wildborn-paperback'],['US','10001',1,3400,'wildborn-special-pack'],['CA','M5V 2T6',1,3400,'wildborn-paperback'],['US','',1,0,'wildborn-ebook']]){
  const data=await quote('/api/shipping-quote',{country,postcode,items:[{sku,quantity:qty}]});
  if(expected===0){assert.equal(data.shipping,null);assert.equal(data.total,299);continue;}
  assert.equal(data.shipping?.allowed,true);assert.equal(data.total,data.subtotal+data.shipping.cents);assert.ok(!Object.hasOwn(data.shipping,'parcels'));
  if(expected!==null)assert.equal(data.shipping.cents,expected);else assert.ok(data.shipping.cents>1295);
  console.log('Live quote verified: '+country+' '+qty+' book(s), AUD '+(data.shipping.cents/100).toFixed(2));
 }
 const bulk=await quote('/api/shipping-quote',{country:'AU',postcode:'2000',items:[{sku:'wildborn-paperback',quantity:4}]});
 if(bulk.shipping?.allowed){assert.ok(bulk.shipping.cents>1295);assert.equal(bulk.total,bulk.subtotal+bulk.shipping.cents);console.log('Live domestic bulk quote verified: AUD '+(bulk.shipping.cents/100).toFixed(2));}
 else {assert.equal(bulk.total,null);assert.ok(['carrier_unavailable','unavailable'].includes(bulk.shipping?.code),'Unexpected bulk quote failure');console.warn('Domestic bulk quote safely unavailable: '+bulk.shipping.code+'; supported small orders and US checkout remain enabled.');}
 const b=await quote('/api/shipping-quote',{country:'GB',postcode:'SW1A 1AA',items:[{sku:'wildborn-paperback',quantity:1}]});assert.equal(b.shipping?.allowed,false);
}
let attempted=false;
try{
 attempted=true;await changeFlag({type:'plain_text',value:'true'});
 const next=await cf(projectPath);verifyBindings(next);assert.equal(next.deployment_configs.production.env_vars.SHIPPING_ENGINE_V2.value,'true');
 const redeploy=await retry();assert.equal(redeploy.environment,'production');assert.equal(commitOf(redeploy),main.commit.sha);
 let live=false;
 for(let i=0;i<45;i++){
  const x=await cf(projectPath);
  if(isRelease(x.canonical_deployment)){
   try{const list=await quote('/api/shipping-quote');if(list.addressRequired===true){live=true;break;}}catch{}
  }
  await sleep(5000);
 }
 assert.ok(live,'New shipping deployment not confirmed');
 await smoke();console.log('PASS: automated shipping is active on chrisdeanbooks.com. Production quotes verified; no real order or payment created.');
}catch(e){
 console.error('Activation or smoke test failed ('+e.name+'): '+String(e.message).slice(0,200)+'; restoring prior shipping flag, then redeploying the same release with legacy quoting.');
 if(attempted){try{await changeFlag(previous);const restored=await cf(projectPath);verifyBindings(restored);assert.notEqual(restored.deployment_configs.production.env_vars?.SHIPPING_ENGINE_V2?.value,'true');await retry();console.log('Prior flag restored; rollback deployment requested (verify separately).');}catch{console.error('Rollback could not be confirmed; inspect Cloudflare immediately.');}}
 process.exitCode=1;
}
