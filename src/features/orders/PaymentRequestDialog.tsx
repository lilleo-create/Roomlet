'use client';

import {useRef,useState} from 'react';
import {useRouter} from 'next/navigation';
import {Button,ContextNote,Dialog,Select,StatusTag,Textarea} from '@/components/ui';
import {GuideHelpButton} from '@/features/studio/guides/GuideHelpButton';
import {copyPaymentLink} from '@/lib/payments/copy';
import {paymentMessage,paymentMoney,paymentNoticeActions,paymentTitle,selectedPaymentPurpose,type PaymentNotice} from '@/lib/payments/messages';
import {existingPaymentLink,preparePaymentRequest,remindPayment,type PaymentQuote} from './payment-actions';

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
  original_link_unknown:'Для этого более раннего запроса напоминание недоступно. Действующую ссылку можно скопировать.',
  link_changed:'Ссылка изменилась. Скопируйте действующую ссылку и передайте её покупателю отдельно.',
  superseded:'Платёж изменился. Напоминание не отправлено.',
  unavailable:'Действующая ссылка недоступна. Проверьте статус платежа.',
};

type Operation='request'|'prepare'|'copy'|'reminder';

export function PaymentRequestDialog({order,configured,quote,notices,open,onOpenChange}:{order:string;configured:boolean;quote:PaymentQuote;notices:PaymentNotice[];open:boolean;onOpenChange:(open:boolean)=>void}){
  const router=useRouter();
  const [busy,setBusy]=useState<Operation|null>(null),[drafts,setDrafts]=useState<Record<string,string>>({});
  const [purpose,setPurpose]=useState(''),[error,setError]=useState(''),[feedback,setFeedback]=useState(''),[link,setLink]=useState('');
  const inFlight=useRef(false),attempt=useRef<{signature:string;key:string}|null>(null);
  const reminderKeys=useRef(new Map<string,{key:string;previousNotice?:string}>());
  const choice=selectedPaymentPurpose(quote.options,purpose);
  if(open&&purpose&&!choice){setPurpose('');setError('');setFeedback('');setLink('');}
  const note=choice?drafts[choice.purpose]??choice.message??'':'';
  const canCopy=!!(choice?.request_id&&choice.confirmation_url);
  const {request,reminder,waitingForReminder,cooling,canRemind}=paymentNoticeActions(notices,choice?.request_id,canCopy);
  const preview=choice?paymentMessage({...choice,message:choice.request_id?choice.message:note},'buyer'):null;
  const canSend=configured&&choice&&(!choice.request_id||choice.confirmation_url&&!request);
  const canRequest=quote.options.some(option=>!option.request_id||option.confirmation_url&&!notices.some(notice=>notice.request_id===option.request_id&&notice.request));
  const title=!configured?'Условия оплаты':canRequest?'Запросить оплату':'Действия с оплатой';

  function show(){
    attempt.current=null;reminderKeys.current.clear();
    setPurpose(quote.options[0]?.purpose??'');setDrafts({});setError('');setFeedback('');setLink('');
    onOpenChange(true);
    router.refresh();
  }

  async function run(operation:Operation){
    if(!choice||inFlight.current)return;
    inFlight.current=true;setBusy(operation);setError('');setFeedback('');setLink('');
    try{
      if(operation==='copy'&&choice.request_id){
        const result=await existingPaymentLink(order,choice.request_id);
        if(result.error||!result.url){setError(result.error??'Ссылка недоступна.');return;}
        if(await copyPaymentLink(result.url))setFeedback('Ссылка скопирована.');
        else{setFeedback('Откройте ссылку ниже и скопируйте адрес.');setLink(result.url);}
      }else if(operation==='reminder'&&choice.request_id){
        let current=reminderKeys.current.get(choice.request_id);
        if(!current||current.previousNotice!==reminder?.id){
          current={key:crypto.randomUUID(),previousNotice:reminder?.id};
          reminderKeys.current.set(choice.request_id,current);
        }
        const result=await remindPayment(order,choice.request_id,current.key);
        if(result.error)setError(result.error);
        else if(!result.id&&result.delivery!=='cooldown')setFeedback(reminderStatus[result.delivery??'']??'Проверьте состояние напоминания.');
        router.refresh();
      }else if(operation==='request'||operation==='prepare'){
        const message=choice.request_id?choice.message??'':note;
        const signature=JSON.stringify([choice.purpose,choice.stage,quote.terms_version,message]);
        if(attempt.current?.signature!==signature)attempt.current={signature,key:crypto.randomUUID()};
        const result=await preparePaymentRequest(order,choice.purpose,choice.stage,quote.terms_version,message,attempt.current.key,operation==='request',choice.amount_minor,choice.request_id);
        if(result.error)setError(result.error);
        else if(operation==='prepare')setFeedback('Ссылка готова. Теперь её можно скопировать.');
        router.refresh();
      }
    }catch{setError('Ответ не получен. Проверьте состояние операции перед повтором.');}
    finally{inFlight.current=false;setBusy(null);}
  }

  return <>
    {quote.options.length>0&&<Button variant={canRequest&&configured?'primary':'secondary'} onClick={show}>{title}</Button>}
    <Dialog open={open} onClose={()=>{if(!busy)onOpenChange(false);}} title={title}>
      <div className="payment-request-dialog">
        {!configured&&<ContextNote title="ЮKassa ещё не подключена" description="Здесь можно проверить условия и текст. Ссылка станет доступна после подключения."/>}
        {(quote.options.length>1||!choice&&quote.options.length>0)&&<Select label="Назначение платежа" value={choice?.purpose??''} disabled={!!busy}
            onChange={event=>{setPurpose(event.target.value);setFeedback('');setError('');setLink('');}}>
            {!choice&&<option value="" disabled>Выберите назначение</option>}
            {quote.options.map(option=><option key={option.purpose} value={option.purpose}>{stages[option.stage]}</option>)}
        </Select>}
        {choice&&preview?<>
          <header><strong>{paymentTitle(choice.title)}</strong><p>{choice.number} · {choice.buyer}</p></header>
          <div className="payment-request-amount" data-guide="payment-amount"><span>{stages[choice.stage]} к оплате</span><strong>{paymentMoney(choice.amount_minor)}</strong><small>По согласованным условиям заказа</small></div>
          {configured&&canSend&&<GuideHelpButton guide="payment"/>}
          {!choice.request_id&&<Textarea data-guide="payment-message" label="Сообщение покупателю (необязательно)" maxLength={1000} value={note} disabled={!!busy}
            onChange={event=>{const message=event.target.value;setDrafts(previous=>({...previous,[choice.purpose]:message}));}}/>}
          {(canSend||!choice.request_id)&&<div data-guide="payment-preview"><p className="order-hint">Как увидит покупатель</p><div className="payment-message-preview">{preview.note&&<p>{preview.note}</p>}<strong>{preview.heading}</strong><p>{preview.body}</p><small>{preview.footer}</small><div className="payment-preview-button">{preview.button} ↗</div></div></div>}
          <div aria-live="polite">
            {request?.state==='sent'?<StatusTag tone="success">{requestStatus.sent}</StatusTag>
              :request&&<p className="order-hint">{requestStatus[request.state]}</p>}
            {!canCopy&&choice.request_id&&!request&&<p className="order-hint">Проверьте состояние платежа. Действующая ссылка пока недоступна.</p>}
            {reminder&&<p className="order-hint">{reminderStatus[reminder.state]}</p>}
            {canCopy&&request?.reminder_link==='unknown'&&<p className="order-hint">{reminderStatus.original_link_unknown}</p>}
            {canCopy&&request?.reminder_link==='changed'&&<p className="order-hint">{reminderStatus.link_changed}</p>}
          </div>
          {canSend&&<Button data-guide="payment-send" disabled={!!busy} onClick={()=>void run('request')}>{busy==='request'?'Проверяем доставку…':'Отправить запрос в Telegram'}</Button>}
          {configured&&!choice.request_id&&<Button variant="quiet" disabled={!!busy} onClick={()=>void run('prepare')}>{busy==='prepare'?'Готовим ссылку…':'Подготовить ссылку без отправки'}</Button>}
          {canCopy&&<Button variant="secondary" disabled={!!busy} onClick={()=>void run('copy')}>Скопировать ссылку</Button>}
          {configured&&canRemind&&<div className="order-form">
            <p className="order-hint">Покупатель получит отдельное сообщение с той же ссылкой. Напоминать можно не чаще раза в час.</p>
            <Button variant="quiet" disabled={!!busy} onClick={()=>void run('reminder')}>{busy==='reminder'?'Проверяем доставку…':'Напомнить об оплате'}</Button>
          </div>}
          {cooling&&!waitingForReminder&&<p className="order-hint">{reminderStatus.cooldown}</p>}
          {link&&link===choice.confirmation_url&&<a href={link} className="ui-text-link" target="_blank" rel="noopener noreferrer">Открыть ссылку ↗</a>}
        </>:quote.options.length>0?<ContextNote title="Выбранный платёж изменился" description="Выберите доступное назначение, чтобы продолжить."/>:<ContextNote title="Сейчас нечего запрашивать" description="Доступная сумма появится после согласования условий или стоимости доставки."/>}
        {error&&<p role="alert" className="order-error">{error}</p>}
        {feedback&&choice&&<p role="status">{feedback}</p>}
      </div>
    </Dialog>
  </>;
}
