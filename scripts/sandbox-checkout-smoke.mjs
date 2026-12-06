// Explicitly triggered single real hosted Checkout test, using Stripe test mode only.
// Never print a session URL or identifier, page content, screenshots or access links.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const origin='https://complete-automated-shipping.christopherdeanbooks.pages.dev';
const run=process.env.GITHUB_RUN_ID;
assert.match(run,/^\d+$/);assert.equal(process.env.GITHUB_RUN_ATTEMPT,'1');
const items=[{sku:'wildborn-paperback',quantity:1}];
const post=async(path,body)=>{const r=await fetch(origin+path,{method:'POST',redirect:'error',signal:AbortSignal.timeout(45000),headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(body)});return {status:r.status,data:await r.json()};};
const body={items,country:'US',postcode:'10001',delivery:{name:'SANDBOX Shipping QA '+run,line1:'123 Test Street',line2:'',city:'New York',state:'NY'},shippingPlan:'together',quotedDeliveryCents:3400};
let stage='quote',browser;
try{
 const q=await post('/api/shipping-quote',body);assert.equal(q.status,200);assert.equal(q.data.addressRequired,true);assert.equal(q.data.shipping?.cents,3400);assert.equal(q.data.total,5199);
 stage='stale quote rejection';const stale=await post('/api/checkout',{...body,quotedDeliveryCents:1});assert.equal(stale.status,409);
 stage='create preview checkout';const c=await post('/api/checkout',body);assert.equal(c.status,200);const url=new URL(c.data.url);
 assert.equal(url.origin,'https://checkout.stripe.com');assert.match(url.pathname,/\/cs_test_[A-Za-z0-9_]+$/,'Refusing to open non-test Checkout');
 stage='open test checkout';browser=await chromium.launch({headless:true});const page=await browser.newPage({locale:'en-AU',viewport:{width:390,height:844}});
 await page.goto(url.href,{waitUntil:'domcontentloaded',timeout:45000});
 await page.locator('body').waitFor();
 const cardChoice=page.getByText('Card',{exact:true}).first();
 if(await cardChoice.isVisible().catch(()=>false))await cardChoice.click().catch(()=>{});
 const fill=async(selector,value)=>{const field=page.locator(selector).first();await field.waitFor({state:'visible',timeout:30000});await field.fill(value);};
 stage='fill test card';
 await fill('input#email,input[name=email],input[autocomplete=email]','delivered@resend.dev');
 await fill('input#cardNumber,input[name=cardNumber],input[autocomplete=cc-number]','4242424242424242');
 await fill('input#cardExpiry,input[name=cardExpiry],input[autocomplete=cc-exp]','1230');
 await fill('input#cardCvc,input[name=cardCvc],input[autocomplete=cc-csc]','123');
 const name=page.locator('input#billingName,input[name=billingName],input[autocomplete=cc-name]').first();
 if(await name.isVisible().catch(()=>false))await name.fill('Sandbox Shipping QA');
 const country=page.locator('select#billingCountry,select[name=billingCountry]').first();
 if(await country.isVisible().catch(()=>false))await country.selectOption('AU');
 const postcode=page.locator('input#billingPostalCode,input[name=billingPostalCode]').first();
 if(await postcode.isVisible().catch(()=>false))await postcode.fill('2000');
 const save=page.getByRole('checkbox',{name:/save my information/i}).first();if(await save.isVisible().catch(()=>false)&&await save.isChecked())await save.uncheck();
 stage='submit Stripe sandbox card';const pay=page.getByRole('button',{name:/^(Pay|Pay now|Pay A\$|Pay AU\$|Pay \$|Complete order)/i}).last();
 await pay.click({timeout:30000});
 stage='wait for sandbox return';await page.waitForURL(u=>u.origin===origin&&u.pathname.startsWith('/success'),{timeout:90000});
 console.log('PASS: Stripe sandbox Checkout returned to the preview success page. Provider payment and fulfilment verification follows.');
}catch(e){console.error('Sandbox checkout stopped at '+stage+'. No real card used.');process.exitCode=1;}finally{await browser?.close();}
