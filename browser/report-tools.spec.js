const {test,expect}=require('@playwright/test');
const model=require('../js/model');
const {createLayoutCollection,serializeLayouts}=require('../js/variants');

for(const tool of ['размещение','линейка']) {
    test('YM-051 фильтр отчёта сохраняет инструмент — '+tool,async({page,hasTouch})=>{
        const plan=model.createProject();
        model.setPlot(plan,20,35);
        model.placeObject(plan,model.addObject(plan,'house',4,5).id,3,6);
        await page.addInitScript(text=>localStorage.setItem('yardmap.project.v1',text),
            serializeLayouts(createLayoutCollection(plan)));
        if(hasTouch) await page.setViewportSize({width:568,height:320});
        await page.goto('/');
        const press=id=>hasTouch?page.tap('#'+id):page.click('#'+id);
        const point=async(x,y)=>{
            const r=await page.locator('#plot').boundingBox();
            const pos=[r.x+x*r.width/20,r.y+y*r.height/35];
            if(hasTouch) await page.touchscreen.tap(...pos);
            else await page.mouse.click(...pos);
        };
        const state=()=>page.evaluate(()=>JSON.stringify([selectedId,viewState,history.counts(),project,localStorage]));
        await page.locator('.plot-container .building').first().focus();
        await page.locator('#view-settings summary').click();
        await page.locator('#snap-enabled').check();
        await press('apply-view-settings');
        await press('open-project-menu');
        await press('go-plan');
        if(hasTouch) await press('open-zoom');
        await press('zoom-in');
        if(hasTouch) await page.keyboard.press('Escape');
        const placing=tool==='размещение';
        const start=async()=>{
            if(placing){
                await press('open-catalog');
                await page.selectOption('#building-type','shed');
                await page.fill('#building-width','7');
                await page.fill('#building-length','6');
                await press('place-on-plan');
            }else{
                await press('ruler-mode');
                await point(10,14);
            }
        };
        const active=page.locator(placing?'#cancel-placement':'#ruler-start');
        await start();
        await expect(active).toBeVisible();
        const before=await state();
        for(const filter of ['violations','all','warnings']){
            await press('open-project-menu');
            await press('go-report');
            await page.selectOption('#rule-filter',filter);
            await expect(page.locator('#placement-issues li')).toHaveCount(filter==='violations'?0:1);
            if(filter==='all'){
                await press('open-project-menu');
                await press('go-plan');
            }else await press('report-to-plan');
            await expect(active).toBeInViewport({ratio:.99,timeout:1600});
            expect(await state()).toBe(before);
        }
        await point(13,18);
        if(placing){
            expect(await page.evaluate(()=>project.objects.at(-1))).toMatchObject({
                type:'shed',width:7,length:6,x:13,y:18,status:'placed'
            });
            expect(await page.evaluate(()=>history.counts().undo)).toBe(1);
            await expect(page.locator('#save-badge')).toHaveText('Сохранено');
        }else{
            await expect(page.locator('#ruler-status')).toHaveText('Линейка: 5 м');
            await press('ruler-exit');
            expect(await state()).toBe(before);
        }
        const saved=await state();
        await start();
        await press('open-project-menu');
        await press('go-report');
        await page.selectOption('#rule-filter','all');
        await press('report-to-plan');
        await press(placing?'cancel-placement':'ruler-exit');
        await expect(active).toBeHidden();
        expect(await state()).toBe(saved);
    });
}
