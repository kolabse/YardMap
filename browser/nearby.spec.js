const {test,expect}=require('@playwright/test');
const model=require('../js/model');
const {createLayoutCollection,serializeLayouts}=require('../js/variants');

for(const [width,height] of [[360,740],[568,320]]){
    test('YM-092 выбор рядом '+width,async({page,hasTouch},info)=>{
        const plan=model.createProject();
        model.setPlot(plan,20,35);
        for(const x of [8,10,17])model.placeObject(plan,model.addObject(plan,'shed',1,1).id,x,16);
        await page.setViewportSize({width,height});
        await page.addInitScript(text=>localStorage.setItem('yardmap.project.v1',text),
            serializeLayouts(createLayoutCollection(plan)));
        await page.goto('/');
        const items=page.locator('.plot-container .building');
        const state=()=>page.evaluate(()=>JSON.stringify([project,history.counts(),localStorage]));
        const before=await state();
        await page.click('#open-search');
        await page.fill('#object-search','Сарай');
        const result=page.locator('#search-results button').nth(1);
        await expect(result).toContainText('№2');
        await result.click();
        await expect(items.nth(1)).toHaveAttribute('aria-pressed','true');
        await page.evaluate(()=>fitView());
        const picker=page.locator('#overlap-picker'), options=page.locator('#overlap-options button');
        const box=await items.first().boundingBox(), second=await items.nth(1).boundingBox();
        const y=box.y+box.height/2;
        if(hasTouch) await page.touchscreen.tap((box.x+box.width+second.x)/2,y);
        else await items.first().press('Enter');
        await expect(options).toHaveCount(2,{timeout:2000});
        await expect(options.first()).toContainText(/№1.*X 8 м.*Y 16 м/s);
        await expect(options.last()).toContainText(/№2.*X 10 м.*Y 16 м/s);
        const bounds=await picker.boundingBox();
        expect(bounds.y).toBeGreaterThanOrEqual((await page.locator('.plot-container').boundingBox()).height+
            (await page.locator('.plot-container').boundingBox()).y-1);
        if(process.env.SHOTS92 && info.project.name==='touch')
            await page.screenshot({path:'../docs/reports/ym092/'+width+'.png'});
        await page.keyboard.press('Escape');
        await expect(picker).toBeHidden();
        await expect.poll(async()=>Math.abs((await items.first().boundingBox()).y-box.y)).toBeLessThan(1);
        if(hasTouch) await page.touchscreen.tap(box.x+box.width/2,y);
        else await items.first().press('Space');
        await expect(options.first()).toBeFocused();
        if(hasTouch) await options.first().tap();
        else {
            await page.keyboard.press('Tab');
            await page.keyboard.press('Enter');
        }
        await expect(picker).toBeHidden();
        await expect(items.nth(hasTouch?0:1)).toHaveAttribute('aria-pressed','true');
        expect(await state()).toBe(before);
        if(hasTouch) await items.last().tap();
        else await items.last().click();
        await expect(picker).toBeHidden();
        await expect(items.last()).toHaveAttribute('aria-pressed','true');
        expect(await state()).toBe(before);
    });
}
