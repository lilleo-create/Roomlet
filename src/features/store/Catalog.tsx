"use client";
import { useState } from "react";
import Link from 'next/link';
import {Check, Heart, SlidersHorizontal} from 'lucide-react';
import { BottomSheet, Button, PageHeading, EmptyState, SearchInput, Select } from "@/components/ui";
import { track } from "@/lib/analytics";
import { ProductCard } from "./ProductCard";
import { useCatalogVisit } from "./CatalogVisit";
import { availabilityNames, filterProducts, type Product, type Availability } from "./products";

type FilterProps = {
  products: readonly Product[]; demo: boolean;
  availability: Availability; onAvailability: (value: Availability) => void;
  category: string; onCategory: (value: string) => void;
  query: string; onQuery: (value: string) => void;
};
export function FilterBar({ products, demo, availability, onAvailability, category, onCategory, query, onQuery }: FilterProps) {
  const [draft, setDraft] = useState<{availability: Availability; category: string} | null>(null);
  const extra = availability === "archive" || availability === "upcoming";
  const active = Number(!!category) + Number(availability !== "all");
  const quick: Availability[] = ["all", "ready", "made"];
  const options: Availability[] = demo ? [...quick, "upcoming", "archive"] : quick;
  const count = draft ? filterProducts(products, query, draft.category, draft.availability).length : 0;
  function apply() {
    if (!draft || !count) return;
    if (draft.availability !== availability) onAvailability(draft.availability);
    if (draft.category !== category) onCategory(draft.category);
    setDraft(null);
  }

  return <div className="store-filters">
    <div className="store-filter-fields">
      <SearchInput placeholder="Поиск изделий" title="Поиск по названию, категории или номеру" value={query} maxLength={100} onChange={e => onQuery(e.target.value)} />
      <button type="button" className="store-filter-toggle" aria-label="Фильтры" aria-haspopup="dialog"
        aria-expanded={!!draft} data-active={!!category || extra} onClick={() => setDraft({availability,category})}>
        <SlidersHorizontal size={17} aria-hidden />Фильтры{active > 0 && <span>{active}</span>}
      </button>
    </div>
    <div className="store-tabs" role="group" aria-label="Доступность">
      {quick.map(value => <button key={value} type="button" aria-pressed={value === availability}
        onClick={() => onAvailability(value)}>{availabilityNames[value]}</button>)}
    </div>
    <BottomSheet title="Фильтры" open={!!draft} onClose={()=>setDraft(null)}>
      {draft && <div className="catalog-sheet">
        <fieldset><legend>Доступность</legend>
          {options.map(value => <label key={value}>
            <input type="radio" name="availability" checked={draft.availability === value}
              onChange={()=>setDraft({...draft,availability:value})}/>
            {value === "all" ? "Все изделия" : value === "archive" ? "Архив проданных работ" : availabilityNames[value]}
            {draft.availability === value && <Check size={18} aria-hidden/>}
          </label>)}
        </fieldset>
        <Select label="Категория" value={draft.category} onChange={e=>setDraft({...draft,category:e.target.value})}>
          <option value="">Все категории</option>
          {Array.from(new Set(products.map(p=>p.category))).map(c=><option key={c}>{c}</option>)}
        </Select>
        {!count && <p role="status">Совпадений нет. Измените фильтры{query.trim() ? " или поисковый запрос" : ""}.</p>}
        <div className="catalog-sheet-actions">
          <button type="button" className="ui-text-link" disabled={!draft.category && draft.availability==="all"}
            onClick={()=>setDraft({category:"",availability:"all"})}>Сбросить</button>
          <Button type="button" disabled={!count} onClick={apply}>Показать · {count}</Button>
        </div>
      </div>}
    </BottomSheet>
  </div>;
}

const plural = new Intl.PluralRules("ru");
function resultCount(count: number) {
  const form = plural.select(count);
  return count + " " + (form === "one" ? "изделие" : form === "few" ? "изделия" : "изделий");
}

export function Catalog({ initial = "all", products, demo }: { initial?: Availability; products: Product[]; demo: boolean }) {
  const catalog = useCatalogVisit();
  const previous = catalog?.visit;
  const selected = previous?.availability ?? initial;
  const [availability, setAvailability] = useState<Availability>(demo || !["archive","upcoming"].includes(selected) ? selected : "all");
  const [query, setQuery] = useState(previous?.query ?? "");
  const [category, setCategory] = useState(() => products.some(p => p.category === previous?.category) ? previous?.category ?? "" : "");
  const visible = filterProducts(products, query, category, availability);
  const reset = () => { setQuery(""); setCategory(""); setAvailability("all"); catalog?.remember(null); };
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
    {visible.length > 0 ? <div className="store-grid">{visible.map(product =>
      <ProductCard key={product.slug} product={product}
        onNavigate={() => catalog?.remember({slug:product.slug, availability, category, query})} />
    )}</div>
      : !products.length ? <EmptyState variant="catalog" title="Готовим новые миниатюры" description="Здесь появятся работы мастерской." /> : <EmptyState variant="search" title="Ничего не нашлось" description="Попробуйте другой запрос или сбросьте фильтры." action={<button className="store-light-button" onClick={reset}>Сбросить фильтры</button>} />}
  </div>;
}
