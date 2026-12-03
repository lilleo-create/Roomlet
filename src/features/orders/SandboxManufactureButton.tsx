'use client';
import {useRef,useState} from 'react';
import {useRouter} from 'next/navigation';
import {Button} from '@/components/ui';
import {advanceSandboxManufacture} from './actions';
import type {SandboxStep} from './model';

export function SandboxManufactureButton({order,version,step,label}:{order:string;version:number;step:SandboxStep;label:string}){
 const router=useRouter(),attempt=useRef<{step:SandboxStep;version:number;key:string}|null>(null),sending=useRef(false);
 const [pending,setPending]=useState(false),[error,setError]=useState('');
 async function advance(){
  if(sending.current)return;
  if(attempt.current?.step!==step||attempt.current.version!==version)attempt.current={step,version,key:crypto.randomUUID()};
  sending.current=true;setPending(true);setError('');
  try{
   const result=await advanceSandboxManufacture(order,step,version,attempt.current.key);
   if(result.error)setError(result.error);
   else router.refresh();
  }catch{setError('Ответ не получен. Повторите проверку с той же кнопки.');}
  finally{sending.current=false;setPending(false);}
 }
 return <div className="order-form"><Button disabled={pending} onClick={advance}>{pending?'Сохраняем…':label}</Button>{error&&<p role="alert">{error}</p>}</div>;
}
