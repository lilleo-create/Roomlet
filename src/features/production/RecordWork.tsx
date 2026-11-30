'use client';
import {useState,useRef} from 'react';
import {Button,Dialog,Input} from '@/components/ui';
import {recordProduction} from './actions';
export function RecordWork({id,initial,onSaved}:{id:string;initial:number;onSaved:()=>void}){
 const [open,setOpen]=useState(false),[minutes,setMinutes]=useState(initial),[pending,setPending]=useState(false),[error,setError]=useState('');const attempt=useRef<{minutes:number;key:string}|null>(null);
 async function save(){if(pending)return;if(attempt.current?.minutes!==minutes)attempt.current={minutes,key:crypto.randomUUID()};setPending(true);setError('');try{const r=await recordProduction(id,minutes,attempt.current.key);if(r.error)setError(r.error);else{setOpen(false);attempt.current=null;onSaved();}}catch{setError('Не удалось сохранить. Повторите попытку.');}finally{setPending(false);}}
 return <><button className="pc-text" onClick={()=>setOpen(true)}>Фактическое время</button><Dialog open={open} onClose={()=>{if(!pending)setOpen(false);}} title="Фактически отработано"><div className="pc-stack"><Input label="Минут за этот день" type="number" min={0} max={1440} value={minutes} onChange={e=>setMinutes(Number(e.target.value))}/><p className="pc-muted">Укажите итог, а не прибавку. Перерасход будет виден в календаре; другие записи не изменятся.</p>{error&&<p role="alert" className="pc-error">{error}</p>}<Button disabled={pending||!Number.isInteger(minutes)||minutes<0||minutes>1440} onClick={save}>{pending?'Сохраняем…':'Сохранить время'}</Button></div></Dialog></>;
}
