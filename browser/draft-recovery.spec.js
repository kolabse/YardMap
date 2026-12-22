const {test,expect}=require('@playwright/test');
const model=require('../js/model');
const {createLayoutCollection,serializeLayouts}=require('../js/variants');
const key='yardmap.project.v1';

test.beforeEach(async({page})=>{
    const plan=model.createProject();
    model.setPlot(plan,20,35);
    model.placeObject(plan,model.addObject(plan,'shed',3,6).id,5,10);
    await page.addInitScript(([key,data])=>{
        if(!localStorage.getItem(key)) localStorage.setItem(key,data);
    },[key,serializeLayouts(createLayoutCollection(plan))]);
    await page.goto('/');
    await page.locator('.plot-container .building').first().focus();
});

test('YM-058 ввод возвращается только в формы до применения',async({page})=>{
    const state=()=>page.evaluate(()=>JSON.stringify([YardMap.serializeLayouts(currentLayouts(project)),history.counts(),localStorage]));
    const before=await state();
    await page.fill('#object-name','Мастерская');
    await page.fill('#object-width','');
    await page.click('#assessment-panel summary');
    await page.fill('#assessment-local-road','7');
    await page.reload();
    await expect(page.locator('#restore-draft')).toBeFocused({timeout:2000});
    await page.reload();
    await page.click('#restore-draft');
    await expect(page.locator('#object-name')).toHaveValue('Мастерская');
    await expect(page.locator('#object-width')).toHaveValue('');
    await expect(page.locator('#assessment-local-road')).toHaveValue('7');
    expect(await state()).toBe(before);
    await page.reload();
    await page.click('#discard-draft');
    await page.reload();
    await expect(page.locator('#restore-draft')).toBeHidden();
    expect(await state()).toBe(before);
});

test('YM-058 быстрые свойства сохраняют предыдущий ввод панели',async({page})=>{
    await page.fill('#object-name','Хозблок');
    await page.click('#open-properties');
    await page.fill('#object-name','Мастерская');
    await page.reload();
    await page.click('#restore-draft');
    await expect(page.locator('#quick-properties')).toBeVisible();
    await expect(page.locator('#object-name')).toHaveValue('Мастерская');
    await page.click('#cancel-properties');
    await page.click('#draft-discard');
    await expect(page.locator('#object-name')).toHaveValue('Хозблок');
    await page.click('#apply-object-properties');
    await expect.poll(()=>page.evaluate(key=>JSON.parse(localStorage.getItem(key)).variants[0].project.objects[0].name,key)).toBe('Хозблок');
    await page.reload();
    await expect(page.locator('#restore-draft')).toBeHidden();
    expect(await page.evaluate(()=>project.objects[0].name)).toBe('Хозблок');
});

test('YM-058 незавершённое число и исправление',async({page})=>{
    const width=page.locator('#object-width');
    await width.fill('');
    await width.pressSequentially('1e');
    await page.reload();
    await page.click('#restore-draft');
    await expect(width).toHaveValue('1e');
    await width.fill('4');
    await expect(width).toHaveAttribute('type','number');
    await page.click('#apply-object-properties');
    expect(await page.evaluate(()=>project.objects[0].width)).toBe(4);
});

test('YM-058 новая вкладка не принимает копию черновика',async({page})=>{
    await page.fill('#object-name','Мастерская');
    await page.reload();
    await expect(page.locator('#restore-draft')).toBeVisible();
    const popup=page.waitForEvent('popup');
    await page.evaluate(()=>{window.open(location.href);});
    const other=await popup;
    await other.waitForLoadState();
    await other.reload();
    await expect(other.locator('#restore-draft')).toBeHidden();
    await expect(page.locator('#restore-draft')).toBeVisible();
});

test('YM-058 файл содержит применённые данные, импорт с тем же ID сбрасывает ввод',async({page})=>{
    await page.fill('#object-name','Мастерская');
    await page.reload();
    await page.click('#restore-draft');
    await page.click('#file-panel summary');
    const download=page.waitForEvent('download');
    await page.click('#export-project');
    const plan=JSON.parse(await require('node:fs/promises').readFile(await (await download).path(),'utf8'));
    expect(plan.objects[0].name).toBe('Сарай');
    plan.objects[0].name='Импорт';
    await page.setInputFiles('#import-project',{name:'plan.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(plan))});
    await page.click('#confirm-import');
    await page.click('#draft-discard');
    await expect.poll(()=>page.evaluate(key=>localStorage.getItem(key),key)).toContain('Импорт');
    await page.reload();
    await expect(page.locator('#restore-draft')).toBeHidden();
    expect(await page.evaluate(()=>project.objects[0].name)).toBe('Импорт');
});

for(const change of ['delete','replace','variant']){
    test('YM-058 другая вкладка меняет сохранённый план — '+change,async({page,context})=>{
        await page.fill('#object-name','Мастерская');
        const other=await context.newPage();
        await other.goto('/');
        await other.evaluate(([key,change])=>{
            const data=JSON.parse(localStorage.getItem(key));
            const variant=data.variants[0];
            if(change==='delete') variant.project.objects=[];
            if(change==='replace') variant.project.objects[0].name='Другой сарай';
            if(change==='variant'){
                data.activeId='variant-'+data.nextVariantId++;
                data.variants.push({...variant,id:data.activeId});
            }
            localStorage.setItem(key,JSON.stringify(data));
        },[key,change]);
        await page.reload();
        await expect(page.locator('#restore-draft')).toBeHidden();
        expect(await page.evaluate(()=>storageBlocked)).toBe(false);
    });
}

test('YM-058 версия изменилась во время выбора',async({page,context})=>{
    await page.fill('#object-name','Мастерская');
    await page.reload();
    await expect(page.locator('#restore-draft')).toBeVisible();
    const other=await context.newPage();
    await other.goto('/');
    await other.evaluate(key=>{
        const data=JSON.parse(localStorage.getItem(key));
        data.variants[0].project.name='Вторая вкладка';
        localStorage.setItem(key,JSON.stringify(data));
    },key);
    await page.click('#restore-draft');
    await expect(page.locator('#save-badge')).toHaveAttribute('data-state','conflict');
    expect(await page.evaluate(()=>objectPanelDirty)).toBe(false);
    await page.reload();
    expect(await page.evaluate(()=>project.name)).toBe('Вторая вкладка');
});

test('YM-058 незавершённое число панели переживает отмену быстрых свойств',async({page})=>{
    const width=page.locator('#object-width');
    await width.fill('');
    await width.pressSequentially('1e');
    await page.click('#open-properties');
    await width.fill('5');
    await page.reload();
    await page.click('#restore-draft');
    await page.click('#cancel-properties');
    await page.click('#draft-discard');
    await expect(width).toHaveValue('1e');
});

test('YM-058 запрет sessionStorage не мешает редактированию',async({page})=>{
    await page.addInitScript(()=>Object.defineProperty(window,'sessionStorage',{get(){throw Error('blocked');}}));
    await page.reload();
    await page.locator('.plot-container .building').first().focus();
    await page.fill('#object-name','Хозблок');
    await page.click('#apply-object-properties');
    expect(await page.evaluate(()=>project.objects[0].name)).toBe('Хозблок');
});
