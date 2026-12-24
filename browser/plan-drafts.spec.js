const {test,expect}=require('@playwright/test');
const {readFile}=require('node:fs/promises');
const model=require('../js/model');
const {createLayoutCollection,serializeLayouts}=require('../js/variants');
const key='yardmap.project.v1';
const state=page=>page.evaluate(()=>JSON.stringify([project,history.counts(),localStorage]));
const snapshots=page=>page.evaluate(()=>window.snapshots);

test.beforeEach(async({page})=>{
    const plan=model.createProject();
    model.setPlot(plan,20,35);
    for(const x of [3,10])model.placeObject(plan,model.addObject(plan,'shed',4,5).id,x,7);
    await page.addInitScript(([key,data])=>{
        if(window===window.top && !localStorage.getItem(key))localStorage.setItem(key,data);
    },[key,serializeLayouts(createLayoutCollection(plan))]);
    await page.goto('/');
    await page.evaluate(()=>{
        window.snapshots=[];
        window.prints=0;
        const prepare=window.preparePlanExport;
        window.preparePlanExport=async()=>{
            const width=project.plot.width;
            const result=await prepare();
            snapshots.push([width,result.svg.includes('Мастерская')]);
            return result;
        };
        new MutationObserver(()=>{
            const frame=document.querySelector('iframe.print-frame');
            if(frame)frame.contentWindow.print=()=>{
                if(frame.contentDocument.querySelector('img')?.naturalWidth)window.prints++;
                frame.contentWindow.dispatchEvent(new Event('afterprint'));
            };
        }).observe(document.body,{childList:true});
    });
    await page.locator('.plot-container .building').last().focus();
    await page.fill('#object-name','Мастерская');
    await page.click('#plot-settings summary');
    await page.fill('#plot-width','24');
    await page.click('#export-panel summary');
});

test('YM-088 новое имя второго сарая и размер решаются отдельно',async({page})=>{
    await page.click('#new-project');
    await expect(page.locator('#draft-description')).toContainText('№2');
    await page.click('#draft-apply');
    await expect(page.locator('#draft-choice')).toBeHidden();
    await expect(page.locator('#plot-width')).toHaveValue('24');
    await page.click('#new-project');
    await expect(page.locator('#draft-description')).toContainText('24 × 35 м');
    await page.click('#draft-discard');
    await expect(page.locator('#new-project')).toBeFocused();
    await expect(page.locator('#new-project-confirmation')).toBeHidden();
    await page.waitForFunction(k=>localStorage.getItem(k).includes('Мастерская'),key);
    await page.reload();
    expect(await page.evaluate(()=>[project.plot.width,...project.objects.map(o=>o.name)]))
        .toEqual([20,'Сарай','Мастерская']);
});

async function output(page,id,button,applied){
    if(id.startsWith('export-')){
        const pending=page.waitForEvent('download',{timeout:10000});
        await page.click(button);
        const file=await pending;
        expect(file.suggestedFilename()).toBe('yardmap-plan.'+id.slice(7));
        const bytes=await readFile(await file.path());
        if(id==='export-svg')expect(bytes.toString().includes('Мастерская')).toBe(applied);
        else expect(bytes.subarray(1,4).toString()).toBe('PNG');
    }else{
        await page.click(button);
        if(id==='print-plan')await expect.poll(()=>page.evaluate(()=>window.prints)).toBe(applied?2:1);
        else await expect.poll(()=>page.locator('#export-preview').evaluate(img=>!img.hidden && img.naturalWidth>0)).toBe(true);
    }
}

for(const [id,title] of [['preview-plan',/предпросмотр/i],['export-svg',/SVG/],['export-png',/PNG/],['print-plan',/печат/i]]){
    test('YM-076 '+id,async({page},info)=>{
        const before=await state(page);
        const dialog=page.locator('#export-drafts');
        await page.click('#'+id);
        await expect(dialog).toBeVisible({timeout:1500});
        await expect(dialog).toHaveAccessibleName(title);
        for(const text of ['20 × 35 м','24 × 35 м','Мастерская'])await expect(dialog).toContainText(text);
        if(process.env.SHOTS76 && info.project.name==='touch' && id==='preview-plan')
            await page.screenshot({path:'../docs/reports/ym076/preview.png'});
        await page.keyboard.press('Escape');
        await expect(dialog).toBeHidden();
        await page.click('#'+id);
        await page.click('#export-return');
        await expect(page.locator('#plot-width')).toBeFocused();
        expect(await snapshots(page)).toEqual([]);
        await page.click('#'+id);
        await output(page,id,'#export-applied',false);
        expect(await snapshots(page)).toEqual([[20,false]]);
        expect(await state(page)).toBe(before);
        await expect(page.locator('#object-name')).toHaveValue('Мастерская');
        await expect(page.locator('#plot-width')).toHaveValue('24');
        await page.click('#apply-object-properties');
        await page.click('#create-plot');
        await page.locator('#export-panel').evaluate(panel=>panel.open=true);
        const after=await state(page);
        await output(page,id,'#'+id,true);
        await expect(dialog).toBeHidden();
        expect(await snapshots(page)).toEqual([[20,false],[24,true]]);
        expect(await state(page)).toBe(after);
    });
}

test('YM-076 конфликт сохраняет версию другой вкладки',async({page})=>{
    await page.evaluate(key=>{
        const collection=JSON.parse(localStorage.getItem(key));
        collection.variants[0].project.plot.width=28;
        localStorage.setItem(key,JSON.stringify(collection));
    },key);
    await page.click('#apply-object-properties');
    await expect(page.locator('#save-badge')).toHaveText('Конфликт');
    const before=await state(page);
    await page.click('#export-svg');
    await expect(page.locator('#export-note')).toContainText('этой вкладки');
    await output(page,'export-svg','#export-applied',true);
    expect(await snapshots(page)).toEqual([[20,true]]);
    expect(await state(page)).toBe(before);
    await expect(page.locator('#save-badge')).toHaveText('Конфликт');
});

test('YM-076 калибровка подложки и линия',async({page})=>{
    await page.click('#apply-object-properties');
    await page.click('#create-plot');
    await page.click('#background-panel summary');
    const png=await page.evaluate(()=>document.createElement('canvas').toDataURL().split(',')[1]);
    await page.setInputFiles('#background-file',{name:'plan.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
    await page.fill('#background-x','4');
    await page.locator('summary').filter({hasText:'Линии пользовательских'}).click();
    await page.fill('#constraint-name','Проезд');
    const before=await state(page);
    await page.click('#export-svg');
    const list=page.locator('#export-omissions');
    await expect(list).toContainText('подложки');
    await expect(list).toContainText('Проезд');
    await output(page,'export-svg','#export-applied',true);
    expect(await state(page)).toBe(before);
    await expect(page.locator('#background-x')).toHaveValue('4');
    await expect(page.locator('#constraint-name')).toHaveValue('Проезд');
});
