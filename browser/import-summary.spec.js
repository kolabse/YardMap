const {test,expect}=require('@playwright/test');
const model=require('../js/model');
const {createLayoutCollection,serializeLayouts}=require('../js/variants');
const key='yardmap.project.v1';
const name='Летний план';
const plan=model.createProject();
model.setPlot(plan,20,35);
plan.name=name;
const data=createLayoutCollection(plan);
for(const id of ['variant-4','variant-9']) data.variants.push({id,project:structuredClone(plan)});
data.nextVariantId=10;
data.activeId='variant-4';
const file=(name,text)=>({name,mimeType:'application/json',buffer:Buffer.from(text)});
const load=(page,source=plan)=>page.setInputFiles('#import-project',file(source.name+'.json',JSON.stringify(source)));
const summary='#import-summary';

test.beforeEach(async({page})=>{
    await page.goto('/');
    await page.evaluate(([k,v])=>localStorage.setItem(k,v),[key,serializeLayouts(data)]);
    await page.reload();
    await page.click('#file-panel summary');
});

for(const width of [320,360,480]){
    test('YM-090 одинаковые планы, клавиатура и длинное имя '+width,async({page},info)=>{
        await page.setViewportSize({width,height:760});
        const incoming=structuredClone(plan);
        model.addObject(incoming,'shed',2,3);
        await load(page,incoming);
        const box=page.locator(summary);
        await expect(box).toContainText('2 · Летний план',{timeout:1500});
        await expect(box).toContainText('Летний план.json');
        await expect(box).toContainText(/20 × 35 м.*объектов: 0.*Летний план.*20 × 35 м.*объектов: 1/s);
        await expect(page.locator('#cancel-import')).toBeFocused();
        if(process.env.SHOTS90 && width===360 && info.project.name==='touch')
            await page.locator('#import-confirmation').screenshot({path:'../docs/reports/ym090/import.png'});
        await page.keyboard.press('Enter');
        await expect(box).toBeHidden();
        await expect(page.locator('#import-project')).toBeFocused();
        incoming.name='Я'.repeat(180);
        await load(page,incoming);
        await expect(box).toContainText(incoming.name+'.json');
        expect(await box.evaluate(el=>el.scrollWidth<=el.clientWidth && document.documentElement.scrollWidth<=innerWidth)).toBe(true);
        await page.keyboard.press('Shift+Tab');
        await expect(page.locator('#confirm-import')).toBeFocused();
        await page.keyboard.press('Enter');
        expect(await page.evaluate(()=>layouts.variants.map(v=>v.project.objects.length))).toEqual([0,1,0]);
    });
}

test('YM-090 номер после удаления среднего и добавления из копии',async({page})=>{
    await page.click('#variants-panel summary');
    await page.click('#delete-variant');
    await page.click('#confirm-delete-variant');
    await page.selectOption('#variant-select','variant-9');
    await load(page);
    await expect(page.locator(summary)).toContainText('2 · Летний план',{timeout:1500});
    await page.click('#cancel-import');
    await page.setInputFiles('#import-layouts',file('Сад.json',serializeLayouts(createLayoutCollection(plan))));
    const restore=page.locator('#restore-confirmation');
    await expect(restore).toContainText('Сад.json');
    await expect(restore).toContainText('2 · Летний план');
    await expect(restore).toContainText('20 × 35 м');
    await expect(restore).toContainText('Добавить выбранные');
    await expect(page.locator(summary)).toBeHidden();
    await page.click('#confirm-restore');
    await expect(page.locator('#variant-select option')).toHaveCount(3);
    expect(await page.evaluate(()=>layouts.activeId)).toBe('variant-9');
    await page.selectOption('#variant-select',{index:2});
    await load(page);
    await expect(page.locator(summary)).toContainText('3 ·');
});
