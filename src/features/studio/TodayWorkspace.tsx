'use client';
import {useEffect,useState} from 'react';
import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {ChevronRight,Package,MessagesSquare,Truck,Clock3,CalendarCheck2} from 'lucide-react';
import {EmptyState,Button,Dialog} from '@/components/ui';
import {CalendarEventForm} from '@/features/production/CalendarEventForm';
import {useClock} from '@/features/booking/useClock';
import {todayInStudio,timeInZone} from '@/features/booking/calendar';
import {zoneLabel,selectedDayLabel} from '@/features/production/presentation';
import {hours,appointmentNames} from '@/features/production/model';
import {todayOverview} from './today-data';
import '@/styles/production.css';
type Overview=Awaited<ReturnType<typeof todayOverview>>;
export function TodayWorkspace({initial}:{initial:Overview}){
 const router=useRouter(),[data,setData]=useState(initial),[error,setError]=useState(''),[adding,setAdding]=useState(false),clock=useClock();
 const day=clock?todayInStudio(clock.now,data.timezone):initial.day;

 useEffect(()=>{if(day===data.day)return;let active=true;todayOverview().then(r=>{if(active){setData(r);setError('');}}).catch(()=>{if(active)setError('Не удалось обновить план дня. Обновите страницу.');});return()=>{active=false;};},[day,data.day]);
 const c=data.calendar;
 return <div className="rs-today-workspace"><p className="rs-today-date" data-guide="today-date">{selectedDayLabel(day)} · {zoneLabel(data.timezone)}</p><h1>Сегодня</h1>
 {error&&<p role="alert" className="pc-error">{error}</p>}
 <section className="rs-today-attention" data-guide="today-attention" aria-label="Требуют внимания">{data.attention.length?data.attention.map((a,index)=><Link className="rs-attention-row" key={a.href+index} href={a.href}><span>{a.label}</span><strong>{a.count}</strong><ChevronRight size={18}/></Link>):<div className="rs-calm"><CalendarCheck2 size={26} strokeWidth={1.6} aria-hidden/><div><h2>Пока всё спокойно</h2><p>Новых заказов и срочных задач нет.</p></div></div>}</section>
 {c&&<section className="rs-day-plan" aria-labelledby="today-plan"><h2 id="today-plan" data-guide="today-plan">План дня</h2>{c.appointments.map(a=>{const Icon=a.kind==='pickup'?Truck:MessagesSquare;return <Link key={a.id} href="/studio/calendar" className="pc-agenda-row"><Icon size={22}/><span><strong>{timeInZone(new Date(a.starts_at),data.timezone)} · {appointmentNames[a.kind]}</strong><small>{a.topic}</small></span><ChevronRight size={18}/></Link>;})}{c.allocations.map(a=><Link key={a.id} href={a.can_open_order&&a.order_id?'/studio/orders/'+a.order_id:'/studio/calendar'} className="pc-agenda-row"><Package size={22}/><span><strong>{a.title}</strong><small>{hours(a.minutes)}{a.state==='held'?' · Время зарезервировано до предоплаты':' · Изготовление подтверждено'}</small></span><ChevronRight size={18}/></Link>)}{c.blocks?.map(b=><Link className="pc-agenda-row" href="/studio/calendar" key={b.id}><Clock3 size={22}/><span><strong>{b.reason||'Личное время'}</strong><small>{b.starts_at&&b.ends_at?timeInZone(new Date(b.starts_at),data.timezone)+'–'+timeInZone(new Date(b.ends_at),data.timezone):'Весь день'}</small></span><ChevronRight size={18}/></Link>)}{!c.appointments.length&&!c.allocations.length&&!c.blocks?.length?<EmptyState variant="calendar" heading="h3" title="Свободный день" description="Здесь будут появляться работы по заказам, консультации и встречи с покупателями." action={<Button variant="secondary" onClick={()=>setAdding(true)}>Добавить свою задачу</Button>}/>:<Link className="ui-text-link" href="/studio/calendar">Открыть календарь</Link>}</section>}
 {data.setup.length>0&&<section className="rs-setup"><h2>Подготовка мастерской</h2>{data.setup.map(s=>{const Icon=s.kind==='products'?Package:s.kind==='schedule'?Clock3:MessagesSquare;return <Link className="rs-setup-row" key={s.label} href={s.href}><Icon size={18} strokeWidth={1.5}/><span><strong>{s.label}</strong><small>{s.description}</small></span><ChevronRight size={18}/></Link>;})}</section>}
 <Dialog open={adding} onClose={()=>setAdding(false)} title="Добавить свою задачу">{adding&&<CalendarEventForm day={day} today={day} timezone={data.timezone} maker={data.maker} people={data.people} onSaved={()=>{setAdding(false);todayOverview().then(setData).catch(()=>setError('Не удалось обновить план дня. Обновите страницу.'));router.refresh();}}/>}</Dialog>
 </div>;
}
