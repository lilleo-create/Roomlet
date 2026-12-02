import {requirePermission} from '@/features/studio/session';
import {telegramCall} from '@/lib/telegram/communications.server';
export const runtime='nodejs';
export async function GET(_request:Request,{params}:{params:Promise<{id:string}>}){
 const {supabase}=await requirePermission('customers'),{id}=await params;
 if(!/^[a-f0-9-]{36}$/i.test(id))return new Response(null,{status:404});
 const r=await supabase.from('conversation_messages').select('attachment').eq('id',id).maybeSingle();
 if(r.error||!r.data?.attachment)return new Response(null,{status:404});
 try{
  const file=await telegramCall('getFile',{file_id:r.data.attachment.file_id});
  if(typeof file.file_path!=='string'||! /^[a-zA-Z0-9_./-]+$/.test(file.file_path)||file.file_path.includes('..'))throw Error('Invalid file');
  const response=await fetch(`https://api.telegram.org/file/bot${process.env.TELEGRAM_BOT_TOKEN}/${file.file_path}`,{signal:AbortSignal.timeout(20000),cache:'no-store',redirect:'error'});
  if(!response.ok)return new Response(null,{status:502});
  // Authenticated proxy: never expose the Bot API token or an upstream URL.
  return new Response(response.body,{headers:{'Content-Type':'application/octet-stream','Content-Disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(r.data.attachment.name||'attachment'),'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
 }catch{return new Response('Не удалось получить вложение. Попробуйте позже.',{status:502});}
}
