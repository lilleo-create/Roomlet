'use client';
import {useState} from 'react';
import {Button,Input} from './ui';
import {hours} from '@/features/production/model';
export function DurationControl({label,minutes,max=100000,onChange,disabled=false,inline=false}:{label:string;minutes:number;max?:number;onChange:(minutes:number)=>void;disabled?:boolean;inline?:boolean}){
 const [exact,setExact]=useState(false);
 const set=(n:number)=>{if(Number.isFinite(n))onChange(Math.max(0,Math.min(max,Math.round(n))));};
 return <div className={'duration-control '+(inline?'duration-inline':'')}>
 {inline?<button type="button" className="duration-value" disabled={disabled} aria-label={label+' · '+hours(minutes)+', точный ввод'} aria-expanded={exact} onClick={()=>setExact(!exact)}>{hours(minutes)}</button>:<div className="duration-main"><label>{label}<input aria-label={label} type="number" min="0" max={max/60} step="0.5" disabled={disabled} value={Number((minutes/60).toFixed(4))} onChange={e=>set(Number(e.target.value)*60)}/><span>ч</span></label><button type="button" className="pc-text" disabled={disabled} aria-expanded={exact} onClick={()=>setExact(!exact)}>Точно</button></div>}
 {exact&&<div className="duration-exact"><Input label="Часы" type="number" min={0} max={Math.floor(max/60)} step={1} value={Math.floor(minutes/60)} disabled={disabled} onChange={e=>set(Number(e.target.value)*60+minutes%60)}/><Input label="Минуты" type="number" min={0} max={59} step={1} value={minutes%60} disabled={disabled} onChange={e=>set(Math.floor(minutes/60)*60+Number(e.target.value))}/><Button variant="quiet" onClick={()=>setExact(false)}>Готово</Button></div>}
 </div>;
}
