const {test,expect}=require('@playwright/test');
const model=require('../js/model');
const {createLayoutCollection,serializeLayouts}=require('../js/variants');

const key='yardmap.project.v1';
test.beforeEach(async({page})=>{
    const plan=model.createProject();
    model.setPlot(plan,20,35);
    for(const [type,x] of [['shed',2],['house',12]])
        model.placeObject(plan,model.addObject(plan,type,4,5).id,x,12);
    await page.addInitScript(([key,data])=>{
        if(!localStorage.getItem(key))localStorage.setItem(key,data);
    },[key,serializeLayouts(createLayoutCollection(plan))]);
    await page.goto('/');
    await page.locator('.plot-container .building').first().focus();
});

test('YM-050 черновик, продолжение, отказ и возврат исходного значения',async({page,hasTouch})=>{
    const name=page.locator('#object-name'),badge=page.locator('#save-badge');
    const state=()=>page.evaluate(()=>JSON.stringify([project,history.counts(),localStorage]));
    const before=await state();
    const house=page.locator('.plot-container .building').nth(1);
    await name.fill('Мастерская');
    await expect(page.locator('#draft-actions')).toBeVisible();
    await expect(name).toBeInViewport({ratio:.99,timeout:1400});
    if(hasTouch)await house.tap();else await house.click();
    await expect(page.locator('#draft-choice')).toBeVisible({timeout:1800});
    await page.keyboard.press('Escape');
    await expect(name).toBeFocused();
    await expect(name).toHaveValue('Мастерская');
    await expect(badge).toHaveAttribute('data-state','dirty');
    await name.fill('Сарай');
    await expect(badge).toHaveAttribute('data-state','saved');
    await name.fill('Мастерская');
    await house.focus();
    await page.click('#draft-discard');
    await expect(house).toHaveAttribute('aria-pressed','true');
    await expect(name).toHaveValue('Дом');
    expect(await state()).toBe(before);
});

test('YM-050 список, неверный размер, поиск и одна запись истории',async({page})=>{
    const width=page.locator('#object-width'),name=page.locator('#object-name');
    await width.fill('-1');
    await page.selectOption('#object-select',{index:2});
    await page.click('#draft-apply');
    await expect(width).toBeFocused();
    await expect(width).toHaveAttribute('aria-invalid','true');
    await width.fill('6');
    const long='Мастерская '.repeat(16).trim();
    await name.fill(long);
    await page.click('#open-search');
    await page.fill('#object-search','Дом');
    await page.press('#object-search','Enter');
    await page.press('#draft-apply','Enter');
    await expect(name).toHaveValue('Дом');
    expect(await page.evaluate(()=>history.counts().undo)).toBe(1);
    await expect(page.locator('#save-badge')).toHaveAttribute('data-state','saved');
    await page.reload();
    await page.locator('.plot-container .building').first().focus();
    await expect(name).toHaveValue(long);
    await expect(width).toHaveValue('6');
});

test('YM-050 конфликт другой вкладки не скрыт черновиком',async({page,context})=>{
    const other=await context.newPage();
    await other.goto('/');
    await page.fill('#object-name','Мастерская');
    await other.locator('.plot-container .building').first().focus();
    await other.fill('#object-name','Гостевой дом');
    await other.click('#apply-object-properties');
    await expect.poll(()=>other.evaluate(key=>localStorage.getItem(key),key)).toContain('Гостевой дом');
    await page.selectOption('#object-select',{index:2});
    await page.click('#draft-apply');
    await expect(page.locator('#save-badge')).toHaveText('Конфликт');
    await page.fill('#object-name','Ещё правка');
    await expect(page.locator('#save-badge')).toHaveText('Конфликт');
    expect(await page.evaluate(key=>localStorage.getItem(key),key)).toContain('Гостевой дом');
});

test('YM-050 быстрые свойства и копирование не стирают правки',async({page})=>{
    const name=page.locator('#object-name');
    await name.fill('Мастерская');
    await page.click('#open-properties');
    await name.fill('Склад');
    await page.click('#cancel-properties');
    await page.click('#draft-discard');
    await expect(name).toHaveValue('Мастерская');
    await page.click('#copy-object');
    await expect(page.locator('#draft-choice')).toBeVisible({timeout:1500});
    await page.click('#draft-continue');
    await expect(name).toBeFocused();
    await page.click('#draft-reset');
    await expect(name).toHaveValue('Сарай');
    await page.click('#open-properties');
    await name.fill('Кладовая');
    await page.click('#save-properties');
    await name.fill('Другая');
    await name.fill('Кладовая');
    await expect(page.locator('#draft-actions')).toBeHidden();
    await name.fill('Студия');
    await page.click('#draft-save');
    await expect(page.locator('#draft-actions')).toBeHidden();
    expect(await page.evaluate(()=>project.objects.map(o=>o.name))).toEqual(['Студия','Дом']);
});

test('YM-050 после применения из диалога отмена не стирает только что введённое',async({page})=>{
    const name=page.locator('#object-name');
    await name.fill('Первое имя');
    await page.click('#draft-save');
    await name.fill('Второе имя');
    await page.click('#undo-action');
    await page.click('#draft-apply');
    await expect(name).toHaveValue('Второе имя',{timeout:1500});
    await page.click('#undo-action');
    await expect(name).toHaveValue('Первое имя');
    await page.click('#redo-action');
    await expect(name).toHaveValue('Второе имя');
});
