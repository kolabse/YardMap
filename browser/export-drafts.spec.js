const {test,expect}=require('@playwright/test');
const {readFile}=require('node:fs/promises');
const model=require('../js/model');
const {createLayoutCollection,serializeLayouts}=require('../js/variants');
const key='yardmap.project.v1';
const state=page=>page.evaluate(()=>JSON.stringify([project,history.counts(),localStorage]));

test.beforeEach(async({page})=>{
    const plan=model.createProject();
    model.setPlot(plan,20,35);
    await page.addInitScript(([key,data])=>localStorage.setItem(key,data),
        [key,serializeLayouts(createLayoutCollection(plan))]);
    await page.goto('/');
    await page.click('#plot-settings summary');
    await page.fill('#plot-width','24');
    await page.click('#file-panel summary');
});

async function download(page,button,backup=false){
    const pending=page.waitForEvent('download',{timeout:10000});
    await page.click(button);
    const file=await pending;
    expect(file.suggestedFilename()).toBe(backup?'yardmap-backup.json':'yardmap-project.json');
    const data=JSON.parse(await readFile(await file.path(),'utf8'));
    return backup?data.variants.find(item=>item.id===data.activeId).project:data;
}

for(const backup of [false,true]){
    test('YM-071 '+(backup?'резервная копия':'текущий вариант'),async({page})=>{
        const button=backup?'#export-layouts':'#export-project';
        const files=[];
        page.on('download',file=>files.push(file));
        const before=await state(page);
        await page.click(button);
        const dialog=page.locator('#export-drafts');
        await expect(dialog).toBeVisible({timeout:1500});
        await expect(dialog).toContainText('20 × 35 м');
        await expect(dialog).toContainText('24 × 35 м');
        expect(files).toHaveLength(0);
        await page.keyboard.press('Escape');
        await expect(dialog).toBeHidden();
        await page.click(button);
        expect((await download(page,'#export-applied',backup)).plot.width).toBe(20);
        expect(files).toHaveLength(1);
        expect(await state(page)).toBe(before);
        await expect(page.locator('#plot-width')).toHaveValue('24');
        await page.click(button);
        await page.click('#export-return');
        await expect(page.locator('#plot-width')).toBeFocused();
        await page.click('#create-plot');
        await page.locator('#file-panel').evaluate(panel=>panel.open=true);
        expect((await download(page,button,backup)).plot.width).toBe(24);
        await expect(dialog).toBeHidden();
    });
}

test('YM-071 конфликт и несколько черновиков',async({page})=>{
    await page.evaluate(key=>{
        const data=JSON.parse(localStorage.getItem(key));
        data.variants[0].project.plot.width=28;
        localStorage.setItem(key,JSON.stringify(data));
    },key);
    await page.click('#create-plot');
    await expect(page.locator('#save-badge')).toHaveText('Конфликт');
    await page.click('#plot-settings summary');
    await page.fill('#plot-width','25');
    await page.click('#plot-contour-panel summary');
    await page.fill('#vertex-2-x','26');
    const before=await state(page);
    await page.click('#download-conflict');
    const dialog=page.locator('#export-drafts');
    await expect(dialog).toBeVisible({timeout:1500});
    await expect(dialog).toContainText('24 × 35 м');
    await expect(dialog).toContainText('25 × 35 м');
    await expect(dialog).toContainText(/контур участка/i);
    await expect(dialog).toContainText(/этой вкладки/);
    expect((await download(page,'#export-applied')).plot.width).toBe(24);
    expect(await state(page)).toBe(before);
    await expect(page.locator('#save-badge')).toHaveText('Конфликт');
    await expect(page.locator('#vertex-2-x')).toHaveValue('26');
});

test('YM-071 сведения участка и настройки подложки',async({page})=>{
    await page.click('#assessment-panel summary');
    await page.selectOption('#assessment-territory','gardening');
    await page.click('#background-panel summary');
    const png=await page.evaluate(()=>document.createElement('canvas').toDataURL().split(',')[1]);
    await page.setInputFiles('#background-file',{name:'plan.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
    await page.fill('#background-x','4');
    await page.click('#export-layouts');
    const list=page.locator('#export-omissions');
    await expect(list).toContainText('Сведения об участке');
    await expect(list).toContainText('подложки');
    const data=await download(page,'#export-applied',true);
    expect(data.background.x).toBe(0);
    await expect(page.locator('#background-x')).toHaveValue('4');
    await expect(page.locator('#assessment-territory')).toHaveValue('gardening');
});
