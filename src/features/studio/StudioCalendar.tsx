'use client';
import {orderNumber} from '@/lib/public-number';
import {useEffect,useState,useTransition} from 'react';
import Link from 'next/link';
import {ChevronLeft,ChevronRight,SlidersHorizontal,Plus,Package,MessagesSquare,Truck,Clock3} from 'lucide-react';
import {Button,Dialog,Select} from '@/components/ui';
import {AvailabilityCalendar,type Availability} from '@/features/booking/AvailabilityCalendar';
import {addDays,fullDay,monthDates,todayInStudio,weekDates,weekdays,moveMonth,timeInZone} from '@/features/booking/calendar';
import {useClock} from '@/features/booking/useClock';
import {CalendarEventForm} from '@/features/production/CalendarEventForm';
import {PersonalTimeForm} from '@/features/production/PersonalTimeForm';
import type {Block} from './workshop';
import type {Workshop} from './workshop';
import {calendarRange} from '@/features/production/actions';
import {hours,appointmentNames,type CalendarData,type Allocation,type Appointment} from '@/features/production/model';
import {periodLabel,selectedDayLabel,summarizeDays,zoneLabel} from '@/features/production/presentation';
import {AppointmentCard} from '@/features/production/AppointmentCard';
import {RecordWork} from '@/features/production/RecordWork';
import {ProductionPlanner} from '@/features/production/ProductionPlanner';
import '@/styles/production.css';
export function StudioCalendar({today:initialToday,workshop,people,initialMaker}:{today:string;workshop:Workshop;initialMaker:string;people:{id:string;name:string}[]}){
 const clock=useClock(),today=clock?todayInStudio(clock.now,workshop.timezone):initialToday;
 const [selected,setDay]=useState<string|null>(null),[view,setAnchor]=useState<string|null>(null),[mode,setMode]=useState<'week'|'month'>('week'),[maker,setMaker]=useState(people.find(p=>p.id===initialMaker)?.id??people[0]?.id??'');
 const [data,setData]=useState<CalendarData|null>(null),[error,setError]=useState(''),[pending,startTransition]=useTransition(),[revision,setRevision]=useState(0),[editing,setEditing]=useState<Allocation|null>(null),[event,setEvent]=useState<Allocation|Appointment|null>(null),[filters,setFilters]=useState(false),[adding,setAdding]=useState(false),[personal,setPersonal]=useState<Block|'new'|null>(null),[moving,setMoving]=useState<Appointment|null>(null);
 const day=selected??today,anchor=view??day;const effectiveMaker=maker==="all"?(people.find(p=>p.id===initialMaker)?.id??people[0]?.id??""):maker;
 const visible=mode==='month'?monthDates(anchor).filter(d=>d.slice(0,7)===anchor.slice(0,7)):weekDates(anchor),from=visible[0],to=visible[visible.length-1];
 useEffect(()=>{let active=true;startTransition(async()=>{try{const r=await calendarRange(from,to,maker);if(active){setError(r.error??'');setData(r.data??null);}}catch{if(active){setError('Не удалось загрузить календарь. Повторите запрос.');setData(null);}}});return()=>{active=false;};},[from,to,maker,revision]);
 function availability(d:string):Availability{const c=data?.days.find(x=>x.day===d);return !c?{marker:'unavailable',label:'Загрузка'}:c.blocked?{marker:'blocked',label:'Личное время'}:c.free?{marker:'free',label:hours(c.free)+' свободно'}:{marker:'unavailable',label:c.overload?'Перегрузка '+hours(c.overload):'Нет свободного времени'};}
 const current=data?.days.find(x=>x.day===day),allocations=data?.allocations.filter(a=>a.work_date===day)??[],appointments=data?.appointments.filter(a=>todayInStudio(new Date(a.starts_at),workshop.timezone)===day)??[];
 const sums=data?summarizeDays(data.days):null,blocks=(data?.blocks??workshop.blocks).filter(b=>b.start_date<=day&&b.end_date>=day);
 function navigate(direction:number){const next=mode==='week'?addDays(anchor,direction*7):moveMonth(anchor,direction);setAnchor(next);setDay(next);}
 function refresh(){setRevision(x=>x+1);setEvent(null);}
 return <div className="pc-calendar">
 <header className="pc-calendar-title"><h1>Календарь</h1>{people.length>1&&<button className="pc-icon-button" aria-label="Выбрать мастера" onClick={()=>setFilters(true)}><SlidersHorizontal size={20}/></button>}</header>
 <p className="pc-muted">Ваши работы, встречи и личное время. Планы заказов появляются автоматически.</p><div className="pc-calendar-top" data-guide="calendar-period"><div className="pc-modes" role="group" aria-label="Вид календаря">{(['week','month'] as const).map(v=><button key={v} aria-pressed={mode===v} onClick={()=>{setMode(v);setAnchor(day);}}>{v==='week'?'Неделя':'Месяц'}</button>)}</div><button className="pc-today" onClick={()=>{setDay(null);setAnchor(null);}}>Сегодня</button></div>
 <div className="pc-calendar-columns"><section aria-label="График мастерской" className="pc-calendar-period">
 {mode==='week'?<><div className="pc-period"><button className="pc-icon-button" aria-label="Предыдущая неделя" onClick={()=>navigate(-1)}><ChevronLeft size={20}/></button><strong>{periodLabel(from,to)}</strong><button className="pc-icon-button" aria-label="Следующая неделя" onClick={()=>navigate(1)}><ChevronRight size={20}/></button></div>
 <div className="pc-week-strip" role="group" aria-label="Дни недели">{visible.map((d,i)=>{const c=data?.days.find(x=>x.day===d),base=c?Math.max(0,c.work-c.buffer-(c.personal??0)):0,confirmed=c?c.confirmed+c.appointments:0,held=c?.held??0;return <button key={d} aria-pressed={day===d} aria-current={d===today?'date':undefined} aria-label={fullDay(d)+(c?c.work===0?', выходной':', '+hours(c.free)+' свободно':'')} data-off={!!c&&!c.work} onClick={()=>setDay(d)}><small>{weekdays[i]}</small><strong>{Number(d.slice(-2))}</strong><span className="pc-load-track" aria-hidden><span className="pc-load-confirmed" style={{height:base?`${Math.min(100,confirmed/base*100)}%`:'0%'}}/><span className="pc-load-held" style={{height:base?`${Math.min(100,held/base*100)}%`:'0%'}}/></span></button>;})}</div></>:<AvailabilityCalendar anchor={anchor} selected={day} today={today} mode="month" onPick={d=>{setDay(d);setAnchor(d);}} onNavigate={d=>{setAnchor(d);setDay(d);}} availability={availability} legend={{free:'Свободно',unavailable:'Нет времени',blocked:'Личное время'}}/>}
 {sums&&<div className="pc-week-summary pc-week-summary-simple" aria-label="Загрузка выбранного периода" data-guide="calendar-load"><div><small>{mode==='week'?'Запланировано на неделю':'Запланировано на месяц'}</small><strong>{hours(sums.planned)} из {hours(sums.capacity)}</strong></div><progress aria-label="Запланированное время" max={Math.max(1,sums.capacity)} value={sums.planned}/><p>Ещё {hours(sums.free)} можно выделить на новые заказы.</p></div>}
 <p className="pc-calendar-caption">{zoneLabel(workshop.timezone)}{people.length>1?' · '+(maker==='all'?'Вся мастерская':people.find(p=>p.id===maker)?.name):''}{sums?.held?' · Включая резерв '+hours(sums.held):''}</p>
 {mode==='week'&&<div className="pc-load-legend"><span><i/>Запланировано</span><span><i data-held/>Резерв</span><span><i data-off/>Выходной</span></div>}
 {sums&&sums.overload>0&&<p className="pc-warning">Перегрузка {hours(sums.overload)}. Выберите день и перенесите задачи вручную.</p>}
 </section><section className="pc-agenda" aria-live="polite" aria-busy={pending}><h2>{selectedDayLabel(day)}</h2>
 {error&&<p role="alert" className="pc-error">{error} <button className="pc-text" onClick={refresh}>Повторить</button></p>}{pending&&<p role="status" className="pc-muted">Обновляем расписание…</p>}
 {!pending&&data&&!allocations.length&&!appointments.length&&!blocks.length&&<p className="pc-empty-day">{current?.work?'Свободный день. Можно запланировать работу или оставить время для себя.':'Выходной. На этот день ничего не запланировано.'}</p>}
 {appointments.map(a=>{const Icon=a.kind==='pickup'?Truck:MessagesSquare;return <button className="pc-agenda-row" key={a.id} onClick={()=>setEvent(a)}><span className="pc-event-icon" data-kind={a.kind}><Icon size={20}/></span><span><strong>{appointmentNames[a.kind]}</strong><small>{timeInZone(new Date(a.starts_at),workshop.timezone)}–{timeInZone(new Date(a.ends_at),workshop.timezone)}{a.client_name?' · '+a.client_name:a.topic?' · '+a.topic:''} · {Math.round((Date.parse(a.ends_at)-Date.parse(a.starts_at))/60000)} мин</small></span><ChevronRight size={18}/></button>;})}
 {allocations.map(a=><button className="pc-agenda-row" key={a.id} onClick={()=>setEvent(a)}><span className="pc-event-icon"><Package size={20}/></span><span><strong>{a.title}</strong><small>{hours(a.minutes)} · {a.number?orderNumber(a.number):'Внутреннее задание'}{a.state==='held'?' · Резерв':''}</small></span><ChevronRight size={18}/></button>)}
 {blocks.map(b=><button className="pc-agenda-row" key={b.id} onClick={()=>setPersonal(b)}><span className="pc-event-icon"><Clock3 size={20}/></span><span><strong>{b.reason||'Личное время'}</strong><small>{b.starts_at&&b.ends_at?timeInZone(new Date(b.starts_at),workshop.timezone)+'–'+timeInZone(new Date(b.ends_at),workshop.timezone):'Весь день'}</small></span><ChevronRight size={18}/></button>)}
 <Button className="pc-add-event" data-guide="calendar-events" onClick={()=>setAdding(true)}><Plus size={19}/>Добавить событие</Button>
 <Link className="pc-calendar-settings" data-guide="calendar-personal" href="/studio/settings?section=calendar">Личное время</Link>
 </section></div>
 <Dialog open={filters} onClose={()=>setFilters(false)} title="Календарь мастера"><Select label="Мастер" value={maker} onChange={e=>{setMaker(e.target.value);setFilters(false);}}>{people.length>1&&<option value="all">Вся мастерская</option>}{people.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</Select></Dialog>
 <Dialog open={adding} onClose={()=>setAdding(false)} title="Добавить событие">{adding&&<CalendarEventForm day={day} today={today} timezone={workshop.timezone} maker={effectiveMaker} people={people} onSaved={()=>{setAdding(false);refresh();}}/>}</Dialog>
 <Dialog open={!!moving} onClose={()=>setMoving(null)} title="Перенести запись">{moving&&<CalendarEventForm day={day} today={today} timezone={workshop.timezone} maker={effectiveMaker} people={people} initial={moving} onSaved={()=>{setMoving(null);refresh();}}/>}</Dialog>
 <Dialog open={!!personal} onClose={()=>setPersonal(null)} title="Личное время">{personal&&<PersonalTimeForm day={day} today={today} timezone={workshop.timezone} maker={effectiveMaker} people={people} initial={personal==='new'?undefined:personal} onSaved={()=>{setPersonal(null);refresh();}}/>}</Dialog>
 <Dialog open={!!event} onClose={()=>setEvent(null)} title={event&&'work_date' in event?event.title:'Запись в календаре'}>{event&&('work_date' in event?<div className="pc-stack"><p>{fullDay(event.work_date)} · {hours(event.minutes)}</p>{event.can_open_order&&event.order_id&&<Link href={'/studio/orders/'+event.order_id}>Открыть заказ {event.number?orderNumber(event.number):''}</Link>}{['confirmed','done'].includes(event.state)&&event.work_date<=today&&<RecordWork id={event.id} initial={event.actual_minutes} onSaved={refresh}/>}{event.can_edit_plan&&<Button variant="secondary" onClick={()=>{setEditing(event);setEvent(null);}}>Изменить план</Button>}</div>:<><AppointmentCard appointment={{...event,timezone:workshop.timezone}} staff onSaved={refresh} onMove={()=>{setMoving(event);setEvent(null);}}/></>)}</Dialog>
 <Dialog open={!!editing} onClose={()=>setEditing(null)} title="Перенести производство">{editing&&<ProductionPlanner internal={!editing.item_id} item={editing.item_id??''} title={editing.title} job={editing.job_id} actualMinutes={editing.job_actual_minutes} initialMinutes={editing.planned_minutes} people={people} initialMaker={editing.maker_id} today={today} timezone={workshop.timezone} readyDate={editing.ready_date} onSaved={()=>{setEditing(null);refresh();}}/>}</Dialog>
 </div>;
}
