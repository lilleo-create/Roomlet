import Link from "next/link";
import { Store, CalendarDays, ClipboardList, LayoutDashboard, LogOut, Package, Menu } from "lucide-react";
import { leaveStudio } from "@/app/studio/actions";
import { requireStaff, type StudioSection } from "./session";
import {studioSections,activeStudioSection} from './navigation';
import {StudioGuides} from './guides/StudioGuides';
import {isGuideId,type GuideProgress} from './guides/model';

const menu = [
  {id:"today", label:"Сегодня", href:"/studio", Icon:LayoutDashboard},
  {id:"calendar", label:"Календарь", href:"/studio/calendar", Icon:CalendarDays},
  {id:"orders", label:"Заказы", href:"/studio/orders", Icon:ClipboardList},
  {id:"products", label:"Изделия", href:"/studio/products", Icon:Package},
  {id:"more", label:"Ещё", href:"/studio/more", Icon:Menu},
];
export async function StudioShell({active, children}: {active: StudioSection; children: React.ReactNode}) {
  const { supabase, user, role, permissions } = await requireStaff();
  const {data, error} = await supabase.from('studio_guide_progress').select('guide_id,status').eq('user_id',user.id);
  const progress: GuideProgress | null = error ? null : {};
  if (progress) for (const {guide_id,status} of data ?? []) {
    if (isGuideId(guide_id) && (status === 'completed' || status === 'skipped')) progress[guide_id] = status;
  }
  const allowed=studioSections(role,permissions);
  const sections=menu.filter(item=>allowed.includes(item.id as typeof allowed[number]));
  return <StudioGuides key={user.id} account={user.id} role={role} permissions={permissions} progress={progress} navigation={<>
    <header className="rs-header">
      <Link href="/studio" className="rs-brand"><span className="rs-logotype">roomlet<span>.</span></span><span className="rs-stamp">Studio</span></Link>
      <div className="rs-header-actions"><Link href="/" aria-label="Вернуться в магазин" title="Вернуться в магазин"><span>Вернуться в магазин</span><Store size={18} aria-hidden="true"/></Link><form action={leaveStudio}><button aria-label="Выйти из Studio" title="Выйти из Studio"><LogOut size={17}/></button></form></div>
    </header>
    <nav className="rs-nav" style={{gridTemplateColumns:`repeat(${sections.length},minmax(0,1fr))`}} aria-label="Мастерская">{sections.map(({id,label,href,Icon}) =>
      <Link href={href} key={id} data-guide={'nav-'+id} aria-current={activeStudioSection(active) === id ? "page" : undefined}><Icon strokeWidth={1.7} size={19} aria-hidden/><span>{label}</span></Link>)}</nav>
    </>}>
    {children}
  </StudioGuides>;
}
