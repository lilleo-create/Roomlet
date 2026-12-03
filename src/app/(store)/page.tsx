import { StoreHome } from "@/features/store/StoreHome";
import { LaunchReady } from "@/features/launch/LaunchProvider";
import { ViewEvent } from "@/features/store/ViewEvent";
import { loadCatalog, isDemoCatalog } from "@/features/store/catalog-data";
import {createRoomletClient} from '@/lib/supabase/server';

export default async function HomePage({ searchParams }: { searchParams: Promise<{ composition?: string }> }) {
  const [products, options, demo] = await Promise.all([loadCatalog(), searchParams,isDemoCatalog()]);
  const config=demo?null:await (await createRoomletClient()).rpc('roomlet_custom_config');
  return <><ViewEvent name="home_view" /><StoreHome demo={demo} customEnabled={config?.error?undefined:config?.data?.enabled} products={products}
    composition={options.composition === "b" ? "b" : "a"} /><LaunchReady waitForHero /></>;
}
