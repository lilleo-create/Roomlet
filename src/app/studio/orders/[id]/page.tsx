import {OrderProduction} from "@/features/production/OrderProduction";
import Link from 'next/link';
import {PageHeading} from '@/components/ui';
import {StudioShell} from '@/features/studio/Shell';
import {requirePermission} from '@/features/studio/session';
import {isManager} from '@/features/studio/permissions';
import {orderDetail} from '@/features/orders/data';
import {OrderView} from '@/features/orders/OrderView';
import {OrderControls} from '@/features/orders/OrderControls';
export default async function Page({params}:{params:Promise<{id:string}>}){
 const staff=await requirePermission('orders'),{id}=await params,data=await orderDetail(id),manager=isManager(staff.role);
 const team=manager?await staff.supabase.rpc('roomlet_team_members'):null;
 if(team?.error)throw Error('Не удалось загрузить участников мастерской.');
 const controls=<OrderControls order={data.order} manager={manager} team={(team?.data??[]).map((p:{user_id:string;display_name:string})=>({id:p.user_id,display_name:p.display_name}))}/>;
 const production=(manager||staff.permissions.includes('calendar'))&&!['cancelled','delivered','ready'].includes(data.order.status)?<details className="order-panel order-disclosure"><summary>Изготовление</summary><OrderProduction order={data.order} items={data.items}/></details>:undefined;
 return <StudioShell active="orders"><div className="order-workspace"><Link href="/studio/orders" className="store-back">← Все заказы</Link><p className="order-hint">Заказ № {data.order.number}</p><PageHeading title={data.items[0]?.title_snapshot??'Заказ № '+data.order.number} description={data.order.contact.name}/><OrderView {...data} studio financial={manager} actions={controls} production={production}/></div></StudioShell>;
}
