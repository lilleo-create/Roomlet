import {AsyncLocalStorage} from 'node:async_hooks';
type Sample={kind:string;ms:number;ok:boolean};
type Trace={action:string;start:number;samples:Sample[];age_ms:number|null};
const traces=new AsyncLocalStorage<Trace>();
// No tokens, IDs, URLs, names or message contents are written to the log.
export async function traceTelegram<T>(action:string,date:number|undefined,work:()=>Promise<T>,log:(value:string)=>void=console.info){
 const trace:Trace={action,start:performance.now(),samples:[],age_ms:date&&Number.isFinite(date)?Math.max(0,Date.now()-date*1000):null};
 return traces.run(trace,async()=>{let ok=false;try{const result=await work();ok=!(result instanceof Response)||result.status<500;return result;}finally{
  log(JSON.stringify({event:'telegram_timing',action,ok,total_ms:Math.round(performance.now()-trace.start),arrival_age_ms:trace.age_ms,rss_mb:Math.round(process.memoryUsage().rss/1048576),samples:trace.samples}));
 }});
}
export async function measuredFetch(kind:string,input:Parameters<typeof fetch>[0],init?:Parameters<typeof fetch>[1],transport:typeof fetch=fetch){
 const start=performance.now();let ok=false;try{const response=await transport(input,init);ok=response.ok;return response;}finally{traces.getStore()?.samples.push({kind,ms:Math.round(performance.now()-start),ok});}
}
export const telegramFetch:typeof fetch=(input,init)=>{
 const url=String(input),method=url.slice(url.lastIndexOf('/')+1);
 return measuredFetch('telegram:'+(/^[a-zA-Z]+$/.test(method)?method:'request'),input,init);
};
