import {readFile} from 'node:fs/promises';
import {test,expect} from '@playwright/test';
import {signInLocalOwner} from './local-owner';

test('роль admin, персональные разрешения maker и отзыв действуют в существующем сеансе',async({page,browser,baseURL})=>{
  test.setTimeout(90_000);
  await signInLocalOwner(page,baseURL);
  const accounts=JSON.parse(await readFile('.roomlet-demo/accounts.json','utf8'));
  const customer=accounts.find((a:{role:string})=>a.role==='customer');
  await page.goto('/studio/team');
  await page.getByLabel('Roomlet ID, Telegram ID или почта').fill(customer.email);
  await page.getByRole('button',{name:'Найти участника',exact:true}).click();
  await page.getByRole('link',{name:'Управлять доступом'}).click();
  await expect(page).toHaveURL(/\/studio\/team\/[\da-f-]+$/);
  const target=page.url();
  const setRole=async(role:string)=>{
    await page.goto(target);
    await page.getByRole('radio',{name:new RegExp('^'+role)}).check();
  };
  const save=async()=>{
    await page.getByRole('button',{name:'Сохранить изменения',exact:true}).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByRole('button',{name:'Подтвердить',exact:true}).click();
    await expect(page.getByRole('status')).toContainText('Доступ участника изменён');
  };
  const context=await browser.newContext({baseURL});const member=await context.newPage();
  try{
    await expect(page.getByRole('button',{name:'Сохранить изменения',exact:true})).toBeDisabled();
    await setRole('Администратор');
    for(const width of [320,360,390,430,1440]){
      await page.setViewportSize({width,height:900});
      expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
    await save();
    await member.goto('/studio/login');
    await member.getByLabel('Электронная почта').fill(customer.email);
    await member.getByLabel('Пароль',{exact:true}).fill(customer.password);
    await member.getByRole('button',{name:'Войти',exact:true}).click();
    await expect(member.getByRole('heading',{name:'Сегодня',exact:true})).toBeVisible();
    await member.goto('/studio/settings?section=payment');
    await expect(member.getByLabel('Индивидуальный проект, % предоплаты')).toBeEditable();
    await member.goto('/studio/team');await expect(member.getByRole('heading',{name:'Команда',exact:true})).toBeVisible();
    await setRole('Мастер');
    for(const name of ['Управление заказами','Общение с покупателями','Производственный календарь'])await page.getByRole('checkbox',{name,exact:true}).uncheck();
    await save();
    await member.goto('/studio/products');await expect(member.getByRole('heading',{name:'Изделия',exact:true})).toBeVisible();
    await member.goto('/studio/products/new');await expect(member.getByLabel('Себестоимость в той же валюте')).toHaveCount(0);
    for(const path of ['/studio/calendar','/studio/orders','/studio/team','/studio/settings']){
      const response=await member.goto(path);expect(response?.status()).toBe(404);
    }
    await setRole('Покупатель');await save();
    await member.goto('/studio');await expect(member).toHaveURL(/\/studio\/login/);
  }finally{
    await page.goto(target);
    if(!(await page.getByRole('radio',{name:/^Покупатель/}).isChecked())){await page.getByRole('radio',{name:/^Покупатель/}).check();await save();}
    await context.close();
  }
});
