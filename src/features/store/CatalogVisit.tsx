"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import type { Availability } from "./products";

type Visit = {
  slug: string;
  query: string;
  category: string;
  availability: Availability;
};

const CatalogVisit = createContext<{
  visit: Visit | null;
  remember: (visit: Visit | null) => void;
} | null>(null);

// Keep a selection only while moving between the catalog and its product pages.
export function CatalogVisitProvider({children}: {children: ReactNode}) {
  const path = usePathname();
  const [visit, remember] = useState<Visit | null>(null);
  if (visit && path !== "/catalog" && path !== "/product/" + visit.slug) remember(null);
  return <CatalogVisit.Provider value={{visit, remember}}>{children}</CatalogVisit.Provider>;
}

export function useCatalogVisit() {
  return useContext(CatalogVisit);
}
