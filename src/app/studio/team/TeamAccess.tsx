"use client";
import {useActionState} from 'react';
import Link from 'next/link';
import {Button,Input} from '@/components/ui';
import {findTeamAccount,type TeamLookup} from './actions';
export function TeamAccess(){
  const [state,action,pending]=useActionState(findTeamAccount,{} as TeamLookup);
  return <><form className="rs-team-form" action={action}>
    <Input label="Roomlet ID, Telegram ID или почта" name="identifier" autoComplete="off" maxLength={254} required hint="Идентификатор есть в настройках профиля участника. Почта должна быть подтверждена."/>
    <Button type="submit" disabled={pending}>{pending?'Ищем…':'Найти участника'}</Button>
  </form>{state.error&&<p role="alert">{state.error}</p>}
  {state.accounts&&<ul className="rs-team-members" aria-label="Найденные участники">{state.accounts.map(account=><li key={account.user_id}>
    <div><strong>{account.display_name||account.email||'Пользователь Roomlet'}</strong>
      {account.telegram_username&&<span>@{account.telegram_username}</span>}
      <span>Roomlet ID: {account.user_id}</span>{account.telegram_id&&<span>Telegram ID: {account.telegram_id}</span>}
      {account.email&&<span>{account.email}</span>}</div>
    <Link className="ui-text-link" href={'/studio/team/'+account.user_id}>Управлять доступом</Link>
  </li>)}</ul>}</>;
}
