import Link from 'next/link';
import {PageHeading} from '@/components/ui';
import {StudioShell} from '@/features/studio/Shell';
import {requirePermission} from '@/features/studio/session';
import {checkoutSettings} from '@/features/orders/data';
import {loadCatalog} from '@/features/store/catalog-data';
import {ManualOrder} from '@/features/orders/ManualOrder';
export default async function Page(){await requirePermission('orders');await requirePermission('customers');const settings=await checkoutSettings();return <StudioShell active="orders"><Link href="/studio/orders" className="store-back">← Заказы</Link><PageHeading title="Новый заказ"/>{settings.released?<ManualOrder products={await loadCatalog()}/>:<p>Добавление заказов станет доступно после запуска приёма.</p>}</StudioShell>;}
