const {test,expect}=require('@playwright/test');
const model=require('../js/model');
const {createLayoutCollection,serializeLayouts}=require('../js/variants');
const key='yardmap.project.v1';

async function open(page,polygon=false){
    const plan=model.createProject();
    model.setPlot(plan,20,35);
    if(polygon) model.setPolygon(plan,[[0,0],[20,0],[17,35],[0,35]].map(([x,y],i)=>({id:'vertex-'+(i+1),x,y})));
    model.placeObject(plan,model.addObject(plan,'shed',3,6).id,5,10);
    await page.addInitScript(([key,data])=>{
        if(!localStorage.getItem(key)) localStorage.setItem(key,data);
    },[key,serializeLayouts(createLayoutCollection(plan))]);
    await page.goto('/');
    await page.click('#plot-settings summary');
    return page.locator('#plot-width');
}
const state=page=>page.evaluate(()=>JSON.stringify([project,history.counts(),localStorage]));

test('YM-063 неполный ввод переживает перезагрузку и защищён от замены контура',async({page})=>{
    const width=await open(page);
    await width.fill('24,');
    await page.reload();
    await page.click('#restore-draft');
    await expect(width).toHaveValue('24,');
    await page.click('#plot-contour-panel summary');
    await page.click('#apply-plot-contour');
    await expect(page.locator('#plot-contour-error')).toContainText('размеры',{timeout:1500});
    await expect(width).toHaveValue('24,');
    await page.click('#reset-plot-size');
    await expect(width).toHaveValue('20');
    await expect(page.locator('#save-badge')).toHaveText('Сохранено');
    await page.click('#apply-plot-contour');
    expect(await page.evaluate(()=>project.plot.kind)).toBe('polygon');
});

test('YM-063 статус, восстановление, применение и одна отмена',async({page})=>{
    const width=await open(page),badge=page.locator('#save-badge');
    const before=await state(page);
    await width.fill('24');
    await expect(badge).toHaveText('Есть правки',{timeout:1500});
    await expect(page.locator('#plot-size-pending')).toBeVisible();
    await width.fill('20');
    await expect(badge).toHaveText('Сохранено');
    await width.fill('24');
    await page.fill('#plot-length','38');
    await page.reload();
    await page.click('#restore-draft');
    await expect(width).toHaveValue('24');
    await expect(page.locator('#plot-length')).toBeFocused();
    expect(await state(page)).toBe(before);
    await page.click('#create-plot');
    expect(await page.evaluate(()=>[project.plot.width,project.plot.length])).toEqual([24,38]);
    await page.click('#undo-action');
    expect(await page.evaluate(()=>[project.plot.width,project.plot.length])).toEqual([20,35]);
    await expect(page.locator('#plot-size-pending')).toBeHidden();
});

test('YM-063 пустое поле, продолжение, копия и смена варианта',async({page})=>{
    const width=await open(page);
    await width.fill('');
    await page.click('#variants-panel summary');
    await page.click('#copy-variant');
    await expect(page.locator('#draft-choice')).toBeVisible({timeout:1500});
    await page.click('#draft-apply');
    await expect(width).toBeFocused();
    await expect(width).toHaveAttribute('aria-invalid','true');
    await expect(page.locator('#variant-select option')).toHaveCount(1);
    await width.fill('24');
    await page.click('#copy-variant');
    await page.keyboard.press('Escape');
    await expect(width).toBeFocused();
    await page.click('#copy-variant');
    await page.click('#draft-apply');
    expect(await page.evaluate(()=>layouts.variants.map(v=>v.project.plot.width))).toEqual([24,24]);
    await page.click('#plot-settings summary');
    await width.fill('30');
    await page.selectOption('#variant-select','variant-1');
    await page.click('#draft-discard');
    await expect(width).toHaveValue('24');
    await expect(page.locator('#variant-select')).toHaveValue('variant-1');
});

