'use server';
import {readWorkshop} from '@/features/studio/workshop';
import {todayInStudio} from '@/features/booking/calendar';
import {calendarPeople} from './data';
import {combineCalendars} from './model';
import {editableMinutes} from './editor-model';
import {revalidatePath} from 'next/cache';
import {createRoomletClient} from '@/lib/supabase/server';
import {requirePermission,requireManager,requireStaff} from '@/features/studio/session';
import {calendarError,type CalendarData,type Slot,type BookingConfig} from './model';
function refresh(){revalidatePath('/studio','layout');revalidatePath('/consultation');revalidatePath('/profile');}
export async function calendarRange(from:string,to:string,maker:string){const {supabase}=await requirePermission('calendar');if(maker==='all'){const people=await calendarPeople();const results=await Promise.all(people.map(p=>supabase.rpc('roomlet_calendar',{p_from:from,p_to:to,p_maker:p.id})));if(results.some(r=>r.error))return {error:'Не удалось загрузить календарь мастерской.'};return {data:combineCalendars(results.map(r=>r.data as CalendarData))};}const r=await supabase.rpc('roomlet_calendar',{p_from:from,p_to:to,p_maker:maker});return r.error?{error:calendarError(r.error.message)}:{data:r.data as CalendarData};}
export async function productionProposal(maker:string,start:string,minutes:number,job:string|null){const {supabase}=await requirePermission('calendar');const r=await supabase.rpc('roomlet_production_proposal',{p_maker:maker,p_start:start,p_minutes:minutes,p_job:job});return r.error?{error:calendarError(r.error.message)}:{data:r.data as {day:string;minutes:number}[]};}
export async function saveProduction(item:string,maker:string,minutes:number,allocations:{day:string;minutes:number}[],key:string){const {supabase}=await requirePermission('calendar');const r=await supabase.rpc('roomlet_plan_production',{p_item:item,p_maker:maker,p_minutes:minutes,p_allocations:allocations,p_key:key});if(r.error)return {error:calendarError(r.error.message)};refresh();return {saved:true};}
export async function bookingSlots(day:string,kind:string,order:string|null,appointment:string|null=null){const db=await createRoomletClient();const r=appointment?await db.rpc('roomlet_move_slots',{p_id:appointment,p_day:day}):await db.rpc('roomlet_booking_slots',{p_day:day,p_kind:kind,p_order:order});return r.error?{error:'Не удалось загрузить свободное время.'}:{data:r.data as Slot[]};}
export async function bookAppointment(payload:Record<string,unknown>,key:string){const db=await createRoomletClient();const r=await db.rpc('roomlet_book_appointment',{p_data:payload,p_key:key});if(r.error)return {error:calendarError(r.error.message)};refresh();return {id:r.data as string};}
export async function appointmentAction(id:string,action:string,payload:Record<string,unknown>,key:string){const db=await createRoomletClient();const r=await db.rpc('roomlet_appointment_action',{p_id:id,p_action:action,p_data:payload,p_key:key});if(r.error)return {error:calendarError(r.error.message)};refresh();return {saved:true};}
export async function saveBookingSettings(config:BookingConfig){const {supabase}=await requireManager();const r=await supabase.rpc('roomlet_save_booking_settings',{p_config:config});if(r.error)return {error:calendarError(r.error.message)};refresh();return {saved:true};}
export async function recordProduction(id:string,minutes:number,key:string){const {supabase}=await requirePermission('calendar');const r=await supabase.rpc('roomlet_record_production',{p_allocation:id,p_actual:minutes,p_key:key});if(r.error)return {error:calendarError(r.error.message)};refresh();return {saved:true};}

export async function savePersonalTime(id:string|null,payload:Record<string,unknown>,key:string){const {supabase}=await requirePermission('calendar');const r=await supabase.rpc('roomlet_personal_time',{p_id:id,p_data:payload,p_key:key});if(r.error)return {error:calendarError(r.error.message)};refresh();return {saved:true};}

export async function saveInternalPlan(job:string|null,title:string,maker:string,minutes:number,allocations:{day:string;minutes:number}[],key:string){const {supabase}=await requirePermission('calendar');const r=await supabase.rpc('roomlet_internal_plan',{p_job:job,p_title:title,p_maker:maker,p_minutes:minutes,p_allocations:allocations,p_key:key});if(r.error)return {error:calendarError(r.error.message)};refresh();return {saved:true};}
export async function saveStaffAppointment(id:string|null,payload:Record<string,unknown>,key:string){const {supabase}=await requirePermission('calendar');const r=await supabase.rpc('roomlet_staff_appointment',{p_id:id,p_data:payload,p_key:key});if(r.error)return {error:calendarError(r.error.message)};refresh();return {saved:true};}
export async function calendarOrderChoices(search:string){const {supabase,role,permissions}=await requireStaff();if(role==='maker'&&!permissions.includes('orders'))return {orders:[],items:[]};await requirePermission('calendar');
 const r=await supabase.rpc('roomlet_search_orders',{p_search:search.slice(0,100),p_filter:'',p_page:1});if(r.error)throw Error('Не удалось найти заказы.');
 const orders=(r.data.orders as {id:string;number:number;is_test:boolean;status:string;contact:{name:string}}[]).filter(o=>!o.is_test&&!['delivered','cancelled'].includes(o.status));
 if(!orders.length)return {orders:[],items:[]};const items=await supabase.from('order_items').select('id,order_id,title_snapshot,kind').in('order_id',orders.map(o=>o.id));if(items.error)throw Error('Не удалось загрузить изделия.');return {orders,items:items.data as {id:string;order_id:string;title_snapshot:string;kind:string;planned_minutes?:number}[]};}

export async function planAvailability(from:string,to:string,maker:string,job:string|null){
 const {supabase}=await requirePermission('calendar');
 const calendar=await calendarRange(from,to,maker);
 if(calendar.error||!calendar.data)return {error:calendar.error??'Не удалось проверить свободное время.'};
 const days=calendar.data.days.map(day=>{
  const own=calendar.data!.allocations.filter(a=>a.job_id===job&&a.work_date===day.day&&a.maker_id===maker);
  return {day:day.day,minutes:editableMinutes(day,own)};
 });
 if(!job)return {days,rows:[]};
 const today=todayInStudio(new Date(),(await readWorkshop()).timezone);
 const current=await supabase.from('production_allocations').select('work_date,minutes,actual_minutes,state,expires_at').eq('job_id',job).gte('work_date',today).in('state',['held','confirmed']);
 if(current.error)return {error:'Не удалось прочитать сохранённый план.'};
 return {days,rows:current.data.filter(a=>a.state==='confirmed'||Date.parse(a.expires_at)>Date.now()).map(a=>({day:a.work_date as string,minutes:Math.max(0,a.minutes-a.actual_minutes)})).filter(a=>a.minutes>0)};
}
