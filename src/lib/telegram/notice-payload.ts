import {paymentMessage,type PaymentMessageData} from '../payments/messages.ts';
import type {TelegramPayload} from './communications.ts';
import {proposalMessage,type ProposalMessageData} from './proposal-message.ts';
import {miniAppButton,normalizeNoticeNavigation} from './navigation.ts';

export type NoticePayload=TelegramPayload&{
 payment_payload?:PaymentMessageData;payment_audience?:string;payment_url?:string;
 proposal_payload?:ProposalMessageData;order_id?:string;project_id?:string;bot_username?:string;
};

// Rendering does not send, create or reconcile a payment. Provider links stay external.
export function noticePayload(notice:NoticePayload,origin:string|undefined):TelegramPayload{
 let payload:TelegramPayload=notice;
 if(notice.payment_payload){
  const data=notice.payment_payload,audience=notice.payment_audience==='team'?'team':'buyer';
  const message=paymentMessage(data,audience);
  const payable=audience==='buyer'&&(data.event==='request'||data.event==='reminder');
  const button=message.button?(payable
   ?notice.payment_url?{text:message.button,url:notice.payment_url}:null
   :miniAppButton(message.button,(audience==='team'?'/studio/orders/':'/profile/orders/')+data.order_id,origin,notice.chat_id,notice.bot_username)):null;
  payload={...notice,text:message.html,parse_mode:'HTML',reply_markup:button?{inline_keyboard:[[button]]}:undefined};
 }else if(notice.proposal_payload){
  payload={...notice,...proposalMessage(notice.proposal_payload,origin)};
 }
 return normalizeNoticeNavigation(payload,origin,notice.bot_username);
}
