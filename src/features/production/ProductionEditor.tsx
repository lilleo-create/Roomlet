'use client';
import {useState,type ComponentProps} from 'react';
import Link from 'next/link';
import {Button,Dialog} from '@/components/ui';
import {ProductionPlanner} from './ProductionPlanner';
import {hours} from './model';
export function ProductionEditor({summary,editable=true,...props}:ComponentProps<typeof ProductionPlanner>&{summary?:string;editable?:boolean}){
 const [open,setOpen]=useState(false);
 return <div className="pc-stack">
  <div><strong>{props.title}</strong><p className="pc-muted">{summary??(props.job?`План сохранён · ${hours(props.initialMinutes??0)}.`:'Работа пока не запланирована.')}</p></div>
  <div className="pc-form-grid">{editable&&<Button data-plan-editor variant={props.job?'secondary':'primary'} onClick={()=>setOpen(true)}>{props.job?'Изменить':'Запланировать изготовление'}</Button>}{props.job&&<Link className="store-primary-link" href="/studio/calendar">В календарь</Link>}</div>
  <Dialog open={open} onClose={()=>setOpen(false)} title="Запланировать работу">{open&&<ProductionPlanner {...props} onSaved={()=>setOpen(false)}/>}</Dialog>
 </div>;
}
