const {test,expect}=require('@playwright/test');
const model=require('../js/model');
const {createLayoutCollection,serializeLayouts}=require('../js/variants');

for(const [width,height] of [[568,320],[844,390]]){
    test('YM-046 общий вид и выделение после поворота '+width,async({page,hasTouch},info)=>{
        const plan=model.createProject();
        model.setPlot(plan,20,35);
        for(const [type,xy] of [['house',3],['shed',5]]){
            model.placeObject(plan,model.addObject(plan,type,5,6).id,xy,xy);
        }
        await page.addInitScript(text=>localStorage.setItem('yardmap.project.v1',text),
            serializeLayouts(createLayoutCollection(plan)));
        const press=s=>hasTouch?page.tap(s):page.click(s);
        const shot=async name=>{
            if(process.env.COMPACT_SHOTS && info.project.name==='touch')
                await page.screenshot({path:`../docs/reports/compact/${width}-${name}.png`});
        };
        await page.setViewportSize({width:height,height:width});
        await page.goto('/');
        const plot=page.locator('#plot'),objects=page.locator('.plot-container .building');
        await objects.last().focus();
        const state=()=>page.evaluate(()=>JSON.stringify([project,history.counts()]));
        const before=await state();
        await page.setViewportSize({width,height});
        const toggle=page.locator('#open-zoom');
        await expect(toggle).toBeVisible({timeout:1800});
        expect(await page.locator('#workspace-name').evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
        const row=await page.locator('.brand-mark,#save-badge,#open-project-menu,#open-legend,#open-zoom,#pan-mode,#ruler-mode,#open-search,#open-catalog')
            .evaluateAll(els=>els.map(el=>{const r=el.getBoundingClientRect();return r.top+r.height/2;}));
        expect(Math.max(...row)-Math.min(...row)).toBeLessThan(5);
        await expect(page.locator('#zoom-in')).toBeHidden();
        await press('#open-zoom');
        await press('#zoom-in');
        await expect(page.locator('#view-status')).toContainText('125%');
        await expect(toggle).toHaveAccessibleName('Масштаб 125%');
        await press('#zoom-out');
        await expect(page.locator('#view-status')).toContainText('100%');
        await shot('menu');
        await page.keyboard.press('Escape');
        await expect(page.locator('#zoom-in')).toBeHidden();
        await toggle.press('Enter');
        await press('#fit-view');
        await expect(page.locator('#zoom-in')).toBeHidden();
        await expect(plot).toBeInViewport({ratio:.99});
        const field=await page.locator('.plot-container').boundingBox();
        const rect=await plot.boundingBox();
        await shot('overview');
        expect(rect.height).toBeGreaterThanOrEqual(height-150);
        expect(rect.y).toBeGreaterThan(field.y);
        expect(rect.y+rect.height).toBeLessThan(field.y+field.height);
        expect(rect.width/rect.height).toBeCloseTo(20/35,2);
        for(const id of ['#open-zoom','#zoom-selected','#history-controls','#open-properties','#pan-mode','#ruler-mode','#open-catalog']){
            const el=page.locator(id);
            await expect(el).toBeInViewport({ratio:.99});
            const box=await el.boundingBox();
            expect(Math.min(box.width,box.height)).toBeGreaterThanOrEqual(44);
        }
        for(const i of [0,1]){
            const point=[rect.x+6*rect.width/20,rect.y+7*rect.height/35];
            if(hasTouch)await page.touchscreen.tap(...point);
            else await page.mouse.click(...point);
            const option=page.locator('#overlap-options button').nth(i);
            if(hasTouch)await option.tap();else await option.click();
            await expect(objects.nth(i)).toHaveAttribute('aria-pressed','true');
        }
        await press('#zoom-selected');
        const selected=page.locator('.plot-container .selected-building');
        await expect(selected).toBeInViewport({ratio:.99});
        expect((await selected.boundingBox()).height).toBeGreaterThan(field.height/2);
        await shot('detail');
        const transform=()=>page.evaluate(()=>JSON.stringify([view,selectedId]));
        const detail=await transform();
        await press('#open-properties');
        await press('#cancel-properties');
        expect(await transform()).toBe(detail);
        const zoom=await page.evaluate(()=>viewState.zoom);
        await page.setViewportSize({width:height,height:width});
        await expect(selected).toBeInViewport({ratio:.99,timeout:2000});
        await page.setViewportSize({width,height});
        await expect(selected).toBeInViewport({ratio:.99,timeout:2000});
        expect(await page.evaluate(()=>viewState.zoom)).toBeCloseTo(zoom);
        await press('#pan-mode');
        await page.mouse.move(field.x+30,field.y+50);
        await page.mouse.down();
        await page.mouse.move(field.x+60,field.y+50,{steps:4});
        await page.mouse.up();
        expect(await transform()).not.toBe(detail);
        await press('#pan-mode');
        await press('#open-zoom');
        await press('#fit-view');
        // Rotation can change the document scroll offset in WebKit.
        await expect(plot).toBeInViewport({ratio:.99});
        const restoredField=await page.locator('.plot-container').boundingBox();
        expect(await plot.boundingBox()).toEqual({
            ...rect,x:rect.x-field.x+restoredField.x,y:rect.y-field.y+restoredField.y
        });
        expect(await state()).toBe(before);
        await page.setViewportSize({width:height,height:width});
        await expect(toggle).toBeHidden();
        await expect(page.locator('#fit-view')).toBeVisible();
        await expect(plot).toBeInViewport({ratio:.99});
        await expect(page.locator('#history-controls')).toBeInViewport({ratio:.99});
    });
}

test('Компактная панель при размещении и смене ориентации',async({page})=>{
    await page.setViewportSize({width:568,height:320});
    await page.goto('/');
    await page.click('#open-size');
    await page.click('#create-plot');
    await expect(page.locator('#plot')).toBeInViewport({ratio:.99});
    await page.click('#open-catalog');
    await page.selectOption('#building-type','house');
    await page.click('#place-on-plan');
    await expect(page.locator('#cancel-placement')).toBeInViewport({ratio:.99});
    await expect(page.locator('#plot')).toBeInViewport({ratio:.99});
    await page.click('#cancel-placement');
    await page.click('#open-zoom');
    await page.setViewportSize({width:320,height:568});
    await expect(page.locator('#open-zoom')).toBeHidden();
    await expect(page.locator('#zoom-in')).toBeInViewport({ratio:.99});
    await page.setViewportSize({width:568,height:320});
    await expect(page.locator('#zoom-in')).toBeHidden();
    await page.locator('#placement-report').evaluate(el=>el.scrollIntoView());
    await page.click('#open-zoom');
    await page.click('#fit-view');
    await expect(page.locator('#plot')).toBeInViewport({ratio:.99,timeout:1500});
});

test('YM-046 лента не перекрывает действия и приближение доступно только на плане',async({page})=>{
    const plan=model.createProject();
    model.setPlot(plan,20,35);
    model.placeObject(plan,model.addObject(plan,'house',5,6).id,3,3);
    model.addObject(plan,'shed',3,4);
    await page.addInitScript(text=>localStorage.setItem('yardmap.project.v1',text),
        serializeLayouts(createLayoutCollection(plan)));
    await page.setViewportSize({width:568,height:320});
    await page.goto('/');
    await page.locator('.waiting-caption').click();
    await expect(page.locator('#zoom-selected')).toBeHidden();
    await page.locator('.plot-container .building').focus();
    const zoom=page.locator('#zoom-selected');
    await expect(zoom).toBeVisible();
    for (const id of ['#open-properties','#open-object-checks','#zoom-selected','#history-controls','.waiting-card']){
        const el=page.locator(id);
        await expect(el).toBeInViewport({ratio:.99});
        expect(await el.evaluate(node=>{
            const r=node.getBoundingClientRect();
            return node.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
        })).toBe(true);
    }
    expect(await page.locator('#open-properties strong').evaluate(el=>
        el.getBoundingClientRect().width<=el.parentNode.clientWidth)).toBe(true);
    await zoom.press('Enter');
    await expect(page.locator('.plot-container .selected-building')).toBeInViewport({ratio:.99});
    await expect(page.locator('.waiting-card')).toBeInViewport({ratio:.99});
});
