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
