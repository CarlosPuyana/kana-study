import {test,expect,Page} from '@playwright/test';
const state=(page:Page)=>page.locator('app-vocabulary-play-page').evaluate(node=>{const s=(window as any).ng.getComponent(node).learning;return {unit:s.currentUnit(),session:s.session(),feedback:s.feedback(),counts:s.ratingCounts()};});
const ledger=(page:Page)=>page.locator('app-vocabulary-play-page').evaluate(async node=>{const p=(window as any).ng.getComponent(node).progress;await p.flushAttempts();const events:any[]=[];await p.store.attempts.scan({from:'0000',to:'9999',module:'vocabulary'},(e:any)=>{events.push(e);});return events;});
async function begin(page:Page,quick=false){await page.goto('./#/vocabulary');await page.locator('.play-button').click();await page.locator(quick?'app-vocabulary-start-panel .mode:not(.secondary-start)':'app-vocabulary-start-panel .secondary-start').click();await expect(page.locator('.exercise')).toBeVisible();}
test.beforeEach(async({page},info)=>{
  await page.route('**/supabase-config.js',r=>r.fulfill({contentType:'text/javascript',body:'window.__KANA_STUDY_CONFIG__={};'}));await page.route('**/*.supabase.co/**',r=>r.abort());
  await page.addInitScript(({language,theme})=>{if(!localStorage.getItem('undo-fixture')){localStorage.clear();localStorage.setItem('undo-fixture','1');localStorage.setItem('kana-study.settings.v1',JSON.stringify({language,theme}));}},
    {language:info.project.name.includes('-en-')?'en':info.project.name.includes('-ca-')?'ca':'es',theme:info.project.name.includes('-light')?'light':'dark'});
  await page.clock.install({time:new Date('2026-11-10T12:00:00Z')});
});
test('three-day stale request keeps the answer, permits another and survives reload',async({page})=>{
  await begin(page);
  await page.locator('.reveal').click();
  await page.locator('.ratings .no').click();
  await expect(page.locator('.undo-answer')).toHaveCount(0);
  expect(await ledger(page)).toHaveLength(1);
  const saved=await state(page);
  await page.evaluate(()=>{
    const receipt=JSON.parse(localStorage.getItem('kana-study.vocabulary-undo-receipt.v1')!);
    localStorage.setItem('kana-study.vocabulary-undo-pending.v1',JSON.stringify({version:1,receipt,expected:receipt.after}));
  });
  await page.clock.setFixedTime(new Date('2026-11-13T12:00:00Z'));
  await page.reload();
  await expect(page.locator('.reveal')).toBeEnabled();
  await expect(page.locator('.save-error')).toHaveCount(0);
  expect(await state(page)).toEqual(saved);
  await page.locator('.reveal').click();
  await page.locator('.ratings .yes').click();
  expect(await ledger(page)).toHaveLength(2);
  await page.reload();
  await expect(page.locator('.reveal')).toBeEnabled();
  expect((await state(page)).session.attempts).toBe(2);
});
test('interrupted legacy retraction automatically resumes once',async({page})=>{
  await begin(page);const before=await state(page);
  await page.locator('.reveal').click();await page.locator('.ratings .yes').click();await ledger(page);
  await page.locator('app-vocabulary-play-page').evaluate(async node=>{
    const original=Storage.prototype.setItem;
    Storage.prototype.setItem=function(key,value){if(key.endsWith('vocabulary-review-events.v1'))throw Error('Synthetic reverse write failure');original.call(this,key,value);};
    try{await (window as any).ng.getComponent(node).learning.undo();}finally{Storage.prototype.setItem=original;}
  });
  expect(await page.evaluate(()=>!!localStorage.getItem('kana-study.vocabulary-undo-pending.v1'))).toBe(true);
  await page.reload();await expect(page.locator('.reveal')).toBeEnabled();
  expect(await state(page)).toEqual(before);expect(await ledger(page)).toEqual([]);
  await page.locator('.reveal').click();await page.locator('.ratings .yes').click();expect(await ledger(page)).toHaveLength(1);
});
test('quick practice still advances without Undo',async({page})=>{
  await begin(page,true);await page.locator('.options button').first().click();
  await expect(page.locator('.feedback')).toBeVisible();await expect(page.locator('.undo-answer')).toHaveCount(0);
  await page.locator('.exercise button.primary').click();await expect(page.locator('.options button').first()).toBeEnabled();
  expect(await ledger(page)).toHaveLength(1);
});
