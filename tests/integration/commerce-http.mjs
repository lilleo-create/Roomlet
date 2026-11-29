import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {createClient} from '@supabase/supabase-js';
const url='http://127.0.0.1:54331';
const keys=JSON.parse(await readFile('.roomlet-demo/credentials.json','utf8'));
const accounts=JSON.parse(await readFile('.roomlet-demo/accounts.json','utf8'));
const client=()=>createClient(url,keys.publishableKey,{auth:{persistSession:false,autoRefreshToken:false}});
async function login(role){const db=client(),a=accounts.find(x=>x.role===role);const r=await db.auth.signInWithPassword({email:a.email,password:a.password});assert.equal(r.error,null);return db;}
const buyer=await login('customer'),owner=await login('owner');
const catalog=await buyer.rpc('roomlet_catalog');assert.equal(catalog.error,null);
const p=catalog.data.find(x=>x.slug==='qa-commerce');assert.ok(p?.ready_quantity>0&&p.ready_quantity<=20,'Prepare the local commerce fixture first.');
const payload={contact:{name:'QA concurrency',phone:'+79990000000',email:''},delivery:{method:'pickup',address:'',comment:''},lines:[{slug:p.slug,mode:'ready',quantity:p.ready_quantity,expected_price:p.price_minor}]};
const requests=await Promise.all([buyer,owner].map(db=>db.rpc('roomlet_checkout',{p_key:randomUUID(),p_data:payload})));
assert.ok(requests.every(x=>!x.error));const ids=requests.map(x=>x.data);
const day=new Date(Date.now()+30*86400000).toISOString().slice(0,10);
try{
 const confirmed=await Promise.all(ids.map(id=>owner.rpc('roomlet_order_action',{p_order:id,p_action:'confirm',p_data:{ready_date:day,handover_date:day},p_key:randomUUID()})));
 assert.equal(confirmed.filter(r=>!r.error).length,1);
 assert.match(confirmed.find(r=>r.error).error.message,/Stock unavailable/);
 const result=await owner.from('order_reservations').select('unit_id').in('order_id',ids).in('state',['held','committed']);
 assert.equal(result.error,null);assert.equal(result.data.length,p.ready_quantity);assert.equal(new Set(result.data.map(x=>x.unit_id)).size,p.ready_quantity);
 console.log('PASS: concurrent HTTP confirmations reserve each physical unit only once.');
}finally{
 for(const id of ids){const result=await owner.rpc('roomlet_order_action',{p_order:id,p_action:'cancel',p_data:{},p_key:randomUUID()});assert.equal(result.error,null);}
}
