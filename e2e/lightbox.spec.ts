import {expect,test} from '@playwright/test';

test('режим деталей показывает видимую область и возвращает фотографию целиком',async({page})=>{
  await page.goto('/product/night-library');
  const thumbs=page.getByRole('group',{name:'Виды объекта'});
  const photo=thumbs.getByRole('button',{name:'Фото 2'});
  await expect.poll(()=>photo.locator('img').evaluate((img:HTMLImageElement)=>img.naturalWidth)).toBeGreaterThan(0);
  await photo.click();
  await expect(photo).toHaveAttribute('aria-pressed','true');
  await page.getByRole('button',{name:'Увеличить фотографию'}).click();
  const gallery=page.locator('.roomlet-lightbox');
  await expect(gallery.locator('.yarl__counter')).toHaveText('2 / 2');
  await gallery.getByRole('button',{name:'Рассмотреть детали'}).click();
  const area=gallery.locator('.gallery-overview span');
  await expect(area).toBeVisible();
  const start=await area.getAttribute('style');
  await page.keyboard.press('ArrowRight');
  await expect(area).not.toHaveAttribute('style',start!);
  await gallery.getByRole('button',{name:'Целиком'}).click();
  await expect(area).toHaveCount(0);
  await expect(gallery.locator('.yarl__slide_current .yarl__slide_wrapper')).toHaveCSS('transform','matrix(1, 0, 0, 1, 0, 0)');
  await page.keyboard.press('Escape');
  await expect(gallery).toBeHidden();
  await expect(photo).toHaveAttribute('aria-pressed','true');
});

test('галерея: фото целиком, масштаб, клавиатура и возврат к странице',async({page})=>{
 await page.goto('/product/night-library');
 const trigger=page.getByRole('button',{name:'Увеличить фотографию',exact:true});
 await trigger.scrollIntoViewIfNeeded();const scroll=await page.evaluate(()=>window.scrollY);
 await trigger.click();const gallery=page.locator('.roomlet-lightbox');
 await expect(gallery).toBeVisible();await expect(gallery).toHaveCSS('opacity','1');await expect(page.locator('.store-bottom-nav:not(.is-inline)')).toBeHidden();
 const image=gallery.locator('.yarl__slide_current img');
 await expect.poll(()=>image.evaluate((img:HTMLImageElement)=>img.naturalWidth)).toBeGreaterThan(0);
 const bounds=await image.boundingBox();expect(bounds!.x).toBeGreaterThanOrEqual(-1);expect(bounds!.y).toBeGreaterThanOrEqual(-1);expect(bounds!.x+bounds!.width).toBeLessThanOrEqual(page.viewportSize()!.width+1);expect(bounds!.y+bounds!.height).toBeLessThanOrEqual(page.viewportSize()!.height+1);
 await expect(gallery.locator('.yarl__counter')).toHaveText('1 / 2');
 const wrapper=gallery.locator('.yarl__slide_current .yarl__slide_wrapper');
 await image.dblclick({delay:80});await expect(wrapper).not.toHaveCSS('transform','matrix(1, 0, 0, 1, 0, 0)');
 await image.dblclick({delay:80});await expect(wrapper).toHaveCSS('transform','matrix(1, 0, 0, 1, 0, 0)');
 await image.dblclick({delay:80});await expect(wrapper).not.toHaveCSS('transform','matrix(1, 0, 0, 1, 0, 0)');
 await gallery.getByRole('button',{name:'Следующая фотография'}).click();await expect(gallery.locator('.yarl__counter')).toHaveText('2 / 2');
 await expect(wrapper).toHaveCSS('transform','matrix(1, 0, 0, 1, 0, 0)');
 await page.keyboard.press('ArrowLeft');await expect(gallery.locator('.yarl__counter')).toHaveText('1 / 2');
 await page.keyboard.press('Escape');await expect(gallery).toBeHidden();
 await expect(trigger).toBeFocused();expect(await page.evaluate(()=>window.scrollY)).toBeCloseTo(scroll,0);
 await expect(page.locator('.store-bottom-nav:not(.is-inline)')).toBeVisible();
});

