import 'server-only';
import {flushTelegramSafely} from './communications.server';
let started=false;
export function startTelegramOutbox(){
 if(started)return;started=true;let running=false;
 const drain=async()=>{if(running)return;running=true;try{await flushTelegramSafely();}finally{running=false;}};
 const timer=setInterval(()=>{void drain();},15000);timer.unref();void drain();
}
