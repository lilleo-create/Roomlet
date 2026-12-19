import {chromium,webkit,devices,expect} from '@playwright/test';
import {resolve} from 'node:path';
import {mkdir} from 'node:fs/promises';
const directory=resolve('.roomlet-demo/lightbox-review');await mkdir(directory,{recursive:true});
for(const engine of process.argv.includes('--webkit')?['webkit']:['chrome','webkit']){
 const browser=await (engine==='chrome'?chromium.launch({channel:'chrome'}):webkit.launch());
 try{
 for(const width of engine==='chrome'?[320,360,390,430,768,1440]:[390]){
  const context=await browser.newContext({...engine==='webkit'?devices['iPhone 13']:{},viewport:{width,height:width<768?844:1000},hasTouch:width<768,isMobile:width<768,locale:'ru-RU'});
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://127.0.0.1:3211/product/night-library');const trigger=page.getByRole('button',{name:'Увеличить фотографию',exact:true});await expect(trigger).toBeVisible();const originalY=await page.evaluate(()=>window.scrollY);await trigger.click();
  const gallery=page.locator('.roomlet-lightbox');await expect(gallery).toHaveCSS('opacity','1');const img=gallery.locator('.yarl__slide_current img');await expect.poll(()=>img.evaluate(e=>e.naturalWidth)).toBeGreaterThan(0);
  const box=await img.boundingBox();expect(box.x).toBeGreaterThanOrEqual(-1);expect(box.y).toBeGreaterThanOrEqual(-1);expect(box.x+box.width).toBeLessThanOrEqual(width+1);expect(box.y+box.height).toBeLessThanOrEqual((width<768?844:1000)+1);
  await expect(gallery).toHaveCSS('overflow','hidden');await expect(page.locator('body')).toHaveCSS('overflow','hidden');
  await page.screenshot({path:resolve(directory,`after-${engine}-${width}.png`)});
  await gallery.getByRole('button',{name:'Рассмотреть детали'}).click();
  await expect(gallery.locator('.gallery-overview span')).toBeVisible();
  const reset=gallery.getByRole('button',{name:'Целиком'});
  await expect(reset).toBeInViewport({ratio:1});
  await reset.click();
  await expect(gallery.locator('.gallery-overview')).toHaveCount(0);
  await gallery.getByRole('button',{name:'Увеличить',exact:true}).click();await expect(gallery.getByRole('button',{name:'Уменьшить',exact:true})).toBeEnabled();
  await gallery.getByRole('button',{name:'Закрыть галерею'}).click();await expect(gallery).toHaveCount(0);expect(await page.evaluate(()=>window.scrollY)).toBeCloseTo(originalY,0);expect(errors).toEqual([]);
  console.log(`PASS ${engine} ${width}: contain, originals, zoom, scroll lock/restore, no browser errors`);await context.close();
 }
 } finally{await browser.close();}
}
