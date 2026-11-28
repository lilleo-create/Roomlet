'use client';
import Link from 'next/link';
import {useActionState,useState} from 'react';
import {ArrowLeft,Check,Minus} from 'lucide-react';
import {Button,Dialog} from '@/components/ui';
import {canAccess,makerPermissions,permissionLabels,teamRoleLabels,type StudioRole,type Permission} from '@/features/studio/permissions';
import {changeMemberAccess,type AccessResult} from './actions';
export type Member={user_id:string;display_name:string;member_role:StudioRole;permissions:string[];updated_at:string};
export function MemberAccess({member}:{member:Member}){
  const [role,setRole]=useState(member.member_role),[permissions,setPermissions]=useState(member.permissions),[open,setOpen]=useState(false);
  const [state,action,pending]=useActionState(changeMemberAccess,{} as AccessResult);
  const dirty=role!==member.member_role||(role==='maker'&&[...permissions].sort().join()!==[...member.permissions].sort().join());
  const name=member.display_name||'Участник Roomlet';
  return <section className="team-access"><Link href="/studio/team" className="team-back"><ArrowLeft size={16}/>Команда</Link>
    <header className="team-person"><span className="team-avatar" aria-hidden>{name[0].toUpperCase()}</span><div><h1>{name}</h1><p>Участник мастерской</p></div></header>
    {member.member_role==='owner'?<p className="team-owner-note">Владелец мастерской. Изменение владения недоступно в этом разделе.</p>:<fieldset className="team-roles" disabled={pending}><legend>Уровень доступа</legend>
      {(['admin','maker','customer'] as const).map(value=><label key={value}><input type="radio" name="member-role" value={value} checked={role===value} onChange={()=>{setRole(value);setPermissions(value==='maker'?(member.member_role==='maker'?member.permissions:[...makerPermissions]):[]);}}/><strong>{teamRoleLabels[value]}</strong><span>{value==='admin'?'Полное управление мастерской, кроме полномочий владельца.':value==='maker'?'Работа в рамках выбранных разрешений.':'Без доступа к Studio.'}</span></label>)}
    </fieldset>}
    <section className="team-permissions"><h2>Разрешения</h2><ul>{(Object.entries(permissionLabels) as [Permission,string][]).map(([key,label])=>{
      const editable=role==='maker'&&makerPermissions.includes(key as typeof makerPermissions[number]);
      return <li key={key}>{editable?<label><span>{label}</span><input type="checkbox" aria-label={label} checked={permissions.includes(key)} onChange={e=>setPermissions(p=>e.target.checked?[...p,key]:p.filter(x=>x!==key))}/></label>:<><span>{label}</span>{canAccess(role,permissions,key)?<Check size={17} aria-label="Доступно"/>:<Minus size={17} aria-label="Недоступно"/>}</>}</li>;
    })}</ul>{role==='maker'&&<p className="team-hint">Мастеру доступны только выбранные разделы. Финансы, настройки и управление командой закрыты.</p>}</section>
    {state.error&&<p role="alert">{state.error}</p>}
    {member.member_role!=='owner'&&<Button disabled={!dirty||pending} onClick={()=>setOpen(true)}>Сохранить изменения</Button>}
    <Dialog open={open&&!state.success} onClose={()=>{if(!pending)setOpen(false);}} title="Изменить доступ участника?">
      {state.error&&<p role="alert">{state.error}</p>}
      <p>{name} получит уровень «{teamRoleLabels[role]}». {role==='customer'?'Доступ к Studio будет закрыт. Личный кабинет и данные сохранятся.':'Новые права начнут действовать сразу.'}</p>
      <form action={action}><input type="hidden" name="id" value={member.user_id}/><input type="hidden" name="role" value={role}/><input type="hidden" name="expected" value={member.member_role}/><input type="hidden" name="version" value={member.updated_at}/><input type="hidden" name="confirmed" value="yes"/>{permissions.map(p=><input type="hidden" key={p} name="permissions" value={p}/>)}
        <div className="team-confirm"><Button type="button" variant="secondary" disabled={pending} onClick={()=>setOpen(false)}>Отмена</Button><Button type="submit" disabled={pending}>{pending?'Сохраняем…':'Подтвердить'}</Button></div></form>
    </Dialog>
  </section>;
}