test.describe('сенсорная галерея',()=>{
 test.use({hasTouch:true,isMobile:true,viewport:{width:390,height:844}});
 test('горизонтальный жест меняет ракурс без открытия галереи, вертикальный листает страницу',async({page,context})=>{
  await page.goto('/product/night-library');
  const main=page.getByRole('button',{name:'Увеличить фотографию'});
  await expect(main).toBeEnabled();
  const cdp=await context.newCDPSession(page);
  async function swipe(dx:number,dy:number){
   const box=(await main.boundingBox())!;
   const x=box.x+box.width*.75,y=box.y+box.height*.75;
   await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
   for(let i=1;i<=8;i++)await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x+dx*i/8,y:y+dy*i/8}]});
   await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
  }
  await swipe(-170,12);
  const second=page.getByRole('button',{name:'Фото 2'});
  await expect(second).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('.roomlet-lightbox')).toHaveCount(0);
  await swipe(-60,-160);
  await expect.poll(()=>page.evaluate(()=>window.scrollY)).toBeGreaterThan(0);
  await expect(second).toHaveAttribute('aria-pressed','true');
  await cdp.detach();
 });
 test('pinch, перемещение, двойное нажатие, свайп и сброс масштаба',async({page,context})=>{
  await page.goto('/product/night-library');await page.getByRole('button',{name:'Увеличить фотографию',exact:true}).click();
  const gallery=page.locator('.roomlet-lightbox'),wrapper=gallery.locator('.yarl__slide_current .yarl__slide_wrapper');
  await expect(gallery).toHaveCSS('opacity','1');await expect(gallery.getByRole('button',{name:'Увеличить',exact:true})).toBeEnabled();
  const cdp=await context.newCDPSession(page);
  const touch=(type:"touchStart"|"touchMove"|"touchEnd",points:{x:number;y:number;id:number}[])=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:points.map(p=>({...p,radiusX:2,radiusY:2,force:1}))});
  await touch('touchStart',[{x:150,y:440,id:0},{x:240,y:440,id:1}]);
  for(let n=1;n<=8;n++){await touch('touchMove',[{x:150-n*9,y:440,id:0},{x:240+n*9,y:440,id:1}]);await page.waitForTimeout(20);}
  await touch('touchEnd',[]);await expect(wrapper).not.toHaveCSS('transform','matrix(1, 0, 0, 1, 0, 0)');
  const before=await wrapper.getAttribute('style');await touch('touchStart',[{x:180,y:440,id:0}]);
  for(let n=1;n<=6;n++){await touch('touchMove',[{x:180+n*12,y:440+n*8,id:0}]);await page.waitForTimeout(20);}
  await touch('touchEnd',[]);await expect(wrapper).not.toHaveAttribute('style',before!);
  for(let n=0;n<6&&await gallery.getByRole('button',{name:'Уменьшить',exact:true}).isEnabled();n++){await gallery.getByRole('button',{name:'Уменьшить',exact:true}).click();}
  await expect(wrapper).toHaveCSS('transform','matrix(1, 0, 0, 1, 0, 0)');await page.waitForTimeout(350);
  await page.touchscreen.tap(195,440);await page.waitForTimeout(80);await page.touchscreen.tap(195,440);
  await expect(wrapper).not.toHaveCSS('transform','matrix(1, 0, 0, 1, 0, 0)');await page.waitForTimeout(350);
  await page.touchscreen.tap(195,440);await page.waitForTimeout(80);await page.touchscreen.tap(195,440);
  await expect(wrapper).toHaveCSS('transform','matrix(1, 0, 0, 1, 0, 0)');await page.waitForTimeout(350);
  await touch('touchStart',[{x:310,y:440,id:0}]);for(let n=1;n<=10;n++){await touch('touchMove',[{x:310-n*25,y:440,id:0}]);await page.waitForTimeout(20);}await touch('touchEnd',[]);
  await expect(gallery.locator('.yarl__counter')).toHaveText('2 / 2');await expect(wrapper).toHaveCSS('transform','matrix(1, 0, 0, 1, 0, 0)');
  await gallery.getByRole('button',{name:'Закрыть галерею'}).click();await expect(gallery).toBeHidden();
 });
});
