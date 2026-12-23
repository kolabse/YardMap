const {test,expect}=require('@playwright/test');
const model=require('../js/model');
const {createLayoutCollection,serializeLayouts}=require('../js/variants');

test('YM-079 быстрые свойства с черновиком и без него',async({page})=>{
    const plan=model.createProject();
    model.setPlot(plan,20,35);
    for(const x of [3,5])model.placeObject(plan,model.addObject(plan,'shed',1,1).id,x,7);
    await page.addInitScript(data=>localStorage.setItem('yardmap.project.v1',data),serializeLayouts(createLayoutCollection(plan)));
    await page.goto('/');
    await page.locator('.plot-container .building').last().focus();
    for(const name of ['Сарай','Мастерская']){
        await page.fill('#object-name',name);
        await page.click('#open-properties');
        await page.fill('#object-name','Склад');
        await page.click('#cancel-properties');
        await expect(page.locator('#draft-description')).toContainText('№2 «Сарай»',{timeout:1500});
        await page.click('#draft-discard');
        await expect(page.locator('#object-name')).toHaveValue(name);
    }
});

test('YM-079 возврат к подложке и контуру',async({page,hasTouch})=>{
    const plan=model.createProject();
    model.setPlot(plan,20,35);
    await page.addInitScript(data=>localStorage.setItem('yardmap.project.v1',data),serializeLayouts(createLayoutCollection(plan)));
    await page.goto('/');
    await page.click('#background-panel summary');
    const png=await page.evaluate(()=>document.createElement('canvas').toDataURL().split(',')[1]);
    await page.setInputFiles('#background-file',{name:'plan.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
    await page.fill('#background-x','4');
    await page.click('#plot-contour-panel summary');
    await page.fill('#vertex-2-x','26');
    await page.click('#export-panel summary');
    for(const [name,id] of [[/подложки/,'#background-x'],[/Контур участка/,'#vertex-2-x']]){
        await page.click('#preview-plan');
        const button=page.locator('#export-drafts').getByRole('button',{name});
        if(hasTouch)await button.tap();
        else await button.press('Enter');
        await expect(page.locator(id)).toBeFocused();
        await expect(page.locator('#background-x')).toHaveValue('4');
        await expect(page.locator('#vertex-2-x')).toHaveValue('26');
        await expect(page.locator('#export-preview')).toBeHidden();
    }
});

for(const [width,height] of [[480,320],[360,740]]){
    test('YM-079 переходы к черновикам '+width,async({page,hasTouch},info)=>{
        await page.setViewportSize({width,height});
        const plan=model.createProject();
        model.setPlot(plan,20,35);
        for(const x of [3,5])model.placeObject(plan,model.addObject(plan,'shed',1,1).id,x,7);
        await page.addInitScript(data=>{
            if(!localStorage.getItem('yardmap.project.v1'))localStorage.setItem('yardmap.project.v1',data);
        },serializeLayouts(createLayoutCollection(plan)));
        await page.goto('/');
        const files=[];
        page.on('download',file=>files.push(file));
        await page.locator('.plot-container .building').last().focus();
        await page.fill('#object-name','Мастерская');
        await page.click('#plot-settings summary');
        await page.fill('#plot-width','24');
        await page.click('#assessment-panel summary');
        await page.selectOption('#assessment-territory','gardening');
        await page.locator('summary').filter({hasText:'Линии пользовательских'}).click();
        await page.fill('#constraint-name','Проезд');
        await page.click('#file-panel summary');
        const dialog=page.locator('#export-drafts');
        const fields=[
            ['Размеры участка','#plot-width','24'],
            ['№2 «Сарай»','#object-name','Мастерская'],
            ['Сведения об участке','#assessment-territory','gardening'],
            ['Проезд','#constraint-name','Проезд']
        ];
        const state=()=>page.evaluate(()=>JSON.stringify([project,history.counts(),localStorage]));
        const before=await state();
        await page.click('#export-project');
        await expect(page.locator('#export-title')).toBeInViewport({ratio:1,timeout:1500});
        await expect(page.locator('#export-note')).toBeInViewport({ratio:1});
        await expect(dialog).toContainText('№2 «Сарай»');
        if(process.env.SHOTS79 && info.project.name==='touch')
            await page.screenshot({path:'../docs/reports/ym079/'+width+'.png'});
        await page.keyboard.press('Escape');
        await expect(dialog).toBeHidden();
        for(const [label,id] of fields){
            await page.click('#export-project');
            await expect(page.locator('#export-title')).toBeInViewport({ratio:1});
            const button=dialog.getByRole('button',{name:label,exact:false});
            if(hasTouch)await button.tap();
            else{
                for(let i=0;i<8 && !await button.evaluate(el=>el===document.activeElement);i++)
                    await page.keyboard.press('Tab');
                await expect(button).toBeFocused();
                await page.keyboard.press('Enter');
            }
            await expect(page.locator(id)).toBeFocused();
            for(const [,selector,value] of fields)await expect(page.locator(selector)).toHaveValue(value);
            expect(await state()).toBe(before);
        }
        expect(files).toHaveLength(0);
        await page.reload();
        await expect(page.locator('#recovery-description')).toContainText('№2 «Сарай»');
        await page.click('#restore-draft');
        for(const [,selector,value] of fields)await expect(page.locator(selector)).toHaveValue(value);
        await page.selectOption('#object-select',{index:1});
        await expect(page.locator('#draft-description')).toContainText('№2 «Сарай»');
    });
}
