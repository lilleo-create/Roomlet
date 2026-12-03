import {PaymentSection} from '@/features/orders/PaymentSection';
import {orderNumber} from '@/lib/public-number';
import {OrderProduction} from '@/features/production/OrderProduction';
import Link from 'next/link';
import {OrderActionDialog,OrderPlanButton} from '@/features/orders/OrderActionDialog';
import {GuideHelpButton} from '@/features/studio/guides/GuideHelpButton';
import {StudioShell} from '@/features/studio/Shell';
import {requirePermission} from '@/features/studio/session';
import {isManager,canAccess} from '@/features/studio/permissions';
import {orderDetail} from '@/features/orders/data';
import {OrderView} from '@/features/orders/OrderView';
import {OrderControls} from '@/features/orders/OrderControls';
import {OrderTerms} from '@/features/orders/OrderTerms';
import {SandboxManufactureButton} from '@/features/orders/SandboxManufactureButton';
import {orderNext,sandboxSteps} from '@/features/orders/model';

export default async function Page({params}:{params:Promise<{id:string}>}){
 const staff=await requirePermission('orders'),{id}=await params,data=await orderDetail(id),order=data.order;
 const manager=isManager(staff.role),canPlan=canAccess(staff.role,staff.permissions,'calendar');
 const team=manager?await staff.supabase.rpc('roomlet_team_members'):null;
 if(team?.error)throw Error('Не удалось загрузить участников мастерской.');
 const members=(team?.data??[]).map((p:{user_id:string;display_name:string})=>({id:p.user_id,display_name:p.display_name}));
 const controls=(section:'primary'|'secondary'|'money')=><OrderControls section={section} order={order} manager={manager} team={members}/>;
 const next=orderNext(order),legacyPlan=!order.workflow_kind&&order.status==='requested'&&order.made&&!order.has_plan;
 const canEditPlan=!order.payment_sandbox&&canPlan&&order.made&&!['cancelled','delivered','ready'].includes(order.status)&&(!order.proposal_state||order.proposal_state==='accepted'&&!order.needs_review&&order.paid_minor>=order.deposit_minor);
 const production=canEditPlan?<OrderProduction order={order} items={data.items}/>:undefined;
 const terms=<OrderTerms order={order} proposals={data.proposals} studio canCalendar={canPlan}/>;
 const canIntroduceTerms=!order.payment_sandbox&&order.customer_id&&order.made&&data.items.every(i=>i.kind!=='ready')&&!['cancelled','delivered'].includes(order.status);
 const allowedTerms=!order.payment_sandbox||staff.role==='owner'&&order.customer_id===staff.user.id;
 const proposal=!allowedTerms?undefined:!order.proposal_state?(canIntroduceTerms?<details><summary>Предложение покупателю</summary>{terms}</details>:undefined):next.action==='offer'||next.action==='await_terms'?terms:<details className="order-section-row"><summary>Согласованные условия</summary>{terms}</details>;
 const canConfirm=!order.payment_sandbox&&['confirm','review','start','ready','complete'].includes(next.action);
 const step=sandboxSteps[next.action];
 const primary=step&&allowedTerms?<SandboxManufactureButton order={id} version={order.proposal_version??0} step={step} label={next.text}/>:legacyPlan||next.action==='plan'?(canEditPlan?<OrderPlanButton/>:undefined):
  next.action==='payments'&&manager?(order.payment_sandbox?<Link className="ui-text-link" href="#order-payments">Открыть оплату</Link>:<OrderActionDialog label="Проверить оплату" title="Оплата заказа">{controls('money')}</OrderActionDialog>):
  canConfirm?<OrderActionDialog label={next.text} title={next.text}>{controls('primary')}</OrderActionDialog>:undefined;
 return <StudioShell active="orders"><div className="order-workspace"><div className="order-header-line">
  <Link href="/studio/orders" className="store-back">← Все заказы</Link>{!order.payment_sandbox&&<OrderActionDialog secondary label="Другие действия с заказом" title="Действия с заказом">{controls('secondary')}</OrderActionDialog>}
 </div><p className="order-hint">Заказ {orderNumber(order.number)}</p><GuideHelpButton guide="first-order"/>
 <OrderView {...data} studio financial={manager} actions={primary} proposal={proposal}
  paymentControls={<PaymentSection order={order} studio/>}
  chatHref={canAccess(staff.role,staff.permissions,'customers')?'/studio/messages?order='+id:undefined}
  productionSummary={!order.made?'Готовое изделие':order.payment_sandbox?'Тестовый заказ · часы не резервируются':order.production_status==='ready'?'Изготовление завершено':order.has_plan?'План изготовления сохранён':'Работа пока не запланирована'} production={production}/>
 </div></StudioShell>;
}
