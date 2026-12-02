'use client';
import {useEffect,useState} from 'react';
import Link from 'next/link';
import {EmptyState,ContextNote} from '@/components/ui';
import {ChevronRight,Package,MessagesSquare,Truck,Clock3} from 'lucide-react';
import {useClock} from '@/features/booking/useClock';
import {todayInStudio,timeInZone} from '@/features/booking/calendar';
import {zoneLabel,selectedDayLabel} from '@/features/production/presentation';
import {hours,appointmentNames} from '@/features/production/model';
import {todayOverview} from './today-data';
import '@/styles/production.css';
type Overview=Awaited<ReturnType<typeof todayOverview>>;
export function TodayWorkspace({initial}:{initial:Overview}){
 const [data,setData]=useState(initial),[error,setError]=useState(''),clock=useClock();
 const day=clock?todayInStudio(clock.now,data.timezone):initial.day;
 useEffect(()=>{if(day===data.day)return;let active=true;todayOverview().then(r=>{if(active){setData(r);setError('');}}).catch(()=>{if(active)setError('Не удалось обновить план дня. Обновите страницу.');});return()=>{active=false;};},[day,data.day]);
 const c=data.calendar;
 return <div className="rs-today-workspace"><p className="rs-today-date">{selectedDayLabel(day)} · {zoneLabel(data.timezone)}</p>
 {error&&<p role="alert" className="pc-error">{error}</p>}
 <section aria-labelledby="today-attention"><h2 id="today-attention">Требуют внимания</h2>{data.attention.length?data.attention.map((a,index)=><Link className="rs-attention-row" key={a.href+a.label+index} href={a.href}><span>{a.label}</span><strong>{a.count}</strong><ChevronRight size={18}/></Link>):<EmptyState variant="saved" heading="h3" title="Всё спокойно" description="Новые заказы и вопросы по текущим заказам появятся здесь. Сейчас срочных действий нет."/>}</section>
 {c&&<section aria-labelledby="today-plan"><h2 id="today-plan">План дня</h2>{c.appointments.map(a=>{const Icon=a.kind==='pickup'?Truck:MessagesSquare;return <Link key={a.id} href="/studio/calendar" className="pc-agenda-row"><span className="pc-event-icon" data-kind={a.kind}><Icon size={20}/></span><span><strong>{timeInZone(new Date(a.starts_at),data.timezone)} · {appointmentNames[a.kind]}</strong><small>{a.topic}</small></span><ChevronRight size={18}/></Link>;})}{c.allocations.map(a=><Link key={a.id} href={a.order_id?'/studio/orders/'+a.order_id:'/studio/calendar'} className="pc-agenda-row"><span className="pc-event-icon"><Package size={20}/></span><span><strong>{a.title}</strong><small>{hours(a.minutes)}{a.state==='held'?' · Резерв':''}</small></span><ChevronRight size={18}/></Link>)}{c.blocks?.map(b=><Link className="pc-agenda-row" href="/studio/calendar" key={b.id}><span className="pc-event-icon"><Clock3 size={20}/></span><span><strong>{b.reason||'Личное время'}</strong><small>{b.starts_at&&b.ends_at?timeInZone(new Date(b.starts_at),data.timezone)+'–'+timeInZone(new Date(b.ends_at),data.timezone):'Весь день'}</small></span><ChevronRight size={18}/></Link>)}{!c.appointments.length&&!c.allocations.length&&!c.blocks?.length&&<EmptyState variant="calendar" heading="h3" title="День пока свободен" description="Запланируйте изготовление в заказе или добавьте встречу в календаре — они появятся здесь автоматически."/>}<p className="rs-today-free">{c.days[0]?.work?hours(c.days[0].free)+' свободно сегодня':'Сегодня выходной'}</p><Link className="store-primary-link" href="/studio/calendar">Открыть календарь</Link></section>}
 {data.setup.length>0&&<ContextNote title="Подготовьте мастерскую" description="Осталось настроить эти разделы, чтобы планировать работу." action={<div>{data.setup.map(s=><Link className="rs-attention-row" key={s.label} href={s.href}>{s.label}<ChevronRight size={18}/></Link>)}</div>}/>}
 </div>;
}
