'use client';
import {useState,type ComponentProps} from 'react';
import Link from 'next/link';
import {Button,Dialog,ContextNote} from '@/components/ui';
import {ProductionPlanner} from './ProductionPlanner';
import {hours} from './model';
export function ProductionEditor({summary,editable=true,...props}:ComponentProps<typeof ProductionPlanner>&{summary?:string;editable?:boolean}){
 const [open,setOpen]=useState(false);
 return <div className="pc-stack">
  <ContextNote title={props.title} description={summary??(props.job?`План сохранён · ${hours(props.initialMinutes??0)}.`:'Укажите, сколько времени потребуется на изготовление. Мы поможем подобрать свободные дни.')}/>
  <div className="pc-form-grid">{editable&&<Button variant={props.job?'secondary':'primary'} onClick={()=>setOpen(true)}>{props.job?'Изменить':'Запланировать изготовление'}</Button>}{props.job&&<Link className="store-primary-link" href="/studio/calendar">В календарь</Link>}</div>
  <Dialog open={open} onClose={()=>setOpen(false)} title="Изготовление">{open&&<ProductionPlanner {...props} onSaved={()=>setOpen(false)}/>}</Dialog>
 </div>;
}
