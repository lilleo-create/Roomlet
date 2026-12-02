'use client';
import {useState,useTransition} from 'react';
import {useRouter} from 'next/navigation';
import {Button,Input,StatusTag} from '@/components/ui';
import {connectChat} from './actions';
export type ChatConnection={enabled:boolean;group_name:string;group_id:string|null;verified_at:string|null};
export function ConnectionForm({connection}:{connection:ChatConnection}){
  const [group,setGroup]=useState(connection.group_id??''),[error,setError]=useState(''),[saved,setSaved]=useState(false),[pending,start]=useTransition();const router=useRouter();
  function save(enabled:boolean){setError('');setSaved(false);start(async()=>{const r=await connectChat(group,enabled);if(r.error)setError(r.error);else{setSaved(true);router.refresh();}});}
  return <section className="ws-form"><div className="ws-setting-row"><span><strong>Переписка через Telegram</strong><small>{connection.enabled?connection.group_name:'Покупатель пишет боту, вы отвечаете из группы или Studio.'}</small></span><StatusTag tone={connection.enabled?'success':'neutral'}>{connection.enabled?'Подключено':'Не подключено'}</StatusTag></div>
  <p className="ws-note">Ответьте на сообщение бота в закрытой группе — ответ придёт покупателю. Для ответа из группы привяжите свой Telegram в профиле Roomlet; нужны права общения с покупателями. Сейчас поддерживаются текстовые сообщения.</p>
  <details className="ws-disclosure" open={!connection.enabled}><summary>{connection.enabled?'Изменить подключение':'Подключить группу'}</summary><div className="ws-form-fields"><Input label="Номер закрытой группы" placeholder="-100…" value={group} onChange={e=>setGroup(e.target.value)} disabled={pending}/><p className="ws-note">Добавьте @roomlet_shop_bot в группу. После проверки покупатели смогут писать мастерской. Историю видят участники группы и команда с доступом к сообщениям.</p><Button disabled={pending||!group.trim()} onClick={()=>save(true)}>{pending?'Проверяем…':'Проверить и подключить'}</Button>{connection.enabled&&<Button disabled={pending} variant="quiet" onClick={()=>save(false)}>Отключить переписку</Button>}</div></details>
  {error&&<p role="alert" className="ws-error">{error}</p>}{saved&&<p role="status">Подключение сохранено.</p>}</section>;
}
