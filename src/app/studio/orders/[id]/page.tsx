import {PaymentSection} from '@/features/orders/PaymentSection';
import {orderNumber} from '@/lib/public-number';
import {OrderProduction,readOrderJobs} from "@/features/production/OrderProduction";
import Link from 'next/link';
import {OrderActionDialog,OrderPlanButton} from '@/features/orders/OrderActionDialog';
import {StudioShell} from '@/features/studio/Shell';
import {requirePermission} from '@/features/studio/session';
import {isManager,canAccess} from '@/features/studio/permissions';
import {orderDetail} from '@/features/orders/data';
import {OrderView} from '@/features/orders/OrderView';
import {OrderControls} from '@/features/orders/OrderControls';
export default async function Page({params}:{params:Promise<{id:string}>}){
 const staff=await requirePermission('orders'),{id}=await params,data=await orderDetail(id),manager=isManager(staff.role);
 const team=manager?await staff.supabase.rpc('roomlet_team_members'):null;
 if(team?.error)throw Error('Не удалось загрузить участников мастерской.');
 const controls=<OrderControls section="primary" order={data.order} manager={manager} team={(team?.data??[]).map((p:{user_id:string;display_name:string})=>({id:p.user_id,display_name:p.display_name}))}/>;
 const production=!data.order.payment_sandbox&&(manager||staff.permissions.includes('calendar'))&&!['cancelled','delivered','ready'].includes(data.order.status)?<OrderProduction order={data.order} items={data.items}/>:undefined;
 const planItems=data.items.filter(i=>i.kind!=='ready'),canPlan=canAccess(staff.role,staff.permissions,'calendar');
 const jobs=planItems.length&&canPlan?await readOrderJobs(planItems.map(i=>i.id).join(',')):[];
 const needsPlan=data.order.status==='requested'&&planItems.some(i=>!jobs.some(j=>j.order_item_id===i.id&&['planned','active'].includes(j.status)&&j.production_allocations.filter(a=>['confirmed','done'].includes(a.state)||a.state==='held'&&Date.parse(a.expires_at)>Date.now()).reduce((sum,a)=>sum+a.minutes,0)>=j.planned_minutes));
 const active=!['cancelled','delivered'].includes(data.order.status);
 const primaryLabel=data.order.needs_review?'Проверить условия':data.order.status==='requested'?'Рассмотреть заказ':data.order.status==='confirmed'&&data.order.paid_minor<data.order.deposit_minor?'Ожидается предоплата':data.order.status==='in_progress'?'Завершить изготовление':data.order.status==='ready'?'Подтвердить получение':'Продолжить работу';
 const waiting=data.order.status==='confirmed'&&data.order.paid_minor<data.order.deposit_minor&&!data.order.needs_review;
 return <StudioShell active="orders"><div className="order-workspace"><div className="order-header-line"><Link href="/studio/orders" className="store-back">← Все заказы</Link>{!data.order.payment_sandbox&&<OrderActionDialog secondary label="Другие действия с заказом" title="Действия с заказом"><OrderControls section="secondary" order={data.order} manager={manager} team={(team?.data??[]).map((p:{user_id:string;display_name:string})=>({id:p.user_id,display_name:p.display_name}))}/></OrderActionDialog>}</div><p className="order-hint">Заказ {orderNumber(data.order.number)}</p><OrderView {...data} studio financial={manager} paymentControls={<PaymentSection order={data.order} studio/>} chatHref={canAccess(staff.role,staff.permissions,'customers')?'/studio/messages?order='+id:undefined} actions={data.order.payment_sandbox?undefined:needsPlan?(canPlan?<OrderPlanButton/>:undefined):waiting&&canAccess(staff.role,staff.permissions,'customers')?<Link className="store-primary-link" href={'/studio/messages?order='+id}>Открыть переписку</Link>:active&&!waiting?<OrderActionDialog label={primaryLabel} title={primaryLabel}>{controls}</OrderActionDialog>:undefined} productionSummary={jobs.some(j=>j.production_allocations.some(a=>a.state==='confirmed'||a.state==='done'||a.state==='held'&&Date.parse(a.expires_at)>Date.now()))?'План изготовления сохранён':planItems.length?'Работа пока не запланирована':'Готовое изделие'} production={production}/></div></StudioShell>;
}
