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
 return <StudioShell active="orders"><Link href="/studio/orders" className="store-back">← Заказы</Link><PageHeading title={'Заказ № '+data.order.number}/><div className="order-columns"><OrderView {...data} studio financial={manager}/><div className="orders-stack">{(manager||staff.permissions.includes("calendar"))&&!['cancelled','delivered','ready'].includes(data.order.status)&&<OrderProduction order={data.order} items={data.items}/>}<OrderControls order={data.order} manager={manager} team={(team?.data??[]).map((p:{user_id:string;display_name:string})=>({id:p.user_id,display_name:p.display_name}))}/></div></div></StudioShell>;
}
