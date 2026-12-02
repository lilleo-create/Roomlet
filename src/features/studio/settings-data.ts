import {calendarPeople} from "@/features/production/data";
import {defaultBooking,type BookingConfig} from "@/features/production/model";
import 'server-only';
import {requireStaff,requirePermission} from './session';
import {readWorkshop} from './workshop';
import {defaultBusiness,type Business,type Schedule} from './settings-model';
import {resolveSupportUsername} from '@/lib/telegram/support';
import {checkoutSettings} from '@/features/orders/data';
export async function readSettings(){
  await requirePermission('calendar');
  const workshop=await readWorkshop();const {supabase,role}=await requireStaff();
  const [config,hours,stamp,jobs]=await Promise.all([
    supabase.rpc('roomlet_workshop_business'),supabase.from('working_hours').select('weekday,minutes,preferred_minutes,windows').order('weekday'),
    supabase.from('workshop_settings').select('updated_at').eq('id',1).single(),
    supabase.from('production_jobs').select('id,starts_at,ends_at').in('status',['planned','active']).gt('ends_at',new Date().toISOString()),
  ]);
  if(config.error||hours.error||stamp.error||jobs.error)throw Error('Не удалось загрузить настройки. Попробуйте снова.');
  const business=Object.fromEntries(Object.entries(defaultBusiness).map(([k,v])=>[k,{...v,...config.data?.[k]}])) as Business;
  business.workshop.currency=workshop.currency;
  business.communications.telegram=resolveSupportUsername(workshop.telegramSupport,process.env.TELEGRAM_SUPPORT_USERNAME)??'';
  const chat=role!=='maker'?await supabase.rpc('roomlet_chat_settings'):null;
  if(chat?.error)throw Error('Не удалось проверить подключение Telegram.');
  return {chat:chat?.data as import('@/features/messages/ConnectionForm').ChatConnection|null,booking:{...defaultBooking,...config.data?.booking} as BookingConfig,calendarPeople:await calendarPeople(),workshop,commerceReleased:(await checkoutSettings()).released,business:role!=='maker'?business:null,version:stamp.data.updated_at as string,
    schedule:{timezone:workshop.timezone,buffer:workshop.bufferMinutes,days:hours.data as Schedule['days']},jobs:jobs.data as {id:string;starts_at:string|null;ends_at:string|null}[]};
}
export type SettingsData=Awaited<ReturnType<typeof readSettings>>;
