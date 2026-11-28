"use client";

import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { PageHeading, EmptyState } from "@/components/ui";
import { ProductCard } from "./ProductCard";
import type { Product } from "./products";
import { useStore } from "./StoreProvider";

export function FavoritesPage({products}: {products: Product[]}) {
  const { favorites,ready,loadError } = useStore();
  const visible = products.filter(p => favorites.includes(p.slug));
  return <section className="store-page"><PageHeading title="Избранное" />
    {visible.length ? <div className="store-grid">{visible.map(p => <ProductCard key={p.slug} product={p} />)}</div>
    : !ready||loadError?<p role="status" aria-busy={!loadError}>{loadError||"Загружаем избранное…"}</p>:<EmptyState variant="favorites" title="Сохраните то, что вдохновляет" description="Добавляйте понравившиеся миниатюры, чтобы вернуться к ним позже" action={<Link href="/catalog" className="store-primary-link">Смотреть каталог <ArrowRight size={18} /></Link>} />}
  </section>;
}
