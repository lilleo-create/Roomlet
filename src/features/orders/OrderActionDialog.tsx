'use client';
import {useState,type ReactNode} from 'react';
import {Button,Dialog} from '@/components/ui';
export function OrderActionDialog({label,title,children,secondary=false}:{label:string;title:string;children:ReactNode;secondary?:boolean}){
 const [open,setOpen]=useState(false);
 return <><Button variant={secondary?'quiet':'primary'} aria-label={label} onClick={()=>setOpen(true)}>{secondary?'•••':label}</Button><Dialog open={open} onClose={()=>setOpen(false)} title={title}>{open&&children}</Dialog></>;
}
export function OrderPlanButton(){
 return <Button onClick={()=>{const section=document.getElementById('order-production') as HTMLDetailsElement|null;if(section){section.open=true;section.querySelector<HTMLButtonElement>('[data-plan-editor]')?.click();}}}>Запланировать изготовление</Button>;
}
