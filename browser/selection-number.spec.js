const {test,expect}=require('@playwright/test');
const model=require('../js/model');
const {createLayoutCollection,serializeLayouts}=require('../js/variants');

for(const [width,height] of [[480,320],[360,740]])for(const long of [false,true]){
    test('YM-072 соседние сараи '+width+(long?' с длинным именем':''),async({page,hasTouch},info)=>{
        await page.setViewportSize({width,height});
        const plan=model.createProject();
        model.setPlot(plan,20,35);
        for(const x of [3,5]){
            const shed=model.addObject(plan,'shed',1,1);
            if(long)shed.name='Сарай для хранения садового инвентаря и инструментов';
            model.placeObject(plan,shed.id,x,7);
        }
        await page.addInitScript(text=>localStorage.setItem('yardmap.project.v1',text),
            serializeLayouts(createLayoutCollection(plan)));
        await page.goto('/');
        const card=page.locator('#open-properties'),number=card.locator('#selected-number');
        const plot=page.locator('#plot'),objects=page.locator('.plot-container .building');
        const rect=await plot.boundingBox();
        const press=async selector=>hasTouch?page.tap(selector):page.click(selector);
        for(const i of [0,1]){
            const x=rect.x+(3.5+2*i)*rect.width/20,y=rect.y+7.5*rect.height/35;
            if(hasTouch)await page.touchscreen.tap(x,y);else await page.mouse.click(x,y);
            await expect(objects.nth(i)).toHaveAttribute('aria-pressed','true');
            await expect(number).toHaveText('№'+(i+1),{timeout:1500});
            await expect(number).toBeInViewport({ratio:1});
            await expect(card).toHaveAccessibleName(new RegExp('№'+(i+1)));
            await expect(page.locator('#object-select option:checked')).toContainText('№'+(i+1));
            const bounds=await card.boundingBox(),label=await number.boundingBox();
            expect(label.x).toBeGreaterThanOrEqual(bounds.x);
            expect(label.x+label.width).toBeLessThanOrEqual(bounds.x+bounds.width);
            expect(await card.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
            await expect(page.locator('#zoom-selected')).toBeInViewport({ratio:1});
            if(process.env.SELECTION_SHOTS && info.project.name==='touch' && long===(width===360)){
                await page.screenshot({path:`../docs/reports/ym072/${width}-${i+1}.png`});
            }
        }
        await press('#zoom-selected');
        expect((await plot.boundingBox()).width).toBeGreaterThan(rect.width);
        await expect(number).toHaveText('№2');
        if(await page.locator('#open-zoom').isVisible())await press('#open-zoom');
        await press('#fit-view');
        await expect(number).toHaveText('№2');
        await objects.first().press('Enter');
        await expect(number).toHaveText('№1');
        await press('#open-properties');
        await expect(page.locator('#quick-title')).toContainText('№1');
        await page.keyboard.press('Escape');
        await page.locator('#object-panel').evaluate(panel=>panel.open=true);
        await page.click('#delete-object');
        await expect(page.locator('#object-delete-summary')).toContainText('№1');
        await page.click('#cancel-delete-object');
        expect(await page.evaluate(()=>project.objects.map(o=>[o.x,o.y]))).toEqual([[3,7],[5,7]]);
        await page.click('#delete-object');
        await page.click('#confirm-delete-object');
        await expect(card).toBeHidden();
        await objects.first().press('Enter');
        await expect(number).toHaveText('№1');
        expect(await page.evaluate(()=>project.objects[0].x)).toBe(5);
    });
}
