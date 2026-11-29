import Link from 'next/link';
import { PageHeading } from "@/components/ui";
import {StudioShell} from "@/features/studio/Shell";
import {requirePermission} from "@/features/studio/session";
import {ordersList,checkoutSettings} from '@/features/orders/data';
import {OrdersList} from '@/features/orders/OrdersList';
import {canAccess} from '@/features/studio/permissions';
export default async function OrdersPage() {
  const staff=await requirePermission("orders");const [orders,settings]=await Promise.all([ordersList(),checkoutSettings()]);
  return <StudioShell active="orders"><PageHeading title="Заказы" />{settings.released&&canAccess(staff.role,staff.permissions,'customers')&&<p><Link href="/studio/orders/new" className="store-primary-link">Добавить заказ</Link></p>}{!settings.enabled&&<p className="order-hint">Приём заказов из магазина пока закрыт.</p>}<OrdersList studio orders={orders}/></StudioShell>;
}
