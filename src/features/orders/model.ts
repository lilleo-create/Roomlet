export const orderStatuses = {requested:'На рассмотрении',confirmed:'Подтверждён',in_progress:'В работе',ready:'Готов к передаче',delivered:'Завершён',cancelled:'Отменён'};
export type Order = {
 workflow_kind?:'ready'|'made'|'custom'|null;proposal_state?:'discussion'|'offered'|'changes'|'accepted'|null;proposal_version?:number;wishes?:string;
 sandbox_plan_version?:number|null;made?:boolean;has_plan?:boolean;has_refund?:boolean;active_request?:boolean;
 payment_sandbox?:boolean;delivery_cost_minor?:number|null;
 delivery_proposal_version?:number;delivery_accepted_version?:number;
 item_titles?:string|null;
 photo?:{src:string;alt:string};
 id:string;number:number;is_test:boolean;status:keyof typeof orderStatuses;order_origin:'store'|'manual';customer_id:string|null;assigned_to:string|null;
 currency:string;total_minor:number;deposit_minor:number;paid_minor:number;delivery_paid_minor:number;needs_review:boolean;
 production_status:string;payment_status:string;delivery_status:string;payment_due_at:string|null;
 ready_date:string|null;handover_date:string|null;desired_date:string|null;created_at:string;
 contact:{name:string;phone:string;email:string};delivery:{method:string;address:string;comment:string};
 terms:{timezone:string;packaging_included:boolean;reserve_hours:number;payment_hours:number};terms_version:number;
};
export type OrderItem={id:string;product_id?:string|null;title_snapshot:string;kind:string;quantity:number;unit_price_minor:number;details_snapshot:Record<string,unknown>};
export type Payment={id:string;kind:string;purpose:string;amount_minor:number;created_at:string;note:string};
export type OrderEvent={id:number;kind:string;created_at:string;internal:boolean;payload:Record<string,unknown>};
export type CheckoutSettings={made_enabled?:boolean;ready_enabled?:boolean;released:boolean;enabled:boolean;test_allowed:boolean;courier:boolean;pickup:boolean;zone:string;timezone:string};
export function readyOrderNotice(settings: CheckoutSettings, demo: boolean, demoProduct: boolean) {
 if (demo) return 'Демо · без покупки и оплаты';
 if (demoProduct) return settings.test_allowed ? 'Только тестовый заказ' : 'Демонстрационное изделие · покупка недоступна';
 if (!settings.enabled || settings.ready_enabled === false) return 'Приём заказов закрыт · можно сохранить в корзине';
 if (!settings.pickup && !settings.courier) return 'Получение пока недоступно';
 return 'Сначала мастер подтвердит наличие. Оплата позже.';
}

export function deliveryNotice({pickup,courier}: CheckoutSettings) {
 if (!courier) return pickup ? 'Получение — самовывоз.' : 'Получение пока недоступно.';
 return (pickup ? 'Самовывоз или курьер.' : 'Доставка курьером.') + ' Доставка оплачивается отдельно после согласования.';
}

export type BuyerContact={name:string;phone:string;email:string;telegram:boolean};
export const money=(value:number,currency:string)=>new Intl.NumberFormat('ru-RU',{style:'currency',currency,minimumFractionDigits:value%100?2:0,maximumFractionDigits:2}).format(value/100);
export function minor(value:string){const normalized=value.trim().replace(',','.');if(!/^\d{1,10}(\.\d{1,2})?$/.test(normalized))return null;const [whole,fraction='']=normalized.split('.');const n=Number(whole)*100+Number(fraction.padEnd(2,'0'));return n>0&&Number.isSafeInteger(n)?n:null;}
export const eventLabels:Record<string,string>={sandbox_plan:'Подтверждён тестовый план',sandbox_start:'Проверено начало изготовления',sandbox_ready:'Подтверждена тестовая готовность',sandbox_complete:'Завершена тестовая передача',terms_offered:'Мастер предложил условия',terms_changes:'Покупатель предложил изменения',terms_accepted:'Покупатель подтвердил условия',requested:'Заказ отправлен',manual_created:'Заказ добавлен мастером',confirm:'Условия подтверждены',payment:'Платёж записан',assign:'Изменён ответственный',start:'Изготовление начато',ready:'Заказ готов',complete:'Получение подтверждено',cancel:'Заказ отменён',note:'Заметка мастерской',reservation_expired:'Срок резерва истёк',payment_test_created:'Создан заказ для тестовой оплаты',payment_requested:'Создан запрос в ЮKassa',online_payment:'ЮKassa подтвердила оплату',online_refund:'ЮKassa подтвердила возврат',delivery_price_offered:'Предложена стоимость доставки',delivery_price_agreed:'Согласована стоимость доставки',payment_test_reviewed:'Проверены тестовые условия после истечения резерва'};

