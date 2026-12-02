import {notFound,redirect} from 'next/navigation';
import {PageHeading} from '@/components/ui';
import {StudioShell} from '@/features/studio/Shell';
import {requirePermission} from '@/features/studio/session';
import {MessagesWorkspace,type Conversation,type ChatMessage} from '@/features/messages/MessagesWorkspace';
import '@/features/messages/messages.css';
export default async function MessagesPage({searchParams}:{searchParams:Promise<{id?:string;order?:string;project?:string;p?:string;q?:string;reply?:string}>}){
 const {supabase,role}=await requirePermission('customers'),params=await searchParams;if(params.order||params.project){const linked=await supabase.rpc('roomlet_chat_link',{p_order:params.order??null,p_project:params.project??null});if(linked.error||!linked.data)notFound();redirect('/studio/messages?id='+linked.data);}const {id}=params;const page=Math.max(1,Math.min(100000,Number(params.p)||1)),offset=(Math.trunc(page)-1)*100,q=(params.q??'').slice(0,100),unanswered=params.reply==='1';
 let query=supabase.from('conversations').select('id,display_name,context_title,order_id,project_id,telegram_chat_id,last_text,updated_at,needs_reply').or('topic_requested.eq.true,and(order_id.is.null,project_id.is.null)').order('updated_at',{ascending:false}).order('id');
 if(q)query=query.ilike('display_name','%'+q.replace(/[%_]/g,'\\$&')+'%');if(unanswered)query=query.eq('needs_reply',true);
 const [list,config]=await Promise.all([query.range(offset,offset+100),supabase.rpc('roomlet_chat_status')]);
 if(list.error||config.error)throw Error('Не удалось загрузить сообщения.');
 let selected:Conversation|undefined;let messages:ChatMessage[]=[];let hasEarlier=false;
 if(id){if(!/^[a-f0-9-]{36}$/i.test(id))notFound();const [conversation,history]=await Promise.all([supabase.from('conversations').select('id,display_name,context_title,order_id,project_id,telegram_chat_id,last_text,updated_at,needs_reply').eq('id',id).maybeSingle(),supabase.from('conversation_messages').select('id,direction,body,attachment,created_at,delivery').eq('conversation_id',id).order('created_at',{ascending:false}).order('id',{ascending:false}).range(offset,offset+100)]);if(conversation.error||history.error)throw Error('Не удалось загрузить переписку.');if(!conversation.data)notFound();selected=conversation.data;hasEarlier=history.data.length>100;messages=history.data.slice(0,100).reverse() as ChatMessage[];}
 return <StudioShell active="more"><PageHeading title="Сообщения" description="Вопросы покупателей и обсуждения проектов."/><MessagesWorkspace conversations={list.data.slice(0,100)} q={q} unanswered={unanswered} selected={selected} messages={messages} hasEarlier={hasEarlier} enabled={config.data?.enabled===true} manager={role!=='maker'}/><nav className="inventory-pages" aria-label="Страницы переписки">{page>1&&<a href={'?'+new URLSearchParams({...(id?{id}:{}),q,reply:unanswered?'1':'0',p:String(page-1)})}>{id?'Более новые сообщения':'Назад'}</a>}{(id?hasEarlier:list.data.length>100)&&<a href={'?'+new URLSearchParams({...(id?{id}:{}),q,reply:unanswered?'1':'0',p:String(page+1)})}>{id?'Предыдущие сообщения':'Далее'}</a>}</nav></StudioShell>;
}
