const {test,expect}=require('@playwright/test');
const {readFile}=require('node:fs/promises');
const model=require('../js/model');
const {createLayoutCollection,serializeLayouts}=require('../js/variants');

test.beforeEach(async({page})=>{
    const plan=model.createProject();
    model.setPlot(plan,20,35);
    await page.addInitScript(data=>{
        if(window===window.top)localStorage.setItem('yardmap.project.v1',data);
    },serializeLayouts(createLayoutCollection(plan)));
    await page.goto('/');
    await page.click('#export-panel summary');
});

test('YM-077 минус и очистка',async({page},info)=>{
    const scale=page.locator('#export-scale');
    const error=page.locator('#export-scale-error');
    await scale.press('-');
    await page.click('#preview-plan');
    await expect(scale).toHaveAttribute('aria-invalid','true',{timeout:1500});
    await expect(scale).toBeFocused();
    await expect(scale).toHaveAccessibleDescription(/положительн/i);
    await expect(page.locator('#export-preview')).toBeHidden();
    await expect(page.locator('#export-status')).toBeEmpty();
    if(process.env.SHOTS77 && info.project.name==='touch')
        await page.locator('#export-panel').screenshot({path:'../docs/reports/ym077/minus.png'});
    await scale.press('ControlOrMeta+a');
    await scale.press('Backspace');
    await expect(error).toBeEmpty();
    await page.click('#preview-plan');
    await expect(page.locator('#export-preview')).toBeVisible();
    await expect(page.locator('#export-status')).toContainText('1:240');
});

test('YM-077 запрет вывода и обновление сообщений',async({page})=>{
    const scale=page.locator('#export-scale');
    const error=page.locator('#export-scale-error');
    const files=[];
    page.on('download',file=>files.push(file));
    for(const [id,value] of [['export-svg','0'],['export-png','-2'],['print-plan','1,'],['preview-plan','1']]){
        await scale.fill(value);
        await expect(error).toBeEmpty();
        await page.click('#'+id);
        await expect(error).toContainText(value==='1'?'1:234':'положительн');
        await expect(scale).toBeFocused();
        await expect(page.locator('#export-status')).toBeEmpty();
    }
    expect(files).toHaveLength(0);
    await expect(page.locator('.print-frame')).toHaveCount(0);
    await scale.fill('300');
    await expect(error).toBeEmpty();
    await expect(scale).not.toHaveAttribute('aria-invalid','true');
    await page.click('#preview-plan');
    await expect(page.locator('#export-preview')).toBeVisible();
    await expect(page.locator('#export-status')).toContainText('1:300');
    await page.selectOption('#export-paper','A3');
    await expect(page.locator('#export-preview')).toBeHidden();
    await expect(page.locator('#export-status')).toContainText('Обновите предпросмотр');
    await scale.fill('1');
    await page.click('#preview-plan');
    await expect(error).toContainText('не помещается');
    await page.selectOption('#export-orientation','portrait');
    await expect(error).toBeEmpty();
    for(const text of [' ','2e','300,5','300.5']){
        const previous=await page.locator('#export-preview').getAttribute('src');
        await scale.fill(text);
        await page.click('#preview-plan');
        if(text.includes('300')){
            await expect(page.locator('#export-preview')).toBeVisible();
            await expect(page.locator('#export-preview')).not.toHaveAttribute('src',previous||'');
            await expect(page.locator('#export-status')).toContainText('1:300.5');
        }else await expect(error).toContainText('положительн');
    }
    await scale.fill('400');
    await expect(page.locator('#export-preview')).toBeHidden();
    await expect(page.locator('#export-status')).toContainText('Обновите предпросмотр');
});

test('YM-077 правка во время подготовки предпросмотра',async({page})=>{
    await page.evaluate(()=>{
        const raster=window.planRaster;
        window.planRaster=async result=>{
            await new Promise(resolve=>window.resumeRaster=resolve);
            return raster(result);
        };
        window.pendingPreview=previewPlan();
    });
    await page.waitForFunction(()=>typeof window.resumeRaster==='function');
    await page.fill('#export-scale','400');
    await page.evaluate(async()=>{
        window.resumeRaster();
        await window.pendingPreview;
    });
    await expect(page.locator('#export-preview')).toBeHidden();
    await expect(page.locator('#export-error')).toBeEmpty();
    await expect(page.locator('#export-status')).toContainText('Обновите предпросмотр');
});

test('YM-077 размеры листа и линейка',async({page})=>{
    await page.selectOption('#export-paper','A3');
    await page.selectOption('#export-orientation','portrait');
    await page.fill('#export-scale','300');
    async function download(id){
        const pending=page.waitForEvent('download');
        await page.click(id);
        return readFile(await (await pending).path());
    }
    const svg=(await download('#export-svg')).toString();
    const sheet=await page.evaluate(text=>{
        const doc=new DOMParser().parseFromString(text,'image/svg+xml');
        const root=doc.documentElement;
        const bar=[...doc.querySelectorAll('line')].at(-1);
        return [root.getAttribute('width'),root.getAttribute('height'),bar.x2.baseVal.value-bar.x1.baseVal.value];
    },svg);
    expect(sheet.slice(0,2)).toEqual(['297mm','420mm']);
    expect(svg).toContain('Масштабная линейка: 10 м');
    expect(sheet[2]).toBeCloseTo(10000/300,4);
    const png=await download('#export-png');
    expect([png.readUInt32BE(16),png.readUInt32BE(20)]).toEqual([1754,2480]);
});
