const {test,expect}=require('@playwright/test');
const model=require('../js/model');
const {createLayoutCollection,serializeLayouts}=require('../js/variants');
const key='yardmap.project.v1';

test('YM-099 старый план получает метку при сохранении',async({page})=>{
    const plan=model.createProject();
    model.setPlot(plan,20,35);
    const data=createLayoutCollection(plan);
    delete data.variants[0].projectId;
    await page.goto('/');
    await page.evaluate(([k,v])=>localStorage.setItem(k,v),[key,serializeLayouts(data)]);
    await page.reload();
    await page.click('#file-panel summary');
    await page.fill('#project-name','После сохранения');
    await page.locator('#project-name').blur();
    await page.waitForFunction(k=>localStorage.getItem(k).includes('После сохранения'),key);
    const id=await page.evaluate(k=>JSON.parse(localStorage.getItem(k)).variants[0].projectId,key);
    expect(id).toBeTruthy();
    await page.reload();
    expect(await page.evaluate(()=>layouts.variants[0].projectId)).toBe(id);
});

for(const mode of ['empty','legacy']){
    test('YM-099 черновик до сохранения '+mode,async({page})=>{
        await page.goto('/');
        if(mode==='legacy'){
            const plan=model.createProject();
            model.setPlot(plan,20,35);
            await page.evaluate(([k,v])=>localStorage.setItem(k,v),[key,JSON.stringify(plan)]);
            await page.reload();
            await page.click('#plot-settings summary');
        }else await page.click('#open-size');
        await page.fill('#plot-width','3,');
        await page.reload();
        await expect(page.locator('#restore-draft')).toBeVisible({timeout:2000});
        await page.click('#restore-draft');
        await expect(page.locator('#plot-width')).toHaveValue('3,');
    });
}

for(const scenario of ['import','other-tab','reset','old-record','move']){
    test('YM-099 '+scenario,async({page,context})=>{
        await prepare(page);
        const target=scenario==='other-tab'?await context.newPage():page;
        if(target!==page) await target.goto('/');
        if(scenario==='old-record'){
            await page.evaluate(()=>{
                const k='yardmap.separate.v1', entries=JSON.parse(sessionStorage.getItem(k));
                delete entries[0].source.projectId;
                sessionStorage.setItem(k,JSON.stringify(entries));
            });
        }else if(scenario==='move'){
            await page.evaluate(()=>{
                const o=project.objects[0];
                YardMap.placeObject(project,o.id,14,7);
                saveCommittedProject();
            });
            await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).variants[0].project.objects[0].x===14,key);
        }else if(scenario==='reset'){
            await page.click('#plot-settings summary');
            await page.click('#new-project');
            await page.click('#confirm-new-project');
            await page.waitForFunction(()=>project.objects.length===0);
            await page.evaluate(()=>{
                for(const x of [3,14]) YardMap.placeObject(project,YardMap.addObject(project,'shed',3,6).id,x,7);
                saveCommittedProject();
            });
            await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).variants[0].project.objects[1]?.x===14,key);
        }else{
            const replacement=model.createProject();
            model.setPlot(replacement,20,35);
            for(const x of [3,14]) model.placeObject(replacement,model.addObject(replacement,'shed',3,6).id,x,7);
            await target.click('#file-panel summary');
            await target.setInputFiles('#import-project',{name:'другой.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(replacement))});
            await target.click('#confirm-import');
            await target.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).variants[0].project.objects[1]?.x===14,key);
            if(target!==page) await target.close();
        }
        await page.reload();
        const before=await state(page);
        await review(page);
        if(scenario==='move'){
            await field(page,'object-name').check();
            await page.click('#apply-entry');
            await expect(page.locator('#entry-review')).toBeHidden();
            expect(await page.evaluate(()=>[project.objects[0].name,project.objects[0].x])).toEqual(['Мастерская',14]);
            return;
        }
        expect(await field(page,'object-name').isDisabled()).toBe(true);
        await expect(field(page,'plot-width')).toBeDisabled();
        await expect(page.locator('#entry-target')).toContainText(/заменён|подтвердить/);
        await expect(page.locator('#apply-entry')).toBeDisabled();
        await page.click('#cancel-entry');
        expect(await state(page)).toBe(before);
        const pending=page.waitForEvent('download');
        await page.click('#download-separate');
        expect(await require('node:fs/promises').readFile(await (await pending).path(),'utf8')).toContain('Мастерская');
        await page.click('#discard-entry');
        await page.click('#confirm-separate');
        await expect(page.locator('#separate-draft')).toBeHidden();
    });
}
const state=page=>page.evaluate(()=>JSON.stringify([project,history.counts(),localStorage,sessionStorage.getItem('yardmap.separate.v1')]));
const review=async page=>{
    await page.click('#review-entry',{timeout:3000});
    await expect(page.locator('#entry-review')).toBeVisible();
};
const field=(page,id)=>page.locator('#entry-review input[value="'+id+'"]');
async function prepare(page,change=()=>{}){
    const plan=model.createProject();
    model.setPlot(plan,20,35);
    for(const x of [3,10])model.placeObject(plan,model.addObject(plan,'shed',3,6).id,x,7);
    const data=createLayoutCollection(plan);
    const save=()=>page.evaluate(([k,v])=>localStorage.setItem(k,v),[key,serializeLayouts(data)]);
    await page.goto('/');
    await save();
    await page.reload();
    await page.locator('.plot-container .building').last().focus();
    await page.fill('#object-name','Мастерская');
    await page.fill('#object-width','3,');
    await page.click('#plot-settings summary');
    await page.fill('#plot-width','24');
    plan.name='После правки';
    plan.objects.reverse();
    change(data);
    await save();
    await page.reload();
    await expect(page.locator('#separate-draft')).toBeVisible();
}

