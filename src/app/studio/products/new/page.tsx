import { requirePermission } from "@/features/studio/session";
import { StudioShell } from "@/features/studio/Shell";
import { formContext, newInventoryItem } from "@/features/inventory/repository";
import { ProductEditor } from "@/features/inventory/ProductEditor";

export default async function NewProductPage() {
  const {supabase,showcase,role} = await requirePermission("products");
  const context = await formContext(supabase);
  return <StudioShell active="products"><ProductEditor finances={role!=="maker"} showcase={showcase} item={newInventoryItem(context.currency)} categories={context.categories}/></StudioShell>;
}
