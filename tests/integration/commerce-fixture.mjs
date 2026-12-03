// Local QA only. Stop the loopback demo before opening its existing PGlite store.
import {PgliteConnection} from '@supabase/lite/pglite';
import {migratePreview} from '../../supabase/demo/migrate.mjs';
import {resolve} from 'node:path';
import {copyFile,mkdir} from 'node:fs/promises';
const api=await fetch('http://127.0.0.1:54331/auth/v1/settings').catch(()=>null);
if(api)throw Error('Stop the local demo before preparing commerce fixtures.');
const connection=new PgliteConnection({url:resolve('.roomlet-demo/database')});
const db=connection.driver;
try{
 await migratePreview(db);
 if(process.argv.includes('--regression')){
  await db.exec("begin; update public.workshop_settings set commerce_released=false,business_settings=jsonb_set(business_settings,'{orders,enabled}','false'); update public.products set status='draft' where id='04420000-0000-4000-8000-000000000001'; commit;");
  console.log('Local closed-sales regression state ready; production untouched.');
 } else {
 await db.exec(`begin;
 update public.workshop_settings set commerce_released=true,business_settings=jsonb_set(business_settings,'{orders}',
 '{"enabled":true,"ready":true,"made":true,"custom":false,"reserve_hours":24,"payment_hours":24,"sketch":true}');
 update public.workshop_settings set business_settings=jsonb_set(business_settings,'{delivery}',coalesce(business_settings->'delivery','{}'::jsonb)||'{"courier":true,"pickup":true}'::jsonb);
 insert into public.products(id,slug,title,description,dimensions,materials,status,category_id)
 select '04420000-0000-4000-8000-000000000001','qa-commerce','Миниатюра для проверки оформления','Локальное тестовое изделие. В рабочем магазине не создаётся.','18 × 12 × 10 см','Дерево, бумага','published',id from public.categories order by id limit 1
 on conflict(id) do update set status='published';
 insert into public.product_offers(product_id,price_minor,currency,made_to_order,requires_sketch)
 values('04420000-0000-4000-8000-000000000001',650000,'RUB',true,false) on conflict(product_id) do nothing;
 insert into public.product_costs(product_id,cost_minor,planned_minutes) values('04420000-0000-4000-8000-000000000001',200000,240) on conflict(product_id) do nothing;
 insert into public.product_units(product_id) select '04420000-0000-4000-8000-000000000001' from generate_series(1,greatest(0,6-(select count(*)::int from public.product_units where product_id='04420000-0000-4000-8000-000000000001' and status='available')));
 commit;`);
 // Reuse a local fixture photograph; Storage path must stay owned by its product.
 const source=(await db.query("select storage_path from public.product_media where product_id<>'04420000-0000-4000-8000-000000000001' order by id limit 1")).rows[0]?.storage_path;
 const target='04420000-0000-4000-8000-000000000001/04420000-0000-4000-8000-000000000002.webp';
 if(source){
  const storage=resolve('supabase/.temp/storage/product-media');
  await mkdir(resolve(storage,'04420000-0000-4000-8000-000000000001'),{recursive:true});
  await copyFile(resolve(storage,source),resolve(storage,target));
  await db.query("insert into public.product_media(product_id,storage_path,alt_text) values('04420000-0000-4000-8000-000000000001',$1,'Локальная миниатюра') on conflict(storage_path) do nothing",[target]);
  await db.query("insert into storage.objects(bucket_id,name) values('product-media',$1) on conflict do nothing",[target]);
 }
 console.log('Local commerce fixture ready; production untouched.');
 }
}finally{await connection.close();}
