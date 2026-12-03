export type Proposal={deposit_percent:number|null;change_note:string|null;id:string;version:number;price_minor:number;currency:string;ready_date:string;planned_minutes:number;note:string;sketch_urls:string[];accepted_at:string|null};
export type ProjectRequest={payment_sandbox?:boolean;id:string;number:number;brief:string;status:string;budget_minor:number|null;desired_date:string|null;reference_urls:string[];contact:{name?:string;phone?:string;email?:string};accepted_version:number|null;order_id:string|null;custom_proposals:Proposal[]};
export const requestStatuses:Record<string,string>={new:'Новая заявка',review:'Ожидает согласования',accepted:'Условия согласованы',declined:'Заявка отклонена',cancelled:'Заявка отменена'};
export function projectError(message:string){
 if(/Minimum test payment/.test(message))return 'Каждая сумма к оплате в тестовой ЮKassa должна быть не меньше 1 ₽. Измените цену или долю предоплаты.';
 if(/Proposal changed/.test(message))return 'Предложение изменилось. Обновите страницу и прочитайте новую версию.';
 if(/Proposal expired/.test(message))return 'Указанный срок уже прошёл. Мастер должен предложить новые условия.';
 if(/Sales are closed/.test(message))return 'Создание заказов пока закрыто. Согласованные условия сохранены.';
 if(/Requests closed/.test(message))return 'Приём индивидуальных заявок пока закрыт.';
 if(/Too many/.test(message))return 'Вы уже отправили несколько заявок. Попробуйте позже.';
 if(/Invalid references/.test(message))return 'Добавьте не больше шести ссылок, начинающихся с https://.';
 if(/contact/.test(message))return 'Укажите имя и телефон или электронную почту для связи.';
 return 'Не удалось сохранить. Обновите страницу и проверьте заполненные поля.';
}
