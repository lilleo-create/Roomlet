import 'server-only';
import {paymentAdmin,paymentConfigured,reconcilePayment} from './service.server';
let started=false;
export function startPaymentReconciler(){
 if(started||!paymentConfigured())return;started=true;let running=false;
 const drain=async()=>{
  if(running)return;running=true;
  try{
   const db=paymentAdmin();
   const result=await db.rpc('roomlet_payment_due');
   if(result.error)return;
   for(const id of result.data??[]){try{await reconcilePayment(id);}catch{/* Durable state remains unresolved; never log provider payload or identifiers. */}}
  }finally{running=false;}
 };
 const timer=setInterval(()=>{void drain().catch(()=>{});},60000);timer.unref();
}
