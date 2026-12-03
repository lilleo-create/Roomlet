import 'server-only';
import {createClient} from '@supabase/supabase-js';
import {supabaseConfig} from '@/lib/supabase/config';
import {YooClient,YooError,yooConfig,amountValue,verifiedPayment,verifiedRefund,type ExpectedPayment} from './yookassa';
export type PaymentRequest=ExpectedPayment&{kind:'receipt'|'refund';purpose:'product'|'delivery';parent_id:string|null;stage:string;state:string;confirmation_url:string|null;request_body:unknown;submitted_at:string|null;created_at:string};
export function paymentAdmin(){
 const {url}=supabaseConfig(),key=process.env.SUPABASE_SECRET_KEY;
 if(!key)throw Error('Платёжный сервер не настроен.');
 return createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
}
export function paymentConfigured(){try{yooConfig(process.env);return Boolean(process.env.SUPABASE_SECRET_KEY);}catch{return false;}}
export async function reconcilePayment(id:string){
 const config=yooConfig(process.env),api=new YooClient(config),db=paymentAdmin();
 const found=await db.from('payment_requests').select('*').eq('id',id).single();
 if(found.error)throw new YooError();
 let request=found.data as PaymentRequest;
 if(['succeeded','canceled','failed'].includes(request.state))return request;
 let parent:PaymentRequest|null=null;
 if(request.kind==='refund'){
  const found=await db.from('payment_requests').select('*').eq('id',request.parent_id).single();
  if(found.error||!found.data.provider_id)throw new YooError();parent=found.data as PaymentRequest;
  if(verifiedPayment(await api.get('payments',parent.provider_id!),parent,config).status!=='succeeded')throw new YooError();
 }
 const kind=request.kind==='receipt'?'payments':'refunds';
 let created=false;
 try{
  let value:unknown;
  if(request.provider_id)value=await api.get(kind,request.provider_id);
  else{
   const body=request.kind==='receipt'?{amount:{value:amountValue(Number(request.amount_minor)),currency:request.currency},capture:true,confirmation:{type:'redirect',return_url:config.origin+'/profile/orders/'+request.order_id+'?payment='+request.id},description:'Тестовая оплата Roomlet',metadata:{request_id:request.id,order_id:request.order_id}}:{payment_id:parent!.provider_id,amount:{value:amountValue(Number(request.amount_minor)),currency:request.currency},metadata:{request_id:request.id,order_id:request.order_id}};
   const claim=await db.rpc('roomlet_payment_claim',{p_id:id,p_body:body});
   if(claim.error)throw new YooError();if(!claim.data)return request;
   request=claim.data as PaymentRequest;
   value=await api.create(kind,request.id,request.request_body);created=true;
  }
  const verified=request.kind==='receipt'?verifiedPayment(value,request,config):verifiedRefund(value,request,parent!.provider_id!);
  // GET after create also verifies the operation independently of the POST response.
  if(!request.provider_id){
   const bound=await db.rpc('roomlet_payment_bind',{p_id:id,p_provider:verified.id});
   if(bound.error)throw new YooError();
   request={...request,provider_id:verified.id};
   const fetched=await api.get(kind,verified.id);
   const again=request.kind==='receipt'?verifiedPayment(fetched,{...request,provider_id:verified.id},config):verifiedRefund(fetched,{...request,provider_id:verified.id},parent!.provider_id!);
   verified.status=again.status;verified.confirmation_url=again.confirmation_url??verified.confirmation_url;
  }
  const applied=await db.rpc('roomlet_payment_apply',{p_id:id,p_provider:verified.id,p_state:verified.status,p_url:verified.confirmation_url});
  if(applied.error)throw new YooError();
  return {...request,state:verified.status,provider_id:verified.id,confirmation_url:verified.confirmation_url??request.confirmation_url};
 }catch(error){
  // Once creation might have happened, only the same durable key may be retried.
  if(!request.provider_id)await db.rpc('roomlet_payment_failure',{p_id:id,p_uncertain:created||!(error instanceof YooError)||error.uncertain});
  throw error instanceof YooError?error:new YooError();
 }
}
export async function processPaymentWebhook(event:string,id:string){
 const kind=event.startsWith('refund.')?'refunds':'payments',config=yooConfig(process.env),api=new YooClient(config),db=paymentAdmin();
 const value=await api.get(kind,id) as {id?:string;metadata?:{request_id?:string};payment_id?:string};
 if(value.id!==id)throw new YooError();
 const known=await db.from('payment_requests').select('*').eq('provider_id',id).maybeSingle();
 if(known.error)throw new YooError();
 let request=known.data as PaymentRequest|null;
 if(!request&&/^[0-9a-f-]{36}$/i.test(value.metadata?.request_id??'')){
  const lookup=await db.from('payment_requests').select('*').eq('id',value.metadata!.request_id!).maybeSingle();if(lookup.error)throw new YooError();request=lookup.data as PaymentRequest|null;
 }
 if(!request)return; // Another integration's operation cannot enter our ledger.
 if((kind==='payments')!==(request.kind==='receipt'))throw new YooError();
 let verified;
 if(request.kind==='receipt')verified=verifiedPayment(value,request,config);
 else{
  const parent=await db.from('payment_requests').select('*').eq('id',request.parent_id).single();if(parent.error)throw new YooError();
  if(verifiedPayment(await api.get('payments',parent.data.provider_id),parent.data,config).status!=='succeeded')throw new YooError();
  verified=verifiedRefund(value,request,parent.data.provider_id);
 }
 const result=await db.rpc('roomlet_payment_apply',{p_id:request.id,p_provider:verified.id,p_state:verified.status,p_url:verified.confirmation_url});
 if(result.error)throw new YooError();
}
