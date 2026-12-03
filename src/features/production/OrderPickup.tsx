import {createRoomletClient} from '@/lib/supabase/server';
import {ConsultationBooking} from './ConsultationBooking';
import {todayInStudio} from '@/features/booking/calendar';
import type {Appointment} from './model';
import type {Order} from '@/features/orders/model';
export async function OrderPickup({order}:{order:Order}){
 if(order.payment_sandbox||order.delivery.method!=='pickup'||!['confirmed','in_progress','ready'].includes(order.status))return null;
 const db=await createRoomletClient();const [c,a]=await Promise.all([db.rpc('roomlet_booking_config'),db.from('workshop_appointments').select('*').eq('order_id',order.id).eq('kind','pickup').neq('status','cancelled')]);
 if(c.error||a.error)throw Error('Не удалось прочитать время самовывоза.');
 return <section className="order-panel"><h2>Время самовывоза</h2><ConsultationBooking config={c.data} today={todayInStudio(new Date(),c.data.timezone)} signedIn appointments={a.data as Appointment[]} kind="pickup" order={order.id}/></section>;
}