export type SandboxStep='plan'|'start'|'ready'|'complete';
export function proposalAmounts(total:number,percent:number,paid:number){
 const deposit=Math.ceil(total*percent/100);
 return {deposit,beforeWork:Math.max(0,deposit-paid),beforeHandover:Math.max(0,total-Math.max(deposit,paid)),overpaid:Math.max(0,paid-total)};
}
export function hasSmallPayment(total:number,percent:number,paid:number){
 const {beforeWork,beforeHandover}=proposalAmounts(total,percent,paid);
 return [beforeWork,beforeHandover].some(amount=>amount>0&&amount<100);
}
export const smallPaymentHint='Каждая сумма к оплате в тестовой ЮKassa должна быть не меньше 1 ₽. Измените цену или долю предоплаты.';
export const sandboxSteps:Record<string,SandboxStep|undefined>={sandbox_plan:'plan',sandbox_start:'start',sandbox_ready:'ready',sandbox_complete:'complete'};
export function orderNext(order:Order){
 const next=(group:'attention'|'waiting'|'working'|'completed',text:string,action:string='none')=>({group,text,action});
 if(order.status==='delivered'||order.status==='cancelled')return next('completed',order.status==='delivered'?(order.payment_sandbox?'Тестовая передача завершена':'Передан покупателю'):'Заказ отменён');
 const terms=order.workflow_kind==='made'||order.workflow_kind==='custom';
 if(terms){
  if(order.proposal_state==='offered')return next('waiting','Покупатель проверяет условия','await_terms');
  if(order.proposal_state!=='accepted'||order.needs_review)return next('attention',order.proposal_state==='changes'?'Покупатель предложил изменения':order.needs_review?'Нужно обновить условия':'Согласовать условия','offer');
 }
 if(order.needs_review)return next('attention','Проверить условия','review');
 if(order.status==='requested')return next('attention','Проверить наличие и условия','confirm');
 const manufactured=order.made??(terms||order.production_status!=='none');
 if(order.paid_minor<order.deposit_minor || order.status==='ready'&&order.paid_minor<order.total_minor){
  if(order.has_refund)return next('attention','Проверить расчёты после возврата','payments');
  if(order.payment_sandbox&&!order.active_request)return next('attention','Запросить оплату','payments');
  return next('waiting',order.paid_minor<order.deposit_minor&&order.deposit_minor<order.total_minor?'Ожидается предоплата':'Ожидается оплата','payments');
 }
 if(terms&&order.payment_sandbox){
  if(order.status==='ready')return next('attention','Завершить тестовую передачу','sandbox_complete');
  if(order.sandbox_plan_version!==order.proposal_version)return next('attention','Подтвердить тестовый план','sandbox_plan');
  if(order.status==='in_progress')return next('working','Подтвердить тестовую готовность','sandbox_ready');
  return next('attention','Проверить начало изготовления','sandbox_start');
 }
 if(order.status==='ready')return next('attention','Подтвердить передачу','complete');
 if(order.status==='in_progress')return next('working','Завершить изготовление','ready');
 if(!manufactured)return next('attention','Подготовить к передаче','ready');
 if(order.payment_sandbox)return next('attention','Проверить тестовый платёж','payments');
 if(!order.has_plan)return next('attention','Запланировать изготовление','plan');
 return next('attention','Начать изготовление','start');
}
