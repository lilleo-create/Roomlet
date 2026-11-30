'use client';
import Link from 'next/link';
import {BookingSettings} from '@/features/production/BookingSettings';
import {useActionState,useEffect,useRef,useState,type ReactNode} from 'react';
import {ArrowLeft,ArrowRight,Store,Clock3,CalendarDays,ClipboardList,CreditCard,Truck,MessagesSquare,Bell,Plus,Check} from 'lucide-react';
import {Button,Dialog,Input,Select,Textarea} from '@/components/ui';
import {DateRangePicker} from '@/features/booking/DateRangePicker';
import {fullDay,todayInStudio,validDate,weekdays} from '@/features/booking/calendar';
import type {DateRange} from '@/features/booking/selection';
import type {SettingsData} from './settings-data';
import {capacity,validateSection,type Schedule,type Section} from './settings-model';
import {saveSection,changeBlock} from './settings-actions';
const sections=[
  {id:'workshop',name:'Мастерская',description:'Название, описание и территория',icon:Store},
  {id:'schedule',name:'Рабочий график',description:'Рабочие дни, часы и резерв',icon:Clock3},
  {id:'calendar',name:'Календарь',description:'Выходные и закрытые периоды',icon:CalendarDays},
  {id:'orders',name:'Заказы',description:'Приём и согласование заказов',icon:ClipboardList},
  {id:'payment',name:'Оплата',description:'Предоплата и ручные переводы',icon:CreditCard},
  {id:'delivery',name:'Доставка',description:'Курьер и самовывоз',icon:Truck},
  {id:'communications',name:'Коммуникации',description:'Контакты и время ответа',icon:MessagesSquare},
  {id:'notifications',name:'Уведомления',description:'События и каналы связи',icon:Bell},
] as const;
function Unsaved({dirty}:{dirty:boolean}){
  const [destination,setDestination]=useState<string|null>(null);
  const leaving=useRef(false);
  useEffect(()=>{
    if(!dirty)return;
    const unload=(e:BeforeUnloadEvent)=>{if(leaving.current)return;e.preventDefault();e.returnValue='';};
    const click=(e:MouseEvent)=>{const a=(e.target as Element).closest('a[href]') as HTMLAnchorElement|null;if(!a||a.target==='_blank'||e.ctrlKey||e.metaKey||e.button!==0||a.href===location.href)return;e.preventDefault();e.stopPropagation();setDestination(a.href);};
    const navigation=(window as unknown as {navigation?:EventTarget}).navigation;
    const navigate=(event:Event)=>{const e=event as Event&{navigationType:string;destination:{url:string}};if(e.navigationType==='traverse'&&e.cancelable&&!leaving.current){e.preventDefault();setDestination(e.destination.url);}};
    navigation?.addEventListener('navigate',navigate);
    window.addEventListener('beforeunload',unload);document.addEventListener('click',click,true);
    return()=>{navigation?.removeEventListener('navigate',navigate);window.removeEventListener('beforeunload',unload);document.removeEventListener('click',click,true);};
  },[dirty]);
  return <Dialog open={!!destination} onClose={()=>setDestination(null)} title="Сохранить изменения?"><p>Есть несохранённые изменения. Вернитесь к форме, чтобы сохранить их, или уйдите без сохранения.</p><div className="ws-dialog-actions"><Button onClick={()=>setDestination(null)}>Остаться</Button><Button variant="secondary" onClick={()=>{if(destination){leaving.current=true;window.location.assign(destination);}}}>Уйти</Button></div></Dialog>;
}
function Toggle({label,hint,checked,onChange,disabled=false}:{label:string;hint?:string;checked:boolean;onChange:(value:boolean)=>void;disabled?:boolean}){
  return <label className="ws-toggle"><span><strong>{label}</strong>{hint&&<small>{hint}</small>}</span><input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={e=>onChange(e.target.checked)}/><span aria-hidden className="ws-switch"/></label>;
}
const hoursText=(minutes:number)=>new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2}).format(minutes/60)+' ч';
function HoursInput({minutes,disabled,label,onChange,onValidity}:{minutes:number;disabled:boolean;label:string;onChange:(minutes:number)=>void;onValidity:(valid:boolean)=>void}){
  const [draft,setDraft]=useState<string|null>(null);
  return <input aria-label={label} type="number" min="0.25" max="24" step="0.25" required disabled={disabled} value={draft??minutes/60}
    onChange={e=>{const raw=e.target.value,n=Number(raw);setDraft(raw);const valid=raw!==''&&n>=.25&&n<=24&&Number.isInteger(n*4);onValidity(valid);if(valid)onChange(Math.round(n*60));}}
    onBlur={()=>{setDraft(null);onValidity(true);}}/>;
}
function ScheduleFields({value,onChange,onValidity}:{value:Schedule;onChange:(value:Schedule)=>void;onValidity:(valid:boolean)=>void}){
  const summary=capacity(value.days.map(d=>d.minutes),value.buffer);
  const [preset,setPreset]=useState(String((value.days.find(d=>d.minutes>0)?.minutes??360)/60));
  const zones=Array.from(new Set([value.timezone,'Europe/Moscow','UTC',...Intl.supportedValuesOf('timeZone')]));
  function allHours(hours:string){setPreset(hours);if(hours!==''&&Number(hours)>0&&Number(hours)<=24)onChange({...value,days:value.days.map(d=>d.minutes?{...d,minutes:Math.round(Number(hours)*60),preferred_minutes:Math.round(Number(hours)*60)}:d)});}
  return <>
    <fieldset className="ws-fieldset"><legend>Рабочие дни</legend><div className="ws-days">{value.days.map((d,i)=><button key={d.weekday} type="button" aria-pressed={d.minutes>0} onClick={()=>onChange({...value,days:value.days.map(x=>x.weekday===d.weekday?{...x,minutes:x.minutes?0:x.preferred_minutes}:x)})}>{weekdays[i]}</button>)}</div></fieldset>
    <fieldset className="ws-fieldset"><legend>Часы для всех рабочих дней</legend><div className="ws-pills">{[2,4,6,8].map(h=><button key={h} type="button" aria-pressed={value.days.some(d=>d.minutes>0)&&value.days.every(d=>!d.minutes||d.minutes===h*60)} onClick={()=>allHours(String(h))}>{h} ч</button>)}<label className="ws-other">Другое<input aria-label="Часы для всех рабочих дней" type="number" min="0.25" max="24" step="0.25" value={preset} onChange={e=>allHours(e.target.value)}/></label></div></fieldset>
    <fieldset className="ws-fieldset"><legend>Индивидуальный график</legend><div className="ws-individual">{value.days.map((d,i)=><label key={d.weekday}><span>{weekdays[i]}</span><HoursInput label={'Часов в '+weekdays[i]} disabled={!d.minutes} minutes={d.minutes||d.preferred_minutes} onValidity={onValidity} onChange={minutes=>onChange({...value,days:value.days.map(x=>x.weekday===d.weekday?{...x,minutes,preferred_minutes:minutes}:x)})}/><small>{d.minutes?'часов':'выходной'}</small></label>)}</div></fieldset>
    <fieldset className="ws-fieldset"><legend>Ежедневный резерв</legend><p className="ws-note">Время на общение, упаковку и непредвиденные дела.</p><div className="ws-pills">{[0,30,60,90,120].map(m=><button key={m} type="button" aria-pressed={value.buffer===m} onClick={()=>onChange({...value,buffer:m})}>{m} мин</button>)}</div><Input label="Свой резерв, минут" type="number" min={0} max={1440} value={value.buffer} onChange={e=>onChange({...value,buffer:Number(e.target.value)})}/></fieldset>
    <Select label="Часовой пояс мастерской" value={value.timezone} onChange={e=>onChange({...value,timezone:e.target.value})}>{zones.map(zone=><option key={zone}>{zone}</option>)}</Select>
    {value.timezone!=='Europe/Moscow'&&<p className="ws-note">Для Москвы и области: <button type="button" className="ws-text-action" onClick={()=>onChange({...value,timezone:'Europe/Moscow'})}>выбрать Europe/Moscow</button>. Текущий пояс сохранён.</p>}
    <div className="ws-capacity"><div><span>Рабочее время</span><strong>{hoursText(summary.work)}</strong><small>за неделю</small></div><div><span>Базовая мощность</span><strong>{hoursText(summary.capacity)}</strong><small>резерв {hoursText(summary.reserve)}</small></div></div>
    <p className="ws-note">Мощность по графику, без учёта заказов и блокировок. Это не обещание срока покупателю.</p>
  </>;
}
function BusinessForm({section,data}:{section:Exclude<Section,'calendar'>;data:SettingsData}){
  const initial=section==='schedule'?data.schedule:data.business?.[section]??{};
  const [value,setValue]=useState<Record<string,unknown>>(initial);
  const [fieldsValid,setFieldsValid]=useState(true);
  const [result,action,pending]=useActionState(saveSection,{});
  const baseline=result.value??initial;
  const dirty=JSON.stringify(value)!==JSON.stringify(baseline);
  const owner=data.workshop.role!=='maker';
  let valid=true;try{validateSection(section,value,data.commerceReleased);}catch{valid=false;}
  const set=(key:string,v:unknown)=>setValue(s=>({...s,[key]:v}));
  const text=(key:string,label:string,max=300,extra:Partial<React.ComponentProps<typeof Input>>={})=><Input key={key} label={label} value={String(value[key]??'')} maxLength={max} onChange={e=>set(key,e.target.value)} {...extra}/>;
  const area=(key:string,label:string,max=2000)=><Textarea key={key} label={label} rows={3} value={String(value[key]??'')} maxLength={max} onChange={e=>set(key,e.target.value)}/>;
  const toggle=(key:string,label:string,hint?:string,disabled=false)=><Toggle key={key} label={label} hint={hint} checked={value[key]===true} onChange={v=>set(key,v)} disabled={disabled}/>;
  const optionalNumber=(key:string,label:string,max:number,hint?:string)=><Input key={key} label={label} hint={hint} type="number" min={1} max={max} value={value[key]===null?'':String(value[key]??'')} placeholder="Не согласовано" onChange={e=>set(key,e.target.value===''?null:Number(e.target.value))}/>;
  let fields:ReactNode;
  switch(section){
    case 'schedule':fields=<><ScheduleFields onValidity={setFieldsValid} value={value as unknown as Schedule} onChange={v=>setValue({...v})}/>{data.jobs.length>0&&<p role="status" className="ws-warning">Есть запланированные задания. Изменение графика требует согласования расписания.</p>}</>;break;
    case 'workshop':fields=<>{text('name','Название',100,{required:true})}{area('description','Описание')}{text('territory','Территория работы',300,{required:true})}<Select label="Предпочтительная валюта" value={String(value.currency)} onChange={e=>set('currency',e.target.value)}>{Intl.supportedValuesOf('currency').map(c=><option key={c}>{c}</option>)}</Select><p className="ws-note">Валюта для новых изделий. Цены существующих изделий не меняются.</p></>;break;
    case 'orders':fields=<>{!data.commerceReleased&&<p className="ws-notice">Приём реальных заказов выключен до готовности магазина и вашего подтверждения.</p>}{toggle('enabled','Приём заказов','Изменение действует для новых заказов.',!data.commerceReleased)}{toggle('ready','Готовые изделия')}{toggle('made','Изготовление под заказ')}{toggle('custom','Индивидуальные проекты')}<p className="ws-note">Каждый заказ и срок подтверждает мастер.</p>{optionalNumber('reserve_hours','Резерв готового экземпляра, часов',720,'По умолчанию 24 часа после подтверждения мастером.')}{optionalNumber('payment_hours','Ожидание оплаты, часов',720,'По умолчанию 24 часа. Оплаченные заказы автоматически не отменяются.')}{toggle('sketch','Согласование эскиза','Необходимость эскиза также задаётся в карточке изделия.')}</>;break;
    case 'payment':fields=<><p className="ws-notice">Ручной перевод с проверкой владельцем или администратором. Онлайн-оплата не подключена.</p><Input label="Готовое изделие, % до передачи" value="100" readOnly/><Input label="Изготовление, % предоплаты" value="50" readOnly/>{optionalNumber('custom_percent','Индивидуальный проект, % предоплаты',100,'Рекомендация: 50%. Пока не согласовано и не действует.')}{area('instructions','Инструкции для ручного перевода')}<p className="ws-note">Только для владельца и администратора. Не сохраняйте номера карт, пароли и коды. Остаток оплачивается до передачи изделия.</p></>;break;
    case 'delivery':fields=<>{toggle('courier','Яндекс Курьер','Мастер заказывает курьера вручную.')}{text('zone','Зона доставки',300,{required:true})}<p className="ws-notice">Стоимость уточнит мастер. Покупатель оплачивает доставку отдельно.</p>{toggle('pickup','Самовывоз','Время согласовывается с покупателем.')}{text('city','Город самовывоза',100)}{area('address','Точный адрес самовывоза',1000)}{area('instructions','Инструкции для самовывоза')}<p className="ws-note">Адрес закрыт от посетителей и мастеров. В будущем его получит только покупатель подтверждённого заказа.</p>{!value.courier&&!value.pickup&&<p role="status" className="ws-warning">Оба способа получения выключены. Для будущего оформления потребуется включить хотя бы один.</p>}</>;break;
    case 'communications':fields=<>{text('telegram','Telegram-аккаунт поддержки',32,{placeholder:'username',autoCapitalize:'none',onChange:e=>set('telegram',e.target.value.replace(/^@/,''))})}{typeof value.telegram==='string'&&/^[A-Za-z][A-Za-z0-9_]{4,31}$/.test(value.telegram)&&<a className="ws-text-action" target="_blank" rel="noopener noreferrer" href={'https://t.me/'+value.telegram}>Проверить t.me/{value.telegram} ↗</a>}{text('email','Email поддержки',254,{type:'email',placeholder:'mail@example.ru'})}{area('response_hours','Часы работы и срок ответа',500)}<p className="ws-note">Telegram используется в магазине и /support сразу после сохранения. Пустое поле отключает контакт. Почта поддержки не меняет отправителя системных писем.</p></>;break;
    case 'notifications':fields=<><p className="ws-notice">Предпочтения для будущих уведомлений. Отправка событий заказа, оплаты и сроков ещё не подключена.</p>{toggle('telegram','Telegram')}{toggle('email','Электронная почта')}{toggle('orders','События заказов')}{toggle('payments','События оплаты')}{toggle('deadlines','Сроки и напоминания')}<p className="ws-note">Транзакционные события. Маркетинговая подписка не включается.</p></>;break;
  }
  if(!owner&&section!=='schedule')return <p className="ws-note">Этот раздел доступен владельцу и администратору.</p>;
  return <form action={action} className="ws-form" aria-busy={pending}><input type="hidden" name="section" value={section}/><input type="hidden" name="payload" value={JSON.stringify(value)}/><input type="hidden" name="version" value={result.version??data.version}/>
    <fieldset disabled={!owner||pending} className="ws-form-fields">{fields}</fieldset>
    {!owner&&<p className="ws-note">График изменяет владелец или администратор.</p>}
    {result.error&&<p role="alert" className="ws-error">{result.error}</p>}{result.saved&&!dirty&&<p role="status" className="ws-success"><Check size={18}/>Изменения сохранены</p>}
    {owner&&<div className="ws-save"><Button type="submit" disabled={!dirty||!valid||!fieldsValid||pending}>{pending?'Сохраняем…':'Сохранить изменения'}<ArrowRight size={17}/></Button>{dirty&&<small>Есть несохранённые изменения</small>}</div>}
    <Unsaved dirty={dirty&&!pending}/>
  </form>;
}
function RemoveBlock({id}:{id:string}){const [state,action,pending]=useActionState(changeBlock,{});return <form action={action}><input type="hidden" name="operation" value="remove"/><input type="hidden" name="id" value={id}/><Button variant="quiet" type="submit" disabled={pending}>{pending?'Снимаем…':'Снять блокировку'}</Button>{state.error&&<p role="alert">{state.error}</p>}</form>;}
function AddBlock({data,initialDay,onClose}:{data:SettingsData;initialDay?:string;onClose:()=>void}){
  const today=todayInStudio(new Date(),data.workshop.timezone);
  const day=initialDay&&validDate(initialDay)&&!data.workshop.blocks.some(b=>b.start_date<=initialDay&&b.end_date>=initialDay)?initialDay:null;
  const [range,setRange]=useState<DateRange>({start:day,end:day});
  const [reason,setReason]=useState(''),[state,action,pending]=useActionState(changeBlock,{});
  const [confirmClose,setConfirmClose]=useState(false);
  const dirty=!state.saved&&(!!range.start||!!reason);
  const conflict=range.start&&range.end&&data.jobs.some(j=>j.starts_at&&j.ends_at&&todayInStudio(new Date(j.starts_at),data.workshop.timezone)<=range.end!&&todayInStudio(new Date(new Date(j.ends_at).getTime()-1),data.workshop.timezone)>=range.start!);
  return <form action={action} className="ws-form"><fieldset disabled={pending||state.saved} className="ws-form-fields"><DateRangePicker today={today} value={range} onChange={setRange} blocked={data.workshop.blocks} startName="start" endName="end"/><Input label="Причина для мастерской" name="reason" maxLength={200} value={reason} onChange={e=>setReason(e.target.value)}/></fieldset>{conflict&&<p className="ws-warning">В периоде есть производственные задания. Сначала согласуйте перенос.</p>}{state.error&&<p role="alert" className="ws-error">{state.error}</p>}{state.saved&&<p role="status" className="ws-success">Период закрыт</p>}<div className="ws-dialog-actions"><Button type="submit" disabled={!range.start||!range.end||pending||!!conflict||!!state.saved}>{pending?'Сохраняем…':'Закрыть период'}</Button><Button variant="secondary" disabled={pending} onClick={()=>dirty?setConfirmClose(true):onClose()}>{state.saved?'Готово':'Отмена'}</Button></div><Unsaved dirty={dirty&&!pending}/><Dialog open={confirmClose} onClose={()=>setConfirmClose(false)} title="Отменить выбор периода?"><p>Несохранённые даты и причина будут сброшены.</p><div className="ws-dialog-actions"><Button onClick={()=>setConfirmClose(false)}>Продолжить</Button><Button variant="secondary" onClick={onClose}>Отменить</Button></div></Dialog></form>;
}
function CalendarSettings({data,initialDay}:{data:SettingsData;initialDay?:string}){
  const today=todayInStudio(new Date(),data.workshop.timezone),owner=data.workshop.role!=='maker';
  const [open,setOpen]=useState(!!initialDay);
  const upcoming=data.workshop.blocks.filter(b=>b.end_date>=today);
  return <div className="ws-form"><p className="ws-note">Закрытые дни недоступны для изготовления. Причины видит только мастерская.</p>
    {upcoming.length?upcoming.map(b=><article className="ws-block" key={b.id}><strong>{fullDay(b.start_date)} — {fullDay(b.end_date)}</strong><small>Обе даты включены</small>{b.reason&&<p>{b.reason}</p>}{owner&&<RemoveBlock id={b.id}/>}</article>):<p className="ws-notice">Будущих блокировок пока нет.</p>}
    {owner&&!open&&<Button onClick={()=>setOpen(true)}><Plus size={18}/>Закрыть период</Button>}
    {owner&&open&&<AddBlock data={data} initialDay={initialDay} onClose={()=>setOpen(false)}/>} {owner&&<BookingSettings initial={data.booking} people={data.calendarPeople}/>}
  </div>;
}
export function SettingsWorkspace({data,section,initialDay}:{data:SettingsData;section?:string;initialDay?:string}){
  const selected=sections.find(s=>s.id===(section??(initialDay?'calendar':'workshop')))??sections[0];
  const items=data.workshop.role!=='maker'?sections:sections.filter(s=>s.id==='schedule'||s.id==='calendar');
  const active=items.find(s=>s.id===selected.id)??items[0];
  return <div className={'ws-layout'+(section||initialDay?' ws-detail':'')}><nav className="ws-menu" aria-label="Разделы настроек">{items.map(({id,name,description,icon:Icon})=><Link key={id} href={'/studio/settings?section='+id} aria-current={active.id===id?'page':undefined}><Icon size={21} strokeWidth={1.6}/><span><strong>{name}</strong><small>{description}</small></span><ArrowRight className="ws-menu-arrow" size={17}/></Link>)}</nav><section className="ws-panel"><Link href="/studio/settings" className="ws-back"><ArrowLeft size={18}/>Все настройки</Link><div className="ws-heading"><active.icon size={23} strokeWidth={1.6}/><h2>{active.name}</h2></div>{active.id==='calendar'?<CalendarSettings key={section} data={data} initialDay={initialDay}/>:<BusinessForm key={active.id} section={active.id} data={data}/>}</section></div>;
}
