const {test,expect}=require('@playwright/test');
const model=require('../js/model');
const {createLayoutCollection,serializeLayouts}=require('../js/variants');

test('YM-036 шапка, инструменты, легенда и предупреждения',async({page,hasTouch})=>{
    const plan=model.createProject();
    model.setPlot(plan,20,35);
    plan.name='Сад у реки '.repeat(15);
    model.placeObject(plan,model.addObject(plan,'house',4,4).id,-1,5);
    model.addObject(plan,'shed',3,4);
    await page.addInitScript(text=>localStorage.setItem('yardmap.project.v1',text),
        serializeLayouts(createLayoutCollection(plan)));
    await page.goto('/');
    const press=id=>hasTouch?page.locator(id).tap():page.locator(id).click();
    await expect(page.locator('#workspace-name')).toHaveText(plan.name.trim(),{timeout:2500});
    await expect(page.locator('#save-badge')).toContainText('Сохранено');
    const toolbar=page.locator('.view-controls > .view-buttons');
    await expect(toolbar.locator(':scope > [role=group]')).toHaveCount(3);
    for (const [width,height] of [[1280,720],[1366,768],[320,640],[360,740],[390,844]]){
        await page.setViewportSize({width,height});
        await expect(page.locator('#plot')).toBeInViewport({ratio:.99});
        await expect(page.locator('.waiting-card')).toBeInViewport({ratio:.99});
        expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
        await expect(toolbar.locator('#open-zoom')).toBeHidden();
        for(const button of await toolbar.locator('button:not(#open-zoom)').all()){
            const box=await button.boundingBox();
            expect(Math.min(box.width,box.height)).toBeGreaterThanOrEqual(44);
        }
    }
    await press('#pan-mode');
    await expect(page.locator('#pan-mode')).toHaveAttribute('aria-pressed','true');
    expect(await page.locator('#pan-mode').evaluate(el=>getComputedStyle(el,'::after').content)).toContain('✓');
    await press('#pan-mode');
    const saved=await page.evaluate(()=>JSON.stringify(localStorage));
    await press('#open-legend');
    const house='.legend-item[data-type="house"]';
    await press('#legend-placed');
    await expect(page.locator('.legend-item')).toHaveCount(1);
    await press(house);
    await expect(page.locator(house)).toHaveAttribute('aria-pressed','true');
    await press(house);
    await expect(page.locator(house)).toHaveAttribute('aria-pressed','false');
    await press('#legend-all');
    await expect(page.locator('.legend-item[data-type="shed"] .legend-count')).toHaveText('1');
    await press('#close-legend');
    await expect(page.locator('.outside-building')).toHaveAccessibleName(/За границами/);
    await press('.outside-building');
    await expect(page.locator('.outside-building')).toHaveAttribute('aria-pressed','true');
    expect(await page.evaluate(()=>JSON.stringify(localStorage))).toBe(saved);
});
