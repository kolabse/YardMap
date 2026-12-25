const {test,expect}=require('@playwright/test');
const model=require('../js/model');
const {createLayoutCollection,serializeLayouts}=require('../js/variants');

for(const [width,height] of [[360,740],[568,320],[1280,720]]){
    test('YM-101 дробные координаты '+width,async({page})=>{
        const plan=model.createProject();
        model.setPlot(plan,20,35);
        for(const x of [9.123456789,10.123456789]) for(const y of [16.123456789,17.123456789,18.123456789])
            model.placeObject(plan,model.addObject(plan,'shed',0.6,0.6).id,x,y);
        await page.setViewportSize({width,height});
        const load=async()=>{
            await page.evaluate(text=>localStorage.setItem('yardmap.project.v1',text),
                serializeLayouts(createLayoutCollection(plan)));
            await page.reload();
        };
        await page.goto('/');
        await load();
        const items=page.locator('.plot-container .building'), options=page.locator('#overlap-options button');
        const state=()=>page.evaluate(()=>JSON.stringify([project,history.counts(),localStorage]));
        const before=await state();
        await items.first().press('Enter');
        const first=await options.first().textContent();
        expect(first).toContain('9,12\u00a0м');
        expect(first.replaceAll('\u00a0',' ')).toContain('X ≈ 9,12 м · Y ≈ 16,12 м');
        expect(await options.evaluateAll(nodes=>nodes.every(b=>b.scrollWidth<=b.clientWidth+1 && b.scrollHeight<=b.clientHeight+1))).toBe(true);
        await page.click('#near-count');
        await expect(options.first()).toContainText('X 9,123456789 м · Y 16,123456789 м');
        await page.keyboard.press('Escape');
        expect(await state()).toBe(before);

        model.placeObject(plan,plan.objects[1].id,9.124,16.124);
        await load();
        const prior=await state();
        await items.first().press('Enter');
        await expect(options.first()).toContainText('№1');
        await expect(options.nth(1)).toContainText('№2');
        await expect(options.nth(1)).toContainText('X ≈ 9,12 м · Y ≈ 16,12 м');
        const number=Number((await options.last().textContent()).match(/№(\d+)/)[1]);
        await options.last().click();
        await expect(items.nth(number-1)).toHaveAttribute('aria-pressed','true');
        expect(await state()).toBe(prior);
    });

    test('YM-096 длинные одинаковые имена '+width,async({page,hasTouch},info)=>{
        const plan=model.createProject(), name='Инвентарный сарай для садовых инструментов и удобрений';
        model.setPlot(plan,20,35);
        for(const y of [16,17,18]) for(const x of [9,10]){
            const o=model.addObject(plan,'shed',0.6,0.6);
            o.name=name;
            model.placeObject(plan,o.id,x,y);
            if(x===10 && y===16) o.locked=true;
        }
        await page.setViewportSize({width,height});
        await page.addInitScript(text=>localStorage.setItem('yardmap.project.v1',text),
            serializeLayouts(createLayoutCollection(plan)));
        await page.goto('/');
        const items=page.locator('.plot-container .building'), options=page.locator('#overlap-options button');
        const state=()=>page.evaluate(()=>JSON.stringify([project,history.counts(),localStorage]));
        const before=await state(), box=await items.first().boundingBox();
        const open=async()=>{
            if(hasTouch) await items.first().tap();
            else await items.first().press('Enter');
            await expect(options.first()).toBeFocused();
        };
        await open();
        const n=await options.count();
        expect(n).toBeGreaterThan(2);
        expect(await options.evaluateAll(nodes=>nodes.every(b=>b.scrollHeight<=b.clientHeight+1))).toBe(true);
        await expect(page.locator('#near-count')).toHaveText(String(n));
        await expect(page.locator('#near-count')).toBeVisible();
        await expect(options.nth(1)).toContainText('🔒');
        await expect(options.first()).toContainText(/№1.*X 9\u00a0м.*Y 16\u00a0м/s);
        await expect(options.first()).toHaveAccessibleName(new RegExp(name));
        await expect(options.first().locator('span')).toHaveText(name);
        const map=await page.locator('.plot-container').boundingBox();
        expect((await page.locator('#overlap-picker').boundingBox()).y).toBeGreaterThanOrEqual(map.y+map.height-1);
        if(process.env.SHOTS96 && info.project.name==='touch')
            await page.screenshot({path:'../docs/reports/ym096/'+width+'.png'});
        await page.click('#near-count');
        await expect(options.nth(1)).toContainText('Закреплён');
        await expect(options.last()).toContainText(name);
        await expect(options.last().locator('span')).toHaveCount(0);
        await page.keyboard.press('Escape');
        await expect.poll(async()=>Math.abs((await items.first().boundingBox()).y-box.y)).toBeLessThan(1);
        await open();
        if(hasTouch){
            await options.last().scrollIntoViewIfNeeded();
            await options.last().tap();
        }else{
            for(let i=1;i<n;i++)await page.keyboard.press('Tab');
            await expect(options.last()).toBeFocused();
            await page.keyboard.press('Enter');
        }
        await expect(items.nth(n-1)).toHaveAttribute('aria-pressed','true');
        expect(await state()).toBe(before);
    });
}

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
        await expect(options.first()).toContainText(/№1.*X 8\u00a0м.*Y 16\u00a0м/s);
        await expect(options.last()).toContainText(/№2.*X 10\u00a0м.*Y 16\u00a0м/s);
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
