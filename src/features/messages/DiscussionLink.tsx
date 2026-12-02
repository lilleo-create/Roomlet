import Link from 'next/link';
import {createRoomletClient} from '@/lib/supabase/server';
export async function DiscussionLink({order,project}:{order?:string;project?:string}){
 const db=await createRoomletClient(),r=await db.rpc('roomlet_chat_status');
 if(!r.data?.enabled)return null;
 return <Link className="store-primary-link" target="_blank" rel="noopener noreferrer" href={'https://t.me/'+r.data.bot_username+'?start='+(order?'order_'+order:'project_'+project)}>Обсудить {order?'заказ':'проект'} в Telegram</Link>;
}
