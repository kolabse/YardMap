const {test,expect}=require('@playwright/test');
const {createProject,setPlot}=require('../js/model');
const {createLayoutCollection,serializeLayouts}=require('../js/variants');
const key='yardmap.project.v1';
const name='Мастерская';
const names=page=>page.evaluate(()=>layouts.variants.map(item=>item.project.name));

async function open(page,title){
    const plan=createProject();
    plan.name=title;
    setPlot(plan,20,35);
    await page.goto('/');
    await page.evaluate(([k,data])=>localStorage.setItem(k,data),[key,serializeLayouts(createLayoutCollection(plan))]);
    await page.reload();
    await page.click('#variants-panel summary');
    await page.click('#copy-variant');
    await page.selectOption('#variant-select',{index:0});
    await page.click('#copy-variant');
}

test('YM-084 повторная копия и ручное совпадение имён',async({page})=>{
    await open(page,name);
    expect(await names(page)).toEqual([name,name+' (копия)',name+' (копия 2)']);
    await page.click('#file-panel summary');
    await page.fill('#project-name',name);
    await page.locator('#project-name').blur();
    await expect(page.locator('#active-variant-summary')).toContainText('3 · '+name);
    await page.click('#compare-variants');
    for(const width of [320,360,480]){
        await page.setViewportSize({width,height:720});
        for(const [side,index] of [['a',3],['b',1]]){
            const label=index+' · '+name;
            await expect(page.locator('#compare-'+side+' option:checked')).toHaveText(label);
            await expect(page.locator('#comparison-name-'+side)).toContainText(label);
        }
        expect(await page.locator('#comparison').evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
    }
    await page.click('#close-comparison');
    await page.selectOption('#variant-select',{index:1});
    await page.click('#delete-variant');
    await expect(page.locator('#variant-delete-summary')).toContainText('2 · '+name+' (копия)');
    await page.click('#confirm-delete-variant');
    await page.selectOption('#variant-select',{index:1});
    await expect(page.locator('#variant-select option:checked')).toContainText('2 · '+name);
    await expect(page.locator('#active-variant-summary')).toContainText('2 · '+name);
    expect(await names(page)).toEqual([name,name]);
});

test('YM-084 длинные названия копий без обрыва эмодзи',async({page})=>{
    const long='Я'.repeat(189)+'🌲'+'а'.repeat(9);
    await open(page,long);
    const [original,first,second]=await names(page);
    expect(original).toBe(long);
    expect(first).not.toBe(second);
    expect(first).toMatch(/ \(копия\)$/);
    expect(second).toMatch(/ \(копия 2\)$/);
    for(const copy of [first,second]){
        expect(copy.length).toBeLessThanOrEqual(200);
        expect(copy.isWellFormed()).toBe(true);
    }
});

test('YM-084 номера после восстановления одноимённых вариантов из JSON',async({page})=>{
    const data=createLayoutCollection(createProject());
    data.variants.push({id:'variant-7',project:createProject()});
    data.activeId='variant-7';
    data.nextVariantId=8;
    await page.goto('/');
    await page.click('#file-panel summary');
    await page.setInputFiles('#import-layouts',{name:'backup.json',mimeType:'application/json',buffer:Buffer.from(serializeLayouts(data))});
    await page.click('#confirm-restore');
    await expect(page.locator('#variant-select option')).toHaveCount(2);
    await page.reload();
    await page.click('#variants-panel summary');
    await expect(page.locator('#active-variant-summary')).toContainText('2 · Мой участок',{timeout:1500});
    await page.click('#copy-variant');
    await expect(page.locator('#active-variant-summary')).toContainText('3 · Мой участок (копия)');
});
