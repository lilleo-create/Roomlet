import {readFile,mkdir} from 'node:fs/promises';
import {test,expect,type Page} from '@playwright/test';
import {resolve} from 'node:path';

const evidence=resolve('.roomlet-demo/phase042-screenshots');
test('реальный заказ: корзина → подтверждение → оплата → получение',async({page,browser,baseURL})=>{
 test.setTimeout(120000);
 expect(baseURL).toBe('http://127.0.0.1:3211');
 const accounts=JSON.parse(await readFile('.roomlet-demo/accounts.json','utf8')) as {role:string;email:string;password:string}[];
 async function login(target:Page,role:string){const account=accounts.find(a=>a.role===role)!;await target.goto('/profile/login');await target.getByLabel('Электронная почта').fill(account.email);await target.getByLabel('Пароль',{exact:true}).fill(account.password);await target.getByRole('button',{name:'Войти',exact:true}).click();await expect(target).toHaveURL(/\/profile$/);}
 await mkdir(evidence,{recursive:true});await page.setViewportSize({width:390,height:844});await login(page,'customer');
 await page.goto('/product/qa-commerce');if(await page.getByRole('button',{name:'В корзину',exact:true}).isVisible())await page.getByRole('button',{name:'В корзину',exact:true}).click();await page.goto('/cart');
 await page.getByRole('button',{name:'Перейти к оформлению'}).click();
 await page.getByLabel('Миниатюра для проверки оформления',{exact:true}).fill('2');
 await page.getByLabel('Ваше имя',{exact:true}).fill('Проверка оформления');await page.getByLabel(/^Телефон/).fill('+79990000000');if(await page.getByLabel('Адрес доставки',{exact:true}).isVisible())await page.getByLabel('Адрес доставки',{exact:true}).fill('Москва, тестовый адрес');
 await expect(page.getByText('13 000,00 ₽',{exact:true})).toBeVisible();
 await expect(page.getByText('Итого',{exact:true})).toHaveCount(0);
 for(const width of [320,360,390,430,768,1440]){await page.setViewportSize({width,height:width<768?844:1000});expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);await page.evaluate(()=>window.scrollTo(0,0));await page.screenshot({path:resolve(evidence,`checkout-${width}.png`),fullPage:true});}
 await page.getByRole('button',{name:'Отправить заказ',exact:true}).click();await expect(page).toHaveURL(/\/profile\/orders\/[a-f0-9-]{36}$/);
 const orderId=new URL(page.url()).pathname.split('/').pop()!;await expect(page.getByText('На рассмотрении',{exact:true})).toBeVisible();
 const studio=await browser.newPage({baseURL});await login(studio,'owner');await studio.goto('/studio/orders/'+orderId);
 for(const name of ['Дата готовности','Дата передачи']){await studio.getByRole('button',{name:new RegExp('^'+name)}).click();const calendar=studio.getByRole('dialog');const today=calendar.locator('[aria-current="date"]');await today.click();}
 await studio.getByRole('button',{name:'Подтвердить условия',exact:true}).click();await studio.getByRole('dialog').getByRole('button',{name:'Подтвердить',exact:true}).click();await expect(studio.getByText('Подтверждён',{exact:true})).toBeVisible();
 await studio.getByText('Записать поступление или возврат',{exact:true}).click();await studio.getByLabel('Сумма, RUB').fill('13000');await studio.getByRole('button',{name:'Записать платёж',exact:true}).click();await studio.getByRole('dialog').getByRole('button',{name:'Подтвердить',exact:true}).click();await expect(studio.getByRole('dialog')).toBeHidden();
 await studio.getByLabel('Внутренняя заметка').fill('Скрытая заметка QA');await studio.getByRole('button',{name:'Сохранить заметку',exact:true}).click();await studio.getByRole('dialog').getByRole('button',{name:'Подтвердить',exact:true}).click();await expect(studio.getByRole('dialog')).toBeHidden();
 await studio.getByRole('button',{name:'Отметить готовность',exact:true}).click();await studio.getByRole('dialog').getByRole('button',{name:'Подтвердить',exact:true}).click();await expect(studio.getByText('Готов к передаче',{exact:true})).toBeVisible();
 for(const width of [320,360,390,430,768,1440]){await studio.setViewportSize({width,height:width<768?844:1000});expect(await studio.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);await studio.evaluate(()=>window.scrollTo(0,0));await studio.screenshot({path:resolve(evidence,`studio-order-${width}.png`),fullPage:true});await studio.screenshot({path:resolve(evidence,`studio-first-screen-${width}.png`)});}
 await studio.getByRole('button',{name:'Подтвердить получение',exact:true}).click();await studio.getByRole('dialog').getByRole('button',{name:'Подтвердить',exact:true}).click();await expect(studio.getByText('Завершён',{exact:true})).toBeVisible();
 await page.reload();await expect(page.getByText('Завершён',{exact:true})).toBeVisible();await expect(page.getByText('Скрытая заметка QA')).toHaveCount(0);
 await page.setViewportSize({width:390,height:844});await page.screenshot({path:resolve(evidence,'customer-order-390.png'),fullPage:true});
 await page.goto('/studio/orders');await expect(page).not.toHaveURL(/\/studio\/orders$/);
 await studio.goto('/studio/orders/new');await expect(studio.getByRole('heading',{name:'Новый заказ'})).toBeVisible();await studio.setViewportSize({width:390,height:844});await studio.screenshot({path:resolve(evidence,'manual-order-390.png'),fullPage:true});await studio.getByLabel('Имя',{exact:true}).fill('Внешний покупатель QA');await studio.getByLabel('Телефон',{exact:true}).fill('+79990000001');await studio.getByLabel('Название изделия',{exact:true}).fill('Комната по индивидуальному эскизу');await studio.getByLabel('Цена за единицу').fill('17000');await studio.getByRole('button',{name:'Создать заказ',exact:true}).click();await expect(studio).toHaveURL(/\/studio\/orders\/[a-f0-9-]{36}$/);await expect(studio.getByText('Внешний покупатель QA',{exact:true})).toBeVisible();await studio.close();
});

