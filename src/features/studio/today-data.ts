'use server';
import {requireStaff} from './session';
import {canAccess} from './permissions';
import {todayInStudio} from '@/features/booking/calendar';
import {readWorkshop} from './workshop';
import {calendarPeople} from '@/features/production/data';
import type {CalendarData} from '@/features/production/model';
export async function todayOverview(){
 const {supabase,role,permissions,user}=await requireStaff(),workshop=await readWorkshop();
 const day=todayInStudio(new Date(),workshop.timezone);
 const attention:{label:string;count:number;href:string}[]=[];
 if(canAccess(role,permissions,'orders')){
  const checks=await Promise.all([
   supabase.from('orders').select('id',{count:'exact',head:true}).eq('is_test',false).eq('status','requested'),
   supabase.from('orders').select('id',{count:'exact',head:true}).eq('is_test',false).eq('needs_review',true).not('status','in','(cancelled,delivered)'),
   supabase.from('orders').select('id',{count:'exact',head:true}).eq('is_test',false).in('status',['confirmed','in_progress','ready']).lt('ready_date',day),
   supabase.from('orders').select('id',{count:'exact',head:true}).eq('is_test',false).eq('status','confirmed').in('payment_status',['unpaid','partial']),
  ]);
  if(checks.some(r=>r.error))throw Error('Не удалось загрузить задачи по заказам.');
  ['Новые заказы','Требуют проверки','Просрочена готовность','Ожидают оплаты'].forEach((label,i)=>{if(checks[i].count)attention.push({label,count:checks[i].count!,href:'/studio/orders?filter='+['requested','review','overdue','payment'][i]});});
 }
 let calendar:CalendarData|null=null;
 if(canAccess(role,permissions,'calendar')){
  const people=await calendarPeople();const maker=people.find(p=>p.id===user.id)??people[0];
  if(maker){const r=await supabase.rpc('roomlet_calendar',{p_from:day,p_to:day,p_maker:maker.id});if(r.error)throw Error('Не удалось загрузить план дня.');calendar=r.data;}
 }
 return {day,timezone:workshop.timezone,attention,calendar};
}
