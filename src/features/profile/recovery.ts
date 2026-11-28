import {createHmac,timingSafeEqual} from 'node:crypto';
type Proof={user:string;session:string;expires:number};
const mac=(body:string,key:string)=>createHmac('sha256',key).update('roomlet-recovery-v1:'+body).digest();
export function sealRecovery(proof:Proof,key:string){const body=Buffer.from(JSON.stringify(proof)).toString('base64url');return body+'.'+mac(body,key).toString('hex');}
export function readRecovery(raw:string,key:string,user:string,session:string,now=Date.now()):Proof|null {
  try {
    if(raw.length>2048)return null;
    const [body,signature]=raw.split('.');
    if(!/^[a-f0-9]{64}$/.test(signature)||!timingSafeEqual(Buffer.from(signature,'hex'),mac(body,key)))return null;
    const value=JSON.parse(Buffer.from(body,'base64url').toString());
    return value.user===user&&value.session===session&&Number.isFinite(value.expires)&&value.expires>now&&value.expires<=now+600000?value:null;
  }catch{return null;}
}
export const passwordValid=(value:string)=>value.length>=8&&value.length<=128;
export const recoveryUnavailable=(error:{status?:number;name?:string}|null)=>Boolean(error&&(error.status===0||(error.status??0)>=500||error.status===429||error.name==='AuthRetryableFetchError'));
export function recoveryError(code?:string){
  if(code==='otp_expired')return 'Ссылка истекла или уже использована. Запросите новое письмо.';
  if(['bad_code_verifier','pkce_code_verifier_not_found','flow_state_not_found','flow_state_expired'].includes(code??''))return 'Для этой старой ссылки нужен исходный браузер. Запросите новое письмо — новую ссылку можно открыть на другом устройстве.';
  if(code==='unavailable')return 'Не удалось проверить ссылку. Попробуйте ещё раз.';
  if(code==='session')return 'Время установки пароля истекло. Запросите новое письмо.';
  return 'Ссылка недействительна. Запросите новое письмо.';
}
