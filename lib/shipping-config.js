// Versioned server-only configuration. Amounts are AUD cents, weights grams.
// These are the author's selling rates, NOT live or verified Australia Post costs.
// When changing prices/weights, retain the old configuration for webhook retries.
export const SHIPPING_CONFIG={
 version:'20261202', currency:'aud', domesticCents:1295,
 packagingGrams:100, specialPackGrams:100,
 brackets:[500,1000,1500],
 regions:{
  1:{name:'New Zealand',rates:[2500,3400,4100]},
  2:{name:'Asia Pacific',rates:[3000,4400,5700]},
  3:{name:'USA & Canada',rates:[3400,4900,6300]},
  4:{name:'UK & Europe / Australia Post Zone 4',rates:[4000,5500,7000]},
  5:{name:'Rest of World',rates:[4900,6800,8700]}
 },
 weights:{'a-dragons-tale-paperback':300,'beneath-falling-leaves-paperback':500,'wildborn-paperback':240,'the-glass-tapestry-paperback':330},
 disabled:{
  US:'US delivery is not available while prepaid customs and duty arrangements are being configured.',
  UM:'US territory delivery requires prepaid customs arrangements.',PR:'US territory delivery requires prepaid customs arrangements.',
  VI:'US territory delivery requires prepaid customs arrangements.',GU:'US territory delivery requires prepaid customs arrangements.',
  AS:'US territory delivery requires prepaid customs arrangements.',MP:'US territory delivery requires prepaid customs arrangements.',
  DE:'Delivery to Germany is unavailable while required sender-paid import charges are being configured.'
 }
};
