export type ProposalMessageData={
  order_id:string|null;
  project_id:string|null;
  title:string;
  price_minor:number;
  currency:string;
  ready_date:string;
  deposit_percent:number;
};

export function proposalMessage(data:ProposalMessageData,siteUrl:string|undefined){
  const amount=new Intl.NumberFormat('ru-RU',{
    style:'currency',currency:data.currency,minimumFractionDigits:data.price_minor%100?2:0,
    maximumFractionDigits:2,
  }).format(data.price_minor/100);
  const date=data.ready_date.split('-').reverse().join('.');
  const deposit=data.deposit_percent===0?'Без предоплаты':`Предоплата: ${data.deposit_percent}%`;
  const text=`Мастер предложил условия\n\n${data.title}\nСтоимость: ${amount}\nГотовность: ${date}\n${deposit}\n\nПроверьте условия в профиле Roomlet.`;
  let origin:URL;
  try{origin=new URL(siteUrl??'');}catch{return {text};}
  if(origin.protocol!=='https:'||origin.username||origin.password)return {text};

  const path=data.order_id?`/profile/orders/${data.order_id}`:'/profile/projects';
  const accept=new URL(path,origin);
  if(data.project_id)accept.searchParams.set('project',data.project_id);
  accept.hash=data.order_id?'order-terms':`project-${data.project_id}`;
  const changes=new URL(accept);
  changes.searchParams.set('terms','changes');
  return {text,reply_markup:{inline_keyboard:[
    [{text:'Подтверждаю условия',url:accept.href}],
    [{text:'Предложить изменения',url:changes.href}],
  ]}};
}
