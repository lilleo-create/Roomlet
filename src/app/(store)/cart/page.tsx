import { loadCatalog } from "@/features/store/catalog-data";
import { CartPage } from "@/features/store/Cart";
import {checkoutSettings} from '@/features/orders/data';
import {readAccount} from '@/features/profile/session';

export default async function Page() {
  const [products,settings,account]=await Promise.all([loadCatalog(),checkoutSettings(),readAccount()]);
  return <CartPage products={products} settings={settings} contact={account?{name:account.name,phone:account.contactPhone,email:account.contactEmail||account.email,telegram:account.telegramLinked}:null}/>;
}
