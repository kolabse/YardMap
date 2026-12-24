const {test,expect}=require('@playwright/test');
const model=require('../js/model');
const {createLayoutCollection,serializeLayouts}=require('../js/variants');
const key='yardmap.project.v1';
const x='#vertex-2-x';
const state=page=>page.evaluate(()=>JSON.stringify([project,history.counts(),localStorage]));

async function open(page){
    const plan=model.createProject();
    model.setPlot(plan,20,35);
    await page.addInitScript(([key,data])=>{
        if(!localStorage.getItem(key)) localStorage.setItem(key,data);
    },[key,serializeLayouts(createLayoutCollection(plan))]);
    await page.goto('/');
    await page.click('#plot-contour-panel summary');
    return plan;
}

test('YM-088 применение контура не создаёт прямоугольный проект',async({page})=>{
    await open(page);
    await page.fill(x,'18');
    await page.click('#plot-settings summary');
    await page.click('#new-project');
    await expect(page.locator('#draft-description')).toContainText('контур');
    await page.click('#draft-apply');
    await expect(page.locator('#new-project-confirmation')).toBeHidden();
    expect(await page.evaluate(()=>project.plot.kind)).toBe('polygon');
});

test('YM-068 точные поля и состав вершин до применения',async({page})=>{
    const plan=await open(page);
    const badge=page.locator('#save-badge'),before=await state(page);
    for(const [field,value,original] of [['x','23','20'],['y','1','0'],['minimum','4',''],
        ['border','road',''],['lanes','two','unknown']]){
        const el=page.locator('#vertex-2-'+field);
        const set=v=>['border','lanes'].includes(field)?el.selectOption(v):el.fill(v);
        await set(value);
        await expect(badge).toHaveText('Есть правки',{timeout:1500});
        await expect(page.locator('#contour-pending')).toBeVisible();
        await set(original);
        await expect(badge).toHaveText('Сохранено');
    }
    const rows=page.locator('#plot-vertices fieldset');
    await rows.first().locator('button').first().click();
    await expect(badge).toHaveText('Есть правки');
    await rows.nth(1).locator('button').last().click();
    await expect(badge).toHaveText('Сохранено');
    await page.fill(x,'23,');
    await page.fill('#vertex-1-minimum','4,5');
    await page.selectOption('#vertex-1-border','road');
    await page.selectOption('#vertex-1-lanes','one');
    await rows.nth(2).locator('button').first().click();
    await page.fill('#vertex-3-y','');
    await page.reload();
    await page.click('#restore-draft');
    await expect(rows).toHaveCount(5);
    await expect(page.locator(x)).toHaveValue('23,');
    await expect(page.locator('#vertex-3-y')).toHaveValue('');
    await expect(page.locator('#vertex-3-y')).toBeFocused();
    expect(await state(page)).toBe(before);
    await page.fill(x,'23');
    await page.fill('#vertex-3-y','35');
    await page.click('#apply-plot-contour');
    expect(await page.evaluate(()=>project.plot.vertices[0])).toMatchObject({border:'road',lanes:'one',minimum:4.5});
    await page.click('#undo-action');
    expect(await page.evaluate(()=>project.plot)).toEqual(plan.plot);
});

test('YM-068 копирование, неверный ввод, смена и удаление варианта',async({page})=>{
    await open(page);
    await page.fill(x,'');
    await page.click('#variants-panel summary');
    await page.click('#copy-variant');
    await expect(page.locator('#draft-choice')).toBeVisible({timeout:1500});
    await page.click('#draft-apply');
    await expect(page.locator('#variant-select option')).toHaveCount(1);
    await expect(page.locator('#plot-contour-error')).not.toBeEmpty();
    await page.fill(x,'23');
    await page.click('#copy-variant');
    await page.keyboard.press('Escape');
    await expect(page.locator(x)).toBeFocused();
    await page.click('#copy-variant');
    await page.click('#draft-apply');
    expect(await page.evaluate(()=>layouts.variants.map(v=>v.project.plot.width))).toEqual([23,23]);
    await page.fill(x,'25');
    await page.selectOption('#variant-select',{index:0});
    await page.click('#draft-discard');
    await expect(page.locator(x)).toHaveValue('23');
    await page.fill(x,'27');
    await page.click('#delete-variant');
    await page.click('#confirm-delete-variant');
    await page.click('#draft-continue');
    await expect(page.locator(x)).toHaveValue('27');
    await expect(page.locator('#variant-select option')).toHaveCount(2);
});

