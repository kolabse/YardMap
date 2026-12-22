const {test,expect}=require('@playwright/test');
const model=require('../js/model');
const {createLayoutCollection,serializeLayouts}=require('../js/variants');

for(const width of [320,360]){
    test('YM-057 быстрые свойства, продолжение и отмена '+width,async({page,hasTouch})=>{
        await open(page,width);
        const press=id=>hasTouch?page.tap('#'+id):page.click('#'+id);
        const state=()=>page.evaluate(()=>JSON.stringify([project,localStorage,history.counts(),selectedId,viewState]));
        const before=await state();
        const name=page.locator('#object-name'),status=page.locator('#quick-pending');
        await name.fill('Мастерская');
        await expect(status).toBeInViewport({ratio:1,timeout:1600});
        await expect(page.locator('#save-badge')).toHaveText('Есть правки');
        await page.keyboard.press('Escape');
        await expect(page.locator('#draft-continue')).toBeFocused();
        await page.keyboard.press('Escape');
        await expect(name).toBeFocused();
        await expect(name).toHaveValue('Мастерская');
        await name.fill('Сарай');
        await expect(status).toBeHidden();
        await press('nudge-east');
        await expect(status).toBeVisible();
        await press('nudge-west');
        await expect(status).toBeHidden();
        await expect(page.locator('#save-badge')).toHaveText('Сохранено');
        await press('cancel-properties');
        await expect(page.locator('#quick-properties')).toBeHidden();
        await press('open-properties');
        await page.fill('#object-x','7');
        await press('cancel-properties');
        await press('draft-continue');
        await expect(page.locator('#object-x')).toBeFocused();
        await page.keyboard.press('Escape');
        await press('draft-discard');
        await expect(page.locator('#open-properties')).toBeFocused();
        expect(await state()).toBe(before);
    });
}

async function open(page,width){
    const plan=model.createProject();
    model.setPlot(plan,20,35);
    model.placeObject(plan,model.addObject(plan,'shed',3,6).id,5,10);
    await page.addInitScript(text=>localStorage.setItem('yardmap.project.v1',text),
        serializeLayouts(createLayoutCollection(plan)));
    await page.setViewportSize({width,height:width===320?640:740});
    await page.goto('/');
    await page.locator('.plot-container .building').first().focus();
    await page.click('#zoom-in');
    await page.click('#open-properties');
}

test('YM-057 ошибка и применение одной записью',async({page})=>{
    await open(page,360);
    const camera=()=>page.evaluate(()=>JSON.stringify([selectedId,viewState]));
    const before=await camera();
    await page.fill('#object-name','Мастерская');
    await page.fill('#object-width','0');
    await page.click('#cancel-properties');
    await expect(page.locator('#draft-choice')).toBeVisible({timeout:1600});
    await page.click('#draft-apply');
    await expect(page.locator('#object-width')).toBeFocused();
    await page.fill('#object-width','4');
    await page.click('#nudge-east');
    await page.click('#cancel-properties');
    await page.click('#draft-apply');
    await expect(page.locator('#quick-properties')).toBeHidden();
    expect(await camera()).toBe(before);
    expect(await page.evaluate(()=>history.counts().undo)).toBe(1);
    expect(await page.evaluate(()=>selectedObject())).toMatchObject({name:'Мастерская',width:4,x:5.1});
    await page.click('#undo-action');
    expect(await page.evaluate(()=>selectedObject())).toMatchObject({name:'Сарай',width:3,x:5});
});

test('YM-057 ошибка при закрытии видна над кнопкой в низком окне',async({page})=>{
    await open(page,320);
    await page.setViewportSize({width:480,height:320});
    await page.fill('#object-width','0');
    await page.keyboard.press('Escape');
    await page.click('#draft-apply');
    await expect(page.locator('#object-width')).toBeFocused();
    const error=await page.locator('#object-properties-error').boundingBox();
    const footer=await page.locator('#quick-properties footer').boundingBox();
    expect(error.y+error.height).toBeLessThanOrEqual(footer.y);
});

test('YM-057 возврат в ожидание не оставляет скрытых правок координат',async({page})=>{
    const plan=model.createProject();
    model.setPlot(plan,20,35);
    model.addObject(plan,'shed',3,6);
    await page.addInitScript(text=>localStorage.setItem('yardmap.project.v1',text),
        serializeLayouts(createLayoutCollection(plan)));
    await page.goto('/');
    await page.click('.waiting-caption');
    await page.click('#open-properties');
    await page.selectOption('#object-status','placed');
    await page.click('#nudge-east');
    await page.selectOption('#object-status','waiting');
    await expect(page.locator('#quick-pending')).toBeHidden({timeout:1500});
    await page.click('#cancel-properties');
    await expect(page.locator('#quick-properties')).toBeHidden();
    expect(await page.evaluate(()=>history.counts().undo)).toBe(0);
});
