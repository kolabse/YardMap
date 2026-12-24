const {test,expect}=require('@playwright/test');
const model=require('../js/model');
const {createLayoutCollection,serializeLayouts}=require('../js/variants');
const key='yardmap.project.v1';
const fields={name:'Проезд',x1:'0',y1:'3',x2:'20',y2:'3',minimum:'2'};
const lines=page=>page.evaluate(()=>project.assessment.constraints);
const switchBack=page=>page.selectOption('#variant-select',{index:0});
async function enter(page){
    for(const [id,value] of Object.entries(fields))await page.fill('#constraint-'+id,value);
}
test.beforeEach(async({page})=>{
    const plan=model.createProject();
    model.setPlot(plan,20,35);
    await page.addInitScript(([key,data])=>{
        if(!localStorage.getItem(key))localStorage.setItem(key,data);
    },[key,serializeLayouts(createLayoutCollection(plan))]);
    await page.goto('/');
    await page.click('#variants-panel summary');
    await page.click('#copy-variant');
    await page.locator('summary').filter({hasText:'Линии пользовательских'}).click();
    await enter(page);
});

test('YM-074 смена варианта и применение в исходной копии',async({page})=>{
    await switchBack(page);
    await expect(page.locator('#draft-choice')).toBeVisible({timeout:1500});
    await page.keyboard.press('Escape');
    await expect(page.locator('#constraint-minimum')).toBeFocused();
    await expect(page.locator('#save-badge')).toHaveText('Есть правки');
    await page.fill('#constraint-y1','-');
    await switchBack(page);
    await page.click('#draft-apply');
    await expect(page.locator('#constraint-error')).not.toBeEmpty();
    await expect(page.locator('#constraint-y1')).toHaveValue('-');
    await page.fill('#constraint-y1','3');
    await switchBack(page);
    await page.click('#draft-apply');
    expect(await lines(page)).toEqual([]);
    await expect(page.locator('#constraint-name')).toHaveValue('');
    await page.selectOption('#variant-select',{index:1});
    expect(await lines(page)).toEqual([expect.objectContaining({name:'Проезд',x1:0,y1:3,x2:20,y2:3,minimum:2})]);
    await enter(page);
    await switchBack(page);
    await page.click('#draft-discard');
    await expect(page.locator('#constraint-name')).toHaveValue('');
    expect(await lines(page)).toEqual([]);
});

test('YM-074 два нажатия и история',async({page})=>{
    await page.locator('#add-constraint').dblclick();
    expect(await lines(page)).toHaveLength(1);
    await expect(page.locator('#constraint-error')).toBeEmpty({timeout:1500});
    await expect(page.locator('#constraint-name')).toHaveValue('');
    await page.click('#undo-action');
    expect(await lines(page)).toEqual([]);
    await enter(page);
    await page.click('#redo-action');
    await page.click('#draft-continue');
    await expect(page.locator('#constraint-minimum')).toBeFocused();
    await page.click('#redo-action');
    await page.click('#draft-discard');
    expect(await lines(page)).toHaveLength(1);
    await enter(page);
    await page.fill('#constraint-name','Другая');
    await page.click('#undo-action');
    await page.click('#draft-apply');
    expect(await lines(page)).toHaveLength(2);
    await page.click('#undo-action');
    expect(await lines(page)).toHaveLength(1);
});

test('YM-074 восстановление и экспорт обоих JSON',async({page})=>{
    await page.selectOption('#constraint-kind','road_edge');
    await page.fill('#constraint-minimum','2,');
    await page.reload();
    await expect(page.locator('#restore-draft')).toBeVisible({timeout:1500});
    await page.click('#restore-draft');
    await expect(page.locator('#constraint-minimum')).toBeFocused();
    await expect(page.locator('#constraint-minimum')).toHaveValue('2,');
    await expect(page.locator('#constraint-kind')).toHaveValue('road_edge');
    await page.click('#file-panel summary');
    for(const button of ['#export-project','#export-layouts']){
        await page.click(button);
        await expect(page.locator('#export-omissions')).toContainText('Проезд');
        const pending=page.waitForEvent('download');
        await page.click('#export-applied');
        const data=JSON.parse(await require('node:fs/promises').readFile(await (await pending).path(),'utf8'));
        const plan=data.variants?.find(v=>v.id===data.activeId)?.project??data;
        expect(plan.assessment.constraints).toEqual([]);
    }
    await page.fill('#constraint-minimum','2,5');
    await page.click('#add-constraint');
    expect((await lines(page))[0].minimum).toBe(2.5);
    await page.reload();
    await expect(page.locator('#draft-recovery')).toBeHidden();
});

