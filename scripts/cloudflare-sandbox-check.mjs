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
const v=configs.preview.env_vars||{};
assert.equal(v.STRIPE_MODE?.value,'sandbox','Preview is not in Stripe sandbox mode');
assert.equal(v.SHIPPING_ENGINE_V2?.value,'true','Preview shipping V2 not enabled');
assert.equal(v.SITE_URL?.value,'https://complete-automated-shipping.christopherdeanbooks.pages.dev');
assert.equal(v.SHOP_ENABLED?.value,'true','Preview checkout not enabled');
const run=process.env.GITHUB_RUN_ID;
assert.match(run,/^\d+$/);
const marker='SANDBOX Shipping QA '+run;
const query=async(sql,params=[])=>{
 const data=await cf('/d1/database/'+encodeURIComponent(ids.preview)+'/query',{sql,params});
 assert.ok(Array.isArray(data)&&data.every(d=>d.success!==false),'Preview database query failed');
 return data.flatMap(d=>d.results||[]);
};
const lookup=()=>query(`SELECT CASE WHEN q.session_id LIKE 'cs_test_%' THEN 1 ELSE 0 END AS sandbox_session,
 r.state AS reservation_state, ri.state AS item_state, ri.quantity,
 o.customer_notified,o.owner_notified,p.livemode,p.amount_total,p.shipping_total,
 json_extract(o.shipping_json,'$.shipping_version') AS version,
 json_extract(o.shipping_json,'$.address.country') AS country,
 json_extract(o.shipping_json,'$.address.postal_code') AS postcode,
 (SELECT count(*) FROM email_outbox e WHERE e.id IN(q.session_id||'/customer/v1',q.session_id||'/owner/v1') AND e.sent_id IS NOT NULL) AS emails_accepted
 FROM shipping_quotes q JOIN inventory_reservations r ON r.id=q.reservation_id
 JOIN inventory_reservation_items ri ON ri.reservation_id=r.id
 LEFT JOIN orders o ON o.session_id=q.session_id
 LEFT JOIN order_payments p ON p.session_id=q.session_id
 WHERE json_extract(q.snapshot_json,'$.address.name')=?`,[marker]);
if(process.env.CHECKOUT_CHECK==='before'){
 assert.equal((await lookup()).length,0,'A checkout for this test run already exists');
 const inventory=await query("SELECT on_hand-reserved AS available FROM inventory WHERE sku='wildborn-paperback'");
 assert.ok(inventory[0]?.available>=1,'Preview Wildborn stock unavailable; no production stock changed');
 console.log('Preview sandbox mode, distinct database and test stock verified.');
}else if(process.env.CHECKOUT_CHECK==='after'){
 for(let i=0;i<25;i++){
  const rows=await lookup();const x=rows[0];
  if(rows.length===1&&x?.sandbox_session===1&&x.livemode===0&&x.reservation_state==='paid'&&x.item_state==='paid'&&x.quantity===1&&x.amount_total===5199&&x.shipping_total===3400&&x.version==='v2'&&x.country==='US'&&x.postcode==='10001'&&x.customer_notified===1&&x.owner_notified===1&&x.emails_accepted===2){
   console.log('PASS: one sandbox US order, A$51.99 total, A$34 shipping; verified D1 address snapshot, paid stock reservation and both emails accepted by provider. No real payment or production mutation.');process.exit(0);
  }
  if(i===24){console.log(JSON.stringify({found:rows.length,sessionSandbox:x?.sandbox_session===1,reservationState:x?.reservation_state||null,itemState:x?.item_state||null,paidSandbox:x?.livemode===0,amountCorrect:x?.amount_total===5199,shippingCorrect:x?.shipping_total===3400,shippingVersionCorrect:x?.version==='v2',addressCorrect:x?.country==='US'&&x?.postcode==='10001',customerNotified:x?.customer_notified===1,ownerNotified:x?.owner_notified===1,emailsAccepted:x?.emails_accepted||0}));throw Error('Sandbox fulfilment did not fully verify');}
  await new Promise(resolve=>setTimeout(resolve,5000));
 }
}else throw Error('Invalid verification mode');
