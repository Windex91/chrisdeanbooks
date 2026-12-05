import {MAX_PHYSICAL_UNITS,PHYSICAL_LIMIT_MESSAGE} from './cart-limits.js';
import {ShippingError} from './shipping-settings.js';
const rotations=([a,b,c])=>[[a,b,c],[a,c,b],[b,a,c],[b,c,a],[c,a,b],[c,b,a]];
const volume=d=>d.reduce((a,b)=>a*b,1);
export function parcelEligible(box,country,config){
 if(box.fitMethod==='book_count'&&box.outerMm===null)return box.enabled; // Owner-confirmed small/medium/large mailer fit, not guessed dimensions.
 const d=[...box.outerMm].sort((a,b)=>b-a);
 return box.enabled&&d[0]<=1050&&(country==='AU'?volume(d)<=250000000:2*(d[1]+d[2])<=1400);
}
// Disjoint guillotine spaces: a volume-only fit can never admit an oversized book.
function place(spaces,dimensions){
 let best=null;
 for(let s=0;s<spaces.length;s++)for(const d of rotations(dimensions))if(d.every((n,i)=>n<=spaces[s][i])){
  const waste=volume(spaces[s])-volume(d);if(!best||waste<best.waste)best={s,d,waste};
 }
 if(!best)return false;
 const [a,b,c]=spaces.splice(best.s,1)[0],[x,y,z]=best.d;
 spaces.push(...[[a-x,b,c],[x,b-y,c],[x,y,c-z]].filter(d=>d.every(n=>n>0)));return true;
}
function packOne(box,remaining,country,config){
 const limit=Math.min(box.maxGrams,country==='AU'?config.domesticMaxGrams:config.internationalMaxGrams,country==='AU'?22000:config.countries[country]?.maxGrams||20000);
 const countFit=box.fitMethod==='book_count';
 const spaces=countFit?[]:[[...box.innerMm]],contents=[];let grams=box.tareGrams,books=0;
 for(const line of remaining){let quantity=0;while(quantity<line.quantity&&grams+line.product.grams<=limit&&(countFit?(line.product.book&&books<box.maxBooks):(line.product.dimensionsMm&&place(spaces,line.product.dimensionsMm)))){quantity++;grams+=line.product.grams;books+=line.product.book?1:0;}
  if(quantity)contents.push({sku:line.sku,quantity});
 }
 return {packagingId:box.id,packagingName:box.name,tareGrams:box.tareGrams,packagingCostCents:box.costCents,grams,books,dimensionsMm:box.outerMm,contents,cubicGrams:box.outerMm?Math.ceil(volume(box.outerMm)/4000):null,fitMethod:countFit?'owner_confirmed_book_count':'dimensions'};
}
export function parcelCandidates(cart,country,config){
 const physical=cart.filter(x=>x.item.physical).map(x=>({...x,product:config.products[x.sku]}));
 if(!physical.length)return [[]];
 // Defence in depth for callers that do not use cleanCart. Reject duplicate SKU
 // lines: the allocation loop assumes one consolidated line per physical SKU.
 let units=0;const seen=new Set();
 for(const line of physical){
  if(!Number.isSafeInteger(line.quantity)||line.quantity<1||seen.has(line.sku))throw new ShippingError('Invalid physical cart quantity.','quantity');
  if(line.quantity>MAX_PHYSICAL_UNITS-units)throw new ShippingError(PHYSICAL_LIMIT_MESSAGE,'quantity');
  seen.add(line.sku);units+=line.quantity;
 }
 for(const line of physical)if(!line.product?.dimensionsMm&&!config.packaging.some(b=>b.enabled&&b.fitMethod==='book_count'&&line.product?.book))throw new ShippingError('Product fit has not been configured for '+line.item.title+'.','dimensions');
 const boxes=config.packaging.filter(b=>parcelEligible(b,country,config));if(!boxes.length)throw new ShippingError('Suitable protective packaging has not been configured for this destination.','packaging');
 const plans=[];
 // Compare each carton strategy and a mixed capacity strategy. Exact 3D optimal bin
 // packing is NP-hard; choose cheapest validated candidate rather than promise optimum.
 const sorted=physical.sort((a,b)=>(b.product.dimensionsMm?volume(b.product.dimensionsMm):0)-(a.product.dimensionsMm?volume(a.product.dimensionsMm):0)||b.product.grams-a.product.grams);
 for(const strategy of [...boxes.map(b=>[b]),boxes]){
  const remaining=sorted.map(x=>({...x})),parcels=[];let failed=false;
  while(remaining.some(x=>x.quantity)){
   const options=strategy.map(b=>packOne(b,remaining,country,config)).filter(p=>p.contents.length);
   if(!options.length){failed=true;break;}
   options.sort((a,b)=>b.contents.reduce((n,x)=>n+x.quantity,0)-a.contents.reduce((n,x)=>n+x.quantity,0)||(a.dimensionsMm?volume(a.dimensionsMm):0)-(b.dimensionsMm?volume(b.dimensionsMm):0));
   const p=options[0];parcels.push(p);for(const x of p.contents)remaining.find(l=>l.sku===x.sku).quantity-=x.quantity;
  }
  if(!failed)plans.push(parcels);
 }
 if(!plans.length)throw new ShippingError('These products cannot fit safely in the configured parcels for this destination.','packaging');
 return [...new Map(plans.map(p=>[JSON.stringify(p),p])).values()];
}