test('YM-074 импорт и новый план требуют явного отказа',async({page})=>{
    const plan=model.createProject();
    model.setPlot(plan,26,35);
    await page.click('#file-panel summary');
    await page.setInputFiles('#import-project',{name:'plan.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(plan))});
    await page.click('#confirm-import');
    await page.click('#draft-apply');
    expect(await lines(page)).toHaveLength(1);
    expect(await page.evaluate(()=>project.plot.width)).toBe(20);
    await expect(page.locator('#confirm-import')).toBeHidden();
    await page.setInputFiles('#import-project',{name:'plan.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(plan))});
    await enter(page);
    await page.click('#confirm-import');
    await page.click('#draft-discard');
    expect(await page.evaluate(()=>project.plot.width)).toBe(26);
    await enter(page);
    await page.click('#plot-settings summary');
    await page.click('#new-project');
    await page.click('#draft-continue');
    await expect(page.locator('#constraint-minimum')).toBeFocused();
    await page.click('#new-project');
    await expect(page.locator('#draft-discard')).toHaveText('Отбросить ввод линии');
    await page.click('#draft-discard');
    await expect(page.locator('#new-project-confirmation')).toHaveJSProperty('hidden',true);
    expect(await page.evaluate(()=>project.plot.width)).toBe(26);
    await expect(page.locator('#constraint-name')).toHaveValue('');
    expect(await lines(page)).toEqual([]);
});

test('YM-074 локальная ошибка записи и повторное сохранение',async({page})=>{
    await page.evaluate(()=>{
        const save=Storage.prototype.setItem;
        Storage.prototype.setItem=function(key,value){
            if(this===localStorage)throw new DOMException('Quota','QuotaExceededError');
            save.call(this,key,value);
        };
        window.allowWrites=()=>Storage.prototype.setItem=save;
    });
    await page.click('#add-constraint');
    await expect(page.locator('#save-badge')).toHaveText('Не сохранено');
    expect(await lines(page)).toHaveLength(1);
    await page.evaluate(()=>window.allowWrites());
    await page.click('#file-panel summary');
    await page.click('#retry-autosave');
    await expect(page.locator('#save-badge')).toHaveText('Сохранено');
    await page.reload();
    expect(await lines(page)).toHaveLength(1);
});

test('YM-074 конфликт вкладок не меняет чужую версию',async({page,context})=>{
    const other=await context.newPage();
    await other.goto('/');
    await other.evaluate(key=>{
        const data=JSON.parse(localStorage.getItem(key));
        data.variants[1].project.plot.width=29;
        localStorage.setItem(key,JSON.stringify(data));
    },key);
    await page.click('#add-constraint');
    await expect(page.locator('#save-badge')).toHaveText('Конфликт');
    expect(await lines(page)).toHaveLength(1);
    await enter(page);
    await page.reload();
    await expect(page.locator('#draft-recovery')).toBeHidden();
    expect(await lines(page)).toEqual([]);
    expect(await page.evaluate(()=>project.plot.width)).toBe(29);
});

test('YM-074 сброс и запрет sessionStorage',async({page})=>{
    await page.click('#constraint-reset');
    await expect(page.locator('#save-badge')).toHaveText('Сохранено');
    await expect(page.locator('#constraint-name')).toHaveValue('');
    await enter(page);
    await page.evaluate(()=>{
        const save=Storage.prototype.setItem;
        Storage.prototype.setItem=function(key,value){
            if(this===sessionStorage)throw new DOMException('Quota','QuotaExceededError');
            save.call(this,key,value);
        };
    });
    await page.reload();
    await expect(page.locator('#draft-recovery')).toBeHidden();
    expect(await lines(page)).toEqual([]);
});
