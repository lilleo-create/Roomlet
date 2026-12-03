export async function copyPaymentLink(text:string,clipboard:Pick<Clipboard,'writeText'>|undefined=typeof navigator==='undefined'?undefined:navigator.clipboard,timeoutMs=1500):Promise<boolean>{
 let timer:ReturnType<typeof setTimeout>|undefined;
 try{
  if(!clipboard)return false;
  return await Promise.race([
   clipboard.writeText(text).then(()=>true,()=>false),
   new Promise<boolean>(resolve=>{timer=setTimeout(()=>resolve(false),timeoutMs);}),
  ]);
 }catch{return false;}finally{if(timer!==undefined)clearTimeout(timer);}
}
