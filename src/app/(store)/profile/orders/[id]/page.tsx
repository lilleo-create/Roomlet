import {PaymentSection} from '@/features/orders/PaymentSection';
import {orderNumber} from '@/lib/public-number';
import {DiscussionLink} from '@/features/messages/DiscussionLink';
import {OrderPickup} from "@/features/production/OrderPickup";
import Link from 'next/link';
import {redirect} from 'next/navigation';
import {PageHeading} from '@/components/ui';
import {readAccount} from '@/features/profile/session';
import {orderDetail} from '@/features/orders/data';
import {OrderTerms} from '@/features/orders/OrderTerms';
import {OrderView} from '@/features/orders/OrderView';
export default async function Page({params,searchParams}:{params:Promise<{id:string}>;searchParams:Promise<{terms?:string}>}){
 const {id}=await params,account=await readAccount();if(!account)redirect('/profile/login?next='+encodeURIComponent('/profile/orders/'+id));
 const data=await orderDetail(id,account.id);const terms=(await searchParams).terms;
 return <section className="store-page store-narrow"><Link href="/profile/orders" className="store-back">← Мои заказы</Link><PageHeading title={'Заказ '+orderNumber(data.order.number)}/><DiscussionLink order={data.order.id}/><OrderView {...data} proposal={data.order.proposal_state&&<OrderTerms order={data.order} proposals={data.proposals} initialChanges={terms==="changes"}/>} paymentControls={<PaymentSection order={data.order}/>}/><OrderPickup order={data.order}/></section>;
}
