'use client';
import {useState,useTransition} from 'react';
import {useRouter} from 'next/navigation';
import {Button,Input,StatusTag} from '@/components/ui';
import {connectChat} from './actions';
export type ChatConnection={enabled:boolean;group_name:string;group_id:string|null;verified_at:string|null;notification_thread?:string|null;topic_errors?:number};
export function ConnectionForm({connection}:{connection:ChatConnection}){
  const [group,setGroup]=useState(connection.group_id??''),[thread,setThread]=useState(connection.notification_thread??''),[error,setError]=useState(''),[saved,setSaved]=useState(false),[pending,start]=useTransition();const router=useRouter();
  function save(enabled:boolean){setError('');setSaved(false);start(async()=>{const r=await connectChat(group,enabled,thread);if(r.error)setError(r.error);else{setSaved(true);router.refresh();}});}
  return <section className="ws-form"><div className="ws-setting-row" data-guide="integration-telegram"><span><strong>Переписка через Telegram</strong><small>{connection.enabled?connection.group_name:'Отдельная тема для каждого заказа и индивидуального проекта.'}</small></span><StatusTag tone={connection.enabled?'success':'neutral'}>{connection.enabled?'Подключено':'Не подключено'}</StatusTag></div>
  <p className="ws-note">В теме выберите «Ответить» на сообщении покупателя — ответ придёт ему в личный чат. Обычные сообщения остаются внутри команды. В Telegram можно присылать вложения до 20 МБ, из Studio — отвечать текстом.</p>
  <details className="ws-disclosure" open={!connection.enabled}><summary>{connection.enabled?'Изменить подключение':'Подключить группу'}</summary><div className="ws-form-fields"><Input label="Номер закрытой группы" placeholder="-100…" value={group} onChange={e=>setGroup(e.target.value)} disabled={pending}/><Input label="Номер темы «Уведомления»" placeholder="Оставьте пустым, чтобы создать" value={thread} onChange={e=>setThread(e.target.value)} disabled={pending}/><p className="ws-note">Добавьте @roomlet_shop_bot администратором с правом управления темами. После проверки покупатели смогут писать мастерской. Историю видят участники группы и команда с доступом к сообщениям.</p><Button disabled={pending||!group.trim()} onClick={()=>save(true)}>{pending?'Проверяем…':'Проверить и подключить'}</Button>{connection.enabled&&<Button disabled={pending} variant="quiet" onClick={()=>save(false)}>Отключить переписку</Button>}</div></details>
  {!!connection.topic_errors&&<p role="alert" className="ws-error">Не удалось подтвердить создание одной из тем. Повторно она не создаётся, чтобы избежать дубля. Проверьте темы Telegram и обратитесь к администратору.</p>}{error&&<p role="alert" className="ws-error">{error}</p>}{saved&&<p role="status">Подключение сохранено.</p>}</section>;
}
