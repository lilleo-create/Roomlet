'use client';
import {useRef,useState} from 'react';
import {useRouter} from 'next/navigation';
import {Button,ContextNote,Dialog,Select,Textarea} from '@/components/ui';
import {getPaymentQuote,preparePaymentRequest} from './payment-actions';
import {copyPaymentLink} from '@/lib/payments/copy';
import {paymentMessage,paymentMoney,paymentTitle,type PaymentMessageData} from '@/lib/payments/messages';
type Option=PaymentMessageData&{purpose:string;request_id:string|null;state?:string;confirmation_url?:string|null};
type Quote={terms_version:number;options:Option[]};
const labels:Record<string,string>={deposit:'Предоплата',full:'Полная оплата',balance:'Остаток',delivery:'Доставка'};
export function PaymentRequestDialog({order,configured}:{order:string;configured:boolean}){
 const router=useRouter(),[open,setOpen]=useState(false),[loading,setLoading]=useState(false),[busy,setBusy]=useState(false),[quote,setQuote]=useState<Quote|null>(null),[purpose,setPurpose]=useState(''),[note,setNote]=useState(''),[error,setError]=useState(''),[feedback,setFeedback]=useState(''),[link,setLink]=useState('');
 const locked=useRef(false),attempt=useRef<{signature:string;key:string}|null>(null);
 const choice=quote?.options.find(o=>o.purpose===purpose),preview=choice?paymentMessage({...choice,message:choice.request_id?choice.message:note},'buyer'):null;
 async function show(){attempt.current=null;setOpen(true);setLoading(true);setError('');setFeedback('');setLink('');setQuote(null);try{const result=await getPaymentQuote(order);if(result.error)setError(result.error);else{const q=result.quote as Quote;setQuote(q);setPurpose(q.options[0]?.purpose??'');setNote(q.options[0]?.message??'');}}catch{setError('Не удалось загрузить доступные платежи. Откройте окно ещё раз.');}finally{setLoading(false);}}
 async function submit(send:boolean){if(!choice||!quote||locked.current)return;locked.current=true;setBusy(true);setError('');setFeedback('');const message=choice.request_id?choice.message??'':note,signature=JSON.stringify([choice.purpose,choice.stage,quote.terms_version,message]);if(attempt.current?.signature!==signature)attempt.current={signature,key:crypto.randomUUID()};try{
  const result=await preparePaymentRequest(order,choice.purpose,choice.stage,quote.terms_version,message,attempt.current.key,send,choice.amount_minor,choice.request_id);
  if(result.error)setError(result.error);else if(result.url){setLink(result.url);setQuote(q=>q?{...q,options:q.options.map(o=>o.purpose===choice.purpose?{...o,request_id:result.id??null,message:result.note??message,confirmation_url:result.url}:o)}:q);if(send)setFeedback(result.delivery==='sent'?'Запрос оплаты доставлен в Telegram.':result.delivery==='failed'?'Telegram не принял сообщение. Скопируйте ссылку и передайте покупателю.':['sending','uncertain'].includes(result.delivery??'')?'Доставка уточняется. Автоматический повтор не выполняется; ссылка сохранена.':'Запрос сохранён в очереди Telegram. Ссылка уже доступна для копирования.');else{try{if(!await copyPaymentLink(result.url))throw Error('Clipboard unavailable');setFeedback('Ссылка скопирована.');}catch{setFeedback('Ссылка готова. Откройте её ниже и скопируйте адрес.');}}router.refresh();}
 }catch{setError('Ответ не получен. Повтор использует прежний запрос.');}finally{locked.current=false;setBusy(false);}}
 return <><Button onClick={show}>{configured?"Запросить оплату":"Посмотреть условия оплаты"}</Button><Dialog open={open} onClose={()=>{if(!busy)setOpen(false);}} title="Запросить оплату"><div className="payment-request-dialog">{!configured&&<ContextNote title="ЮKassa ещё не подключена" description="Можно проверить условия и текст. Отправка запроса и создание ссылки станут доступны после подключения."/>}
  {loading?<p role="status">Проверяем условия заказа…</p>:choice&&preview?<><header><strong>{paymentTitle(choice.title)}</strong><p>{choice.number} · {choice.buyer}</p></header>
  <Select label="Назначение платежа" value={purpose} disabled={busy} onChange={e=>{setPurpose(e.target.value);setNote(quote?.options.find(o=>o.purpose===e.target.value)?.message??'');setFeedback('');setLink('');}}>{quote?.options.map(o=><option key={o.purpose} value={o.purpose}>{labels[o.stage]}{o.stage==='deposit'&&o.deposit_minor*2===o.total_minor?' 50%':''}</option>)}</Select>
  <div className="payment-request-amount"><span>К оплате</span><strong>{paymentMoney(choice.amount_minor)}</strong><small>Рассчитано по условиям заказа</small></div>
  <Textarea label="Сообщение покупателю (необязательно)" maxLength={1000} value={choice.request_id?choice.message??'':note} disabled={busy||!!choice.request_id} onChange={e=>setNote(e.target.value)}/>
  {choice.request_id&&<p className="order-hint">Используем существующий платёж. Уже подготовленное сообщение сохраняется, повторная отправка не создаст дубль.</p>}
  <div><p className="order-hint">Как увидит покупатель</p><div className="payment-message-preview">{preview.note&&<p>{preview.note}</p>}<strong>{preview.heading}</strong><p>{preview.body}</p><small>{preview.footer}</small><div className="payment-preview-button">{preview.button} ↗</div></div></div>
  <Button disabled={busy||!configured} onClick={()=>submit(true)}>{busy?'Подготавливаем…':'Отправить в Telegram'}</Button><Button variant="quiet" disabled={busy||!configured} onClick={()=>submit(false)}>Скопировать ссылку</Button>
  {link&&<a href={link} className="ui-text-link" target="_blank" rel="noopener noreferrer">Открыть подготовленную ссылку ↗</a>}
  </>:!error&&<ContextNote title="Сейчас нечего запрашивать" description="Сначала согласуйте условия или стоимость доставки. Уже полученные суммы не запрашиваются повторно."/>}
  {error&&<p role="alert" className="order-error">{error}</p>}{feedback&&<p role="status">{feedback}</p>}
 </div></Dialog></>;
}
