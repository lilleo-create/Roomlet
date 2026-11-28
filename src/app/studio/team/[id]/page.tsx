import {notFound} from 'next/navigation';
import {requireManager} from '@/features/studio/session';
import {StudioShell} from '@/features/studio/Shell';
import {MemberAccess,type Member} from '../MemberAccess';
import '../team.css';
export default async function MemberPage({params}:{params:Promise<{id:string}>}){
  const {supabase}=await requireManager();const {id}=await params;
  if(!/^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id))notFound();
  const {data,error}=await supabase.rpc('roomlet_team_member',{p_user_id:id});
  if(error)throw Error('Не удалось прочитать участника.');if(!data)notFound();
  return <StudioShell active="team"><MemberAccess key={data.updated_at} member={data as Member}/></StudioShell>;
}
