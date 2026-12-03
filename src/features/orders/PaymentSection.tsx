import {createRoomletClient} from '@/lib/supabase/server';
import {paymentConfigured} from '@/lib/payments/service.server';
import {PaymentPanel,type RequestView} from './PaymentPanel';
import {ContextNote} from '@/components/ui';
import type {Order} from './model';
export async function PaymentSection({order,studio=false}:{order:Order;studio?:boolean}){
 if(!order.payment_sandbox)return null;
 const db=await createRoomletClient();const {data:{user}}=await db.auth.getUser();
 if(!user)return null;
 const profile=await db.from('profiles').select('role').eq('id',user.id).single();
 if(profile.error||profile.data.role!=='owner'||order.customer_id!==user.id)return <ContextNote title="Приёмка владельцем" description="Этот изолированный тестовый заказ проверяет владелец мастерской."/>;
 const [payments,notices]=await Promise.all([db.from('payment_requests').select('id,kind,purpose,stage,state,amount_minor,confirmation_url,parent_id,created_at').eq('order_id',order.id).order('created_at'),db.rpc('roomlet_payment_notices',{p_order:order.id})]);
 if(payments.error||notices.error)throw Error('Не удалось загрузить состояние оплаты.');
 return <PaymentPanel order={order} studio={studio} requests={payments.data as RequestView[]} notices={notices.data} configured={paymentConfigured()}/>;
}
