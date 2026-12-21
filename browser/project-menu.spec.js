const {test,expect}=require('@playwright/test');
const model=require('../js/model');
const {createLayoutCollection,serializeLayouts}=require('../js/variants');

test('YM-039 переходы поверх длинного отчёта и возврат к карте',async({page,hasTouch})=>{
    const plan=model.createProject();
    model.setPlot(plan,20,35);
    plan.name='Мой сад '.repeat(24);
    for(let i=0;i<20;i++) model.placeObject(plan,model.addObject(plan,'house',3,4).id,1+i%4*5,1+Math.floor(i/4)*7);
    model.addObject(plan,'shed',3,4);
    await page.addInitScript(text=>localStorage.setItem('yardmap.project.v1',text),
        serializeLayouts(createLayoutCollection(plan)));
    await page.goto('/');
    const press=id=>hasTouch?page.tap('#'+id):page.click('#'+id);
    const menu=page.locator('#open-project-menu');
    await expect(menu).toBeVisible({timeout:2000});
    for (const [width,height] of [[320,640],[360,740],[390,844],[568,320],[1280,720]]) {
        await page.setViewportSize({width,height});
        await page.locator('#placement-report').evaluate(el=>el.scrollIntoView());
        await expect(menu).toBeInViewport({ratio:1});
        const box=await menu.boundingBox();
        expect(Math.min(box.width,box.height)).toBeGreaterThanOrEqual(44);
        for(const target of ['variants-panel','file-panel','export-panel']) {
            await press('open-project-menu');
            await press('go-'+target);
            const summary=page.locator('#'+target+' summary').first();
            await expect(summary).toBeFocused();
            await expect(summary).toBeInViewport({ratio:.99});
            expect((await summary.boundingBox()).y).toBeGreaterThanOrEqual(box.height);
            expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
        }
        await press('open-project-menu');
        await press('go-plan');
        const view=width===568?'#open-zoom':'#fit-view';
        await expect(page.locator(view)).toBeFocused();
        for(const id of ['#save-badge',view,'#plot','.waiting-card']) {
            await expect(page.locator(id)).toBeInViewport({ratio:.99});
        }
        if(width<1100) await expect(page.locator('#open-legend')).toBeInViewport({ratio:1});
    }
    await menu.press('Enter');
    await page.keyboard.press('Escape');
    await expect(menu).toBeFocused();
});

test('YM-039 статус после создания, свойств и конфликта записи',async({page})=>{
    await page.setViewportSize({width:360,height:740});
    await page.goto('/');
    await page.click('#open-size');
    await page.click('#create-plot');
    const badge=page.locator('#save-badge');
    await expect(badge).toBeInViewport({ratio:1,timeout:2000});
    await page.click('#open-catalog');
    await page.selectOption('#building-type','house');
    await page.click('#catalog-coordinates summary');
    await page.fill('#catalog-x','3');
    await page.fill('#catalog-y','4');
    await page.click('#place-exact');
    await page.click('#open-properties');
    await page.fill('#object-width','7');
    await page.click('#save-properties');
    await expect(badge).toBeInViewport({ratio:1});
    await expect(page.locator('#open-legend')).toBeInViewport({ratio:1});
    await page.evaluate(()=>localStorage.removeItem('yardmap.project.v1'));
    await page.click('#undo-action');
    await expect(badge).toHaveText('Конфликт');
    await page.locator('#placement-report').evaluate(el=>el.scrollIntoView());
    await page.click('#open-project-menu');
    await page.click('#go-conflict');
    await expect(page.locator('#save-conflict-copy')).toBeFocused();
    await expect(page.locator('#autosave-status')).toBeInViewport({ratio:1});
});
