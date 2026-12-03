import {OrderFilters} from '@/features/orders/OrderFilters';
import Link from 'next/link';
import { PageHeading } from "@/components/ui";
import {StudioShell} from "@/features/studio/Shell";
import {requirePermission} from "@/features/studio/session";
import {searchStudioOrders,checkoutSettings} from '@/features/orders/data';
import {OrdersList} from '@/features/orders/OrdersList';
import {canAccess} from '@/features/studio/permissions';
export default async function OrdersPage({searchParams}:{searchParams:Promise<{q?:string;filter?:string;page?:string}>}) {
  const params=await searchParams;const q=(params.q??'').slice(0,100),filter=['active','completed','requested','confirmed','in_progress','ready','delivered','cancelled','review','overdue','payment','planning'].includes(params.filter??'')?params.filter!:'active',page=Math.max(1,Math.min(100000,Number(params.page)||1));
  const staff=await requirePermission("orders");const [result,settings]=await Promise.all([searchStudioOrders(q,filter,Math.trunc(page)),checkoutSettings()]);
  return <StudioShell active="orders"><PageHeading title="Заказы" description="Управляйте заказами от первого обращения до передачи изделия." />{settings.released&&canAccess(staff.role,staff.permissions,'customers')&&<p><Link href="/studio/orders/new" className="store-primary-link">Добавить заказ</Link></p>}{staff.role==='owner'&&<p><Link className="ui-text-link" href="/studio/payments/test">Проверка тестовой оплаты</Link></p>}<OrderFilters q={q} filter={filter} canPlan={canAccess(staff.role,staff.permissions,'calendar')}/><nav className="order-list-tabs" aria-label="Списки заказов" data-guide="orders-tabs"><Link aria-current={filter!=='completed'?'page':undefined} href="?filter=active">Активные</Link><Link aria-current={filter==='completed'?'page':undefined} href="?filter=completed">Завершённые</Link></nav><OrdersList studio serverFiltered hasFilter={!!q||filter!=='active'} orders={result.orders}/>{result.pages>1&&<nav className="order-pagination" aria-label="Страницы заказов">{result.page>1&&<Link href={'?'+new URLSearchParams({q,filter,page:String(result.page-1)})}>Назад</Link>}<span>{result.page} / {result.pages} · {result.total} заказов</span>{result.page<result.pages&&<Link href={'?'+new URLSearchParams({q,filter,page:String(result.page+1)})}>Далее</Link>}</nav>}{!settings.enabled&&<p className="order-hint order-closed-note">Приём новых заказов пока закрыт.</p>}</StudioShell>;
}
