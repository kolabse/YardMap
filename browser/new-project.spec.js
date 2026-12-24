const {test,expect}=require('@playwright/test');
const model=require('../js/model');
const {createLayoutCollection,serializeLayouts}=require('../js/variants');
const key='yardmap.project.v1';
const panel='#new-project-confirmation';
const state=page=>page.evaluate(()=>JSON.stringify([project,layouts,history.counts(),localStorage]));

test.beforeEach(async({page})=>{
    const plan=model.createProject();
    plan.name='Летний план';
    model.setPlot(plan,20,35);
    model.placeObject(plan,model.addObject(plan,'shed',2,3).id,4,5);
    const data=createLayoutCollection(plan);
    data.variants.push({id:'variant-7',project:structuredClone(plan)});
    data.activeId='variant-7';
    data.nextVariantId=8;
    await page.goto('/');
    await page.evaluate(([k,v])=>localStorage.setItem(k,v),[key,serializeLayouts(data)]);
    await page.reload();
    await page.click('#plot-settings summary');
    await page.click('#new-project');
});

test('YM-087 показывает цель и отменяет очистку после переименования',async({page},info)=>{
    const box=page.locator(panel);
    await expect(box).toContainText('2 · Летний план');
    await expect(box).toContainText('Объектов будет удалено: 1');
    await expect(box).toContainText('История правок');
    if(process.env.SHOTS87 && info.project.name==='touch')
        await box.screenshot({path:'../docs/reports/ym087/confirm.png'});
    await page.click('#file-panel summary');
    await page.fill('#project-name','Берег');
    await expect(box).toHaveJSProperty('hidden',true);
    await page.locator('#project-name').blur();
    await page.waitForFunction(k=>localStorage.getItem(k).includes('Берег'),key);
    const before=await state(page);
    await page.evaluate(()=>confirmNewProject());
    expect(await state(page)).toBe(before);
});

test('YM-087 после отмены только новое подтверждение очищает активный вариант',async({page})=>{
    const before=await state(page);
    await page.click('#cancel-new-project');
    await page.evaluate(()=>confirmNewProject());
    expect(await state(page)).toBe(before);
    await page.click('#new-project');
    await page.click('#confirm-new-project');
    await page.waitForFunction(()=>project.objects.length===0);
    await page.reload();
    expect(await page.evaluate(()=>layouts.variants.map(v=>v.project.objects.length))).toEqual([1,0]);
});

test('YM-087 запись во второй вкладке блокирует очистку',async({page,context})=>{
    const other=await context.newPage();
    await other.goto('/');
    await other.evaluate(k=>localStorage.setItem(k,localStorage.getItem(k)+' '),key);
    await expect(page.locator(panel)).toHaveJSProperty('hidden',true);
    const before=await state(page);
    await page.evaluate(()=>{requestNewProject();confirmNewProject()});
    await expect(page.locator(panel)).toHaveJSProperty('hidden',true);
    expect(await state(page)).toBe(before);
});
