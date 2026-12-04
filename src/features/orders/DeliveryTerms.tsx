'use client';
import {useRef,useState,useTransition} from 'react';
import {useRouter} from 'next/navigation';
import {Button,ContextNote} from '@/components/ui';
import {acceptDeliveryTerms} from './payment-actions';
import {money,type Order} from './model';

export function DeliveryTerms({order,studio=false}:{order:Order;studio?:boolean}){
 const router=useRouter(),[busy,start]=useTransition(),[error,setError]=useState(''),[confirmedVersion,setConfirmedVersion]=useState(0);
 const attempt=useRef<{version:number;key:string}|null>(null),locked=useRef(false);
 const version=order.delivery_proposal_version??0;
 const confirmed=confirmedVersion===version;
 if(!version||order.delivery_cost_minor==null||['cancelled','delivered'].includes(order.status))return null;
 const accepted=(order.delivery_accepted_version??0)===version;
 if(accepted)return <ContextNote title="Доставка согласована" description={'Стоимость '+money(order.delivery_cost_minor,order.currency)+' подтверждена покупателем и оплачивается отдельно от изделия.'}/>;
 function accept(){
  if(locked.current)return;locked.current=true;
  if(attempt.current?.version!==version)attempt.current={version,key:crypto.randomUUID()};
  const key=attempt.current.key;
  start(async()=>{setError('');try{
   const result=await acceptDeliveryTerms(order.id,version,key);
   if(result.error)setError(result.error);else{setConfirmedVersion(version);router.refresh();}
  }catch{setError('Ответ не получен. Повторите подтверждение этих условий.');}finally{locked.current=false;}});
 }
 return <div className="order-form" id="delivery-terms">
  <ContextNote title={studio?'Ожидается согласование доставки':'Стоимость доставки'} description={studio
   ?'Покупатель проверяет стоимость '+money(order.delivery_cost_minor,order.currency)+'. Запрос оплаты доставки станет доступен после подтверждения.'
   :'Мастер предложил '+money(order.delivery_cost_minor,order.currency)+'. Подтверждение сохранит эту стоимость; оплата доставки производится отдельно от изделия.'}/>
  {!studio&&!confirmed&&<><Button disabled={busy} onClick={accept}>{busy?'Подтверждаем…':'Подтвердить доставку'}</Button><p className="order-hint">Если хотите изменить условия, напишите мастеру в обсуждении этого заказа в Telegram.</p></>}
  {confirmed&&<p role="status">Условия доставки подтверждены.</p>}{error&&<p role="alert">{error}</p>}
 </div>;
}
