'use client';
import Link from 'next/link';
import {ConnectionForm} from '@/features/messages/ConnectionForm';
import {PersonalTimeForm} from '@/features/production/PersonalTimeForm';
import {ScheduleFields} from './ScheduleFields';
import {useActionState,useEffect,useRef,useState,type ReactNode} from 'react';
import {ArrowLeft,ArrowRight,Store,Clock3,CalendarDays,ClipboardList,CreditCard,Truck,MessagesSquare,Bell,Plus,Check} from 'lucide-react';
import {Button,ContextNote,Dialog,Input,Select,Textarea,PageHeading} from '@/components/ui';
import {fullDay,todayInStudio} from '@/features/booking/calendar';
import type {SettingsData} from './settings-data';
import {validateSection,type Schedule,type Section} from './settings-model';
import {saveSection} from './settings-actions';
const sections=[
  {id:'schedule',name:'Рабочее время',description:'Дни и часы для изготовления заказов',icon:Clock3},
  {id:'calendar',name:'Личное время',description:'Выходные, отпуск и свои дела',icon:CalendarDays},
  {id:'orders',name:'Заказы и оплата',description:'Что принимаете и когда оплачивают изделия',icon:ClipboardList},
  {id:'delivery',name:'Получение заказов',description:'Курьер и самовывоз',icon:Truck},
  {id:'communications',name:'Общение',description:'Как покупатели могут связаться с вами',icon:MessagesSquare},
  {id:'notifications',name:'Уведомления',description:'Сообщения о событиях мастерской',icon:Bell},
  {id:'workshop',name:'О мастерской',description:'Название, описание и территория работы',icon:Store},
] as const;
const paymentSection={id:'payment',name:'Оплата',description:'Когда покупатели оплачивают ваши изделия',icon:CreditCard} as const;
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
function BusinessForm({section,data}:{section:Exclude<Section,'calendar'>;data:SettingsData}){
  const initial=section==='schedule'?data.schedule:data.business?.[section]??{};
  const [value,setValue]=useState<Record<string,unknown>>(initial);
  const [result,action,pending]=useActionState(saveSection,{});
  const baseline=result.value??initial;
  const dirty=JSON.stringify(value)!==JSON.stringify(baseline);
  const owner=data.workshop.role!=='maker';
  let valid=true,validationMessage="";try{validateSection(section,value,data.commerceReleased);}catch(error){valid=false;validationMessage=error instanceof Error?error.message:"Проверьте значения.";}
  const set=(key:string,v:unknown)=>setValue(s=>({...s,[key]:v}));
  const text=(key:string,label:string,max=300,extra:Partial<React.ComponentProps<typeof Input>>={})=><Input key={key} label={label} value={String(value[key]??'')} maxLength={max} onChange={e=>set(key,e.target.value)} {...extra}/>;
  const area=(key:string,label:string,max=2000)=><Textarea key={key} label={label} rows={3} value={String(value[key]??'')} maxLength={max} onChange={e=>set(key,e.target.value)}/>;
  const toggle=(key:string,label:string,hint?:string,disabled=false)=><Toggle key={key} label={label} hint={hint} checked={value[key]===true} onChange={v=>set(key,v)} disabled={disabled}/>;
  const optionalNumber=(key:string,label:string,max:number,hint?:string)=><Input key={key} label={label} hint={hint} type="number" min={1} max={max} value={value[key]===null?'':String(value[key]??'')} placeholder="Не согласовано" onChange={e=>set(key,e.target.value===''?null:Number(e.target.value))}/>;
  let fields:ReactNode;
  switch(section){
    case 'schedule':fields=<><ScheduleFields value={value as unknown as Schedule} onChange={v=>setValue({...v})}/>{data.jobs.length>0&&<p role="status" className="ws-warning">Есть запланированные задания. Изменение графика требует согласования расписания.</p>}</>;break;
    case 'workshop':fields=<>{text('name','Название',100,{required:true})}{area('description','Описание')}{text('territory','Территория работы',300,{required:true})}<Select label="Предпочтительная валюта" value={String(value.currency)} onChange={e=>set('currency',e.target.value)}>{Intl.supportedValuesOf('currency').map(c=><option key={c}>{c}</option>)}</Select><p className="ws-note">Валюта для новых изделий. Цены существующих изделий не меняются.</p></>;break;
    case 'orders':fields=<>{!data.commerceReleased&&<p className="ws-notice">Реальные продажи пока выключены. Здесь можно заранее подготовить условия заказов.</p>}{toggle('enabled','Приём заказов','Доступен после открытия продаж.',!data.commerceReleased)}{toggle('ready','Готовые изделия')}{toggle('made','Изготовление под заказ')}{toggle('custom','Индивидуальные проекты')}<Link href="/studio/settings?section=payment" className="ws-setting-row"><span><strong>Условия оплаты</strong><small>Предоплата и расчёт перед получением</small></span><ArrowRight size={18}/></Link><details className="ws-disclosure"><summary>Дополнительные условия</summary><div className="ws-form-fields">{optionalNumber('reserve_hours','Резерв готового экземпляра, часов',720,'По умолчанию 24 часа после подтверждения мастером.')}{optionalNumber('payment_hours','Ожидание оплаты, часов',720,'По умолчанию 24 часа. Оплаченные заказы автоматически не отменяются.')}{toggle('sketch','Согласование эскиза','Необходимость эскиза также задаётся в карточке изделия.')}</div></details></>;break;
    case 'payment':fields=<><div className="ws-setting-row"><span><strong>Готовые изделия</strong><small>Полная оплата перед получением</small></span><strong>100%</strong></div><div className="ws-setting-row"><span><strong>Изготовление под заказ</strong><small>Предоплата перед началом работы</small></span><strong>50%</strong></div><p className="ws-note">Остаток оплачивается до передачи изделия. Это отправная точка. Для изготовления и индивидуального проекта мастер может предложить другую предоплату в конкретном заказе.</p><div className="ws-notice"><strong>Онлайн-оплата не подключена</strong><p>Реальные платежи выключены. После открытия продаж ручной перевод подтверждает владелец или администратор.</p></div><details className="ws-disclosure"><summary>Индивидуальные условия и ручной перевод</summary><div className="ws-form-fields">{optionalNumber('custom_percent','Индивидуальный проект, % предоплаты',100,'Настройка для будущих проектов. Условия согласовываются отдельно.')}{area('instructions','Инструкции для ручного перевода')}<p className="ws-note">Не сохраняйте номера карт, пароли и коды.</p></div></details></>;break;
    case 'delivery':fields=<>{toggle('courier','Яндекс Курьер',String(value.zone))}{!!value.courier&&<><div className="ws-notice"><strong>Как работает доставка</strong><p>Когда изделие будет готово, согласуйте стоимость с покупателем и самостоятельно вызовите курьера. Доставку оплачивает покупатель.</p></div><details className="ws-disclosure"><summary>Изменить зону доставки</summary>{text('zone','Зона доставки',300,{required:true})}</details></>}{toggle('pickup','Самовывоз','По предварительной договорённости')}{!!value.pickup&&<>{area('address','Адрес самовывоза',1000)}<p className="ws-note">Адрес сохраняется только в настройках. Передайте его покупателю после подтверждения заказа.</p><details className="ws-disclosure"><summary>Город и инструкции</summary><div className="ws-form-fields">{text('city','Город самовывоза',100)}{area('instructions','Как добраться')}</div></details></>}{!value.courier&&!value.pickup&&<p role="status" className="ws-warning">Способы получения выключены. Перед открытием продаж выберите хотя бы один.</p>}</>;break;
    case 'communications':fields=<details className="ws-disclosure"><summary data-guide="integration-contacts">Дополнительные контакты</summary><div className="ws-form-fields">{text('telegram','Telegram-аккаунт поддержки',32,{placeholder:'username',autoCapitalize:'none',onChange:e=>set('telegram',e.target.value.replace(/^@/,''))})}{typeof value.telegram==='string'&&/^[A-Za-z][A-Za-z0-9_]{4,31}$/.test(value.telegram)&&<a className="ws-text-action" target="_blank" rel="noopener noreferrer" href={'https://t.me/'+value.telegram}>Проверить t.me/{value.telegram} ↗</a>}{text('email','Email поддержки',254,{type:'email',placeholder:'mail@example.ru'})}{area('response_hours','Часы работы и срок ответа',500)}<p className="ws-note">Telegram используется в магазине и /support сразу после сохранения. Пустое поле отключает контакт. Почта поддержки не меняет отправителя системных писем.</p></div></details>;break;
    case 'notifications':fields=<><p className="ws-notice">{data.chat?.enabled?'Новые заказы, заявки, согласования и изменения оплаты приходят в тему «Уведомления» группы мастерской. Переписка остаётся в теме своего заказа.':'Подключите группу Telegram, чтобы получать важные события заказов и проектов в отдельной теме «Уведомления».'}</p><Link className="ws-text-action" href="/studio/settings?section=communications">{data.chat?.enabled?'Настройки Telegram':'Подключить Telegram'}</Link><p className="ws-note">Письма и напоминания о сроках пока не отправляются.</p></>;break;
  }
  if(!owner&&section!=='schedule')return <p className="ws-note">Этот раздел доступен владельцу и администратору.</p>;
  return <form action={action} onReset={event=>event.preventDefault()} className="ws-form" aria-busy={pending}><input type="hidden" name="section" value={section}/><input type="hidden" name="payload" value={JSON.stringify(value)}/><input type="hidden" name="version" value={result.version??data.version}/>
    <fieldset disabled={!owner||pending} className="ws-form-fields">{fields}</fieldset>
    {!owner&&<p className="ws-note">График изменяет владелец или администратор.</p>}
    {dirty&&!valid&&<p role="alert" className="ws-error">{validationMessage}</p>}{result.error&&<p role="alert" className="ws-error">{result.error}</p>}{result.saved&&!dirty&&<p role="status" className="ws-success"><Check size={18}/>Изменения сохранены</p>}
    {owner&&section!=='notifications'&&<div className="ws-save"><Button type="submit" disabled={!dirty||!valid||pending}>{pending?'Сохраняем…':'Сохранить изменения'}<ArrowRight size={17}/></Button>{dirty&&<small>Есть несохранённые изменения</small>}</div>}
    <Unsaved dirty={dirty&&!pending}/>
  </form>;
}
function CalendarSettings({data,initialDay}:{data:SettingsData;initialDay?:string}){
 const today=todayInStudio(new Date(),data.workshop.timezone);const [open,setOpen]=useState(!!initialDay),[edit,setEdit]=useState<import('./workshop').Block|undefined>();const [revision,setRevision]=useState(0);
 const upcoming=data.workshop.blocks.filter(b=>b.end_date>=today);return <div className="ws-form"><p className="ws-note">Личное время уменьшает доступность, сохраняя обычный график. Названия приватны.</p>
 {upcoming.length?upcoming.map(b=><button type="button" className="ws-block" key={b.id} onClick={()=>{setEdit(b);setOpen(true);}}><strong>{b.reason||'Личное время'}</strong><small>{fullDay(b.start_date)}{b.end_date!==b.start_date?' — '+fullDay(b.end_date):''}{b.starts_at?' · Часть дня':' · Весь день'}</small></button>):<p className="ws-notice">Личное время пока не добавлено.</p>}
 <Button onClick={()=>{setEdit(undefined);setOpen(true);}}><Plus size={18}/>Личное время</Button>
 <Dialog open={open} onClose={()=>setOpen(false)} title={edit?'Изменить личное время':'Личное время'}><PersonalTimeForm key={(edit?.id??'new')+revision} day={initialDay??today} today={today} timezone={data.workshop.timezone} maker={data.calendarPeople[0]?.id??''} people={data.calendarPeople} initial={edit} onSaved={()=>{setOpen(false);setRevision(x=>x+1);}}/></Dialog>
 </div>;
}
export function SettingsWorkspace({data,section,initialDay,sandboxConfigured}:{data:SettingsData;section?:string;initialDay?:string;sandboxConfigured?:boolean}){
  const items=data.workshop.role!=='maker'?sections:sections.filter(s=>s.id==='schedule'||s.id==='calendar');
  const active=section==='payment'&&data.workshop.role!=='maker'?paymentSection:items.find(s=>s.id===(section??(initialDay?'calendar':undefined)));
  return <div className="ws-workspace">{active?<section className="ws-panel"><Link href={active.id==='payment'?'/studio/settings?section=orders':'/studio/settings'} className="ws-back"><ArrowLeft size={18}/>{active.id==='payment'?'Заказы и оплата':'Настройки'}</Link><PageHeading title={active.name} description={active.description}/>{active.id==='calendar'?<CalendarSettings key={section} data={data} initialDay={initialDay}/>:<>{active.id==='communications'&&data.chat&&<ConnectionForm connection={data.chat}/>}<BusinessForm key={active.id} section={active.id} data={data}/>{active.id==='payment'&&data.workshop.role==='owner'&&<Link className="ws-setting-row" href="/studio/payments/test"><span><strong>Проверка тестовой оплаты</strong><small>Без списания денег. Доступно только владельцу.</small></span><ArrowRight size={17}/></Link>}{sandboxConfigured&&active.id==='communications'&&<div data-guide="integration-payment"><ContextNote title="Тестовая оплата ЮKassa" description="Закрытая проверка владельцем. Реальные платежи выключены." action={<Link className="ui-text-link" href="/studio/payments/test">Открыть проверку</Link>}/></div>}</>}</section>:<><PageHeading title="Настройки" description="Настройте мастерскую под свой ритм работы."/><nav className="ws-menu" aria-label="Разделы настроек">{items.map(({id,name,description,icon:Icon})=><Link key={id} href={'/studio/settings?section='+id}><Icon size={21} strokeWidth={1.6}/><span><strong>{name}</strong><small>{description}</small></span><ArrowRight className="ws-menu-arrow" size={17}/></Link>)}</nav></>}</div>;
}
