import Link from 'next/link';
import {PageHeading} from '@/components/ui';
import {createRoomletClient} from '@/lib/supabase/server';
import {ConsultationBooking} from '@/features/production/ConsultationBooking';
import {customerAppointments} from '@/features/production/data';
import {todayInStudio} from '@/features/booking/calendar';
export default async function Page(){
 const db=await createRoomletClient();const r=await db.rpc('roomlet_booking_config');if(r.error)throw Error('Не удалось загрузить запись.');
 const {user,appointments}=await customerAppointments();return <main className="store-page"><Link className="store-back" href="/custom">← Индивидуальный проект</Link><PageHeading title="Обсудим вашу идею"/><ConsultationBooking config={r.data} today={todayInStudio(new Date(),r.data.timezone)} signedIn={!!user} appointments={appointments}/></main>;
}
