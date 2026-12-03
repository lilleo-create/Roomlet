import Link from 'next/link';
import {Settings,Users,ChevronRight,PencilRuler,MessagesSquare,CircleHelp} from 'lucide-react';
import {StudioShell} from '@/features/studio/Shell';
import {requireStaff} from '@/features/studio/session';
import {canAccess,isManager} from '@/features/studio/permissions';
import {PageHeading} from '@/components/ui';
export default async function MorePage(){
 const {role,permissions}=await requireStaff();
 const settings=isManager(role)||canAccess(role,permissions,'calendar');
 return <StudioShell active="more"><PageHeading title="Ещё"/><p className="rs-more-intro">Управление мастерской</p><nav className="rs-more-list" aria-label="Разделы мастерской">
 {canAccess(role,permissions,'customers')&&<Link href="/studio/messages"><MessagesSquare size={22}/><span><strong>Сообщения</strong><small>Кому нужно ответить</small></span><ChevronRight size={19}/></Link>}
 {settings&&<Link href="/studio/settings"><Settings size={22}/><span><strong>Настройки</strong><small>Рабочее время и условия заказов</small></span><ChevronRight size={19}/></Link>}
 {isManager(role)&&<Link href="/studio/team"><Users size={22}/><span><strong>Команда</strong><small>Участники и права доступа</small></span><ChevronRight size={19}/></Link>}
 {canAccess(role,permissions,'customers')&&<Link href="/studio/projects"><PencilRuler size={22}/><span><strong>Индивидуальные проекты</strong><small>Заявки, эскизы и согласование условий</small></span><ChevronRight size={19}/></Link>}
 <Link href="/studio/help"><CircleHelp size={22}/><span><strong>Помощь</strong><small>Короткие инструкции и подсказки в Studio</small></span><ChevronRight size={19}/></Link></nav></StudioShell>;
}
