import {ProductionPlanner} from './ProductionPlanner';
import {calendarPeople} from './data';
import {requirePermission} from '@/features/studio/session';
import {readWorkshop} from '@/features/studio/workshop';
import {todayInStudio} from '@/features/booking/calendar';
import type {Order,OrderItem} from '@/features/orders/model';
import '@/styles/production.css';
export async function OrderProduction({order,items}:{order:Order;items:OrderItem[]}){
 const {supabase}=await requirePermission('calendar'),people=await calendarPeople(),workshop=await readWorkshop();
 const ids=items.filter(i=>i.kind!=='ready').map(i=>i.id);if(!ids.length)return null;
 const r=await supabase.from('production_jobs').select('id,order_item_id,planned_minutes,actual_minutes,assigned_to,status').in('order_item_id',ids).neq('status','cancelled');if(r.error)throw Error('Не удалось прочитать план производства.');
 return <section className="order-panel pc-stack"><h2>План производства</h2>{items.filter(i=>i.kind!=='ready').map(i=>{const job=r.data.find(j=>j.order_item_id===i.id);return <details key={i.id}><summary>{i.title_snapshot} · {job?'План сохранён':'Распределить часы'}</summary><ProductionPlanner item={i.id} title={i.title_snapshot} people={people} initialMaker={job?.assigned_to??undefined} today={todayInStudio(new Date(),workshop.timezone)} timezone={workshop.timezone} job={job?.id??null} initialMinutes={job?.planned_minutes??Number(i.details_snapshot.planned_minutes??60)} actualMinutes={job?.actual_minutes??0} readyDate={order.ready_date}/></details>;})}</section>;
}
