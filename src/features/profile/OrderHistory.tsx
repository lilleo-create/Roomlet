"use client";

import Link from "next/link";
import { ArrowRight, ChevronRight, Package, PencilRuler } from "lucide-react";
import { Photo } from "@/components/Photo";
import { EmptyState } from "@/components/ui";
import { lineKey, useStore } from "@/features/store/StoreProvider";
import { findProduct, type Product } from "@/features/store/products";
import { fullDay, validDate } from "@/features/booking/calendar";
import { useClock } from "@/features/booking/useClock";

export function OrderHistory({ products }: { products: Product[] }) {
  const { orders, briefs,ready,loadError } = useStore();
  const clock = useClock();
  const dateTime = clock && new Intl.DateTimeFormat("ru-RU", { dateStyle: "medium", timeZone: clock.timeZone });
  const time = clock && new Intl.DateTimeFormat("ru-RU", {timeStyle:"short", timeZone:clock.timeZone});
  if (!orders.length&&!briefs.length&&(!ready||loadError))return <p role="status">{loadError||"Загружаем заказы…"}</p>;
  if (!orders.length && !briefs.length) return <EmptyState variant="orders" title="Ваша история только начинается"
    description="Здесь будут появляться ваши заказы и индивидуальные проекты"
    action={<Link href="/catalog" className="store-primary-link">Смотреть каталог <ArrowRight size={18} aria-hidden /></Link>} />;
  return <div className="store-requests">
    {orders.map(order => <article className="store-request" key={order.id}>
      <header>
        <h2>Заявка № {order.id.slice(0, 6).toUpperCase()}</h2>
        {dateTime && Number.isFinite(Date.parse(order.date)) &&
          <time dateTime={order.date}>{dateTime.format(new Date(order.date)).replace(/\sг\.$/,'')} · {time?.format(new Date(order.date))}</time>}
      </header>
      {order.lines.map(line => {
        const product = findProduct(products, line.slug);
        const info = <>
          <span className="request-photo" aria-hidden="true">{product?.media[0]
            ? <Photo photo={{...product.media[0],alt:""}} sizes="80px"/>
            : <Package strokeWidth={1.4}/>}</span>
          <span className="request-body">
            <strong>{product?.title || "Изделие недоступно"}</strong>
            <span>{line.mode === "ready" ? "Готовый экземпляр" : line.window || "Под заказ"}</span>
            {order.lines.length === 1 && order.method && <span>{order.method}</span>}
          </span>
          {product && <ChevronRight size={17} aria-hidden/>}
        </>;
        return product ? <Link key={lineKey(line)} className="request-item" href={`/product/${line.slug}`}>{info}</Link>
          : <div key={lineKey(line)} className="request-item">{info}</div>;
      })}
      {order.lines.length > 1 && order.method && <p>{order.method}</p>}
    </article>)}
    {briefs.length > 0 && <section className="request-projects">
      <h2>Индивидуальные проекты</h2>
      {briefs.map(brief => <article className="store-request request-item" key={brief.id}>
        <div className="request-photo"><PencilRuler strokeWidth={1.4} aria-hidden/></div>
        <div className="request-body">
          <strong>{brief.idea}</strong>
          {brief.budget && <span>Бюджет {brief.budget} ₽</span>}
          {brief.deadline && <span>Желаемый срок — {validDate(brief.deadline) ? fullDay(brief.deadline) : brief.deadline}</span>}
          {brief.reference && <span>Референс — {brief.reference}</span>}
        </div>
      </article>)}
    </section>}
  </div>;
}
