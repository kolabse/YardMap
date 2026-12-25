const {test,expect}=require('@playwright/test');
const model=require('../js/model');
const {createLayoutCollection,serializeLayouts}=require('../js/variants');
const key='yardmap.project.v1';
const card='#separate-changes';

test('YM-091 источник до смены порядка и точный ввод',async({page},info)=>{
    const plan=model.createProject();
    model.setPlot(plan,20,35);
    for(const x of [3,10])model.placeObject(plan,model.addObject(plan,'shed',3,6).id,x,7);
    const data=createLayoutCollection(plan);
    data.variants.push({id:'variant-9',project:structuredClone(plan)});
    data.activeId='variant-9';
    data.nextVariantId=10;
    const save=()=>page.evaluate(([k,v])=>localStorage.setItem(k,v),[key,serializeLayouts(data)]);
    await page.goto('/');
    await save();
    await page.reload();
    await page.locator('.plot-container .building').last().focus();
    await page.fill('#object-name','Мастерская');
    await page.fill('#object-width','3,');
    await page.click('#plot-settings summary');
    await page.fill('#plot-width','24');
    await page.click('#assessment-panel summary');
    await page.selectOption('#assessment-sewer','yes');
    data.variants.reverse();
    data.variants[0].project.objects.reverse();
    data.variants[0].project.name='Другая версия';
    await save();
    await page.reload();
    const output=page.locator(card);
    await expect(output).toContainText('Вариант №2',{timeout:2000});
    await expect(output).toContainText('Объект №2');
    await expect(output).toContainText(/Сарай.*Мастерская/s);
    await expect(output).toContainText(/20\s*→\s*24/);
    await expect(output).toContainText(/Неизвестно\s*→\s*Есть/);
    await expect(output).toContainText(/\d\d\.\d\d\.\d{4}.*\d\d:\d\d/);
    await expect(output).not.toContainText(/variant-|стоков|растения|Длина|Другая версия/);
    if(process.env.SHOTS91 && info.project.name==='touch')
        await page.locator('#separate-draft').screenshot({path:'../docs/reports/ym091/changes.png'});
    const download=page.waitForEvent('download');
    await page.click('#download-separate');
    const [saved]=JSON.parse(await require('node:fs/promises').readFile(await (await download).path(),'utf8'));
    expect(saved.object.values['object-width']).toBe('3,');
    expect(saved.object.values['object-length']).toBe('6');
    await page.reload();
    await expect(output).toContainText('Объект №2');
});

test('YM-091 линия и вершина, названия полей и исходные значения',async({page})=>{
    const plan=model.createProject();
    model.setPlot(plan,20,35);
    await page.goto('/');
    await page.evaluate(([k,v])=>localStorage.setItem(k,v),[key,serializeLayouts(createLayoutCollection(plan))]);
    await page.reload();
    await page.click('#plot-contour-panel summary');
    await page.fill('#vertex-2-x','18');
    await page.click('#constraint-panel summary');
    await page.fill('#constraint-name','Дорога');
    await page.evaluate(k=>localStorage.removeItem(k),key);
    await page.reload();
    await expect(page.locator(card)).toContainText('Вершина 2');
    await expect(page.locator(card)).toContainText(/20\s*→\s*18/);
    await expect(page.locator(card)).toContainText('Дорога');
    await expect(page.locator(card)).not.toContainText(/redline|unknown|vertex-/);
});

test('YM-091 старая запись без догадок о номере и времени',async({page})=>{
    await page.goto('/');
    await page.evaluate(()=>sessionStorage.setItem('yardmap.separate.v1',JSON.stringify([{name:'Архив',variant:'variant-9',
        object:{id:'x',values:{'object-status':'placed','object-name':'Летний дом'}}}])));
    await page.reload();
    await expect(page.locator(card)).toContainText('Нет данных',{timeout:2000});
    await expect(page.locator(card)).toContainText('На участке');
    await expect(page.locator(card)).not.toContainText(/variant-|placed|№9|Invalid Date/);
});
