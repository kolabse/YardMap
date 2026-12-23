const {test,expect}=require('@playwright/test');
const {readFile}=require('node:fs/promises');
const key='yardmap.project.v1';
const title='Летний план';
const active=layouts=>layouts.variants.find(v=>v.id===layouts.activeId).project;
const stored=async page=>active(await page.evaluate(k=>JSON.parse(localStorage.getItem(k)),key));

test.beforeEach(async({page})=>{
    await page.goto('/');
    await page.click('#open-size');
    await page.click('#create-plot');
    await page.click('#file-panel summary');
    await page.fill('#project-name',title);
    await page.locator('#project-name').blur();
    await page.waitForFunction(([k,name])=>localStorage.getItem(k)?.includes(name),[key,title]);
});

test('YM-083 пустое название не блокирует размеры и не попадает в историю',async({page})=>{
    const before=await page.evaluate(()=>history.counts());
    await page.fill('#project-name','');
    await page.locator('#project-name').blur();
    if(!await page.locator('#plot-settings').evaluate(panel=>panel.open)) await page.click('#plot-settings summary');
    await page.fill('#plot-width','24');
    await page.click('#create-plot');
    await expect.poll(async()=> (await stored(page)).plot.width,{timeout:2500}).toBe(24);
    expect((await stored(page)).name).toBe(title);
    expect(await page.evaluate(()=>history.counts().undo)).toBe(before.undo+1);
    await page.reload();
    expect(await page.evaluate(()=>[project.name,project.plot.width])).toEqual([title,24]);
});

test('YM-083 пробелы, отмена, исправление и 200 символов',async({page})=>{
    const field=page.locator('#project-name');
    const before=await page.evaluate(()=>history.counts());
    await field.fill('   ');
    await expect(field).toHaveAttribute('aria-invalid','true',{timeout:1500});
    await expect(page.locator('#project-name-error')).toContainText(title);
    expect(await page.evaluate(()=>project.name)).toBe(title);
    await field.press('Escape');
    await expect(field).toHaveValue(title);
    await expect(field).toHaveAttribute('aria-invalid','false');
    expect(await page.evaluate(()=>history.counts())).toEqual(before);
    await field.fill('');
    await field.blur();
    await page.click('#reset-project-name');
    await expect(field).toHaveValue(title);
    await field.fill('  ');
    await field.fill('Я'.repeat(200));
    await field.blur();
    await expect.poll(async()=> (await stored(page)).name).toBe('Я'.repeat(200));
    await expect(page.locator('#project-name-error')).toBeHidden();
    await page.click('#undo-action');
    await expect(field).toHaveValue(title);
    await page.click('#redo-action');
    await expect(field).toHaveValue('Я'.repeat(200));
});

test('YM-083 экспорт указывает действующее имя и позволяет вернуться к вводу',async({page})=>{
    await page.fill('#project-name',' ');
    await page.click('#export-project');
    await expect(page.locator('#export-drafts')).toBeVisible({timeout:1500});
    await expect(page.locator('#export-note')).toContainText(title);
    await page.click('#export-return');
    await expect(page.locator('#project-name')).toBeFocused();
    for(const backup of [false,true]){
        await page.click(backup?'#export-layouts':'#export-project');
        const download=page.waitForEvent('download',{timeout:15000});
        await page.click('#export-applied');
        const data=JSON.parse(await readFile(await (await download).path(),'utf8'));
        expect((backup?active(data):data).name).toBe(title);
    }
    await page.click('#export-panel summary');
    await page.click('#preview-plan');
    await expect(page.locator('#export-note')).toContainText(title);
});
