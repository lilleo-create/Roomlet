import {createRoomletClient} from '@/lib/supabase/server';
import {ContextNote} from '@/components/ui';
export async function DiscussProject(){
  const db=await createRoomletClient();const r=await db.rpc('roomlet_chat_status');
  if(r.error)throw Error('Не удалось проверить связь с мастерской.');
  if(!r.data?.enabled||!r.data.bot_username)return null;
  return <ContextNote title="Обсудим вашу идею" description="Отправьте заявку ниже. После этого откроется отдельное обсуждение вашего проекта в Telegram."/>;
}
