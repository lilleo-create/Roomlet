"use client";
import {useId,type CSSProperties} from 'react';

export function RangeField({label,value,min,max,step,displayValue,onChange,disabled=false}:{label:string;value:number;min:number;max:number;step:number;displayValue:string;onChange:(value:number)=>void;disabled?:boolean}){
  const id=useId();
  const fill=Math.min(100,Math.max(0,(value-min)/(max-min)*100));
  return <div className="ui-range-field"><div><label htmlFor={id}>{label}</label><output htmlFor={id}>{displayValue}</output></div><input id={id} type="range" min={min} max={max} step={step} value={value} aria-valuetext={displayValue} disabled={disabled} onChange={e=>onChange(Number(e.target.value))} style={{'--range-fill':fill+'%'} as CSSProperties}/></div>;
}
