import Link from 'next/link';
import {Plus} from 'lucide-react';
import {EmptyState,ErrorState,PageHeading,RetryPageButton} from '@/components/ui';
import {Photo} from '@/components/Photo';
import {requirePermission} from '@/features/studio/session';
import {StudioShell} from '@/features/studio/Shell';
import {localDemoEnabled} from '@/lib/supabase/config';
import {money} from '@/features/orders/model';
const pageSize=30;
export default async function StudioProductsPage({searchParams}:{searchParams:Promise<{p?:string;notice?:string;status?:string}>}){
 const {supabase}=await requirePermission('products'),params=await searchParams;
 const status=['published','draft','archived'].includes(params.status??'')?params.status!:'published';
 const page=params.p&&/^\d{1,6}$/.test(params.p)?Math.max(1,Number(params.p)):1;
 const {data,error}=await supabase.from('products').select('id,title,status,product_offers(price_minor,currency,made_to_order),product_media(storage_path,alt_text,sort_order),product_units(status)').eq('status',status).order('updated_at',{ascending:false}).order('id').range((page-1)*pageSize,page*pageSize);
 const rows=data?.slice(0,pageSize)??[],local=localDemoEnabled();
 const paths=rows.map(r=>[...r.product_media].sort((a,b)=>a.sort_order-b.sort_order)[0]?.storage_path).filter(Boolean);
 const signed=paths.length&&!local?await supabase.storage.from('product-media').createSignedUrls(paths,3600):null;
 const urls=new Map((signed?.data??[]).map(r=>[r.path,r.signedUrl]));
 return <StudioShell active="products"><div className="inventory"><PageHeading title="Изделия" description="Добавляйте свои работы и управляйте ассортиментом магазина." action={<Link className="inventory-add" href="/studio/products/new" aria-label="Добавить изделие"><Plus size={22}/></Link>}/>
 <nav className="inventory-tabs" aria-label="Статус изделий">{[['published','Опубликованы'],['draft','Черновики'],['archived','Архив']].map(([key,name])=><Link key={key} href={'?status='+key} aria-current={status===key?'page':undefined}>{name}</Link>)}</nav>
 {params.notice==='deleted'&&<p className="inventory-note" role="status">Изделие удалено.</p>}{params.notice==='cleanup'&&<p className="inventory-note" role="status">Изделие удалено. Часть снятых фотографий требует очистки хранилища.</p>}
 {error||signed?.error?<ErrorState title="Не удалось загрузить изделия" description="Попробуйте обновить страницу." action={<RetryPageButton/>}/>:rows.length?<div className="inventory-gallery">{rows.map(row=>{const media=[...row.product_media].sort((a,b)=>a.sort_order-b.sort_order)[0];const offer=Array.isArray(row.product_offers)?row.product_offers[0]:row.product_offers;const quantity=row.product_units.filter(u=>u.status==='available').length;
 return <Link key={row.id} href={'/studio/products/'+row.id} className="inventory-tile"><div className="inventory-image"><Photo sizes="(max-width:767px) 45vw, 300px" photo={media?{src:local?'/studio/media/'+media.storage_path:urls.get(media.storage_path)??'',alt:media.alt_text||row.title}:undefined}/></div><strong>{row.title}</strong>{offer&&<span>{money(offer.price_minor,offer.currency)}</span>}<small>{quantity?'В наличии · '+quantity+' шт.':offer?.made_to_order?'Под заказ':'Нет в наличии'}</small></Link>;})}<Link href="/studio/products/new" className="inventory-new-tile"><Plus size={24}/><span>Новое изделие</span></Link></div>:<EmptyState title={status==='published'?'Пока нет опубликованных работ':status==='draft'?'Черновиков пока нет':'В архиве пока пусто'} description={status==='published'?'Добавьте фотографии миниатюры, укажите цену и опубликуйте её.':status==='draft'?'Здесь сохраняются работы, которые вы ещё готовите к публикации.':'Снятые с продажи изделия сохранятся здесь.'} action={status!=='archived'?<Link className="store-primary-link" href="/studio/products/new">Добавить изделие</Link>:undefined}/>}
 <nav className="inventory-pages" aria-label="Страницы изделий">{page>1&&<Link href={'?status='+status+'&p='+(page-1)}>← Предыдущая</Link>}{data&&data.length>pageSize&&<Link href={'?status='+status+'&p='+(page+1)}>Следующая →</Link>}</nav></div></StudioShell>;
}
