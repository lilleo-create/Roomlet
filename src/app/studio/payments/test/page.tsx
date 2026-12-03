import Link from 'next/link';
import {requireOwner} from '@/features/studio/session';
import {StudioShell} from '@/features/studio/Shell';
import {PaymentAcceptance} from '@/features/orders/PaymentAcceptance';
import {PageHeading} from '@/components/ui';
import '@/features/orders/orders.css';
export default async function Page(){await requireOwner();return <StudioShell active="orders"><Link href="/studio/orders" className="store-back">← Заказы</Link><PageHeading title="Проверка тестовой оплаты" description="Только для владельца. Публичный приём заказов остаётся закрытым."/><PaymentAcceptance/></StudioShell>;}
