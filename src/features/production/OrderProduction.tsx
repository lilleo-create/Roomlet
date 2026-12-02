import {orderNumber} from '@/lib/public-number';
import {paymentReservationExpired} from './editor-model';
import {cache} from 'react';
import {ProductionEditor} from './ProductionEditor';
import {calendarPeople} from './data';
import {requirePermission} from '@/features/studio/session';
import {readWorkshop} from '@/features/studio/workshop';
import {todayInStudio,fullDay} from '@/features/booking/calendar';
import {hours} from './model';
import type {Order,OrderItem} from '@/features/orders/model';
import '@/styles/production.css';
export const readOrderJobs=cache(async(ids:string)=>{
 const {supabase}=await requirePermission('calendar');
 const r=await supabase.from('production_jobs').select('id,order_item_id,planned_minutes,actual_minutes,assigned_to,status,production_allocations(work_date,minutes,state,expires_at,released_reason,updated_at)').in('order_item_id',ids.split(',')).neq('status','cancelled');
 if(r.error)throw Error('Не удалось прочитать план изготовления.');return r.data;
});
export async function OrderProduction({order,items}:{order:Order;items:OrderItem[]}){
 const {supabase}=await requirePermission('calendar'),people=await calendarPeople(),workshop=await readWorkshop();
 const checkedAt=new Date().getTime();
 const ids=items.filter(i=>i.kind!=='ready').map(i=>i.id);if(!ids.length)return null;
 const r={data:await readOrderJobs(ids.join(','))};
 const productIds=items.flatMap(i=>i.product_id?[i.product_id]:[]);
 const estimates=productIds.length?await supabase.from('product_costs').select('product_id,planned_minutes').in('product_id',productIds):{data:[],error:null};
 if(estimates.error)throw Error('Не удалось прочитать трудозатраты изделий.');
 return <section className="pc-stack">{items.filter(i=>i.kind!=='ready').map(i=>{
  const job=r.data.find(j=>j.order_item_id===i.id),active=job?.production_allocations.filter(a=>a.state==='confirmed'||a.state==='done'||a.state==='held'&&Date.parse(a.expires_at)>checkedAt)??[];
  const finish=active.map(a=>String(a.work_date)).sort().at(-1);
  const state=active.some(a=>a.state==='held')?'Время зарезервировано до предоплаты на 24 часа.':active.some(a=>a.state==='confirmed')?'Изготовление подтверждено.':job?.status==='done'?'Изготовление завершено.':paymentReservationExpired(job?.production_allocations??[],order.payment_due_at,order.paid_minor,checkedAt)?'Время, выделенное на этот заказ, освободилось, поскольку срок ожидания оплаты закончился. Выберите новые удобные дни':'Выберите удобные дни для изготовления.';
  const summary=job?`${hours(job.planned_minutes)}${finish?' · Плановая готовность '+fullDay(finish):''}. ${state}`:undefined;
  return <ProductionEditor key={i.id} summary={summary} editable={!['ready','delivered','cancelled'].includes(order.status)} item={i.id} title={`${i.title_snapshot} · ${orderNumber(order.number)}`} people={people} initialMaker={job?.assigned_to??undefined} today={todayInStudio(new Date(),workshop.timezone)} timezone={workshop.timezone} job={job?.id??null} initialMinutes={job?.planned_minutes??Number(i.details_snapshot.planned_minutes??estimates.data?.find(p=>p.product_id===i.product_id)?.planned_minutes??60)*i.quantity} actualMinutes={job?.actual_minutes??0} readyDate={order.ready_date}/>;
 })}</section>;
}
