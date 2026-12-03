import 'server-only';
import {createRoomletClient} from '@/lib/supabase/server';
import {canAccess} from '@/features/studio/permissions';
import {requirePermission} from '@/features/studio/session';
import {checkoutSettings} from '@/features/orders/data';
import {todayInStudio} from '@/features/booking/calendar';
import type {ProjectRequest} from './model';
export async function readProjects(staff=false){
 const session=staff?await requirePermission('customers'):null;const canCreateOrders=!!session&&canAccess(session.role,session.permissions,'orders');const db=session?.supabase??await createRoomletClient();const {data:{user}}=await db.auth.getUser();
 const chat=await db.rpc('roomlet_chat_status');const config=await db.rpc('roomlet_custom_config');if(config.error)throw Error('Не удалось проверить приём заявок.');
 let requests:ProjectRequest[]=[];
 if(user){let query=db.from('custom_requests').select('payment_sandbox,id,number,brief,status,budget_minor,desired_date,reference_urls,contact,accepted_version,order_id,custom_proposals!custom_proposals_request_id_fkey(*)').order('created_at',{ascending:false}).limit(100);if(!staff)query=query.eq('customer_id',user.id);else if(session?.role!=='owner')query=query.eq('payment_sandbox',false);const r=await query;if(r.error)throw Error('Не удалось загрузить индивидуальные проекты.');requests=r.data as ProjectRequest[];}
 return {chatBot:chat.data?.enabled?String(chat.data.bot_username):null,requests,canCreateOrders,signedIn:!!user,enabled:!!config.data.enabled,timezone:String(config.data.timezone),today:todayInStudio(new Date(),config.data.timezone),salesReleased:staff?(await checkoutSettings()).released:false};
}
