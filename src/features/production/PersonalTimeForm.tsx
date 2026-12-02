'use client';
import {useState,useTransition} from 'react';
import {Button,Input,Select} from '@/components/ui';
import {DateRangePicker} from '@/features/booking/DateRangePicker';
import type {DateRange} from '@/features/booking/selection';
import {timeInZone} from '@/features/booking/calendar';
import {savePersonalTime} from './actions';
import type {Block} from '@/features/studio/workshop';
export function PersonalTimeForm({day,today,timezone,maker,people,initial,onSaved}:{day:string;today:string;timezone:string;maker:string;people:{id:string;name:string}[];initial?:Block;onSaved:()=>void}){
 const [range,setRange]=useState<DateRange>({start:initial?.start_date??day,end:initial?.end_date??day}),[person,setPerson]=useState(initial?initial.maker_id??'':maker),[partial,setPartial]=useState(!!initial?.starts_at);
 const [start,setStart]=useState(initial?.starts_at?timeInZone(new Date(initial.starts_at),timezone):''),[end,setEnd]=useState(initial?.ends_at?timeInZone(new Date(initial.ends_at),timezone):''),[reason,setReason]=useState(initial?.reason??'');
 const [error,setError]=useState(''),[pending,run]=useTransition(),[key,setKey]=useState(()=>crypto.randomUUID());
 function save(cancel=false){run(async()=>{try{const result=await savePersonalTime(initial?.id??null,cancel?{cancel:true}:{maker_id:person||null,start_date:range.start,end_date:range.end,reason,start:partial?start:null,end:partial?end:null},key);if(result.error){setError(result.error);setKey(crypto.randomUUID());}else onSaved();}catch{setError('Не удалось сохранить. Повторите запрос.');}});}
 return <form className="pc-stack" onSubmit={e=>{e.preventDefault();save();}}><fieldset disabled={pending} className="pc-form-fields">
 {initial&&!initial.maker_id?<p className="pc-muted">Для всей мастерской</p>:people.length>1&&<Select label="Мастер" value={person} onChange={e=>setPerson(e.target.value)}>{people.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</Select>}
 <DateRangePicker compact label="Даты личного времени" startName="start_date" endName="end_date" today={today} value={range} onChange={setRange}/>
 <label className="pc-check"><input type="checkbox" checked={partial} onChange={e=>setPartial(e.target.checked)}/>Указать время</label>
 {partial&&<div className="pc-time-fields"><Input label="С" type="time" required value={start} onChange={e=>setStart(e.target.value)}/><Input label="До" type="time" required value={end} onChange={e=>setEnd(e.target.value)}/></div>}
 <Input label="Название для себя" placeholder="Например, закупка материалов" maxLength={200} value={reason} onChange={e=>setReason(e.target.value)}/>
 <p className="pc-muted">{timezone==='Europe/Moscow'?'Московское время':timezone}. Название видит только мастерская. Согласованные записи не переносятся.</p>
 </fieldset>{error&&<p role="alert" className="pc-error">{error}</p>}
 <Button type="submit" disabled={pending||(!person&&!(initial&&!initial.maker_id))||!range.start||!range.end||partial&&(!start||!end||range.start===range.end&&end<=start)}>{pending?'Сохраняем…':initial?'Сохранить изменения':'Добавить личное время'}</Button>
 {initial&&<Button variant="quiet" disabled={pending} onClick={()=>save(true)}>Убрать личное время</Button>}</form>;
}
