import {test,expect} from '@playwright/test';
import {readFile,mkdir} from 'node:fs/promises';
import {createClient} from '@supabase/supabase-js';
import {signInLocalOwner} from './local-owner';
const folder='.roomlet-demo/screenshots/dec02';
test.beforeAll(async()=>{await mkdir(folder,{recursive:true});});
test('Studio: five navigation items, workshop timezone and personal-time flow',async({page,baseURL})=>{
 if(!baseURL||new URL(baseURL).hostname!=='127.0.0.1'||new URL(baseURL).port!=='3211')throw Error('Local-only test');
 const accounts=JSON.parse(await readFile('.roomlet-demo/accounts.json','utf8')),keys=JSON.parse(await readFile('.roomlet-demo/credentials.json','utf8')),owner=accounts.find((a:{role:string})=>a.role==='owner');
 const db=createClient('http://127.0.0.1:54331',keys.publishableKey,{auth:{persistSession:false,autoRefreshToken:false}});const login=await db.auth.signInWithPassword({email:owner.email,password:owner.password});if(login.error)throw Error(login.error.message);
 const [settings,hours]=await Promise.all([db.from('workshop_settings').select('updated_at,buffer_minutes').eq('id',1).single(),db.from('working_hours').select('weekday,minutes,preferred_minutes,windows').order('weekday')]);
 if(settings.error||hours.error)throw Error('Cannot read local schedule');
 const saved=await db.rpc('save_workshop_section',{p_section:'schedule',p_version:settings.data.updated_at,p_value:{timezone:'Europe/Moscow',buffer:settings.data.buffer_minutes,days:hours.data}});if(saved.error)throw Error(saved.error.message);
 await signInLocalOwner(page,baseURL);await expect(page.getByText(/МСК/)).toBeVisible();await expect(page.locator('.rs-nav a')).toHaveCount(5);
 await page.goto('/studio/calendar');await expect(page.getByRole('button',{name:'Неделя',exact:true})).toHaveAttribute('aria-pressed','true');await expect(page.getByText('Обновляем расписание…')).toBeHidden();
 await page.getByRole('button',{name:'Добавить событие',exact:true}).click();await expect(page.locator('.pc-event-types button')).toHaveCount(5);await page.getByRole('button',{name:/Личное время Несколько/}).click();await expect(page.getByRole('button',{name:'Добавить личное время',exact:true})).toBeEnabled();await page.getByLabel('Название для себя').fill('Проверка календаря');await page.screenshot({path:folder+'/personal-time-390.png',fullPage:true});
 await page.getByRole('button',{name:'Добавить личное время',exact:true}).click();await expect(page.getByRole('dialog')).toHaveCount(0);await page.getByRole('button',{name:/Проверка календаря/}).click();await page.getByRole('button',{name:'Убрать личное время',exact:true}).click();await expect(page.getByRole('dialog')).toHaveCount(0);await expect(page.getByRole('button',{name:/Проверка календаря/})).toHaveCount(0);
 await db.auth.signOut();
});
for(const width of [320,375,390,430,1440])test(`Studio composition ${width}`,async({page,baseURL},testInfo)=>{
 await page.setViewportSize({width,height:width===1440?1000:844});await signInLocalOwner(page,baseURL);
 for(const [route,name] of [['/studio','today'],['/studio/calendar','calendar'],['/studio/orders','orders'],['/studio/more','more'],['/studio/settings?section=schedule','schedule']] as const){
  await page.goto(route);if(name==='calendar')await expect(page.locator('.pc-week-summary')).toBeVisible();await expect(page.getByText('Обновляем расписание…')).toBeHidden();await expect(page.locator('.rs-content')).toBeVisible();await expect(page.getByText('Что-то пошло не так',{exact:true})).toHaveCount(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);await page.screenshot({path:`${folder}/${testInfo.project.name}-${name}-${width}.png`,fullPage:true});
 }
});