test('YM-068 размеры и контур требуют выбора, ошибка не стирает размеры',async({page})=>{
    const plan=await open(page);
    await page.fill(x,'0');
    await page.click('#plot-settings summary');
    await page.fill('#plot-width','24');
    await page.reload();
    await page.click('#restore-draft');
    await expect(page.locator(x)).toHaveValue('0',{timeout:1500});
    await page.evaluate(()=>document.querySelector('#plot-settings').open=true);
    await page.click('#create-plot');
    await expect(page.locator('#draft-description')).toContainText('контур');
    await page.click('#draft-apply');
    await expect(page.locator('#plot-width')).toHaveValue('24');
    await page.fill(x,'23');
    await page.click('#create-plot');
    await page.click('#draft-continue');
    await expect(page.locator(x)).toBeFocused();
    await page.click('#create-plot');
    await page.click('#draft-discard');
    expect(await page.evaluate(()=>project.plot)).toEqual({...plan.plot,width:24});
    await page.fill(x,'25');
    await page.click('#undo-action');
    await page.click('#draft-apply');
    expect(await page.evaluate(()=>project.plot.width)).toBe(25);
    await page.click('#undo-action');
    expect(await page.evaluate(()=>project.plot.width)).toBe(24);
});

test('YM-068 импорт и конфликт версии при восстановлении',async({page,context})=>{
    const plan=await open(page);
    await page.fill(x,'23');
    await page.click('#file-panel summary');
    await page.setInputFiles('#import-project',{name:'plan.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(plan))});
    await page.click('#confirm-import');
    await expect(page.locator('#draft-choice')).toBeVisible({timeout:1500});
    await page.click('#draft-continue');
    await page.reload();
    await expect(page.locator('#restore-draft')).toBeVisible();
    const other=await context.newPage();
    await other.goto('/');
    await other.evaluate(key=>{
        const data=JSON.parse(localStorage.getItem(key));
        data.variants[0].project.plot.width=28;
        localStorage.setItem(key,JSON.stringify(data));
    },key);
    await page.click('#restore-draft');
    await expect(page.locator('#save-badge')).toHaveText('Конфликт');
    await page.reload();
    await expect(page.locator(x)).toHaveValue('28');
});

test('YM-068 смена соседства сохраняет ввод, сброс и применение разделены',async({page})=>{
    await open(page);
    await page.fill(x,'23');
    await page.click('#plot-settings summary');
    await page.selectOption('#north-side','road');
    await expect(page.locator(x)).toHaveValue('23');
    await expect(page.locator('#vertex-1-border')).toHaveValue('road');
    await page.click('#reset-plot-contour');
    await expect(page.locator(x)).toHaveValue('20');
    await expect(page.locator('#save-badge')).toHaveText('Сохранено');
    await page.fill(x,'23');
    await page.fill('#plot-width','24');
    await page.click('#create-plot');
    await page.click('#draft-apply');
    expect(await page.evaluate(()=>[project.plot.kind,project.plot.width])).toEqual(['polygon',23]);
    await expect(page.locator('#plot-width')).toHaveValue('23');
    await expect(page.locator('#contour-pending')).toBeHidden();
});

test('YM-068 при двух черновиках кнопка контура предлагает выбор',async({page})=>{
    await open(page);
    await page.fill(x,'23');
    await page.click('#plot-settings summary');
    await page.fill('#plot-width','24');
    await page.click('#apply-plot-contour');
    await expect(page.locator('#draft-choice')).toBeVisible({timeout:1500});
    await page.click('#draft-continue');
    await expect(page.locator(x)).toBeFocused();
    await expect(page.locator('#plot-width')).toHaveValue('24');
    await page.click('#apply-plot-contour');
    await page.click('#draft-apply');
    expect(await page.evaluate(()=>[project.plot.kind,project.plot.width])).toEqual(['polygon',23]);
    await expect(page.locator('#plot-size-pending')).toBeHidden();
});