test('admin: финансовые операции, возврат и отмена через Studio',async({page,baseURL})=>{
 test.setTimeout(90000);expect(baseURL).toBe('http://127.0.0.1:3211');
 const {createClient}=await import('@supabase/supabase-js');const {randomUUID}=await import('node:crypto');
 const accounts=JSON.parse(await readFile('.roomlet-demo/accounts.json','utf8')) as {role:string;email:string;password:string}[];
 const keys=JSON.parse(await readFile('.roomlet-demo/credentials.json','utf8'));
 const client=()=>createClient('http://127.0.0.1:54331',keys.publishableKey,{auth:{persistSession:false,autoRefreshToken:false}});
 const owner=client(),admin=client(),ownerAccount=accounts.find(a=>a.role==='owner')!,maker=accounts.find(a=>a.role==='maker')!;
 expect((await owner.auth.signInWithPassword(ownerAccount)).error).toBeNull();const auth=await admin.auth.signInWithPassword(maker);expect(auth.error).toBeNull();const id=auth.data.user!.id;
 const initial=await owner.rpc('roomlet_team_member',{p_user_id:id});expect(initial.error).toBeNull();expect(initial.data!.member_role).toBe('maker');
 expect((await owner.rpc('roomlet_change_member_access',{p_user_id:id,p_role:'admin',p_permissions:[],p_expected_role:'maker',p_version:initial.data!.updated_at})).error).toBeNull();
 try{
  const payload={contact:{name:'QA admin возврат',phone:'+79990000002',email:''},delivery:{method:'pickup',address:'',comment:''},currency:'RUB',items:[{title:'QA ручной проект',kind:'custom',quantity:1,unit_price_minor:10000}]};
  const created=await admin.rpc('roomlet_manual_order',{p_key:randomUUID(),p_data:payload});expect(created.error).toBeNull();const order=created.data;
  const day=new Date(Date.now()+7*86400000).toISOString().slice(0,10);
  expect((await admin.rpc('roomlet_order_action',{p_order:order,p_action:'confirm',p_data:{ready_date:day,handover_date:day},p_key:randomUUID()})).error).toBeNull();
  await page.goto('/profile/login');await page.getByLabel('Электронная почта').fill(maker.email);await page.getByLabel('Пароль',{exact:true}).fill(maker.password);await page.getByRole('button',{name:'Войти',exact:true}).click();await expect(page).toHaveURL(/\/profile$/);
  await page.goto('/studio/orders/'+order);await page.getByText('Записать поступление или возврат',{exact:true}).click();
  const record=async()=>{await page.getByRole('button',{name:'Записать платёж',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'Подтвердить',exact:true}).click();await expect(page.getByRole('dialog')).toBeHidden();};
  await page.getByLabel('Сумма, RUB').fill('100');await record();await expect(page.getByRole('button',{name:'Отменить заказ',exact:true})).toBeDisabled();
  await page.getByLabel('Операция',{exact:true}).selectOption('refund');await record();await expect(page.getByRole('button',{name:'Отменить заказ',exact:true})).toBeEnabled();
  await page.getByRole('button',{name:'Отменить заказ',exact:true}).click();await page.getByRole('dialog').getByRole('button',{name:'Подтвердить',exact:true}).click();await expect(page.getByRole('dialog')).toBeHidden();
  const result=await admin.from('orders').select('status,paid_minor,delivery_paid_minor').eq('id',order).single();expect(result.error).toBeNull();expect(result.data).toEqual({status:'cancelled',paid_minor:0,delivery_paid_minor:0});
  expect((await admin.from('order_payments').select('id').eq('order_id',order)).data).toHaveLength(2);
  await page.setViewportSize({width:390,height:844});await page.screenshot({path:resolve(evidence,'admin-refund-390.png'),fullPage:true});
 } finally{
  const current=await owner.rpc('roomlet_team_member',{p_user_id:id});
  expect((await owner.rpc('roomlet_change_member_access',{p_user_id:id,p_role:'maker',p_permissions:initial.data!.permissions,p_expected_role:'admin',p_version:current.data!.updated_at})).error).toBeNull();
 }
});


