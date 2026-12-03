"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Check, ShoppingBag } from "lucide-react";
import { Button, ObjectNumber } from "@/components/ui";
import {Checkout} from "@/features/orders/Checkout";
import type {BuyerContact,CheckoutSettings} from "@/features/orders/model";
import { ProductPrice } from "./ProductPrice";
import { track } from "@/lib/analytics";
import { ImageGallery } from "./ImageGallery";
import { FavoriteButton, ProductStatus } from "./ProductCard";
import type { Product } from "./products";
import { lineKey, type PurchaseMode, useStore } from "./StoreProvider";

export function ProductDetail({ product,settings,owner,contact }: { product:Product;settings:CheckoutSettings;owner:boolean;contact:BuyerContact|null }) {
  const { addLine, cart, demo } = useStore();
  const [mode, setMode] = useState<PurchaseMode>(product.ready ? "ready" : "made");
  const line = { slug: product.slug, mode, window: mode === "made" ? "" : null };
  const inCart = cart.some(item => lineKey(item) === lineKey(line));
  function add() {
    addLine(line);
    track("add_to_cart", { product: product.slug, mode });
  }
  return <div className="store-product-page">
    <Link href="/catalog" className="store-back"><ArrowLeft size={16} /> Каталог</Link>
    <div className="store-product-layout">
      <ImageGallery product={product} />
      <div className="store-product-info">
        <div className="store-product-id"><ObjectNumber value={"№ " + product.number} /><FavoriteButton product={product} /></div>
        <h1>{product.title}</h1><ProductStatus product={product} />
        {(product.status !== "active" || mode==="made") && <p className="store-detail-price"><ProductPrice product={product} /></p>}
        <p className="store-description">{product.description}</p>
        <dl className="store-specs"><div><dt>Категория</dt><dd>{product.category}</dd></div>{product.dimensions && <div><dt>Размеры</dt><dd>{product.dimensions}</dd></div>}{product.scale && <div><dt>Масштаб</dt><dd>{product.scale}</dd></div>}{product.material && <div><dt>Материалы</dt><dd>{product.material}</dd></div>}</dl>
        {(product.ready || product.made) && <>
          <fieldset className="store-methods"><legend>Способ заказа</legend>
            {([["ready", "Готовый экземпляр", product.ready], ["made", "Изготовление под заказ", product.made]] as const).filter(([, , enabled]) => enabled).map(([v, label]) =>
              <label key={v}><input type="radio" name="purchase-mode" value={v} checked={mode === v} onChange={() => { setMode(v); }} />{label}</label>)}
          </fieldset>
          {mode === "made" && product.requiresSketch && <p>Изготовление начинается после согласования эскиза.</p>}
          {mode === "made" && <div className="store-booking"><p className="store-small">Цена в каталоге — ориентир. Опишите пожелания, и мастер предложит окончательную цену, срок и условия оплаты.</p>
            <Checkout products={[product]} settings={settings} contact={contact} manufacture={product} ownerSandbox={owner && (!settings.enabled || !!product.demo)}/></div>}
        </>}
        {mode==="ready"&&product.demo&&<p className="store-demo-note">{demo?"Демонстрационное изделие. Корзина сохраняется на этом устройстве.":"Демонстрационное изделие. Покупка временно недоступна."}</p>}
      </div>
    </div>
    {product.status === "active" && mode==="ready" && <aside className="store-purchase-bar" aria-label={demo ? "Добавление в корзину" : "Стоимость и избранное"}>
      <div><ProductPrice product={product} />
      {inCart ? <Link className="store-primary-link" href="/cart"><Check size={17} />В корзине <ArrowRight size={16} /></Link>
        : <Button onClick={add}><ShoppingBag size={18} />В корзину</Button>}</div>
    </aside>}
  </div>;
}
