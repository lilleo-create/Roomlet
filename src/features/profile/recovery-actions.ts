'use server';
import {randomUUID} from 'node:crypto';
import {redirect} from 'next/navigation';
import {createRoomletClient} from '@/lib/supabase/server';
import {authDestination,authHref} from './auth-paths';
import {clearRecovery,rememberRecovery,verifiedRecovery} from './recovery.server';
import {passwordValid,recoveryError,recoveryUnavailable} from './recovery';
export type RecoveryState={error?:string;invalid?:boolean;passwordError?:string};
const field=(form:FormData,name:string)=>typeof form.get(name)==='string'?String(form.get(name)):'';
function failure(stage:string,code:string,invalid=true):RecoveryState {
  const reference=randomUUID().slice(0,8);
  console.warn('[email-recovery]',JSON.stringify({reference,stage,code}));
  return {error:recoveryError(code)+' Код обращения: '+reference,invalid};
}
export async function recoverPassword(_previous:RecoveryState,form:FormData):Promise<RecoveryState>{
  const intent=field(form,'intent'),next=authDestination(field(form,'next'));
  if(intent==='verify-recovery'){
    await clearRecovery();
    const tokenHash=field(form,'token_hash'),code=field(form,'code'),flowId=field(form,'sb_flow_id');
    if(tokenHash?!/^[a-zA-Z0-9_-]{32,256}$/.test(tokenHash):!/^[\w.-]{8,1024}$/.test(code))return failure('link-format','invalid');
    const client=await createRoomletClient('recovery');
    const result=tokenHash?await client.auth.verifyOtp({token_hash:tokenHash,type:'recovery'}):await client.auth.exchangeCodeForSession(code,flowId?{flowId}:undefined);
    if(result.error||!result.data?.user||!result.data.session)return failure('verify',recoveryUnavailable(result.error)?'unavailable':result.error?.code??'invalid',!recoveryUnavailable(result.error));
    if(code&&(!('redirectType' in result.data)||result.data.redirectType!=='recovery')){
      await client.auth.signOut({scope:'local'});return failure('purpose','invalid');
    }
    // This JWT comes directly from Auth's successful verification response.
    // Avoid a second network request after consuming the single-use token.
    const claims=JSON.parse(Buffer.from(result.data.session.access_token.split('.')[1],'base64url').toString());
    if(!result.data.user.email_confirmed_at||typeof claims.session_id!=='string'){
      await client.auth.signOut({scope:'local'});return failure('session','session');
    }
    await rememberRecovery(result.data.user.id,claims.session_id);
    const target=new URL(authHref('recover',next),'https://roomlet.invalid');target.searchParams.set('verified','1');
    redirect(target.pathname+target.search);
  }
  if(intent!=='save-recovery')return failure('intent','invalid');
  const password=field(form,'password');
  if(!passwordValid(password))return {passwordError:'Используйте пароль длиной от 8 до 128 символов.'};
  const recovery=await verifiedRecovery();
  if(!recovery)return failure('session','session');
  if('unavailable' in recovery)return failure('session','unavailable',false);
  const {error}=await recovery.client.auth.updateUser({password});
  if(error){
    if(['weak_password','same_password'].includes(error.code??''))return {passwordError:error.code==='same_password'?'Придумайте пароль, который отличается от текущего.':'Этот пароль слишком простой. Придумайте более надёжный.'};
    return failure('password-update',recoveryUnavailable(error)?'unavailable':'session',!recoveryUnavailable(error));
  }
  await clearRecovery();await recovery.client.auth.signOut({scope:'local'});
  const target=new URL(authHref('login',next),'https://roomlet.invalid');target.searchParams.set('success','recovered');
  redirect(target.pathname+target.search);
}
