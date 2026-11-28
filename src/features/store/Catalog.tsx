"use client";
import { useEffect, useRef, useState } from "react";
import Link from 'next/link';
import {Heart} from 'lucide-react';
import { PageHeading, EmptyState, SearchInput, Select } from "@/components/ui";
import { track } from "@/lib/analytics";
import { ProductCard } from "./ProductCard";
import { availabilityNames, filterProducts, type Product, type Availability } from "./products";

type FilterProps = {
  products: readonly Product[]; demo: boolean;
  availability: Availability; onAvailability: (value: Availability) => void;
  category: string; onCategory: (value: string) => void;
  query: string; onQuery: (value: string) => void;
};
export function FilterBar({ products, demo, availability, onAvailability, category, onCategory, query, onQuery }: FilterProps) {
  const rail = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const row = rail.current;
    const selected = row?.querySelector<HTMLButtonElement>('[aria-pressed="true"]');
    if (!row || !selected || row.scrollWidth <= row.clientWidth) return;
    const frame = row.getBoundingClientRect();
    const pill = selected.getBoundingClientRect();
    if (pill.right > frame.right) row.scrollLeft += pill.right - frame.right + 8;
    else if (pill.left < frame.left) row.scrollLeft += pill.left - frame.left - 8;
  }, [availability]);

  return <div className="store-filters">
    <div className="store-filter-fields">
      <SearchInput label="Поиск" placeholder="Название или номер" value={query} maxLength={100} onChange={e => onQuery(e.target.value)} />
      <Select label="Категория" value={category} onChange={e => onCategory(e.target.value)}>
        <option value="">Все категории</option>{Array.from(new Set(products.map(p => p.category))).map(c => <option key={c}>{c}</option>)}
      </Select>
    </div>
    <div ref={rail} className="store-tabs" role="group" aria-label="Доступность">
      {(Object.keys(availabilityNames) as Availability[]).filter(v => demo || (v !== "archive" && v !== "upcoming")).map(value => <button key={value} type="button" aria-pressed={value === availability} onClick={() => onAvailability(value)}>{availabilityNames[value]}</button>)}
    </div>
  </div>;
}

export function Catalog({ initial = "all", products, demo }: { initial?: Availability; products: Product[]; demo: boolean }) {
  const [availability, setAvailability] = useState<Availability>(demo || !["archive","upcoming"].includes(initial) ? initial : "all");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const visible = filterProducts(products, query, category, availability);
  return <div className="store-page"><PageHeading title="Каталог" action={<Link href="/favorites" className="ui-icon-btn" aria-label="Избранное"><Heart size={21}/></Link>}/>
    {products.length > 0 && <FilterBar products={products} demo={demo} availability={availability} category={category} query={query}
      onAvailability={v => { setAvailability(v); track("filter_apply", { availability: v }); }}
      onCategory={v => { setCategory(v); track("filter_apply", { category: v }); }}
      onQuery={v => { setQuery(v); if (v.trim()) track("search", { length: v.trim().length }); }} />}
    {products.length > 0 && <p aria-live="polite" className="store-result-count">Найдено объектов: {visible.length}</p>}
    {visible.length > 0 ? <div className="store-grid">{visible.map(product => <ProductCard key={product.slug} product={product} />)}</div>
      : !products.length ? <EmptyState variant="catalog" title="Готовим новые миниатюры" description="Здесь появятся работы мастерской." /> : <EmptyState variant="search" title="Ничего не нашлось" description="Попробуйте другой запрос или сбросьте фильтры." action={<button className="store-light-button" onClick={() => { setQuery(""); setCategory(""); setAvailability("all"); }}>Сбросить фильтры</button>} />}
  </div>;
}
