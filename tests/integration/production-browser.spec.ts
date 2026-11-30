import {test,expect,type Page} from '@playwright/test';
import {readFile,mkdir} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
const evidence='.roomlet-demo/phase043-screenshots';
test('единый календарь: запись клиента, защита слота, перенос и производство',async({page,browser,baseURL})=>{
 test.setTimeout(180000);expect(baseURL).toBe('http://127.0.0.1:3211');await mkdir(evidence,{recursive:true});
 const accounts=JSON.parse(await readFile('.roomlet-demo/accounts.json','utf8')) as {role:string;email:string;password:string}[];
 const credentials=JSON.parse(await readFile('.roomlet-demo/credentials.json','utf8'));
 const api='http://127.0.0.1:54331';
 async function token(role:string){const a=accounts.find(a=>a.role===role)!;const r=await fetch(api+'/auth/v1/token?grant_type=password',{method:'POST',headers:{apikey:credentials.publishableKey,'content-type':'application/json'},body:JSON.stringify({email:a.email,password:a.password})});expect(r.ok).toBeTruthy();return await r.json();}
 const owner=await token('owner'),customer=await token('customer'),makerAccount=await token('maker');
 async function rpc(name:string,payload:object,auth=owner){const r=await fetch(api+'/rest/v1/rpc/'+name,{method:'POST',headers:{apikey:credentials.publishableKey,Authorization:'Bearer '+auth.access_token,'content-type':'application/json'},body:JSON.stringify(payload)});const raw=await r.text();const data=raw?JSON.parse(raw):null;if(!r.ok)throw Error(name+': '+JSON.stringify(data));return data;}
 async function login(target:Page,role:string){const a=accounts.find(a=>a.role===role)!;await target.goto('/profile/login');await target.getByLabel('Электронная почта').fill(a.email);await target.getByLabel('Пароль',{exact:true}).fill(a.password);await target.getByRole('button',{name:'Войти',exact:true}).click();await expect(target).toHaveURL(/\/profile$/);}
 const business=await rpc('roomlet_workshop_business',{}),prior=business.booking??{enabled:false,maker_id:null,duration:30,daily_limit:null,min_lead_minutes:null,windows:[],pickup_windows:[]};
 const proposed=await rpc('roomlet_production_proposal',{p_maker:owner.user.id,p_start:new Date(Date.now()+2*86400000).toISOString().slice(0,10),p_minutes:30,p_job:null});const day=proposed[0].day;
 const config={enabled:true,maker_id:owner.user.id,duration:30,daily_limit:4,min_lead_minutes:0,windows:Array.from({length:7},(_,i)=>({weekday:i+1,start:'10:00',end:'16:00'})),pickup_windows:Array.from({length:7},(_,i)=>({weekday:i+1,start:'10:00',end:'16:00'}))};
  async function delivery(value:object){const r=await fetch(api+'/rest/v1/workshop_settings?select=updated_at&id=eq.1',{headers:{apikey:credentials.publishableKey,Authorization:'Bearer '+owner.access_token}});const rows=await r.json();await rpc('save_workshop_section',{p_section:'delivery',p_value:value,p_version:rows[0].updated_at});}
 let appointment:string|undefined,order:string|undefined;
 try{
 await rpc('roomlet_save_booking_settings',{p_config:config});await delivery({...business.delivery,pickup:true});
 await page.setViewportSize({width:390,height:844});await login(page,'customer');await page.goto('/consultation');
 await page.getByRole('button',{name:'Удобная дата Выбрать дату',exact:true}).click();
 const label=new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(day+'T12:00:00Z'));
 for(let n=0;n<12&&!await page.getByRole('dialog').getByRole('button',{name:label,exact:true}).isVisible();n++)await page.getByRole('dialog').getByRole('button',{name:'Следующий период'}).click();
 await page.getByRole('dialog').getByRole('button',{name:label,exact:true}).click();
 const choices=page.getByRole('group',{name:'Свободное время'}).getByRole('button');await expect(choices.first()).toBeVisible();await choices.first().click();
 await page.getByLabel('Тема обсуждения').fill('Обсудить интерьер миниатюры');await page.getByLabel('Как связаться с вами в Telegram').fill('@roomlet_qa');
 for(const width of [320,360,390,430,768,1440]){await page.setViewportSize({width,height:width<768?844:1000});expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);await page.screenshot({path:evidence+'/consultation-'+width+'.png',fullPage:true});}
 await page.getByRole('button',{name:'Записаться',exact:true}).click();await expect(page.getByText('Запись подтверждена и сохранена в вашем профиле.',{exact:true})).toBeVisible();
 let data=await rpc('roomlet_calendar',{p_from:day,p_to:day,p_maker:owner.user.id});appointment=data.appointments.find((a:{customer_id:string})=>a.customer_id===customer.user.id).id;
 expect(data.days[0].appointments).toBe(30);
 // A second independent request cannot take the same interval.
 await expect(rpc('roomlet_book_appointment',{p_key:randomUUID(),p_data:{kind:'consultation',topic:'Конкурентный запрос',contact:'@roomlet_qa',starts_at:data.appointments[0].starts_at}},owner)).rejects.toThrow('Slot unavailable');
 const available=await rpc('roomlet_booking_slots',{p_day:day,p_kind:'consultation',p_order:null});
 const concurrent=await Promise.allSettled([owner,makerAccount].map(auth=>rpc('roomlet_book_appointment',{p_key:randomUUID(),p_data:{kind:'consultation',topic:'Проверка одновременной записи',contact:'@roomlet_qa',starts_at:available[0].starts_at}},auth)));
 const successful=concurrent.filter((r):r is PromiseFulfilledResult<string>=>r.status==='fulfilled');
 for(const result of successful)await rpc('roomlet_appointment_action',{p_id:result.value,p_action:'cancel',p_data:{},p_key:randomUUID()});
 expect(successful).toHaveLength(1);expect(concurrent.filter(r=>r.status==='rejected')).toHaveLength(1);
 const studio=await browser.newPage({baseURL});await login(studio,'owner');await studio.goto('/studio/calendar');await studio.getByLabel('Мастер',{exact:true}).selectOption(owner.user.id);
 await expect(studio.getByLabel('Загрузка выбранного периода')).toBeVisible();
 for(const width of [320,360,390,430,768,1440]){await studio.setViewportSize({width,height:width<768?844:1000});expect(await studio.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);await studio.screenshot({path:evidence+'/calendar-'+width+'.png',fullPage:true});}
 await studio.getByRole('button',{name:'Неделя',exact:true}).click();await expect(studio.getByRole('button',{name:'Неделя',exact:true})).toHaveAttribute('aria-pressed','true');await studio.getByRole('button',{name:'День',exact:true}).click();
 const slots=await rpc('roomlet_booking_slots',{p_day:day,p_kind:'consultation',p_order:null},customer);
 await rpc('roomlet_appointment_action',{p_id:appointment,p_action:'move',p_data:{starts_at:slots[slots.length-1].starts_at},p_key:randomUUID()},customer);
 data=await rpc('roomlet_calendar',{p_from:day,p_to:day,p_maker:owner.user.id});expect(data.days[0].appointments).toBe(30);
 const catalog=await rpc('roomlet_catalog',{}),product=catalog.find((p:{slug:string})=>p.slug==='tokyo-cafe');
 order=await rpc('roomlet_checkout',{p_key:randomUUID(),p_data:{test_order:true,lines:[{slug:'tokyo-cafe',mode:'made',quantity:1,expected_price:product.price_minor}],contact:{name:'Проверка производства',phone:'+79990000000',email:''},delivery:{method:'pickup',address:'',comment:'Локальный QA'},desired_date:null}});
 await studio.goto('/studio/orders/'+order);await studio.getByText('Токийское кафе · Распределить часы',{exact:true}).click();
 await studio.getByLabel('Мастер',{exact:true}).selectOption(owner.user.id);await studio.getByLabel('План, минут').fill('720');await studio.getByRole('button',{name:'Предложить распределение'}).click();await expect(studio.getByRole('button',{name:'Сохранить план',exact:true})).toBeEnabled();
 await studio.setViewportSize({width:390,height:844});await studio.screenshot({path:evidence+'/production-plan-390.png',fullPage:true});
 await studio.getByRole('button',{name:'Сохранить план',exact:true}).click();await studio.getByRole('button',{name:'Подтвердить план',exact:true}).click();await expect(studio.getByText('План сохранён',{exact:true})).toBeVisible();
 await studio.close();
 }finally{
 if(appointment)await rpc('roomlet_appointment_action',{p_id:appointment,p_action:'cancel',p_data:{},p_key:randomUUID()},customer);
 if(order)await rpc('roomlet_order_action',{p_order:order,p_action:'cancel',p_data:{},p_key:randomUUID()});
 await rpc('roomlet_save_booking_settings',{p_config:prior});await delivery(business.delivery);
 }
});
