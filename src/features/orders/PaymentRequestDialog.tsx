'use client';

import {useRef,useState} from 'react';
import {useRouter} from 'next/navigation';
import {Button,ContextNote,Dialog,Select,StatusTag,Textarea} from '@/components/ui';
import {GuideHelpButton} from '@/features/studio/guides/GuideHelpButton';
import {copyPaymentLink} from '@/lib/payments/copy';
import {paymentMessage,paymentMoney,paymentTitle,type PaymentNotice} from '@/lib/payments/messages';
import {existingPaymentLink,getPaymentQuote,preparePaymentRequest,remindPayment,type PaymentQuote} from './payment-actions';

const stages={deposit:'Предоплата',full:'Полная оплата',balance:'Остаток',delivery:'Доставка',refund:'Возврат'};
const requestStatus:Record<string,string>={
  sent:'Запрос отправлен',
  queued:'Запрос в очереди Telegram',
  sending:'Доставка запроса уточняется',
  uncertain:'Telegram не подтвердил доставку запроса',
  failed:'Telegram отклонил запрос. Ссылку можно передать покупателю отдельно.',
  superseded:'Ссылка больше недоступна',
};
const reminderStatus:Record<string,string>={
  sent:'Напоминание отправлено',
  queued:'Напоминание в очереди Telegram',
  sending:'Доставка напоминания уточняется',
  uncertain:'Telegram не подтвердил доставку напоминания',
  failed:'Telegram отклонил напоминание',
  cooldown:'Следующее напоминание можно отправить через час после предыдущего.',
  previous_uncertain:'Доставка предыдущего напоминания не подтверждена. Ссылку можно передать покупателю отдельно.',
  request_not_sent:'Сначала отправьте запрос оплаты.',
  telegram_unavailable:'Telegram мастерской отключён. Ссылку можно передать покупателю отдельно.',
  link_changed:'Ссылка изменилась. Скопируйте действующую ссылку и передайте её покупателю отдельно.',
  superseded:'Платёж изменился. Напоминание не отправлено.',
  unavailable:'Действующая ссылка недоступна. Проверьте статус платежа.',
};

type Operation='request'|'prepare'|'copy'|'reminder';

