"use client";
import {useState} from 'react';
import {Input,Select} from '@/components/ui';
import {GuideHelpButton} from './guides/GuideHelpButton';
import {RangeField} from '@/components/RangeField';
import {weekdays} from '@/features/booking/calendar';
import {capacity,type Schedule} from './settings-model';
import {setWorkingHours,hasIndividualHours} from './schedule-controls';
const hoursText=(minutes:number)=>new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2}).format(minutes/60)+' ч';
export function ScheduleFields({value,onChange}:{value:Schedule;onChange:(value:Schedule)=>void}){
  const [individual,setIndividual]=useState(()=>hasIndividualHours(value));
  const [customBuffer,setCustomBuffer]=useState(()=>![0,30,60,90,120].includes(value.buffer));
  const summary=capacity(value.days.map(d=>d.minutes),value.buffer);
  const minutes=value.days.find(d=>d.minutes>0)?.minutes??value.days[0].preferred_minutes;
  const zones=Array.from(new Set([value.timezone,'Europe/Moscow','UTC',...Intl.supportedValuesOf('timeZone')]));
  return <>
    <GuideHelpButton guide="schedule"/>
    <fieldset className="ws-fieldset" data-guide="schedule-days"><legend>Рабочие дни</legend><div className="ws-days">{value.days.map(d=><button key={d.weekday} type="button" aria-label={weekdays[d.weekday-1]} aria-pressed={d.minutes>0} onClick={()=>onChange({...value,days:value.days.map(x=>x.weekday===d.weekday?{...x,minutes:x.minutes?0:x.preferred_minutes}:x)})}>{weekdays[d.weekday-1]}</button>)}</div></fieldset>
    <div data-guide="schedule-hours">{individual?<div className="ws-day-hours">{value.days.filter(d=>d.minutes>0).map(d=><RangeField key={d.weekday} label={weekdays[d.weekday-1]} value={d.minutes} min={15} max={1440} step={15} displayValue={hoursText(d.minutes)} onChange={n=>onChange(setWorkingHours(value,n,d.weekday))}/>)}{!value.days.some(d=>d.minutes)&&<p className="ws-note">Выберите хотя бы один рабочий день.</p>}</div>:<RangeField label="Часов в день" value={minutes} min={15} max={1440} step={15} displayValue={hoursText(minutes)} disabled={!value.days.some(d=>d.minutes)} onChange={n=>onChange(setWorkingHours(value,n))}/>}</div>
    <p className="ws-note">По этим часам Roomlet распределяет изготовление заказов. Время начала работы выбирать не нужно.</p>
    <button className="ws-disclosure-button" type="button" aria-expanded={individual} onClick={()=>setIndividual(!individual)}>{individual?'Свернуть отдельные дни':'Настроить каждый день отдельно'}<span aria-hidden>{individual?'−':'+'}</span></button>
    {!individual&&hasIndividualHours(value)&&<p className="ws-note">В днях сохранено разное количество часов. Общий ползунок изменит только рабочие дни.</p>}
    <Select data-guide="schedule-buffer" label="Запас времени в рабочий день" hint="На общение, упаковку и непредвиденные дела." value={customBuffer?'custom':String(value.buffer)} onChange={e=>{setCustomBuffer(e.target.value==='custom');if(e.target.value!=='custom')onChange({...value,buffer:Number(e.target.value)});}}>{[0,30,60,90,120].map(m=><option key={m} value={m}>{m===0?'Без запаса':m+' минут'}</option>)}<option value="custom">Другое значение</option></Select>
    {customBuffer&&<Input label="Запас, минут" type="number" required min={0} max={1440} step={1} value={Number.isFinite(value.buffer)?value.buffer:''} onChange={e=>onChange({...value,buffer:e.target.value===''?NaN:Number(e.target.value)})}/>}
    <div className="ws-week-summary"><span>Для заказов в неделю</span><strong>{hoursText(summary.capacity)}</strong><small>Из {hoursText(summary.work)} рабочего времени · запас {hoursText(summary.reserve)}</small></div>
    <details className="ws-disclosure"><summary>Расширенные настройки</summary><div className="ws-form-fields">
    <fieldset className="ws-fieldset"><legend>Рабочие интервалы</legend><p className="ws-note">Точное время для консультаций и личных дел. Дневной лимит часов остаётся прежним.</p><div className="ws-work-windows">{value.days.filter(d=>d.minutes>0).map(d=><div className="ws-work-window" key={d.weekday}><strong>{weekdays[d.weekday-1]} · {hoursText(d.minutes)}</strong>{d.windows==null&&<small>Пока не настроены</small>}{(d.windows??[]).map((w,i)=><div className="ws-window-line" key={i}><input aria-label={weekdays[d.weekday-1]+' начало '+(i+1)} type="time" required value={w.start} onChange={e=>onChange({...value,days:value.days.map(x=>x.weekday===d.weekday?{...x,windows:x.windows!.map((v,n)=>n===i?{...v,start:e.target.value}:v)}:x)})}/><span>—</span><input aria-label={weekdays[d.weekday-1]+' окончание '+(i+1)} type="time" required value={w.end} onChange={e=>onChange({...value,days:value.days.map(x=>x.weekday===d.weekday?{...x,windows:x.windows!.map((v,n)=>n===i?{...v,end:e.target.value}:v)}:x)})}/><button type="button" className="ws-text-action" aria-label={'Удалить интервал '+(i+1)+' '+weekdays[d.weekday-1]} onClick={()=>onChange({...value,days:value.days.map(x=>x.weekday===d.weekday?{...x,windows:x.windows!.filter((_,n)=>n!==i)}:x)})}>×</button></div>)}{(d.windows?.length??0)<8&&<button type="button" className="ws-text-action" onClick={()=>onChange({...value,days:value.days.map(x=>x.weekday===d.weekday?{...x,windows:[...(x.windows??[]),{start:'',end:''}]}:x)})}>Добавить интервал</button>}</div>)}</div></fieldset>

    <Select label="Часовой пояс" value={value.timezone} onChange={e=>onChange({...value,timezone:e.target.value})}>{zones.map(zone=><option key={zone}>{zone}</option>)}</Select>
    {value.timezone!=='Europe/Moscow'&&<p className="ws-note">Сейчас сохранён {value.timezone}. <button type="button" className="ws-text-action" onClick={()=>onChange({...value,timezone:'Europe/Moscow'})}>Использовать московское время</button></p>}
    </div></details><p className="ws-note">{value.timezone==='Europe/Moscow'?'Московское время.':'Часовой пояс: '+value.timezone+'.'} Сохранение не переносит существующие задания.</p>
  </>;
}
