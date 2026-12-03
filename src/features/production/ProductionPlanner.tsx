'use client';
import {useEffect,useRef,useState,useTransition,type CSSProperties} from 'react';
import {useRouter} from 'next/navigation';
import {Button,Select} from '@/components/ui';
import {GuideHelpButton} from '@/features/studio/guides/GuideHelpButton';
import {DurationControl} from '@/components/DurationControl';
import {changeAllocation} from './editor-model';
import {addDays,fullDay,shortDay,weekDates} from '@/features/booking/calendar';
import {productionProposal,saveProduction,saveInternalPlan,planAvailability} from './actions';
import {hours} from './model';
type Row={day:string;minutes:number};
export function ProductionPlanner({item,title,people,today,job=null,initialMaker,initialMinutes=60,actualMinutes=0,readyDate=null,onSaved,internal=false}:{item:string;title:string;people:{id:string;name:string}[];today:string;timezone:string;job?:string|null;initialMaker?:string;initialMinutes?:number;actualMinutes?:number;readyDate?:string|null;onSaved?:()=>void;internal?:boolean}){
 const router=useRouter(),busy=useRef(false),attempt=useRef<{payload:string;key:string}|null>(null),hydrated=useRef(false);
 const [maker,setMaker]=useState(initialMaker??people[0]?.id??''),[minutes,setMinutes]=useState(initialMinutes||60),[start,setStart]=useState(today),[rows,setRows]=useState<Row[]>([]),[capacity,setCapacity]=useState<Row[]>([]),[loading,setLoading]=useState(true),[pending,setPending]=useState(false),[error,setError]=useState(''),[saved,setSaved]=useState(false),[revision,setRevision]=useState(0);
 const [,load]=useTransition();
 const dates=weekDates(start),from=dates[0],to=dates[6];
 useEffect(()=>{let active=true;load(async()=>{setLoading(true);setCapacity([]);setError('');await planAvailability(from,to,maker,job).then(r=>{if(!active)return;if(r.error)setError(r.error);else{setCapacity(r.days??[]);if(!hydrated.current){setRows(r.rows??[]);hydrated.current=true;}}}).catch(()=>{if(active)setError('Не удалось проверить свободное время. Повторите запрос.');}).finally(()=>{if(active)setLoading(false);});});return()=>{active=false;};},[from,to,maker,job,revision]);
 function change(day:string,value:number,max:number){if(!Number.isFinite(value))return;setRows(old=>changeAllocation(old,day,value,max));setSaved(false);}
 async function propose(){if(busy.current)return;busy.current=true;setPending(true);setError('');try{const r=await productionProposal(maker,start,minutes-actualMinutes,job);if(r.error)setError(r.error);else{setRows(r.data??[]);setSaved(false);}}catch{setError('Не удалось подобрать время. Повторите запрос.');}finally{busy.current=false;setPending(false);}}
 async function save(){if(busy.current)return;const allocations=rows.filter(r=>r.minutes>0),payload=JSON.stringify({maker,minutes,allocations,title,internal});if(attempt.current?.payload!==payload)attempt.current={payload,key:crypto.randomUUID()};busy.current=true;setPending(true);setError('');try{const r=internal?await saveInternalPlan(job,title,maker,minutes,allocations,attempt.current.key):await saveProduction(item,maker,minutes,allocations,attempt.current.key);if(r.error){setError(r.error);}else{setSaved(true);attempt.current=null;router.refresh();onSaved?.();}}catch{setError('Ответ не получен. Можно безопасно повторить сохранение.');}finally{busy.current=false;setPending(false);}}
 const total=rows.reduce((sum,row)=>sum+row.minutes,actualMinutes),late=!!readyDate&&rows.some(r=>r.day>readyDate),end=rows.filter(r=>r.minutes>0).map(r=>r.day).sort().at(-1);
 const overflow=rows.some(r=>{const c=capacity.find(c=>c.day===r.day);return c&&r.minutes>c.minutes;});
 return <section className="pc-planner" data-guide-scope=""><h3>{title}</h3>{!internal&&!loading&&capacity.some(day=>day.minutes>0)&&<GuideHelpButton guide="manufacture"/>}
 <fieldset disabled={pending} className="pc-form-fields"><Select label="Ответственный мастер" value={maker} onChange={e=>{hydrated.current=true;setMaker(e.target.value);setRows([]);setSaved(false);}}>{people.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</Select>
 <DurationControl label="Время на изготовление" minutes={minutes} onChange={n=>{setMinutes(n);setSaved(false);}}/>
 <div className="pc-week-compact" data-guide={job?"manufacture-move":undefined}><Button variant="quiet" disabled={from<=today||loading} onClick={()=>setStart(addDays(start,-7))} aria-label="Предыдущая неделя">←</Button><strong>{new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'short',timeZone:'UTC'}).format(new Date(from+'T12:00:00Z'))} — {new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'short',timeZone:'UTC'}).format(new Date(to+'T12:00:00Z'))}</strong><Button variant="quiet" disabled={loading} onClick={()=>setStart(addDays(start,7))} aria-label="Следующая неделя">→</Button></div>
 <div className="pc-plan-tools"><span>Выберите удобные дни</span><button type="button" className="pc-text" disabled={pending||loading||!maker||minutes<=actualMinutes||!title.trim()} onClick={propose}>Подобрать время</button></div>
 {loading?<p role="status">Проверяем свободное время…</p>:<div className="pc-sliders" data-guide="manufacture-hours">{capacity.filter(c=>c.day>=today).map(c=>{const value=rows.find(r=>r.day===c.day)?.minutes??0,max=c.day<today?0:c.minutes;return <div className="pc-slider-row" key={c.day}><span>{shortDay(c.day)}<small>{max?`До ${hours(max)}`:'Недоступно'}</small></span><input aria-label={'Часы на '+fullDay(c.day)} type="range" min={0} max={max} step={30} value={Math.min(value,max)} disabled={!max} style={{'--fill':`${max?Math.min(value/max,1)*100:0}%`} as CSSProperties} onChange={e=>change(c.day,Number(e.target.value),max)}/><DurationControl inline label={'Время на '+fullDay(c.day)} minutes={value} max={max} disabled={!max} onChange={n=>change(c.day,n,max)}/></div>;})}</div>}
 </fieldset>
 <div className="pc-plan-total"><div><span>Распределено</span><strong>{hours(total)} из {hours(minutes)}</strong></div><progress max={Math.max(minutes,1)} value={total}/><p className="pc-muted">{total===minutes?'Всё время распределено':total<minutes?'Осталось '+hours(minutes-total):'Лишние '+hours(total-minutes)}</p>{actualMinutes>0&&<small>Включая выполненные {hours(actualMinutes)}</small>}</div>{end&&<p>Плановая готовность: {fullDay(end)}</p>}
 {late&&<p role="status" className="pc-warning">План выходит за согласованный срок {fullDay(readyDate!)}. Обсудите изменение с покупателем. Срок заказа автоматически не изменится.</p>}

 {error&&<p role="alert" className="pc-error">{error} <button type="button" className="pc-text" onClick={()=>setRevision(n=>n+1)}>Обновить доступность</button></p>}{saved&&<p role="status">План сохранён и появился в календаре.</p>}
 <Button data-guide="manufacture-save" disabled={pending||loading||!capacity.length||total!==minutes||minutes<1||!rows.length||overflow||saved||!maker||!title.trim()} onClick={save}>{pending?'Сохраняем…':'Сохранить план'}</Button><p className="pc-muted pc-plan-footnote">План появится в календаре. {internal?'':'Срок для покупателя не изменится.'} Точное время начала работы выбирать не нужно.</p>
 </section>;
}
