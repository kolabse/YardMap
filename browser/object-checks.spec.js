const {test,expect}=require('@playwright/test');
const model=require('../js/model');
const {createLayoutCollection,serializeLayouts}=require('../js/variants');

test('YM-041 проверки выбранного объекта и возврат без изменения вида',async({page,hasTouch})=>{
    const plan=model.createProject();
    model.setPlot(plan,20,35);
    for (const [type,x,y] of [['house',5,9],['shed',8,12],['garage',14,25]]) {
        model.placeObject(plan,model.addObject(plan,type,5,6).id,x,y);
    }
    plan.assessment.constraints=[{id:'line-1',kind:'restriction',name:'Мой отступ',
        x1:4,y1:0,x2:4,y2:35,minimum:2}];
    await page.addInitScript(text=>localStorage.setItem('yardmap.project.v1',text),
        serializeLayouts(createLayoutCollection(plan)));
    if(hasTouch) await page.setViewportSize({width:320,height:640});
    await page.goto('/');
    await page.selectOption('#rule-filter','violations');
    await page.click('#zoom-in');
    const button=page.locator('#open-object-checks');
    const dialog=page.locator('#object-checks');
    const snapshot=()=>page.evaluate(()=>JSON.stringify([selectedId,view,viewState,project,history.counts(),localStorage]));
    for(const i of [0,1]){
        const building=page.locator('.plot-container .building').nth(i);
        if(hasTouch) await building.tap({position:i?{x:45,y:50}:{x:10,y:15}});
        else await building.focus();
        await expect(building).toHaveAttribute('aria-pressed','true');
        await expect(button).toBeVisible({timeout:1800});
        const box=await button.boundingBox();
        expect(Math.min(box.width,box.height)).toBeGreaterThanOrEqual(44);
        const before=await snapshot();
        if(hasTouch) await button.tap();
        else await button.press('Enter');
        await expect(dialog).toBeVisible();
        await expect(dialog.locator('h2')).toContainText(i?'Сарай':'Дом');
        await expect(dialog.locator('#check-overlaps')).toContainText('Дом · №1 ↔ Сарай · №2');
        await expect(dialog.locator('#check-incomplete')).toContainText('Назначение территории');
        await expect(dialog.locator('#check-overlaps button')).toHaveCount(0);
        await expect(dialog.locator('#check-incomplete a').first()).toHaveAttribute('href',/^https:/);
        await expect(dialog).not.toContainText('Гараж');
        if(!i) await expect(dialog.locator('#check-violations')).toContainText('Мой отступ');
        else await expect(dialog.locator('#check-violations')).toBeHidden();
        expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
        await page.keyboard.press('ArrowRight');
        await page.keyboard.press('Control+z');
        if(hasTouch) await page.tap('#return-to-object');
        else await page.keyboard.press('Escape');
        await expect(dialog).toBeHidden();
        await expect(button).toBeFocused();
        await expect(building).toBeInViewport();
        expect(await snapshot()).toBe(before);
        await expect(page.locator('#rule-filter')).toHaveValue('violations');
    }
});

test('YM-041 выход за границу, неполные данные и отсутствие предупреждений',async({page})=>{
    const plan=model.createProject();
    model.setPlot(plan,20,35);
    for (const x of [-1,10]) model.placeObject(plan,model.addObject(plan,'house',4,4).id,x,7);
    await page.addInitScript(text=>localStorage.setItem('yardmap.project.v1',text),
        serializeLayouts(createLayoutCollection(plan)));
    await page.goto('/');
    const buildings=page.locator('.plot-container .building');
    const button=page.locator('#open-object-checks');
    await buildings.first().focus();
    await button.click();
    await expect(page.locator('#check-violations')).toContainText('западной');
    await expect(page.locator('#check-overlaps')).toBeHidden();
    await page.click('#close-object-checks');
    await expect(button).toBeFocused();
    await buildings.last().focus();
    await expect(button).toHaveAttribute('data-level','incomplete');
    await button.click();
    await expect(page.locator('#check-violations')).toBeHidden();
    await expect(page.locator('#check-incomplete')).toBeVisible();
    await page.click('#return-to-object');
    await page.click('#assessment-panel summary');
    await page.selectOption('#assessment-territory','other');
    await page.click('#apply-assessment');
    await buildings.last().focus();
    await expect(button).toBeHidden();
});
