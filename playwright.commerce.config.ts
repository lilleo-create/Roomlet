import {defineConfig} from '@playwright/test';
import base from './playwright.config';
// Existing local preview + commerce-fixture.mjs. Never targets the hosted shop.
export default defineConfig({...base,testDir:'./tests/integration',testMatch:'commerce-browser.spec.ts',webServer:undefined,
 use:{...base.use,baseURL:'http://127.0.0.1:3211'},
 reporter:[['list'],['json',{outputFile:'.roomlet-demo/commerce-browser-results.json'}]],
});