test('закрытые продажи: owner и admin проходят тестовый заказ через обычный каталог',async({page,browser,baseURL})=>{
 test.setTimeout(120000);expect(baseURL).toBe('http://127.0.0.1:3211');
 const {createClient}=await import('@supabase/supabase-js');
 const accounts=JSON.parse(await readFile('.roomlet-demo/accounts.json','utf8')) as {role:string;email:string;password:string}[];
 const keys=JSON.parse(await readFile('.roomlet-demo/credentials.json','utf8'));
 const api=()=>createClient('http://127.0.0.1:54331',keys.publishableKey,{auth:{persistSession:false,autoRefreshToken:false}});
 const owner=api(),admin=api(),ownerAccount=accounts.find(a=>a.role==='owner')!,maker=accounts.find(a=>a.role==='maker')!;
 expect((await owner.auth.signInWithPassword(ownerAccount)).error).toBeNull();const auth=await admin.auth.signInWithPassword(maker);expect(auth.error).toBeNull();const id=auth.data.user!.id;
 const settings=await owner.rpc('roomlet_checkout_settings');expect(settings.error).toBeNull();expect(settings.data.enabled).toBe(false);expect(settings.data.test_allowed).toBe(true);
 const catalog=await owner.rpc('roomlet_catalog');expect(catalog.error).toBeNull();const product=catalog.data.find((p:{is_demo:boolean;ready_quantity:number})=>p.is_demo&&p.ready_quantity>0);expect(product).toBeTruthy();
 const initial=await owner.rpc('roomlet_team_member',{p_user_id:id});expect(initial.error).toBeNull();expect(initial.data.member_role).toBe('maker');
 expect((await owner.rpc('roomlet_change_member_access',{p_user_id:id,p_role:'admin',p_permissions:[],p_expected_role:'maker',p_version:initial.data.updated_at})).error).toBeNull();
 try{
  for(const [index,account] of [ownerAccount,maker].entries()){
   const target=index===0?page:await browser.newPage({baseURL});await target.setViewportSize({width:390,height:844});
   await target.goto('/profile/login');await target.getByLabel('Электронная почта').fill(account.email);await target.getByLabel('Пароль',{exact:true}).fill(account.password);await target.getByRole('button',{name:'Войти',exact:true}).click();await expect(target).toHaveURL(/\/profile$/);
   await target.goto('/cart');for(const button of await target.getByRole('button',{name:/^Удалить:/}).all())await button.click();
   await target.goto('/product/'+product.slug);await target.getByRole('button',{name:'В корзину',exact:true}).click();await target.goto('/cart');await target.getByRole('button',{name:'Оформить тестовый заказ',exact:true}).click();
   await target.getByLabel('Ваше имя',{exact:true}).fill('Тест команды');await target.getByLabel(/^Телефон/).fill('+79990000000');
   if(await target.getByLabel('Адрес доставки',{exact:true}).isVisible())await target.getByLabel('Адрес доставки',{exact:true}).fill('Тестовый адрес');
   for(const width of index===0?[320,390,1440]:[390]){await target.setViewportSize({width,height:844});expect(await target.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);await target.screenshot({path:resolve(evidence,'staff-test-checkout-'+index+'-'+width+'.png'),fullPage:true});}
   await target.getByRole('button',{name:'Отправить тестовый заказ',exact:true}).click();await expect(target).toHaveURL(/\/profile\/orders\/[a-f0-9-]{36}$/);const orderId=new URL(target.url()).pathname.split('/').pop()!;
   await expect(target.getByText(/Тестовый заказ/)).toBeVisible();await target.goto('/studio/orders/'+orderId);
   for(const name of ['Дата готовности','Дата передачи']){await target.getByRole('button',{name:new RegExp('^'+name)}).click();await target.getByRole('dialog').locator('[aria-current="date"]').click();}
   const confirm=async(name:string)=>{await target.getByRole('button',{name,exact:true}).click();await target.getByRole('dialog').getByRole('button',{name:'Подтвердить',exact:true}).click();await expect(target.getByRole('dialog')).toBeHidden();};
   await confirm('Подтвердить условия');await target.getByText('Записать поступление или возврат',{exact:true}).click();await target.getByLabel('Сумма, RUB').fill(String(product.price_minor/100));await confirm('Записать платёж');
   if(index===0){await confirm('Отметить готовность');await confirm('Подтвердить получение');await expect(target.getByText('Завершён',{exact:true})).toBeVisible();}
   else{await target.getByLabel('Операция',{exact:true}).selectOption('refund');await confirm('Записать платёж');await confirm('Отменить заказ');await expect(target.getByText('Отменён',{exact:true})).toBeVisible();}
   const row=await owner.from('orders').select('is_test,status,customer_id').eq('id',orderId).single();expect(row.error).toBeNull();expect(row.data!.is_test).toBe(true);
   await target.setViewportSize({width:390,height:844});await target.screenshot({path:resolve(evidence,'staff-test-studio-'+index+'-390.png'),fullPage:true});
   expect((await owner.rpc('roomlet_catalog')).data!.find((p:{slug:string})=>p.slug===product.slug).ready_quantity).toBe(product.ready_quantity);
   if(index!==0)await target.close();
  }
  expect((await owner.rpc('roomlet_checkout_settings')).data).toEqual(settings.data);
 }finally{const current=await owner.rpc('roomlet_team_member',{p_user_id:id});expect((await owner.rpc('roomlet_change_member_access',{p_user_id:id,p_role:'maker',p_permissions:initial.data.permissions,p_expected_role:'admin',p_version:current.data.updated_at})).error).toBeNull();}
});
