import {ProductionEditor} from './ProductionEditor';
import {calendarPeople} from './data';
import {requirePermission} from '@/features/studio/session';
import {readWorkshop} from '@/features/studio/workshop';
import {todayInStudio,fullDay} from '@/features/booking/calendar';
import {hours} from './model';
import type {Order,OrderItem} from '@/features/orders/model';
import '@/styles/production.css';
export async function OrderProduction({order,items}:{order:Order;items:OrderItem[]}){
 const {supabase}=await requirePermission('calendar'),people=await calendarPeople(),workshop=await readWorkshop();
 const ids=items.filter(i=>i.kind!=='ready').map(i=>i.id);if(!ids.length)return null;
 const r=await supabase.from('production_jobs').select('id,order_item_id,planned_minutes,actual_minutes,assigned_to,status,production_allocations(work_date,state,expires_at)').in('order_item_id',ids).neq('status','cancelled');if(r.error)throw Error('Не удалось прочитать план изготовления.');
 const productIds=items.flatMap(i=>i.product_id?[i.product_id]:[]);
 const estimates=productIds.length?await supabase.from('product_costs').select('product_id,planned_minutes').in('product_id',productIds):{data:[],error:null};
 if(estimates.error)throw Error('Не удалось прочитать трудозатраты изделий.');
 return <section className="order-panel pc-stack"><h2>Изготовление</h2>{items.filter(i=>i.kind!=='ready').map(i=>{
  const job=r.data.find(j=>j.order_item_id===i.id),active=job?.production_allocations.filter(a=>a.state==='confirmed'||a.state==='done'||a.state==='held'&&Date.parse(a.expires_at)>Date.now())??[];
  const finish=active.map(a=>String(a.work_date)).sort().at(-1);
  const state=active.some(a=>a.state==='held')?'Время зарезервировано до предоплаты на 24 часа.':active.some(a=>a.state==='confirmed')?'Изготовление подтверждено.':job?.status==='done'?'Изготовление завершено.':'Резерв больше не действует. Выберите свободное время заново.';
  const summary=job?`${hours(job.planned_minutes)}${finish?' · Плановая готовность '+fullDay(finish):''}. ${state}`:undefined;
  return <ProductionEditor key={i.id} summary={summary} editable={!['ready','delivered','cancelled'].includes(order.status)} item={i.id} title={`${i.title_snapshot} · Заказ № ${order.number}`} people={people} initialMaker={job?.assigned_to??undefined} today={todayInStudio(new Date(),workshop.timezone)} timezone={workshop.timezone} job={job?.id??null} initialMinutes={job?.planned_minutes??Number(i.details_snapshot.planned_minutes??estimates.data?.find(p=>p.product_id===i.product_id)?.planned_minutes??60)*i.quantity} actualMinutes={job?.actual_minutes??0} readyDate={order.ready_date}/>;
 })}</section>;
}