test('YM-093 выбор по ID, отмена, один шаг истории и перезагрузка',async({page},info)=>{
    await prepare(page);
    const before=await state(page);
    expect(await page.evaluate(()=>performance.getEntriesByType('resource').some(r=>r.name.endsWith('/apply-entry.js')))).toBe(false);
    await review(page);
    await field(page,'object-name').check();
    await page.keyboard.press('Escape');
    expect(await state(page)).toBe(before);
    await review(page);
    await expect(field(page,'object-width')).toBeDisabled();
    await field(page,'object-name').check();
    await field(page,'plot-width').check();
    if(process.env.SHOTS93 && info.project.name==='touch')
        await page.locator('#entry-review').screenshot({path:'../docs/reports/ym093/review.png'});
    await page.click('#apply-entry');
    await expect(page.locator('#entry-review')).toBeHidden();
    expect(await page.evaluate(()=>[project.plot.width,...project.objects.map(o=>o.name),history.counts().undo]))
        .toEqual([24,'Мастерская','Сарай',1]);
    await page.click('#undo-action');
    expect(await page.evaluate(()=>[project.plot.width,project.objects[0].name])).toEqual([20,'Сарай']);
    await page.click('#redo-action');
    await page.waitForFunction(k=>localStorage.getItem(k).includes('Мастерская'),key);
    await page.reload();
    expect(await page.evaluate(()=>[project.plot.width,project.objects[0].name])).toEqual([24,'Мастерская']);
    await expect(page.locator('#separate-count')).toHaveText('1');
    await review(page);
    await expect(field(page,'object-name')).toBeDisabled();
});

test('YM-093 контур, ограничение, сведения участка и подложка',async({page})=>{
    const plan=model.createProject();
    model.setPlot(plan,20,35);
    model.setBackground(plan,{name:'Фото',pixelWidth:1,pixelHeight:1,x:0,y:0,metresPerPixel:1,
        opacity:0.5,locked:false,visible:true,dataUrl:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='});
    const data=createLayoutCollection(plan);
    const save=()=>page.evaluate(([k,v])=>localStorage.setItem(k,v),[key,serializeLayouts(data)]);
    await page.goto('/');
    await save();
    await page.reload();
    await page.evaluate(()=>{
        for(const [id,value] of Object.entries({'vertex-2-x':'18','constraint-name':'Дорога','constraint-x1':'1',
            'constraint-y1':'2','constraint-x2':'10','constraint-y2':'2','constraint-minimum':'3',
            'assessment-territory':'gardening','background-x':'2,5'})){
            const input=document.getElementById(id);
            input.value=value;
            input.dispatchEvent(new Event('input',{bubbles:true}));
        }
    });
    plan.name='Другой заголовок';
    await save();
    await page.reload();
    await review(page);
    for(const id of ['line','contour','assessment-territory','background']){
        await expect(field(page,id)).toBeEnabled({timeout:3000});
        await field(page,id).check();
    }
    await page.click('#apply-entry');
    await expect(page.locator('#entry-review')).toBeHidden();
    expect(await page.evaluate(()=>[project.plot.vertices[1].x,project.assessment.constraints[0].name,
        project.assessment.territory,project.background.x,history.counts().undo])).toEqual([18,'Дорога','gardening',2.5,1]);
});

for(const issue of ['conflict','missing','legacy','storage','race']){
    test('YM-093 защита '+issue,async({page})=>{
        await prepare(page,data=>{
            const objects=data.variants[0].project.objects;
            if(issue==='conflict')objects[0].name='Чужое имя';
            if(issue==='missing')objects.shift();
        });
        if(issue==='legacy'){
            await page.evaluate(()=>{
                const k='yardmap.separate.v1', entries=JSON.parse(sessionStorage.getItem(k));
                delete entries[0].source;
                sessionStorage.setItem(k,JSON.stringify(entries));
            });
            await page.reload();
        }
        await review(page);
        const name=field(page,'object-name');
        if(['storage','race'].includes(issue)){
            await name.check();
            await page.evaluate(([k,issue])=>{
                if(issue==='race')localStorage.setItem(k,localStorage.getItem(k)+' ');
                else Storage.prototype.setItem=()=>{throw new Error('Quota')};
            },[key,issue]);
            const before=await state(page);
            await page.click('#apply-entry');
            await expect(page.locator('#entry-error')).not.toBeEmpty();
            expect(await state(page)).toBe(before);
        }else{
            await expect(name).toBeDisabled();
            if(issue==='conflict')await expect(page.locator('#entry-review')).toContainText('Чужое имя');
            if(issue==='legacy')await expect(page.locator('#apply-entry')).toBeDisabled();
        }
    });
}
