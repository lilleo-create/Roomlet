import {readFile} from 'node:fs/promises';
import {expect,type Page} from '@playwright/test';
export async function signInLocalOwner(page:Page,baseURL?:string){
  if(!baseURL||!['http://127.0.0.1:3211','http://localhost:3211'].includes(new URL(baseURL).origin))throw Error('Settings mutations require the local preview');
  const accounts=JSON.parse(await readFile('.roomlet-demo/accounts.json','utf8'));
  const owner=accounts.find((a:{role:string})=>a.role==='owner');
  await page.goto('/studio/login');
  await page.getByLabel('Электронная почта').fill(owner.email);
  await page.getByLabel('Пароль',{exact:true}).fill(owner.password);
  await page.getByRole('button',{name:'Войти',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Сегодня',exact:true})).toBeVisible();
}