test('YM-063 три черновика восстанавливаются и решаются независимо',async({page})=>{
    const width=await open(page);
    await page.locator('.plot-container .building').first().focus();
    await page.fill('#object-name','Мастерская');
    await page.click('#assessment-panel summary');
    await page.fill('#assessment-local-road','7');
    await width.fill('24');
    await page.reload();
    await page.click('#restore-draft');
    await expect(width).toHaveValue('24',{timeout:1500});
    await page.click('#variants-panel summary');
    await page.click('#copy-variant');
    await page.click('#draft-discard');
    await page.click('#draft-apply');
    await expect(page.locator('#draft-description')).toContainText('24');
    await page.click('#draft-apply');
    expect(await page.evaluate(()=>layouts.variants.map(({project:p})=>
        [p.objects[0].name,p.assessment.localRoadMinimum,p.plot.width]))).toEqual([['Сарай',7,24],['Сарай',7,24]]);
});

test('YM-063 смена формы только явно, отмена возвращает контур',async({page})=>{
    const width=await open(page,true);
    const polygon=await page.evaluate(()=>project.plot);
    await width.fill('24');
    await page.click('#variants-panel summary');
    await page.click('#copy-variant');
    await expect(page.locator('#draft-apply')).toContainText('прямоуголь',{timeout:1500});
    await page.click('#draft-continue');
    expect(await page.evaluate(()=>project.plot)).toEqual(polygon);
    await page.click('#create-plot');
    expect(await page.evaluate(()=>project.plot.kind)).toBe('rectangle');
    await page.click('#undo-action');
    expect(await page.evaluate(()=>project.plot)).toEqual(polygon);
});

test('YM-063 JSON, импорт и создание нового проекта',async({page})=>{
    const width=await open(page);
    await width.fill('24');
    await page.click('#file-panel summary');
    const download=page.waitForEvent('download');
    await page.click('#export-project');
    await page.click('#export-applied');
    const plan=JSON.parse(await require('node:fs/promises').readFile(await (await download).path(),'utf8'));
    expect(plan.plot.width).toBe(20);
    plan.plot.width=26;
    await page.setInputFiles('#import-project',{name:'plan.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(plan))});
    await page.click('#confirm-import');
    await expect(page.locator('#draft-choice')).toBeVisible({timeout:1500});
    await page.click('#draft-discard');
    await expect(width).toHaveValue('26');
    await page.click('#plot-settings summary');
    await width.fill('27');
    await page.click('#new-project');
    await page.click('#draft-continue');
    await expect(width).toBeFocused();
    expect(await page.evaluate(()=>project.objects.length)).toBe(1);
    await page.click('#new-project');
    await page.click('#draft-discard');
    await expect(page.locator('#new-project-confirmation')).toHaveJSProperty('hidden',true);
    expect(await page.evaluate(()=>[project.objects.length,project.plot.width])).toEqual([1,26]);
    await page.click('#new-project');
    await expect(page.locator('#new-project-summary')).toContainText('26 ×');
    await page.click('#confirm-new-project');
    await expect(page.locator('#new-project-confirmation')).toHaveJSProperty('hidden',true);
    expect(await page.evaluate(()=>[project.objects.length,project.plot.width])).toEqual([0,26]);
});

test('YM-063 конфликт не скрыт, чужая версия не получает ввод',async({page,context})=>{
    const width=await open(page);
    const other=await context.newPage();
    await other.goto('/');
    await width.fill('24');
    await other.evaluate(key=>{
        const data=JSON.parse(localStorage.getItem(key));
        data.variants[0].project.plot.width=28;
        localStorage.setItem(key,JSON.stringify(data));
    },key);
    await page.click('#create-plot');
    await expect(page.locator('#save-badge')).toHaveText('Конфликт');
    await page.click('#plot-settings summary');
    await width.fill('25');
    await expect(page.locator('#save-badge')).toHaveText('Конфликт');
    await page.reload();
    await expect(page.locator('#restore-draft')).toBeHidden();
    await expect(width).toHaveValue('28');
});
