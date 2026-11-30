import 'server-only';
import {createRoomletClient} from '@/lib/supabase/server';
import {requirePermission} from '@/features/studio/session';
import type {Appointment,BookingConfig} from './model';
import {defaultBooking} from './model';
export async function calendarPeople(){const {supabase}=await requirePermission('calendar');const r=await supabase.rpc('roomlet_calendar_people');if(r.error)throw Error('Не удалось загрузить участников календаря.');return r.data as {id:string;name:string}[];}
export async function bookingSettings(){const db=await createRoomletClient();const r=await db.rpc('roomlet_workshop_business');if(r.error)throw Error('Не удалось прочитать настройки записи.');return {...defaultBooking,...r.data?.booking} as BookingConfig;}
export async function customerAppointments(){const db=await createRoomletClient();const {data:{user}}=await db.auth.getUser();if(!user)return {user:null,appointments:[] as Appointment[]};const r=await db.from('workshop_appointments').select('*').eq('customer_id',user.id).order('starts_at',{ascending:false}).limit(50);if(r.error)throw Error('Не удалось загрузить ваши записи.');return {user,appointments:r.data as Appointment[]};}
