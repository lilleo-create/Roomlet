import 'server-only';
import {createHash} from 'node:crypto';
import {createClient} from '@supabase/supabase-js';
import {supabaseConfig} from '@/lib/supabase/config';
import {telegramAdmin} from './http.server';
import {createAssertion} from './assertion.server';
import {issuerConfig} from './config.server';
import {inquiryIdentity} from './inquiry';
import type {ChatUpdate} from './communications';

// Called only for a private message from a verified webhook with a saved inquiry intent.
// Reuses the existing OIDC provider and its identity/tombstone guards; never merges accounts.
export async function ensureInquiryIdentity(update:ChatUpdate){
 const db=telegramAdmin(),id=String(update.senderId),expiresAt=Math.floor(Date.now()/1000)+60;
 const proof=createHash('sha256').update('bot-inquiry:'+id+':'+update.updateId).digest('hex');
 async function rpc(name:string,args:Record<string,unknown>){const r=await db.rpc(name,args);if(r.error)throw Error('Identity check unavailable');return r.data;}
 return inquiryIdentity({
  known:async()=>!!await rpc('roomlet_telegram_account',{p_telegram_id:id}),
  detached:async()=>await rpc('roomlet_telegram_detached',{p_telegram_id:id})===true,
  consume:async()=>await rpc('consume_telegram_launch',{proof_hash:proof,valid_until:new Date(expiresAt*1000).toISOString()})===true,
  create:async()=>{
   const {origin,keys}=issuerConfig(),{url,key}=supabaseConfig();
   const auth=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}}).auth;
   const credentials=createAssertion({telegramId:id,displayName:update.name,username:null,languageCode:null,photoUrl:null,expiresAt,replayKey:proof},origin,keys);
   const result=await auth.signInWithIdToken(credentials);
   if(result.error||!result.data.user||!result.data.session)return false;
   try{return await rpc('roomlet_telegram_account',{p_telegram_id:id})===result.data.user.id;}
   finally{await auth.signOut({scope:'local'});}
  },
 });
}
