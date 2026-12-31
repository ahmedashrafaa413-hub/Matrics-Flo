// Configuration-only score. No inference about actual delivery or revenue.
export function configurationHealth(audit,publishedAvailable){
 if(!publishedAvailable)return {score:null,reason:"Published configuration unavailable",checks:[]};
 const expected=["view_item","add_to_cart","begin_checkout","purchase"];
 const checks=expected.map(name=>{const e=audit.events.find(x=>x.name===name);return {name,weight:name==="purchase"?40:20,status:!e?"unknown":e.count===1?"pass":e.count===0?"not_detected":"review_multiple"}});
 if(checks.some(c=>c.status==="unknown"))return {score:null,reason:"Incomplete audit evidence",checks};
 return {score:checks.reduce((n,c)=>n+(c.status==="pass"?c.weight:0),0),checks,reason:"Weighted explicit GA4 configuration checks; not live tracking health"};
}
export const validationChecklist=[
 {event:"view_item",action:"Open a product page; verify event name, item ID and item data."},
 {event:"add_to_cart",action:"Add one item; verify event, quantity, value and currency."},
 {event:"begin_checkout",action:"Start checkout; verify event and cart items."},
 {event:"purchase",action:"Use an authorized test order; verify transaction ID, value, currency and items; check refresh does not resend purchase."}
];
