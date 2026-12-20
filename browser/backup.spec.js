const {test,expect}=require('@playwright/test');
const fs=require('node:fs/promises');
const {parseLayouts}=require('../js/variants');
const {parseProject}=require('../js/project-file');

test('YM-029 скачивание всех вариантов и отдельного проекта',async ({page})=>{
    await page.goto('/');
    await page.locator('#open-size').click();
    await page.locator('#create-plot').click();
    await page.locator('#variants-panel summary').click();
    await page.locator('#copy-variant').click();
    await page.locator('#file-panel summary').click();
    await page.locator('#project-name').fill('Летний план');
    await page.locator('#project-name').blur();
    async function download(id,name){
        const pending=page.waitForEvent('download');
        await page.locator(id).click();
        const file=await pending;
        expect(file.suggestedFilename()).toBe(name);
        return fs.readFile(await file.path(),'utf8');
    }
    await expect(page.locator('#export-layouts')).toBeVisible();
    const before=await page.evaluate(()=>JSON.stringify(layouts));
    const all=parseLayouts(await download('#export-layouts','yardmap-backup.json'));
    expect(all).toEqual(JSON.parse(before));
    expect(all.variants).toHaveLength(2);
    expect(all.activeId).toBe(all.variants[1].id);
    expect(all.variants[1].project.name).toBe('Летний план');
    await expect(page.locator('#project-file-status')).toContainText('2');
    expect(parseProject(await download('#export-project','yardmap-project.json'))).toEqual(all.variants[1].project);
    expect(await page.evaluate(()=>JSON.stringify(layouts))).toBe(before);
    await page.evaluate(()=>YardMap.setBackground(layouts.variants[0].project,{
        name:'Фото',dataUrl:null,pixelWidth:100,pixelHeight:80,metresPerPixel:.1,x:0,y:0,opacity:.5,locked:false,visible:false
    }));
    const partial=parseLayouts(await download('#export-layouts','yardmap-backup.json'));
    expect(partial.variants[0].project.background.dataUrl).toBeNull();
    await expect(page.locator('#project-file-status')).toContainText('без изображения');
    await expect(page.locator('#project-file-status')).toContainText(all.variants[0].project.name);
});
