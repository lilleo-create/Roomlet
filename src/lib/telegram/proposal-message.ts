export type ProposalMessageData={
  kind?:'terms'|'delivery';
  is_test?:boolean;
  notice_id?:string;
  version?:number;
  note?:string;
  sketches?:unknown[];
  order_id:string|null;
  project_id:string|null;
  title:string;
  price_minor:number;
  currency:string;
  ready_date?:string;
  deposit_percent?:number;
};

export function proposalMessage(data:ProposalMessageData,siteUrl:string|undefined){
  const amount=new Intl.NumberFormat('ru-RU',{
    style:'currency',currency:data.currency,minimumFractionDigits:data.price_minor%100?2:0,
    maximumFractionDigits:2,
  }).format(data.price_minor/100);
  const date=(data.ready_date??'').split('-').reverse().join('.');
  const deposit=data.deposit_percent===0?'Без предоплаты':`Предоплата: ${data.deposit_percent}%`;
  const plain=(data.kind==='delivery'?`Мастер предложил доставку\n\n${data.title}\nСтоимость доставки: ${amount}\n\nПодтвердите стоимость здесь или напишите, что хотите изменить. Оплата доставки станет доступна после подтверждения.`:`Мастер предложил условия\n\n${data.title}\nСтоимость: ${amount}\nГотовность: ${date}\n${deposit}${data.note?'\n\n'+data.note:''}${data.sketches?.length?'\n\nЭскизы входят в эту версию условий. Просмотрите их перед подтверждением.':''}\n\nПодтвердите условия здесь или напишите, что хотите изменить.`)+(data.is_test?'\n\nТестовое согласование · реальные заказы не изменяются.':'');
  const text=plain.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/^([^\n]+)/,'<b>$1</b>');
  const parse_mode='HTML' as const;
  let origin:URL;
  try{origin=new URL(siteUrl??'');}catch{return {text,parse_mode};}
  if(origin.protocol!=='https:'||origin.username||origin.password)return {text,parse_mode};

  const path=data.order_id?`/profile/orders/${data.order_id}`:'/profile/projects';
  const accept=new URL(path,origin);
  if(data.project_id)accept.searchParams.set('project',data.project_id);
  accept.hash=data.order_id?'order-terms':`project-${data.project_id}`;
  const view={text:data.order_id?'Посмотреть заказ':'Посмотреть проект',web_app:{url:origin.origin+'/mini?next='+encodeURIComponent(accept.pathname+accept.search)}};
  const actionable=typeof data.notice_id==='string'&&/^[a-f0-9-]{36}$/.test(data.notice_id)&&Number.isSafeInteger(data.version)&&data.version!>0;
  return {text,parse_mode,reply_markup:{inline_keyboard:actionable?[
    [{text:data.kind==='delivery'?'Подтверждаю доставку':'Подтверждаю условия',callback_data:'agree:a:'+data.notice_id}],
    [{text:'Предложить изменения',callback_data:'agree:c:'+data.notice_id}],
    [view],
  ]:[[view]]}};
}
