export const orderStatuses = {requested:'На рассмотрении',confirmed:'Подтверждён',in_progress:'В работе',ready:'Готов к передаче',delivered:'Завершён',cancelled:'Отменён'};
export type Order = {
 payment_sandbox?:boolean;delivery_cost_minor?:number|null;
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
export type CheckoutSettings={released:boolean;enabled:boolean;test_allowed:boolean;courier:boolean;pickup:boolean;zone:string;timezone:string};
export type BuyerContact={name:string;phone:string;email:string;telegram:boolean};
export const money=(value:number,currency:string)=>new Intl.NumberFormat('ru-RU',{style:'currency',currency,minimumFractionDigits:value%100?2:0,maximumFractionDigits:2}).format(value/100);
export function minor(value:string){const normalized=value.trim().replace(',','.');if(!/^\d{1,10}(\.\d{1,2})?$/.test(normalized))return null;const [whole,fraction='']=normalized.split('.');const n=Number(whole)*100+Number(fraction.padEnd(2,'0'));return n>0&&Number.isSafeInteger(n)?n:null;}
export const eventLabels:Record<string,string>={requested:'Заказ отправлен',manual_created:'Заказ добавлен мастером',confirm:'Условия подтверждены',payment:'Платёж записан',assign:'Изменён ответственный',start:'Изготовление начато',ready:'Заказ готов',complete:'Получение подтверждено',cancel:'Заказ отменён',note:'Заметка мастерской',reservation_expired:'Срок резерва истёк',payment_test_created:'Создан заказ для тестовой оплаты',payment_requested:'Создан запрос в ЮKassa',online_payment:'ЮKassa подтвердила оплату',online_refund:'ЮKassa подтвердила возврат',delivery_price_agreed:'Согласована стоимость доставки',payment_test_reviewed:'Проверены тестовые условия после истечения резерва'};

export function orderNext(order:Order){
 if(order.needs_review)return {group:'attention',text:'Нужно проверить условия'};
 if(order.status==='requested')return {group:'attention',text:'Нужно рассмотреть заказ'};
 if(order.status==='confirmed'&&order.paid_minor<order.deposit_minor)return {group:'waiting',text:'Ожидается предоплата'};
 if(order.status==='in_progress')return {group:'working',text:'Изготавливается'};
 if(order.status==='ready')return {group:'attention',text:'Нужно согласовать получение'};
 if(order.status==='confirmed')return {group:'attention',text:order.production_status==='none'?'Можно подготовить к передаче':'Можно начать изготовление'};
 return {group:'completed',text:order.status==='delivered'?'Передан покупателю':'Заказ отменён'};
}
