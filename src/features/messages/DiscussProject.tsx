import Link from 'next/link';
import {createRoomletClient} from '@/lib/supabase/server';
import {ContextNote} from '@/components/ui';
export async function DiscussProject(){
  const db=await createRoomletClient();const r=await db.rpc('roomlet_chat_status');
  if(r.error)throw Error('Не удалось проверить связь с мастерской.');
  if(!r.data?.enabled||!r.data.bot_username)return null;
  return <ContextNote title="Обсудим вашу идею" description="Напишите мастеру в Telegram. Ответ придёт в переписку с ботом — выбирать время встречи не нужно." action={<Link className="store-primary-link" href={'https://t.me/'+r.data.bot_username+'?start=discuss'} target="_blank" rel="noopener noreferrer">Обсудить проект</Link>}/>;
}
