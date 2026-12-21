const {test,expect}=require('@playwright/test');

test('YM-037 ошибки у поля и подтверждение при уменьшении видимой области',async({page,hasTouch})=>{
    const press=async id=>{
        const el=page.locator(id);
        if(hasTouch) await el.tap();
        else await el.press('Enter');
    };
    await page.goto('/');
    await press('#open-size');
    await press('#create-plot');
    await press('#open-catalog');
    await page.locator('#building-type').selectOption({label:'Дом'});
    await press('#catalog-coordinates summary');
    await page.locator('#catalog-x').fill('3');
    await page.locator('#catalog-y').fill('4');
    await press('#place-exact');
    await press('#open-properties');
    const width=page.locator('#object-width');
    await width.fill('0');
    await press('#save-properties');
    await expect(width).toHaveAttribute('aria-invalid','true',{timeout:2000});
    await expect(width).toBeFocused();
    await expect(page.locator('#object-width + .field-error')).toContainText('положительными');
    await page.setViewportSize({width:320,height:330});
    await expect(page.locator('#save-properties')).toBeInViewport({ratio:.99});
    await expect(width).toBeInViewport({ratio:.99});
    await width.fill('7');
    await expect(width).not.toHaveAttribute('aria-invalid','true');
    await press('#save-properties');
    await expect(page.locator('#quick-properties')).toBeHidden();
    await expect(page.locator('#save-badge')).toContainText('Сохранено');
    // WebKit can send a compatibility mouse enter under the dismissed dialog.
    // Replay it deterministically even when the real event arrives late.
    if (hasTouch) {
        await page.locator('#history-controls').dispatchEvent('pointerenter',
            {pointerType:'mouse',clientX:160,clientY:295});
        expect(await page.locator('#open-search').evaluate(el=>{
            const r=el.getBoundingClientRect();
            return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest('button')?.id;
        })).toBe('open-search');
    }
    await press('#open-search');
    await page.locator('#object-search').fill('несуществующий');
    await expect(page.locator('#search-results button')).toHaveCount(0);
    await expect(page.locator('#search-count')).not.toBeEmpty();
    await expect(page.locator('#object-search')).toBeInViewport({ratio:.99});
});

test('YM-044 история в низком окне, справка и отмена',async({page,hasTouch})=>{
    const press=async id=>hasTouch?page.tap(id):page.locator(id).press('Enter');
    await page.goto('/');
    await press('#open-size');
    await press('#create-plot');
    await page.setViewportSize({width:320,height:330});
    await page.locator('#fit-view').scrollIntoViewIfNeeded();
    const help=page.locator('#history-help'), tooltip=page.locator('#history-tooltip');
    if(!hasTouch){
        await help.hover();
        await expect(tooltip).toBeVisible();
        await page.mouse.move(1,1);
        await expect(tooltip).toBeHidden();
    }
    await press('#history-help');
    await expect(help).toHaveAttribute('aria-expanded','true');
    await expect(tooltip.locator('strong')).toBeInViewport({ratio:.99});
    const top=await tooltip.boundingBox();
    expect(await tooltip.evaluate(el=>el.contains(document.elementFromPoint(
        el.getBoundingClientRect().left+16,el.getBoundingClientRect().top+16)))).toBe(true);
    await tooltip.evaluate(el=>el.scrollTop=el.scrollHeight);
    await expect(tooltip.locator('p').last()).toBeInViewport({ratio:.99});
    expect(top.y).toBeGreaterThanOrEqual(0);
    await press('#history-help');
    await expect(tooltip).toBeHidden();
    await help.focus();
    if (!await tooltip.isVisible()) await help.press('Enter');
    await page.keyboard.press('Escape');
    await expect(help).toBeFocused();
    await expect(help).toHaveAttribute('aria-expanded','false');
    await press('#undo-action');
    await expect(page.locator('#plot-start')).toBeVisible();
    await press('#redo-action');
    await expect(page.locator('#plot-start')).toBeHidden();
});

test('YM-037 диаметр и координаты при экранной клавиатуре',async({page})=>{
    await page.setViewportSize({width:360,height:740});
    await page.goto('/');
    await page.click('#open-size');
    await page.click('#create-plot');
    await page.click('#open-catalog');
    await page.selectOption('#building-type','tree');
    await page.fill('#building-width','0');
    await page.click('#place-on-plan');
    await expect(page.locator('#building-width')).toHaveAttribute('aria-invalid','true',{timeout:1500});
    await page.fill('#building-width','4');
    await page.click('#catalog-coordinates summary');
    await page.fill('#catalog-y','7');
    await page.evaluate(()=>{
        Object.defineProperty(visualViewport,'height',{value:310,configurable:true});
        visualViewport.dispatchEvent(new Event('resize'));
    });
    for(const id of ['#catalog-y','#place-exact']){
        await expect.poll(async()=>{
            const box=await page.locator(id).boundingBox();
            return box.y>=0 && box.y+box.height<=310;
        },{timeout:2000}).toBe(true);
    }
    await page.click('#place-exact');
    await expect(page.locator('#catalog-x')).toBeFocused();
    await page.fill('#catalog-x','2');
    await expect(page.locator('#catalog-x-error')).toBeEmpty();
    await page.click('#place-exact');
    await expect(page.locator('#catalog-panel')).toBeHidden();
});
