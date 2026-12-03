'use client';
import {useRef,useState,type FormEvent} from 'react';
import {useRouter} from 'next/navigation';
import Link from 'next/link';
import {Button,Dialog,Input,Textarea} from '@/components/ui';
import {DatePicker} from '@/features/booking/DatePicker';
import {fullDay,todayInStudio} from '@/features/booking/calendar';
import type {Proposal} from '@/features/projects/model';
import {GuideHelpButton} from '@/features/studio/guides/GuideHelpButton';
import {orderProposal} from './actions';
import {CurrentProposalAmounts,DepositChoice} from './DepositChoice';
import {hasSmallPayment,minor,money,type Order} from './model';

export function ProposalSummary({proposal:q,paid}:{proposal:Proposal;paid?:number}){
 const deposit=Math.ceil(q.price_minor*(q.deposit_percent??50)/100);
 return <div className="order-form"><strong>Условия · версия {q.version}</strong><p>{q.note}</p>
  <dl className="order-facts"><div><dt>Итоговая цена</dt><dd>{money(q.price_minor,q.currency)}</dd></div><div><dt>Готовность</dt><dd>{fullDay(q.ready_date)}</dd></div>{q.deposit_percent!=null&&paid==null&&<><div><dt>Предоплата · {q.deposit_percent}%</dt><dd>{money(deposit,q.currency)}</dd></div><div><dt>Перед передачей</dt><dd>{money(q.price_minor-deposit,q.currency)}</dd></div></>}{q.deposit_percent==null&&<div><dt>Предоплата</dt><dd>Не указана в этой версии</dd></div>}</dl>
  {paid!=null&&q.deposit_percent!=null&&<CurrentProposalAmounts total={q.price_minor} paid={paid} percent={q.deposit_percent} currency={q.currency}/>}
  {q.sketch_urls.map((url,i)=><a key={i} href={url} target="_blank" rel="noopener noreferrer">Эскиз {i+1} ↗</a>)}
  {q.change_note&&<p><strong>Пожелание покупателя</strong><br/>{q.change_note}</p>}
 </div>;
}

