import {expect,test} from '@playwright/test';
import {signInLocalOwner} from './local-owner';
import {signInLocalMaker} from './local-maker';

test('владелец сохраняет часы, выключенный день помнит значение, переход предупреждает',async({page,baseURL})=>{
  await signInLocalOwner(page,baseURL);
  await page.goto('/studio/settings?section=schedule');
  const save=page.getByRole('button',{name:'Сохранить изменения'});
  await expect(save).toBeDisabled();
  const nextTuesday=(await page.getByLabel('Часов в Вт').inputValue())==='5'?'7':'5';
  const mon=page.getByRole('button',{name:'Пн',exact:true});
  if(await mon.getAttribute('aria-pressed')==='false')await mon.click();
  const hours=page.getByLabel('Часов в Пн');
  await hours.fill('');await expect(hours).toBeEnabled();
  await hours.fill('4');await hours.blur();
  await mon.click();
  await page.getByRole('button',{name:'6 ч',exact:true}).click();
  await mon.click();await expect(hours).toHaveValue('4');
  const tue=page.getByRole('button',{name:'Вт',exact:true});
  if(await tue.getAttribute('aria-pressed')==='false')await tue.click();
  await page.getByLabel('Часов в Вт').fill(nextTuesday);
  await page.getByRole('link',{name:'Все настройки',exact:true}).click();
  await expect(page.getByRole('dialog',{name:'Сохранить изменения?'})).toBeVisible();
  await page.getByRole('button',{name:'Остаться',exact:true}).click();
  await save.click();await expect(page.getByText('Изменения сохранены',{exact:true})).toBeVisible();
  await expect(save).toBeDisabled();await page.reload();
  await expect(hours).toHaveValue('4');await expect(page.getByLabel('Часов в Вт')).toHaveValue(nextTuesday);
});

test('доставка сохраняется, адрес закрыт от мастера, продажи выключены',async({page,baseURL})=>{
  await signInLocalOwner(page,baseURL);await page.goto('/studio/settings?section=delivery');
  await page.getByLabel('Точный адрес самовывоза').fill('Тестовый адрес '+Date.now());
  await page.getByRole('switch',{name:/Яндекс Курьер/}).uncheck();
  await page.getByRole('switch',{name:/Самовывоз/}).uncheck();
  await expect(page.getByText(/Оба способа получения выключены/)).toBeVisible();
  await page.getByRole('button',{name:'Сохранить изменения'}).click();
  await expect(page.getByText('Изменения сохранены',{exact:true})).toBeVisible();await page.reload();
  await expect(page.getByRole('switch',{name:/Яндекс Курьер/})).not.toBeChecked();
  await page.goto('/studio/settings?section=orders');
  await expect(page.getByRole('switch',{name:/Приём заказов/})).toBeDisabled();
  await expect(page.getByRole('switch',{name:/Приём заказов/})).not.toBeChecked();
});

test('мастер видит график без глобальных и финансовых настроек',async({page,baseURL})=>{
  await signInLocalMaker(page,baseURL);await page.goto('/studio/settings');
  await expect(page.getByRole('navigation',{name:'Разделы настроек'}).getByRole('link')).toHaveCount(2);
  await page.goto('/studio/settings?section=payment');
  await expect(page.getByLabel('Инструкции для ручного перевода')).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Сохранить изменения'})).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Пн',exact:true})).toBeDisabled();
});

for(const width of [320,360,390,430,1440])test(`настройки и пустая корзина помещаются на ${width}px`,async({page,baseURL})=>{
  await page.setViewportSize({width,height:900});await signInLocalOwner(page,baseURL);
  await page.goto('/studio/settings');
  if(width<768)await expect(page.getByRole('heading',{name:'Мастерская',exact:true})).toBeHidden();
  for(const section of ['schedule','calendar','delivery']){
    await page.goto('/studio/settings?section='+section);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  }
  await page.goto('/cart');await expect(page.getByRole('heading',{name:'Место для чего-то особенного.'})).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  if(width<768){const nav=page.getByRole('navigation',{name:'Разделы магазина'});await expect(nav.getByRole('link')).toHaveText(['Главная','Каталог','Корзина','Профиль']);}
});


test('гость сохраняет избранное и корзину без дублей, счётчик обновляется',async({page})=>{
  await page.goto('/catalog');
  await page.getByRole('button',{name:'В избранное: Ночная библиотека',exact:true}).click();
  await page.getByRole('link',{name:'Избранное',exact:true}).click();
  await expect(page.getByRole('link',{name:'Ночная библиотека',exact:true})).toBeVisible();
  await page.getByRole('link',{name:'Ночная библиотека',exact:true}).click();
  await page.getByRole('button',{name:'В корзину',exact:true}).click();
  const cart=page.getByRole('navigation',{name:'Разделы магазина'}).getByRole('link',{name:/Корзина/});
  await expect(cart).toContainText('1');await page.reload();
  await expect(page.getByRole('link',{name:/В корзине/})).toBeVisible();
  await expect(cart).toContainText('1');await cart.click();
  await page.getByRole('button',{name:/Удалить.*Ночная библиотека/}).click();
  await expect(page.getByRole('heading',{name:'Место для чего-то особенного.'})).toBeVisible();
});
