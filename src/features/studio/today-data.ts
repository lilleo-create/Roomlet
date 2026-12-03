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
  const refreshed=await supabase.rpc('roomlet_refresh_orders');
  if(refreshed.error)throw Error('Не удалось обновить состояние заказов.');
  const workflowFilters=[['payment','Ожидают оплаты']];
  if(canAccess(role,permissions,'calendar'))workflowFilters.push(['planning','Запланировать изготовление']);
  const checks=await Promise.all([
   supabase.from('orders').select('id',{count:'exact',head:true}).eq('is_test',false).eq('status','requested'),
   supabase.from('orders').select('id',{count:'exact',head:true}).eq('is_test',false).eq('needs_review',true).not('status','in','(cancelled,delivered)'),
   supabase.from('orders').select('id',{count:'exact',head:true}).eq('is_test',false).in('status',['confirmed','in_progress','ready']).lt('ready_date',day),
   ...workflowFilters.map(([filter])=>supabase.rpc('roomlet_search_orders',{p_search:'',p_filter:filter,p_page:1})),
  ]);
  if(checks.some(r=>r.error))throw Error('Не удалось загрузить задачи по заказам.');
  ['Новые заказы','Требуют проверки','Просрочена готовность'].forEach((label,i)=>{if(checks[i].count)attention.push({label,count:checks[i].count!,href:'/studio/orders?filter='+['requested','review','overdue'][i]});});
  workflowFilters.forEach(([filter,label],index)=>{
   const count=checks[index+3].data.total;
   if(count)attention.push({label,count,href:'/studio/orders?filter='+filter});
  });
 }
 if(canAccess(role,permissions,'customers')){
  const projects=await supabase.from('custom_requests').select('status').eq('payment_sandbox',false).is('order_id',null).in('status',['new','accepted']);
  if(projects.error)throw Error('Не удалось проверить индивидуальные проекты.');
  for(const [status,label] of [['new','Новые идеи покупателей'],['accepted','Согласованные проекты']]){const count=projects.data.filter(r=>r.status===status).length;if(count)attention.push({label,count,href:'/studio/projects'});}
 }
 let calendar:CalendarData|null=null;let people:{id:string;name:string}[]=[];let makerId="";
 if(canAccess(role,permissions,'calendar')){
  people=await calendarPeople();const maker=people.find(p=>p.id===user.id)??people[0];
  if(maker){makerId=maker.id;const r=await supabase.rpc('roomlet_calendar',{p_from:day,p_to:day,p_maker:maker.id});if(r.error)throw Error('Не удалось загрузить план дня.');calendar=r.data;}
 }
 const setup:{label:string;description:string;href:string;kind:'products'|'schedule'|'booking'}[]=[];
 if(role==='owner'||role==='admin'){
  const [products,schedule]=await Promise.all([
   supabase.from('products').select('id',{count:'exact',head:true}),
   supabase.from('working_hours').select('minutes,windows'),
  ]);
  if(products.error||schedule.error)throw Error('Не удалось проверить подготовку мастерской.');
  if(!products.count)setup.push({kind:'products',label:'Добавить изделия',description:'Наполните магазин своими работами',href:'/studio/products/new'});
  if(!workshop.timezoneConfigured||!schedule.data.some(h=>h.minutes>0))setup.push({kind:'schedule',label:'Настроить рабочее время',description:'Определите удобный график',href:'/studio/settings?section=schedule'});
 }
 return {day,timezone:workshop.timezone,attention,calendar,setup,people,maker:makerId};
}
