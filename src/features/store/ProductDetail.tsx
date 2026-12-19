"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Check, ShoppingBag } from "lucide-react";
import { Button, ObjectNumber } from "@/components/ui";
import {Checkout} from "@/features/orders/Checkout";
import {readyOrderNotice,type BuyerContact,type CheckoutSettings} from "@/features/orders/model";
import { ProductPrice } from "./ProductPrice";
import { track } from "@/lib/analytics";
import { ImageGallery } from "./ImageGallery";
import { FavoriteButton, ProductStatus } from "./ProductCard";
import { useCatalogVisit } from "./CatalogVisit";
import type { Product } from "./products";
import { lineKey, type PurchaseMode, useStore } from "./StoreProvider";

export function ProductDetail({ product,settings,owner,contact }: { product:Product;settings:CheckoutSettings;owner:boolean;contact:BuyerContact|null }) {
  const { addLine, cart, demo } = useStore();
  const visit = useCatalogVisit()?.visit;
  const fromCatalog = visit?.slug === product.slug;
  const preferMade = fromCatalog && visit.availability === "made" && product.made;
  const [mode, setMode] = useState<PurchaseMode>(product.ready && !preferMade ? "ready" : "made");
  const line = { slug: product.slug, mode, window: mode === "made" ? "" : null };
  const inCart = cart.some(item => lineKey(item) === lineKey(line));
  const readyNotice = readyOrderNotice(settings, demo, !!product.demo);
  function add() {
    addLine(line);
    track("add_to_cart", { product: product.slug, mode });
  }
  return <div className="store-product-page">
    <Link href="/catalog" className="store-back"><ArrowLeft size={16} /> Каталог</Link>
    <div className="store-product-layout">
      <ImageGallery product={product} />
      <div className="store-product-info">
        <div className="store-product-title"><h1>{product.title}</h1><FavoriteButton product={product} /></div>
        <div className="store-product-id"><ProductStatus product={product} /><ObjectNumber value={"№ " + product.number} /></div>
        {(product.status !== "active" || mode==="made") && <p className="store-detail-price">{product.made && mode === "made" && <span className="store-small">Ориентировочная цена </span>}<ProductPrice product={product} /></p>}
        {product.ready && product.made && <fieldset className="store-methods"><legend>Способ заказа</legend>
            {([["ready", "Готовый экземпляр"], ["made", "Изготовление под заказ"]] as const).map(([v, label]) =>
              <label key={v}><input type="radio" name="purchase-mode" value={v} checked={mode === v} onChange={() => { setMode(v); }} />{label}</label>)}
          </fieldset>}

        {product.made && mode === "made" && <div className="store-booking">
            <Checkout products={[product]} settings={settings} contact={contact} manufacture={product} ownerSandbox={owner && (!settings.enabled || !!product.demo)}/></div>}
        <p className="store-description">{product.description}</p>
        <dl className="store-specs"><div><dt>Категория</dt><dd>{product.category}</dd></div>{product.dimensions && <div><dt>Размеры</dt><dd>{product.dimensions}</dd></div>}{product.scale && <div><dt>Масштаб</dt><dd>{product.scale}</dd></div>}{product.material && <div><dt>Материалы</dt><dd>{product.material}</dd></div>}</dl>
      </div>
    </div>
    {product.status === "active" && mode==="ready" && <aside className="store-purchase-bar" aria-label="Добавление в корзину">
      <small>{readyNotice}</small>
      <div><ProductPrice product={product} />
      {inCart ? <Link className="store-primary-link" href="/cart"><Check size={17} />В корзине <ArrowRight size={16} /></Link>
        : <Button onClick={add}><ShoppingBag size={18} />В корзину</Button>}</div>
    </aside>}
  </div>;
}
