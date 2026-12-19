"use client";
import { useId, useState } from "react";
import Link from 'next/link';
import {Heart, SlidersHorizontal} from 'lucide-react';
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
  const [expanded, setExpanded] = useState(false);
  const panel = useId();
  const extra = availability === "archive" || availability === "upcoming";
  const tabs = (values: Availability[]) => values.map(value =>
    <button key={value} type="button" aria-pressed={value === availability}
      onClick={() => onAvailability(value)}>{availabilityNames[value]}</button>
  );

  return <div className="store-filters">
    <div className="store-filter-fields">
      <SearchInput placeholder="Поиск изделий" title="Поиск по названию, категории или номеру" value={query} maxLength={100} onChange={e => onQuery(e.target.value)} />
      <button type="button" className="store-filter-toggle" aria-label="Фильтры" aria-controls={panel}
        aria-expanded={expanded} data-active={!!category || extra} onClick={() => setExpanded(!expanded)}>
        <SlidersHorizontal size={19} aria-hidden /><span>Фильтры</span>
      </button>
    </div>
    <div className="store-tabs" role="group" aria-label="Доступность">
      {tabs(["all", "ready", "made"])}
    </div>
    <div id={panel} hidden={!expanded}>
      <div className="store-filter-options">
        <Select label="Категория" value={category} onChange={e => onCategory(e.target.value)}>
          <option value="">Все категории</option>{Array.from(new Set(products.map(p => p.category))).map(c => <option key={c}>{c}</option>)}
        </Select>
        {demo && <div className="store-tabs" role="group" aria-label="Другие работы">{tabs(["upcoming", "archive"])}</div>}
      </div>
    </div>
  </div>;
}

const plural = new Intl.PluralRules("ru");
function resultCount(count: number) {
  const form = plural.select(count);
  return count + " " + (form === "one" ? "изделие" : form === "few" ? "изделия" : "изделий");
}

export function Catalog({ initial = "all", products, demo }: { initial?: Availability; products: Product[]; demo: boolean }) {
  const [availability, setAvailability] = useState<Availability>(demo || !["archive","upcoming"].includes(initial) ? initial : "all");
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const visible = filterProducts(products, query, category, availability);
  const reset = () => { setQuery(""); setCategory(""); setAvailability("all"); };
  const secondary = [category, availability === "archive" || availability === "upcoming" ? availabilityNames[availability] : ""].filter(Boolean);
  return <div className="store-page store-catalog"><PageHeading title="Каталог" action={<Link href="/favorites" className="ui-icon-btn" aria-label="Избранное"><Heart size={21}/></Link>}/>
    {products.length > 0 && <FilterBar products={products} demo={demo} availability={availability} category={category} query={query}
      onAvailability={v => { setAvailability(v); track("filter_apply", { availability: v }); }}
      onCategory={v => { setCategory(v); track("filter_apply", { category: v }); }}
      onQuery={v => { setQuery(v); if (v.trim()) track("search", { length: v.trim().length }); }} />}
    {products.length > 0 && <div className="store-result-count">
      <span role="status">{[resultCount(visible.length), ...secondary].join(" · ")}</span>
      {visible.length > 0 && (query || category || availability !== "all") &&
        <button type="button" className="ui-text-link" onClick={reset}>Сбросить</button>}
    </div>}
    {visible.length > 0 ? <div className="store-grid">{visible.map(product => <ProductCard key={product.slug} product={product} />)}</div>
      : !products.length ? <EmptyState variant="catalog" title="Готовим новые миниатюры" description="Здесь появятся работы мастерской." /> : <EmptyState variant="search" title="Ничего не нашлось" description="Попробуйте другой запрос или сбросьте фильтры." action={<button className="store-light-button" onClick={reset}>Сбросить фильтры</button>} />}
  </div>;
}
