'use server';
import {revalidatePath} from 'next/cache';
import {requireStaff} from './session';
import {validateSection} from './settings-model';
import {validDate} from '@/features/booking/calendar';
import {checkoutSettings} from '@/features/orders/data';
export type SettingsResult={error?:string;version?:string;value?:Record<string,unknown>;saved?:boolean};
export async function saveSection(_state:SettingsResult,form:FormData):Promise<SettingsResult>{
  const {supabase,role}=await requireStaff();
  if(role==='maker')return {error:'Настройки изменяет владелец или администратор.'};
  try{
    const section=String(form.get('section'));
    const raw=String(form.get('payload')??'');if(raw.length>20000)throw Error('Слишком много данных.');
    const value=validateSection(section,JSON.parse(raw),(await checkoutSettings()).released);
    const {data,error}=await supabase.rpc('save_workshop_section',{p_section:section,p_value:value,p_version:String(form.get('version'))});
    if(error)return {error:error.code==='40001'?'Настройки уже изменены в другом окне. Обновите страницу перед сохранением.':error.code==='23514'?'Есть запланированное производство. Сначала согласуйте изменение его расписания.':'Не удалось сохранить. Проверьте значения и попробуйте снова.'};
    revalidatePath('/studio','layout');revalidatePath('/profile');
    return {saved:true,version:String(data),value};
  }catch(error){return {error:error instanceof Error&&!error.message.includes('JSON')?error.message:'Проверьте введённые значения.'};}
}
export async function changeBlock(_state:SettingsResult,form:FormData):Promise<SettingsResult>{
  const {supabase,role}=await requireStaff();
  if(role==='maker')return {error:'Блокировки изменяет владелец или администратор.'};
  if(form.get('operation')==='remove'){
    const id=String(form.get('id'));if(!/^[a-f\d-]{36}$/i.test(id))return {error:'Обновите список периодов.'};
    const {error}=await supabase.rpc('roomlet_personal_time',{p_id:id,p_data:{cancel:true},p_key:crypto.randomUUID()});
    if(error)return {error:'Не удалось снять блокировку. Обновите страницу.'};
  }else{
    const start_date=String(form.get('start')),end_date=String(form.get('end')),reason=String(form.get('reason')??'').trim();
    if(!validDate(start_date)||!validDate(end_date)||end_date<start_date||reason.length>200)return {error:'Выберите корректный период и причину до 200 символов.'};
    const {error}=await supabase.from('blocked_periods').insert({start_date,end_date,reason});
    if(error)return {error:error.code==='23P01'?'В этом диапазоне уже есть блокировка. Обновите список периодов.':error.code==='23514'?'На этот период запланированы задания. Сначала согласуйте их перенос.':'Не удалось закрыть период. Попробуйте снова.'};
  }
  revalidatePath('/studio','layout');return {saved:true};
}
