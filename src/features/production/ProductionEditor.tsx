'use client';
import {useState,type ComponentProps} from 'react';
import Link from 'next/link';
import {Button,Dialog,ContextNote} from '@/components/ui';
import {ProductionPlanner} from './ProductionPlanner';
import {hours} from './model';

export function ProductionEditor(props:ComponentProps<typeof ProductionPlanner>){
 const [open,setOpen]=useState(false);
 return <div className="pc-stack">
  <ContextNote title={props.title} description={props.job?`План сохранён · ${hours(props.initialMinutes??0)}. Распределение и состояние резерва доступны в календаре.`:'Укажите, сколько времени потребуется на изготовление. Мы поможем подобрать свободные дни.'}/>
  <div className="pc-form-grid"><Button variant={props.job?'secondary':'primary'} onClick={()=>setOpen(true)}>{props.job?'Изменить':'Запланировать изготовление'}</Button>{props.job&&<Link className="store-primary-link" href="/studio/calendar">В календарь</Link>}</div>
  <Dialog open={open} onClose={()=>setOpen(false)} title="Изготовление">{open&&<ProductionPlanner {...props} onSaved={()=>setOpen(false)}/>}</Dialog>
 </div>;
}
