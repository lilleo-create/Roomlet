import Link from "next/link";
import { ArrowRight, Box, PencilRuler } from "lucide-react";
import { Photo } from "@/components/Photo";
import { FeaturedObject } from "./FeaturedObject";
import { WorkshopCarousel } from "./WorkshopCarousel";
import { availabilityOrder, type Product } from "./products";
import "./home.css";

const materials = {src:"/images/workshop-materials.webp", alt:"Оконная рама, шпон и кисть на столе мастера"};

export function StoreHome({ products, demo = false, customEnabled, composition = "a" }: {
  products: readonly Product[]; demo?: boolean; customEnabled?:boolean; composition?: "a" | "b";
}) {
  const ordered = [...products].sort((a,b) => availabilityOrder(a) - availabilityOrder(b));
  return <div className={`home-composition composition-${composition}`}>
    <FeaturedObject products={ordered} subtitle="Коллекционные миниатюры ручной работы" />
    <nav className="home-collections" aria-label="Коллекции">
      <Link href="/catalog?availability=ready">
        <Box aria-hidden /><span><strong>Готовые миниатюры</strong><small>Выберите из коллекции</small></span><ArrowRight aria-hidden />
      </Link>
      <Link href="/catalog?availability=made">
        <PencilRuler aria-hidden /><span><strong>Создадим на заказ</strong><small>По образцу или вашей идее</small></span><ArrowRight aria-hidden />
      </Link>
    </nav>
    {ordered.length > 0 && <WorkshopCarousel products={ordered} />}
    <section className="home-project">
      {ordered.length > 0 && <div className="home-project-photo"><Photo photo={materials} sizes="(max-width: 760px) 95vw, 45vw" /></div>}
      <div><h2>Индивидуальный проект</h2>
        <p>{demo||customEnabled ? "Расскажите о своей идее — обсудим миниатюру, детали и референсы." : customEnabled===false?"Миниатюра по вашей идее. Приём новых заявок пока закрыт.":"Миниатюра по вашему интерьеру, эскизу или фотографии."}</p>
        <Link href="/custom">{demo||customEnabled ? "Обсудить проект" : "Об индивидуальном заказе"}</Link>
      </div>
    </section>
    {demo && ordered.some(p => p.status === "archive") && <Link className="home-archive" href="/catalog?availability=archive">Архив работ</Link>}
  </div>;
}