export function PaymentRequestDialog({order,configured,initialQuote,initialNotices}:{order:string;configured:boolean;initialQuote:PaymentQuote;initialNotices:PaymentNotice[]}){
  const router=useRouter();
  const [open,setOpen]=useState(false),[loading,setLoading]=useState(false),[busy,setBusy]=useState<Operation|null>(null);
  const [quote,setQuote]=useState<PaymentQuote|null>(null),[notices,setNotices]=useState<PaymentNotice[]>([]);
  const [purpose,setPurpose]=useState(''),[note,setNote]=useState(''),[error,setError]=useState(''),[feedback,setFeedback]=useState(''),[link,setLink]=useState('');
  const inFlight=useRef(false),attempt=useRef<{signature:string;key:string}|null>(null),reminderKeys=useRef(new Map<string,string>());
  const choice=quote?.options.find(option=>option.purpose===purpose);
  const request=notices.find(notice=>notice.request&&notice.request_id===choice?.request_id);
  const reminder=notices.find(notice=>notice.reminder&&notice.request_id===choice?.request_id);
  const preview=choice?paymentMessage({...choice,message:choice.request_id?choice.message:note},'buyer'):null;
  const canSend=configured&&choice&&(!choice.request_id||choice.confirmation_url&&!request);
  const canCopy=!!(choice?.request_id&&choice.confirmation_url);
  const waitingForReminder=reminder&&['queued','sending','uncertain'].includes(reminder.state);
  const cooling=reminder?.cooldown;
  const canRemind=configured&&canCopy&&request?.state==='sent'&&!waitingForReminder&&!cooling;
  const canRequest=initialQuote.options.some(option=>!option.request_id||option.confirmation_url&&!initialNotices.some(notice=>notice.request_id===option.request_id&&notice.request));
  const title=!configured?'Условия оплаты':canRequest?'Запросить оплату':'Действия с оплатой';

  async function show(){
    attempt.current=null;reminderKeys.current.clear();
    setOpen(true);setLoading(true);setError('');setFeedback('');setLink('');setQuote(null);setNotices([]);
    try{
      const result=await getPaymentQuote(order);
      if(result.error||!result.quote){setError(result.error??'Не удалось загрузить доступные платежи.');return;}
      setQuote(result.quote);setNotices(result.notices);
      setPurpose(result.quote.options[0]?.purpose??'');setNote(result.quote.options[0]?.message??'');
    }catch{setError('Не удалось загрузить доступные платежи. Откройте окно ещё раз.');}
    finally{setLoading(false);}
  }

  async function run(operation:Operation){
    if(!choice||!quote||inFlight.current)return;
    inFlight.current=true;setBusy(operation);setError('');setFeedback('');setLink('');
    try{
      if(operation==='copy'&&choice.request_id){
        const result=await existingPaymentLink(order,choice.request_id);
        if(result.error||!result.url){setError(result.error??'Ссылка недоступна.');return;}
        if(await copyPaymentLink(result.url))setFeedback('Ссылка скопирована.');
        else{setFeedback('Откройте ссылку ниже и скопируйте адрес.');setLink(result.url);}
      }else if(operation==='reminder'&&choice.request_id){
        let key=reminderKeys.current.get(choice.request_id);
        if(!key){key=crypto.randomUUID();reminderKeys.current.set(choice.request_id,key);}
        const result=await remindPayment(order,choice.request_id,key);
        if(result.error)setError(result.error);
        else{
          if(result.notices)setNotices(result.notices);
          setFeedback(reminderStatus[result.delivery??'']??'Проверьте состояние напоминания.');
          if(result.delivery&&!['queued','sending','uncertain'].includes(result.delivery))reminderKeys.current.delete(choice.request_id);
        }
        router.refresh();
      }else if(operation==='request'||operation==='prepare'){
        const message=choice.request_id?choice.message??'':note;
        const signature=JSON.stringify([choice.purpose,choice.stage,quote.terms_version,message]);
        if(attempt.current?.signature!==signature)attempt.current={signature,key:crypto.randomUUID()};
        const result=await preparePaymentRequest(order,choice.purpose,choice.stage,quote.terms_version,message,attempt.current.key,operation==='request',choice.amount_minor,choice.request_id);
        if(result.error||!result.url||!result.id){setError(result.error??'Ссылка ещё недоступна.');return;}
        setQuote({...quote,options:quote.options.map(option=>option.purpose===choice.purpose
          ?{...option,request_id:result.id,state:'pending',message:result.note,confirmation_url:result.url}:option)});
        setNotices(result.notices);
        if(operation==='prepare')setFeedback('Ссылка готова. Теперь её можно скопировать.');
        else if(!result.notices.some(notice=>notice.request&&notice.request_id===result.id))setFeedback('Проверьте состояние запроса. Ссылка уже доступна для копирования.');
        router.refresh();
      }
    }catch{setError('Ответ не получен. Проверьте состояние операции перед повтором.');}
    finally{inFlight.current=false;setBusy(null);}
  }

  return <>
    <Button variant={canRequest&&configured?'primary':'secondary'} onClick={show}>{title}</Button>
    <Dialog open={open} onClose={()=>{if(!busy)setOpen(false);}} title={title}>
      <div className="payment-request-dialog">
        {!configured&&<ContextNote title="ЮKassa ещё не подключена" description="Здесь можно проверить условия и текст. Ссылка станет доступна после подключения."/>}
        {loading?<p role="status">Проверяем условия заказа…</p>:choice&&preview?<>
          <header><strong>{paymentTitle(choice.title)}</strong><p>{choice.number} · {choice.buyer}</p></header>
          {(quote?.options.length??0)>1&&<Select label="Назначение платежа" value={purpose} disabled={!!busy}
            onChange={event=>{setPurpose(event.target.value);setNote(quote?.options.find(option=>option.purpose===event.target.value)?.message??'');setFeedback('');setError('');setLink('');}}>
            {quote?.options.map(option=><option key={option.purpose} value={option.purpose}>{stages[option.stage]}</option>)}
          </Select>}
          <div className="payment-request-amount" data-guide="payment-amount"><span>{stages[choice.stage]} к оплате</span><strong>{paymentMoney(choice.amount_minor)}</strong><small>По согласованным условиям заказа</small></div>
          {configured&&canSend&&<GuideHelpButton guide="payment"/>}
          {!choice.request_id&&<Textarea data-guide="payment-message" label="Сообщение покупателю (необязательно)" maxLength={1000} value={note} disabled={!!busy} onChange={event=>setNote(event.target.value)}/>}
          {(canSend||!choice.request_id)&&<div data-guide="payment-preview"><p className="order-hint">Как увидит покупатель</p><div className="payment-message-preview">{preview.note&&<p>{preview.note}</p>}<strong>{preview.heading}</strong><p>{preview.body}</p><small>{preview.footer}</small><div className="payment-preview-button">{preview.button} ↗</div></div></div>}
          <div aria-live="polite">
            {request?.state==='sent'?<StatusTag tone="success">{requestStatus.sent}</StatusTag>
              :request&&<p className="order-hint">{requestStatus[request.state]}</p>}
            {!canCopy&&choice.request_id&&!request&&<p className="order-hint">Проверьте состояние платежа. Действующая ссылка пока недоступна.</p>}
            {!feedback&&reminder&&<p className="order-hint">{reminderStatus[reminder.state]}</p>}
          </div>
          {canSend&&<Button data-guide="payment-send" disabled={!!busy} onClick={()=>void run('request')}>{busy==='request'?'Проверяем доставку…':'Отправить запрос в Telegram'}</Button>}
          {configured&&!choice.request_id&&<Button variant="quiet" disabled={!!busy} onClick={()=>void run('prepare')}>{busy==='prepare'?'Готовим ссылку…':'Подготовить ссылку без отправки'}</Button>}
          {canCopy&&<Button variant="secondary" disabled={!!busy} onClick={()=>void run('copy')}>Скопировать ссылку</Button>}
          {canRemind&&<div className="order-form">
            <p className="order-hint">Покупатель получит отдельное сообщение с той же ссылкой. Напоминать можно не чаще раза в час.</p>
            <Button variant="quiet" disabled={!!busy} onClick={()=>void run('reminder')}>{busy==='reminder'?'Проверяем доставку…':'Напомнить об оплате'}</Button>
          </div>}
          {cooling&&!waitingForReminder&&<p className="order-hint">{reminderStatus.cooldown}</p>}
          {link&&<a href={link} className="ui-text-link" target="_blank" rel="noopener noreferrer">Открыть ссылку ↗</a>}
        </>:!error&&<ContextNote title="Сейчас нечего запрашивать" description="Доступная сумма появится после согласования условий или стоимости доставки."/>}
        {error&&<p role="alert" className="order-error">{error}</p>}
        {feedback&&<p role="status">{feedback}</p>}
      </div>
    </Dialog>
  </>;
}
