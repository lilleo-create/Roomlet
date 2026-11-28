import { PageHeading, EmptyState } from "@/components/ui";
import {StudioShell} from "@/features/studio/Shell";
import {requirePermission} from "@/features/studio/session";
export default async function OrdersPage() {
  await requirePermission("orders");
  return <StudioShell active="orders"><PageHeading title="Заказы" /><EmptyState variant="orders" title="Приём заказов пока закрыт" /></StudioShell>;
}
