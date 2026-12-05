(()=>{'use strict';
 const $=s=>document.querySelector(s);let config,version;
 const status=t=>$('#shipping-state').textContent=t;
 const title=s=>s.replace(/([a-z])([A-Z])/g,'$1 $2').replaceAll('-',' ').replace(/^./,x=>x.toUpperCase());
 const templates={packaging:{id:'new-carton',name:'New carton',enabled:false,innerMm:[0,0,0],outerMm:[0,0,0],tareGrams:0,maxGrams:19000,costCents:0},customs:{description:'',hs:'',usHts:'',origin:'AU',valueBps:10000,destinations:{}},fallbackRates:{country:'AU',fromPostcode:'',toPostcodes:[],maxGrams:0,cents:0,source:'',effectiveDate:'',validUntil:''}};
 async function api(body){const r=await fetch('/api/admin/shipping-settings',{credentials:'same-origin',cache:'no-store',...(body?{method:'POST',headers:{'Content-Type':'application/json','X-Admin-Request':'1'},body:JSON.stringify(body)}:{})});const d=await r.json();if(!r.ok)throw Error(d.error||'Unable to load shipping settings');return d;}
 function fields(parent,key,value,root){
  if(value!==null&&typeof value==='object'){
   const section=document.createElement('details');const summary=document.createElement('summary');summary.textContent=title(key)+(Array.isArray(value)?' ('+value.length+')':'');section.append(summary);root.append(section);
   for(const k of Object.keys(value))fields(value,k,value[k],section);
   if(Array.isArray(value)&&key==='toPostcodes'){const add=document.createElement('button');add.type='button';add.textContent='Add destination postcode';add.onclick=()=>{value.push('');render();};section.append(add);}
   const template=templates[key];if(Array.isArray(value)&&template){const add=document.createElement('button');add.type='button';add.textContent='Add '+title(key);add.onclick=()=>{value.push(structuredClone(template));render();};section.append(add);}
   if(!Array.isArray(value)&&key==='destinations'){const add=document.createElement('button');add.type='button';add.textContent='Add verified destination customs rule';add.onclick=()=>{const code=prompt('Two-letter country code (for example US)');if(!/^[A-Z]{2}$/.test(code||''))return;value[code]={dutyBps:0,taxBps:0,otherCents:0,taxBase:'goods',source:'',verifiedUntil:''};render();};section.append(add);}
   if(Array.isArray(parent)&&typeof value==='object'){const remove=document.createElement('button');remove.type='button';remove.textContent='Remove this entry';remove.onclick=()=>{parent.splice(Number(key),1);render();};section.append(remove);}
   return;
  }
  const label=document.createElement('label');label.textContent=title(key);const input=document.createElement('input');input.type=typeof value==='boolean'?'checkbox':(typeof value==='number'||key==='audToUsd')?'number':'text';
  if(input.type==='checkbox')input.checked=value;else input.value=value??'';
  if(input.type==='number')input.step='any';input.addEventListener('change',()=>{parent[key]=input.type==='checkbox'?input.checked:input.type==='number'?Number(input.value):input.value;});label.append(input);root.append(label);
  if(value===null&&['dimensionsMm','innerMm','outerMm'].includes(key)){input.hidden=true;const button=document.createElement('button');button.type='button';button.textContent='Enter measured dimensions (millimetres)';button.onclick=()=>{parent[key]=[0,0,0];render();};label.append(button);}
 }
 function render(){$('#shipping-fields').replaceChildren();const hint=document.createElement('p');hint.textContent='Money is stored in AUD cents. Weights are grams; dimensions are millimetres. Percentages use basis points: 1000 = 10%. Do not activate unverified customs rates or guessed packaging dimensions.';$('#shipping-fields').append(hint);for(const [k,v] of Object.entries(config)){if(k==='schema')continue;fields(config,k,v,$('#shipping-fields'));}$('#shipping-settings').hidden=false;}
 $('#shipping-load').onclick=async()=>{try{const d=await api();config=d.config;version=d.version;render();status('Version: '+(version||'Unsaved defaults')+'. Australia Post API: '+(d.pacConfigured?'configured':'not configured')+'. Bulk checkout: '+(d.checkoutActive?'active':'not activated')+'.');}catch(e){status(e.message);}};
 $('#shipping-settings').onsubmit=async e=>{e.preventDefault();const b=e.submitter;b.disabled=true;try{const d=await api({config,expectedVersion:version});version=d.version;status('Shipping configuration saved. Version '+version+'.');}catch(e){status(e.message);}finally{b.disabled=false;}};
 $('#shipping-test').onsubmit=async e=>{e.preventDefault();const f=e.target,b=e.submitter;b.disabled=true;try{const r=await fetch('/api/admin/shipping-test',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','X-Admin-Request':'1'},body:JSON.stringify({country:f.country.value.toUpperCase(),postcode:f.postcode.value,items:[{sku:f.sku.value,quantity:Number(f.quantity.value)}]})});const d=await r.json();if(!r.ok)throw Error(d.error);$('#shipping-result').textContent=JSON.stringify(d.quote,null,2);}catch(e){$('#shipping-result').textContent=e.message;}finally{b.disabled=false;}};
})();
