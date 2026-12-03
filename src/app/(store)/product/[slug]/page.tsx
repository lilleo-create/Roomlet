import {readAccount} from "@/features/profile/session";
import {checkoutSettings} from "@/features/orders/data";
import { notFound } from "next/navigation";
import { ProductDetail } from "@/features/store/ProductDetail";
import { loadCatalog } from "@/features/store/catalog-data";
import { ViewEvent } from "@/features/store/ViewEvent";

export default async function ProductPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const [[product], settings, account] = await Promise.all([loadCatalog({ slug, limit: 1 }),checkoutSettings(),readAccount()]);
  if (!product) notFound();
  return <><ViewEvent name="product_view" slug={slug} /><ProductDetail key={slug} product={product} settings={settings} owner={account?.role==="owner"} contact={account?{name:account.name,phone:account.contactPhone,email:account.contactEmail||account.email,telegram:account.telegramLinked}:null} /></>;
}
