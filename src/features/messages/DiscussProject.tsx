import {ContextNote} from '@/components/ui';
export function DiscussProject({chatBot,enabled}:{chatBot:string|null;enabled:boolean}){
  if(!enabled||!chatBot||!/^[a-zA-Z0-9_]{5,32}$/.test(chatBot))return null;
  return <ContextNote title="Обсудим вашу идею" description="Напишите мастеру в Telegram или заполните заявку ниже. Условия согласуем до создания заказа." action={<a className="store-primary-link" href={'https://t.me/'+chatBot+'?start=custom'} target="_blank" rel="noopener noreferrer">Написать в Telegram</a>}/>;
}
