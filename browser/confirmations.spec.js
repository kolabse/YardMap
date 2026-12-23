const {test,expect}=require('@playwright/test');
const model=require('../js/model');
const {createLayoutCollection,serializeLayouts}=require('../js/variants');
const key='yardmap.project.v1';
const source=model.createProject();
source.name='Летний план';
model.setPlot(source,20,35);
model.placeObject(source,model.addObject(source,'shed',2,3).id,4,5);
const incoming=model.createProject();
incoming.name='Загруженный план';
model.setPlot(incoming,30,40);
const file=backup=>({name:'plan.json',mimeType:'application/json',
    buffer:Buffer.from(backup?serializeLayouts(createLayoutCollection(incoming)):JSON.stringify(incoming))});
const state=page=>page.evaluate(()=>JSON.stringify([project,layouts,history.counts(),localStorage]));

test.beforeEach(async({page})=>{
    await page.addInitScript(([key,data])=>localStorage.setItem(key,data),[key,serializeLayouts(createLayoutCollection(source))]);
    await page.goto('/');
    await page.click('#variants-panel summary');
    await page.click('#copy-variant');
    await page.click('#file-panel summary');
});

test('YM-081 переименование отменяет удаление',async({page})=>{
    await page.click('#delete-variant');
    await page.fill('#project-name','Важная версия');
    await page.locator('#project-name').blur();
    await expect(page.locator('#confirm-delete-variant')).toBeHidden({timeout:1500});
    await page.waitForFunction(k=>localStorage.getItem(k).includes('Важная версия'),key);
    const before=await state(page);
    await page.evaluate(()=>confirmVariantDeletion());
    expect(await state(page)).toBe(before);
    await page.click('#delete-variant');
    await expect(page.locator('#variant-delete-summary')).toContainText('Важная версия');
    await page.click('#cancel-delete-variant');
    expect(await state(page)).toBe(before);
    await page.click('#delete-variant');
    await page.click('#confirm-delete-variant');
    await expect(page.locator('#variant-select option')).toHaveCount(1);
});

for(const backup of [false,true]){
    test('YM-081 изменение объекта после выбора '+(backup?'копии':'JSON'),async({page},info)=>{
        const input=backup?'#import-layouts':'#import-project';
        const confirm=backup?'#confirm-restore':'#confirm-import';
        await page.setInputFiles(input,file(backup));
        await expect(page.locator(confirm)).toBeVisible();
        await page.locator('.plot-container .building').first().focus();
        await page.fill('#object-name','Новая мастерская');
        await page.click('#apply-object-properties');
        await expect(page.locator(confirm)).toBeHidden({timeout:1500});
        await page.waitForFunction(k=>localStorage.getItem(k).includes('Новая мастерская'),key);
        const before=await state(page);
        await page.evaluate(backup=>backup?confirmRestore():confirmProjectImport(),backup);
        expect(await state(page)).toBe(before);
        await page.setInputFiles(input,file(backup));
        const panel=page.locator(backup?'#restore-confirmation':'#import-confirmation');
        await expect(panel).toContainText('Летний план (копия)');
        await expect(panel).toContainText('Загруженный план');
        if(process.env.SHOTS81 && info.project.name==='touch')
            await panel.screenshot({path:'../docs/reports/ym081/'+(backup?'restore':'import')+'.png'});
        await page.click(backup?'#cancel-restore':'#cancel-import');
        expect(await state(page)).toBe(before);
        await page.setInputFiles(input,file(backup));
        await page.click(confirm);
        if(backup){
            await expect(page.locator('#variant-select option')).toHaveCount(3);
            expect(await page.evaluate(()=>project.objects[0].name)).toBe('Новая мастерская');
        }else expect(await page.evaluate(()=>project.name)).toBe('Загруженный план');
    });
}

test('YM-081 применение черновика не удаляет вариант',async({page})=>{
    await page.click('#plot-settings summary');
    await page.fill('#plot-width','24');
    await page.click('#delete-variant');
    await page.click('#confirm-delete-variant');
    await page.click('#draft-apply');
    expect(await page.evaluate(()=>[layouts.variants.length,project.plot.width])).toEqual([2,24]);
    await expect(page.locator('#confirm-delete-variant')).toBeHidden();
});

test('YM-081 повторная проверка перед удалением и импортом',async({page})=>{
    await page.click('#delete-variant');
    await page.setInputFiles('#import-project',file(false));
    await expect(page.locator('#confirm-import')).toBeVisible();
    // Simulate a change that bypassed the normal save and input handlers.
    await page.evaluate(()=>YardMap.addObject(project,'shed',2,3));
    const before=await state(page);
    await page.evaluate(()=>{confirmVariantDeletion();confirmProjectImport();});
    expect(await state(page)).toBe(before);
    await expect(page.locator('#confirm-delete-variant')).toBeHidden();
    await expect(page.locator('#confirm-import')).toBeHidden();
});

test('YM-081 изменение при чтении файла',async({page})=>{
    await page.evaluate(()=>{
        const read=File.prototype.text;
        File.prototype.text=function(){
            return new Promise(resolve=>window.finishRead=()=>resolve(read.call(this)));
        };
    });
    await page.setInputFiles('#import-project',file(false));
    await page.waitForFunction(()=>!!window.finishRead);
    await page.fill('#project-name','Другой вариант');
    await page.evaluate(()=>window.finishRead());
    await expect(page.locator('#project-file-status')).toContainText('Выберите файл заново');
    await expect(page.locator('#confirm-import')).toBeHidden();
    await expect(page.locator('#import-project')).toHaveValue('');
});
