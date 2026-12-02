import test from 'node:test';
import assert from 'node:assert/strict';
import {parseChatUpdate,sendTelegramText} from '../src/lib/telegram/communications.ts';
test('chat parser rejects spoofed, anonymous, command and edited updates',()=>{
 const message={message_id:4,chat:{id:42,type:'private'},from:{id:42,is_bot:false,first_name:'Анна'},text:'Моя идея'};
 assert.equal(parseChatUpdate({update_id:3,message})?.text,'Моя идея');
 for(const m of [{...message,sender_chat:{id:-42}},{...message,from:{id:43,is_bot:false}},{...message,text:'/shop'},{...message,text:'x'.repeat(3501)}])assert.equal(parseChatUpdate({update_id:3,message:m}),null);
 assert.equal(parseChatUpdate({update_id:3,edited_message:message}),null);
 assert.equal(parseChatUpdate({update_id:3,message:{...message,chat:{id:-1001,type:'supergroup'},message_thread_id:2,reply_to_message:{message_id:7}}})?.replyTo,7);
});
test('Telegram delivery distinguishes definite rejection and ambiguous timeout without retry',async()=>{
 let calls=0;const timeout=(async()=>{calls++;throw Error('timeout');}) as typeof fetch;
 assert.equal((await sendTelegramText('local',42,'Hello',timeout)).status,'uncertain');assert.equal(calls,1);
 assert.equal((await sendTelegramText('local',42,'Hello',(async()=>Response.json({ok:false},{status:403})) as typeof fetch)).status,'failed');
 assert.deepEqual(await sendTelegramText('local',42,'Hello',(async()=>Response.json({ok:true,result:{message_id:8}})) as typeof fetch),{status:'sent',messageId:8});
});
