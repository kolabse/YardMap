const {test,expect}=require('@playwright/test');

test('YM-104 генератор загружается по запросу, повтор после отказа',async({page})=>{
    let calls=0;
    await page.route('**/js/export.js',route=>++calls===1?route.fulfill({status:503}):route.continue());
    await page.goto('/');
    await page.click('#open-size');
    await page.click('#create-plot');
    await page.click('#export-panel summary');
    expect(calls).toBe(0);
    await page.click('#preview-plan');
    await expect(page.locator('#export-error')).toContainText('Повторите');
    await page.click('#preview-plan');
    await expect(page.locator('#export-preview')).toBeVisible({timeout:30000});
    await expect.poll(()=>page.locator('#export-preview').evaluate(img=>img.naturalWidth)).toBeGreaterThan(0);
    await expect(page.locator('#export-error')).toBeEmpty();
    const file=page.waitForEvent('download');
    await page.click('#export-svg');
    expect((await file).suggestedFilename()).toBe('yardmap-plan.svg');
    expect(calls).toBe(2);
});

test('YM-104 один запрос при двух действиях и отмена устаревшего снимка',async({page})=>{
    let calls=0,release;
    const gate=new Promise(resolve=>release=resolve);
    await page.goto('/');
    await page.route('**/js/export.js',async route=>{
        calls++;
        await gate;
        await route.continue();
    });
    await page.click('#open-size');
    await page.click('#create-plot');
    await page.click('#export-panel summary');
    await page.click('#preview-plan');
    await page.click('#preview-plan');
    try {
        await expect.poll(()=>calls).toBe(1);
        await page.fill('#export-scale','300');
    } finally {release();}
    await expect(page.locator('#export-error')).toContainText('изменился');
    await expect(page.locator('#export-preview')).toBeHidden();
    expect(calls).toBe(1);
});
