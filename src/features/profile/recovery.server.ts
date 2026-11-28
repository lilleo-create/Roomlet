import 'server-only';
import {cookies} from 'next/headers';
import {createRoomletClient} from '@/lib/supabase/server';
import {readRecovery,sealRecovery,recoveryUnavailable} from './recovery';
const name='roomlet-recovery-proof';
const options={httpOnly:true,sameSite:'lax' as const,path:'/profile',secure:process.env.ROOMLET_SITE_URL?.startsWith('https:')??false};
const secret=()=>process.env.SUPABASE_SECRET_KEY;
export async function rememberRecovery(user:string,session:string){
  const key=secret();if(!key)throw Error('Recovery configuration missing');
  (await cookies()).set(name,sealRecovery({user,session,expires:Date.now()+600000},key),{...options,maxAge:600});
}
export async function clearRecovery(){(await cookies()).set(name,'',{...options,maxAge:0});}
export async function verifiedRecovery(){
  const raw=(await cookies()).get(name)?.value,key=secret();
  if(!raw||!key)return null;
  const client=await createRoomletClient('recovery');
  const {data:{user},error}=await client.auth.getUser();
  if(recoveryUnavailable(error))return {unavailable:true as const};
  if(error||!user?.email_confirmed_at)return null;
  const {data,error:claimsError}=await client.auth.getClaims();
  if(recoveryUnavailable(claimsError))return {unavailable:true as const};
  const session=data?.claims.session_id;
  if(typeof session!=='string'||!readRecovery(raw,key,user.id,session))return null;
  return {client,user};
}
