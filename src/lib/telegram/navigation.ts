import type {TelegramPayload} from './communications.ts';
import type {BotButton} from './routing.ts';

const uuid='[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}';
const routes:Record<string,string>={home:'/',catalog:'/catalog',custom:'/custom',profile:'/profile',orders:'/profile/orders',projects:'/profile/projects',settings:'/profile/settings',favorites:'/favorites',studio:'/studio',studio_projects:'/studio/projects'};

// Start parameters carry navigation only. Session verification and page authorization stay unchanged.
export function miniStartPath(value:string|null|undefined):string|null{
 if(!value)return null;
 if(Object.hasOwn(routes,value))return routes[value];
 const match=new RegExp('^(order|project|studio_order|studio_project)_('+uuid+')$').exec(value);
 if(!match)return null;
 const [,kind,id]=match;
 return kind==='order'?'/profile/orders/'+id:kind==='studio_order'?'/studio/orders/'+id:kind==='studio_project'?'/studio/projects#project-'+id:'/profile/projects?project='+id;
}
function startParameter(path:string):string|null{
 const simple=Object.entries(routes).find(([,route])=>route===path);if(simple)return simple[0];
 const match=new RegExp('^/(profile|studio)/orders/('+uuid+')(?:#order-terms)?$').exec(path);
 if(match)return (match[1]==='studio'?'studio_order_':'order_')+match[2];
 const project=new RegExp('^/profile/projects\\?project=('+uuid+')(?:#project-\\1)?$').exec(path);
 if(project)return 'project_'+project[1];
 const studio=new RegExp('^/studio/projects#project-('+uuid+')$').exec(path);return studio?'studio_project_'+studio[1]:null;
}
export function miniDestination(path:string|null|undefined,start?:string|null):string|null{
 const launched=miniStartPath(start);if(launched)return launched;
 return path&&startParameter(path)?path:null;
}
export function miniAppButton(text:string,path:string,origin:string|undefined,chatId:number,botUsername='roomlet_shop_bot'):BotButton|null{
 let site:URL;try{site=new URL(origin??'');}catch{return null;}
 if(site.protocol!=='https:'||site.username||site.password||!path.startsWith('/')||path.startsWith('//'))return null;
 const parameter=startParameter(path);
 if(!parameter)return null;
 if(chatId>0)return {text,web_app:{url:site.origin+'/mini?next='+encodeURIComponent(path)}};
 if(!parameter||!/^[A-Za-z0-9_]{5,32}$/.test(botUsername)||parameter.length>64)return null;
 return {text,url:'https://t.me/'+botUsername+'?startapp='+parameter};
}
export function normalizeNoticeNavigation(payload:TelegramPayload,origin:string|undefined,botUsername?:string):TelegramPayload{
 let site:URL;try{site=new URL(origin??'');}catch{return payload;}
 const markup=payload.reply_markup as {inline_keyboard?:BotButton[][]}|undefined;
 const rows=markup?.inline_keyboard?.map(row=>row.flatMap(button=>{
  if(!button.url&&!button.web_app)return [button];
  let url:URL;try{url=new URL(button.url??button.web_app!.url);}catch{return [button];}
  if(url.origin!==site.origin)return [button];
  const path=url.pathname==='/mini'?url.searchParams.get('next')??'/':url.pathname+url.search+url.hash;
  const replacement=miniAppButton(button.text,path,origin,payload.chat_id,botUsername);return replacement?[replacement]:[];
 })).filter(row=>row.length);
 if(rows?.length)return {...payload,reply_markup:{inline_keyboard:rows}};
 const context=payload as TelegramPayload&{order_id?:string;project_id?:string};
 const path=context.order_id?(payload.chat_id<0?'/studio/orders/':'/profile/orders/')+context.order_id:context.project_id?(payload.chat_id<0?'/studio/projects#project-'+context.project_id:'/profile/projects?project='+context.project_id):null;
 const button=path?miniAppButton(context.order_id?'Посмотреть заказ':'Посмотреть проект',path,origin,payload.chat_id,botUsername):null;
 return {...payload,reply_markup:button?{inline_keyboard:[[button]]}:undefined};
}
