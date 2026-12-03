import { Button, Input, PageHeading } from "@/components/ui";
import { requireManager } from "@/features/studio/session";
import Link from 'next/link';
import {ChevronRight} from 'lucide-react';
import {teamRoleLabels,type StudioRole} from '@/features/studio/permissions';
import {HistoryTime} from './HistoryTime';
import { StudioShell } from "@/features/studio/Shell";
import { canSendTeamInvites } from "@/features/studio/TeamInvite";
import { inviteMember } from "./actions";
import { TeamAccess } from './TeamAccess';
import "./team.css";

const notices: Record<string, string> = {
  updated: "Доступ участника изменён.",
  invited: "Приглашение передано почтовой службе. После подтверждения почты назначьте роль мастера.",
  registered: "Аккаунт уже зарегистрирован. Ему можно назначить роль мастера по подтверждённой почте.",
  granted: "Доступ мастера открыт.",
  revoked: "Доступ к мастерской отозван.",
  missing: "Аккаунт с таким подтверждённым адресом не найден.",
  email: "Проверьте адрес электронной почты.",
  "mail-unavailable": "Отправка приглашений не настроена.",
  "mail-error": "Отправку подтвердить не удалось. Проверьте настройки отправки почты.",
  "grant-error": "Не удалось назначить мастера. Проверьте права и состояние аккаунта.",
  "revoke-error": "Не удалось отозвать доступ. Обновите список участников.",
};

type Member = { user_id: string; email: string; display_name: string; member_role: StudioRole };
type History={id:number;actor_id:string|null;target_id:string|null;created_at:string;before_value:{role:StudioRole};after_value:{role:StudioRole}};

export default async function TeamPage({ searchParams }: { searchParams: Promise<{ notice?: string }> }) {
  const { supabase } = await requireManager();
  const { data, error } = await supabase.rpc("roomlet_team_members");
  const history=await supabase.rpc('roomlet_team_history');
  const members: Member[] = data ?? [];
  const { notice } = await searchParams;
  const feedback = notice && Object.hasOwn(notices, notice) ? notices[notice] : "";
  return <StudioShell active="team">
    <PageHeading title="Команда" />
    {feedback && <p className="rs-team-message" role="status">{feedback}</p>}
    {error ? <p role="alert">Не удалось загрузить участников. Проверьте подключение и миграцию управления командой.</p> :
      <div className="rs-team">
        <section><h2 data-guide="team-members">Участники</h2><ul className="rs-team-members">
          {members.map(member => <li key={member.user_id}><Link className="team-member-link" href={'/studio/team/'+member.user_id}>
            <span className="team-avatar" aria-hidden>{(member.display_name||member.email||'Р')[0].toUpperCase()}</span>
            <span><strong>{member.display_name || member.email || 'Пользователь Roomlet'}</strong><span>{teamRoleLabels[member.member_role]}</span></span><ChevronRight size={18}/>
          </Link></li>)}
        </ul></section>
        <section><h2 data-guide="team-add">Добавить участника</h2><TeamAccess /></section>
        <section><h2>Пригласить по почте</h2>{canSendTeamInvites() ?
          <form className="rs-team-form" action={inviteMember}>
            <Input label="Почта нового участника" type="email" name="email" autoComplete="off" maxLength={254} required />
            <Button type="submit" variant="secondary">Отправить приглашение</Button>
          </form> : <p>Отправка приглашений пока недоступна. Участник может войти через Telegram и сообщить вам свой идентификатор.</p>}
        </section>
        <section><h2 data-guide="team-history">История доступа</h2>{history.error?<p role="alert">Не удалось загрузить историю.</p>:<ul className="team-history">{(history.data as History[]??[]).map(h=><li key={h.id}><strong>{members.find(m=>m.user_id===h.target_id)?.display_name||h.target_id}</strong><span>{teamRoleLabels[h.before_value.role]} → {teamRoleLabels[h.after_value.role]}{h.before_value.role===h.after_value.role?' · изменены разрешения':''}</span><small><HistoryTime value={h.created_at}/> · {members.find(m=>m.user_id===h.actor_id)?.display_name||h.actor_id||'Серверная операция'}</small></li>)}</ul>}{!history.error&&!history.data?.length&&<p>Изменений доступа пока нет.</p>}</section>
      </div>}
  </StudioShell>;
}
