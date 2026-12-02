import Link from 'next/link';
import {PageHeading,ContextNote} from '@/components/ui';
import {AppointmentCard} from '@/features/production/AppointmentCard';
import {customerAppointments} from '@/features/production/data';
import '@/styles/production.css';
export default async function Page(){
 const {appointments}=await customerAppointments();
 return <main className="store-page"><Link className="store-back" href="/profile">← Профиль</Link><PageHeading title="Встречи с мастерской"/><ContextNote title="Публичная запись закрыта" description="Время обсуждения можно согласовать с мастером в переписке. Ранее назначенные встречи сохранены."/>{appointments.map(a=><AppointmentCard key={a.id+':'+a.version} appointment={a}/>)}</main>;
}