export function OrderTerms({order,proposals,studio=false,canCalendar=false,initialChanges=false}:{order:Order;proposals:Proposal[];studio?:boolean;canCalendar?:boolean;initialChanges?:boolean}){
 const q=proposals[0],router=useRouter(),busy=useRef(false),attempt=useRef<{payload:string;key:string}|null>(null);
 const [open,setOpen]=useState(false),[changing,setChanging]=useState(initialChanges),[pending,setPending]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState('');
 const [price,setPrice]=useState(String((q?.price_minor??order.total_minor)/100)),[percent,setPercent]=useState(q?.deposit_percent??50),[date,setDate]=useState<string|null>(q?.ready_date??null);
 const untenable=!!order.payment_sandbox&&q?.deposit_percent!=null&&hasSmallPayment(q.price_minor,q.deposit_percent,order.paid_minor);
 const active=!['cancelled','delivered'].includes(order.status),today=todayInStudio(new Date(),order.terms.timezone);
 async function send(action:'offer'|'changes'|'accept',data:Record<string,unknown>){
  if(busy.current)return;busy.current=true;setPending(true);setError('');setMessage('');
  const payload=JSON.stringify([action,order.proposal_version,data]);
  if(attempt.current?.payload!==payload)attempt.current={payload,key:crypto.randomUUID()};
  try{
   const result=await orderProposal(order.id,action,order.proposal_version??0,data,attempt.current.key);
   if(result.error){setError(result.error);return;}
   attempt.current=null;setOpen(false);setChanging(false);setMessage(action==='offer'?'Условия доступны покупателю в карточке заказа.':action==='accept'?'Условия подтверждены.':'Пожелания переданы мастеру.');router.refresh();
  }catch{setError('Ответ не получен. Повторите действие с теми же данными.');}
  finally{busy.current=false;setPending(false);}
 }
 function offer(e:FormEvent<HTMLFormElement>){e.preventDefault();const form=new FormData(e.currentTarget),url=String(form.get('sketch')??'').trim();void send('offer',{price_minor:minor(price),ready_date:date,deposit_percent:percent,note:String(form.get('note')??'').trim(),sketches:url?[url]:[]});}
 return <div className="order-form" id="order-terms">
  {q&&<ProposalSummary proposal={q} paid={order.paid_minor}/>}
  {order.wishes&&<p><strong>Пожелания к изделию</strong><br/>{order.wishes}</p>}
  {studio&&active&&<Button variant={order.proposal_state==='discussion'||order.proposal_state==='changes'||order.needs_review?'primary':'secondary'} onClick={()=>setOpen(true)}>{q?'Изменить условия':'Согласовать условия'}</Button>}
  {!studio&&q&&active&&order.proposal_state==='offered'&&<div className="order-form"><p>{untenable?'Одна из сумм к оплате меньше 1 ₽. Предложите мастеру изменить условия.':'Подтверждение сохранит эту цену, срок и предоплату.'}</p>
   <div className="order-actions"><Button disabled={pending||untenable||q.ready_date<today} onClick={()=>send('accept',{})}>Подтверждаю условия</Button><Button disabled={pending} variant="secondary" onClick={()=>setChanging(true)}>Предложить изменения</Button></div>
   {changing&&<form className="order-form" onSubmit={e=>{e.preventDefault();void send('changes',{note:String(new FormData(e.currentTarget).get('changes'))});}}><Textarea label="Что хотите изменить" name="changes" required maxLength={2000}/><Button type="submit" disabled={pending}>Отправить пожелания</Button></form>}
  </div>}
  {studio&&active&&order.proposal_state==='offered'&&order.payment_sandbox&&<Link className="ui-text-link" href={'/profile/orders/'+order.id}>Открыть подтверждение покупателя</Link>}
  {proposals.length>1&&<details><summary>Предыдущие условия</summary>{proposals.slice(1).map(previous=><ProposalSummary key={previous.id} proposal={previous}/>)}</details>}
  {error&&!open&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
  {studio&&<Dialog open={open} onClose={()=>{if(!pending)setOpen(false);}} title="Согласовать условия"><form className="order-form" onSubmit={offer}>
   <GuideHelpButton guide="terms"/>
   <Textarea name="note" label="Описание работы и изменений" required defaultValue={q?.note??order.wishes} maxLength={3000}/>
   <div data-guide="terms-price"><Input label={'Итоговая цена, '+order.currency} required inputMode="decimal" value={price} onChange={e=>setPrice(e.target.value)}/></div>
   <div data-guide="terms-timing"><DatePicker label="Дата готовности" today={today} min={today} timezone={order.terms.timezone} value={date} onChange={setDate}/>{canCalendar&&<Link href="/studio/calendar" target="_blank" className="ui-text-link">Посмотреть загрузку в календаре ↗</Link>}</div>
   <DepositChoice percent={percent} onChange={setPercent} total={minor(price)??0} currency={order.currency} paid={order.paid_minor} sandbox={order.payment_sandbox}/>
   <details><summary>Добавить эскиз</summary><Input name="sketch" label="Ссылка на эскиз" type="url" pattern="https://.+" maxLength={1500} defaultValue={q?.sketch_urls[0]??''}/></details>
   <p className="order-hint">Покупатель увидит новую версию. Оплата по этим условиям станет доступна после подтверждения.</p>
   {error&&<p role="alert">{error}</p>}<Button type="submit" disabled={pending||!date||!minor(price)||!!order.payment_sandbox&&hasSmallPayment(minor(price)??0,percent,order.paid_minor)}>{pending?'Сохраняем…':'Отправить условия'}</Button>
  </form></Dialog>}
 </div>;
}
