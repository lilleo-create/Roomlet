import {boundedText} from '@/lib/telegram/http.server';
import {paymentConfigured,processPaymentWebhook} from '@/lib/payments/service.server';
export const runtime='nodejs';
export async function POST(request:Request){
 if(!paymentConfigured())return new Response(null,{status:503});
 let body;
 try{body=JSON.parse(await boundedText(request,32768));}catch{return new Response(null,{status:400});}
 if(body?.type!=='notification'||!['payment.succeeded','payment.canceled','refund.succeeded','refund.canceled'].includes(body.event)||typeof body.object?.id!=='string'||!/^[a-zA-Z0-9-]{1,100}$/.test(body.object.id))return new Response(null,{status:400});
 try{await processPaymentWebhook(body.event,body.object.id);return new Response(null,{status:200});}catch{return new Response(null,{status:503});}
}
