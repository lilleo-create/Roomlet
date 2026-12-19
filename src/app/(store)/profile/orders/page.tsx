import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { PageHeading } from "@/components/ui";
import { OrderHistory } from "@/features/profile/OrderHistory";
import { isDemoCatalog, loadCatalog } from "@/features/store/catalog-data";
import {readAccount} from '@/features/profile/session';
import {ordersList} from '@/features/orders/data';
import {OrdersList} from '@/features/orders/OrdersList';

export default async function ProfileOrders() {
  const demo = (await isDemoCatalog());
  const account=demo?null:await readAccount();
  return <section className="store-page store-narrow profile-subpage">
    <Link href="/profile" className="store-back"><ArrowLeft size={16} aria-hidden /> Мой профиль</Link>
    <PageHeading title="Мои заказы" description={demo ? "Демо-заявки хранятся на этом устройстве. Мастер их не получает." : undefined} />
    {!demo&&account&&<Link className="ui-text-link" href="/profile/projects">Мои индивидуальные проекты</Link>}
    {demo?<OrderHistory products={await loadCatalog()}/>:account?<OrdersList orders={await ordersList(account.id)}/>:<><p>Войдите, чтобы увидеть свои заказы.</p><Link className="store-primary-link" href="/profile/login?next=%2Fprofile%2Forders">Войти</Link></>}
  </section>;
}
