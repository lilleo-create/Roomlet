// Production smoke: disposable customer without a password. It verifies recovery
// through public HTTPS but NEVER sets a password or changes the owner's account.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createClient} from '@supabase/supabase-js';
if(!process.argv.includes('--confirm-test-account'))throw Error('Test account flag required');
const origin=process.env.ROOMLET_SITE_URL,admin=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL,process.env.SUPABASE_SECRET_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
const email='recovery-'+randomUUID()+'@example.com';let userId,stage='create';
const jar=new Map();
async function request(path,init={},useCookies=true){const res=await fetch(origin+path,{...init,redirect:'manual',headers:{origin,...(useCookies?{cookie:[...jar].map(([k,v])=>k+'='+v).join('; ')}:{}),...init.headers}});if(useCookies)for(const c of res.headers.getSetCookie()){const pair=c.split(';')[0],i=pair.indexOf('=');if(/max-age=0(?:;|$)/i.test(c))jar.delete(pair.slice(0,i));else jar.set(pair.slice(0,i),pair.slice(i+1));}return res;}
function form(html,intent){const body=new FormData();for(const [tag] of html.matchAll(/<input\b[^>]*>/g)){const name=tag.match(/name="([^"]+)"/)?.[1],value=tag.match(/value="([^"]*)"/)?.[1]??'';if(name?.startsWith('$ACTION'))body.set(name,value.replaceAll('&quot;','"').replaceAll('&amp;','&'));}assert.ok([...body.keys()].length);body.set('intent',intent);return body;}
try{
  const created=await admin.auth.admin.createUser({email,email_confirm:true});assert.ok(!created.error);userId=created.data.user.id;
  stage='issue';const issued=await admin.auth.admin.generateLink({type:'recovery',email});assert.ok(!issued.error);
  const token=issued.data.properties.hashed_token,path='/profile/recover?type=recovery&token_hash='+encodeURIComponent(token);
  stage='scanner';for(const method of ['HEAD','GET','GET'])assert.equal((await request(path,{method},false)).status,200);
  const html=await (await request(path,{},false)).text();assert.ok(!html.includes('name="password"'));assert.ok(html.includes('Продолжить'));
  stage='cross-browser';const verify=form(html,'verify-recovery');verify.set('token_hash',token);
  const result=await request(path,{method:'POST',body:verify});assert.equal(result.status,303);
  const target=result.headers.get('location');assert.ok(!target.includes('token_hash'));
  const verified=await request(target);assert.equal(verified.status,200);const passwordHTML=await verified.text();assert.ok(passwordHTML.includes('name="password"'));
  assert.ok(![...jar.keys()].some(k=>k.includes('code-verifier')));
  stage='empty-password';const empty=form(passwordHTML,'save-recovery');empty.set('password','');
  assert.ok((await (await request(target,{method:'POST',body:empty})).text()).includes('от 8 до 128'));
  stage='replay';const replay=await (await request(path,{method:'POST',body:verify},false)).text();assert.ok(replay.includes('Ссылка истекла или уже использована'));assert.ok(!replay.includes('name="password"'));
  stage='invalid';const invalid=await (await request('/profile/recover?token_hash=invalid&type=recovery',{},false)).text();assert.ok(!invalid.includes('name="password"'));
  assert.equal((await admin.auth.admin.getUserById(userId)).data.user.id,userId);
  console.log(JSON.stringify({realSupabase:true,noPasswordAccount:true,scannerSafe:true,newBrowserWithoutVerifier:true,recoveryFormAvailable:true,emptyPasswordRejected:true,replayRejected:true,invalidLinkNoForm:true,sameUuid:true,passwordNotChanged:true}));
}catch(error){console.log(JSON.stringify({passed:false,stage,code:typeof error.code==='string'?error.code:'assertion'}));process.exitCode=1;}
finally{if(userId){const result=await admin.auth.admin.updateUserById(userId,{ban_duration:'876000h'});console.log(JSON.stringify({testAccountDisabled:!result.error}));}}
