'use client';
import {useActionState,useState} from 'react';
import Link from 'next/link';
import {ArrowLeft,ArrowRight,Eye,EyeOff} from 'lucide-react';
import {Button} from '@/components/ui';
import {AuthField} from './AuthField';
import {recoverPassword} from './recovery-actions';
import {authHref} from './auth-paths';
import './auth.css';
export function RecoveryForm({tokenHash,code,flowId,verified,next,invalid,temporary}:{tokenHash?:string;code?:string;flowId?:string;verified:boolean;next:string;invalid?:string;temporary?:boolean}){
  const [state,action,pending]=useActionState(recoverPassword,{});
  const [password,setPassword]=useState(''),[visible,setVisible]=useState(false);
  const error=state.error||invalid,blocked=Boolean(state.invalid||invalid);
  return <section className="account-page">
    <div className="account-top"><Link href="/" className="store-logo" aria-label="Roomlet — главная">roomlet<span aria-hidden>.</span></Link><Link href={authHref('forgot',next)} className="account-back" aria-label="Восстановление пароля"><ArrowLeft size={20} aria-hidden /></Link></div>
    <div className="account-layout"><header className="account-heading"><h1>Новый пароль</h1><p>{verified?'Придумайте новый пароль для аккаунта Roomlet.':'Подтвердите переход из письма, чтобы установить пароль.'}</p></header>
      <div className="account-body">
        {error&&<p className="account-error" role="alert">{error}</p>}
        {!blocked&&(verified||tokenHash||code)&&<form className="account-form" action={action} aria-busy={pending}>
          <input type="hidden" name="intent" value={verified?'save-recovery':'verify-recovery'} /><input type="hidden" name="next" value={next} />
          {!verified&&tokenHash&&<input type="hidden" name="token_hash" value={tokenHash} />}
          {!verified&&code&&<><input type="hidden" name="code" value={code} /><input type="hidden" name="sb_flow_id" value={flowId??''} /></>}
          {verified&&<div className="account-password"><AuthField name="password" label="Новый пароль" type={visible?'text':'password'} autoComplete="new-password" required minLength={8} maxLength={128} value={password} onChange={event=>setPassword(event.target.value)} hint="От 8 символов" error={state.passwordError} /><button className="account-eye" type="button" aria-label={visible?'Скрыть пароль':'Показать пароль'} aria-pressed={visible} onClick={()=>setVisible(!visible)}>{visible?<EyeOff size={18} aria-hidden />:<Eye size={18} aria-hidden />}</button></div>}
          <Button type="submit" disabled={pending||verified&&(password.length<8||password.length>128)}>{pending?'Проверяем…':verified?'Сохранить пароль':'Продолжить'} <ArrowRight size={17} aria-hidden /></Button>
        </form>}
        {temporary&&<a className="account-text-link" href={'/profile/recover?verified=1&next='+encodeURIComponent(next)}>Повторить проверку</a>}
        <Link className="account-text-link" href={authHref('forgot',next)}>Запросить новое письмо</Link>
      </div>
    </div>
  </section>;
}
