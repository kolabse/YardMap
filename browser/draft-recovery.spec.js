const {test,expect}=require('@playwright/test');
const model=require('../js/model');
const {createLayoutCollection,serializeLayouts}=require('../js/variants');
const key='yardmap.project.v1';

for(const route of ['open','back','conflict']){
    test('YM-095 возврат к черновику '+route,async({page,context})=>{
        const plan=()=>page.evaluate(k=>localStorage.getItem(k),key);
        const before=await plan();
        await page.fill('#object-name','Новая мастерская');
        await page.fill('#object-width','3,');
        await page.goto('/style.css');
        if(route==='conflict'){
            const other=await context.newPage();
            await other.goto('/');
            await other.evaluate(k=>{
                const layouts=JSON.parse(localStorage.getItem(k));
                layouts.variants[0].project.objects[0].name='Новое имя';
                localStorage.setItem(k,JSON.stringify(layouts));
            },key);
            await other.close();
            await page.goBack();
            await expect(page.locator('#separate-count')).toHaveText('1',{timeout:3000});
            await expect(page.locator('#restore-draft')).toBeHidden();
            await page.reload();
            await expect(page.locator('#separate-count')).toHaveText('1');
            await expect(page.locator('#separate-values')).toHaveValue(/Новая мастерская[\s\S]*3,/);
            expect(await plan()).toContain('Новое имя');
            return;
        }
        if(route==='back') await page.goBack();
        else await page.goto('/?return');
        await expect(page.locator('#restore-draft')).toBeVisible({timeout:3000});
        expect(await plan()).toBe(before);
        await page.click('#restore-draft');
        await expect(page.locator('#object-name')).toHaveValue('Новая мастерская');
        await expect(page.locator('#object-width')).toHaveValue('3,');
        expect(await plan()).toBe(before);
        await page.goto('/?another');
        await page.click('#discard-draft');
        await page.reload();
        await expect(page.locator('#restore-draft')).toBeHidden();
        await expect(page.locator('#separate-draft')).toBeHidden();
        expect(await plan()).toBe(before);
    });
}

test.beforeEach(async({page})=>{
    const plan=model.createProject();
    model.setPlot(plan,20,35);
    model.placeObject(plan,model.addObject(plan,'shed',3,6).id,5,10);
    await page.addInitScript(([key,data])=>{
        if(!localStorage.getItem(key)) localStorage.setItem(key,data);
    },[key,serializeLayouts(createLayoutCollection(plan))]);
    await page.goto('/');
    await page.locator('.plot-container .building').first().focus();
});

for(const form of ['quick','panel','site']){
    test('YM-062 замена, вставка, удаление и повторное открытие '+form,async({page})=>{
        const site=form==='site',quick=form==='quick';
        const field=page.locator(site?'#assessment-local-road':'#object-width');
        if(site) await page.click('#assessment-panel summary');
        if(quick) await page.click('#open-properties');
        const state=()=>page.evaluate(()=>JSON.stringify([YardMap.serializeLayouts(currentLayouts(project)),history.counts(),localStorage]));
        const before=await state();
        const recover=async value=>{
            await page.reload();
            await page.click('#restore-draft');
            await expect(field).toHaveValue(value,{timeout:1500});
            expect(await state()).toBe(before);
        };
        await field.fill('5');
        await field.selectText();
        await page.keyboard.type('-');
        await recover('-');
        await field.fill('123');
        await field.press('End');
        await field.press('Shift+ArrowLeft');
        await page.keyboard.insertText('e-');
        await recover('12e-');
        await field.press('End');
        await field.press('Backspace');
        await recover('12e');
        const apply=site?'#apply-assessment':quick?'#save-properties':'#apply-object-properties';
        await page.click(apply);
        expect(await state()).toBe(before);
        await field.selectText();
        await page.keyboard.insertText('4,25');
        await recover('4,25');
        await page.click(apply);
        await expect.poll(()=>page.evaluate(([key,site])=>{
            const p=JSON.parse(localStorage.getItem(key)).variants[0].project;
            return site?p.assessment.localRoadMinimum:p.objects[0].width;
        },[key,site])).toBe(4.25);
        await page.reload();
        await expect(page.locator('#restore-draft')).toBeHidden();
        expect(await page.evaluate(site=>site?project.assessment.localRoadMinimum:project.objects[0].width,site)).toBe(4.25);
    });
}

test('YM-062 старый черновик с недостоверным числом предлагает повторить ввод',async({page})=>{
    await page.fill('#object-name','Садовый дом');
    await page.fill('#object-width','4');
    await page.reload();
    await page.evaluate(()=>{
        const key='yardmap.draft.v1',saved=JSON.parse(sessionStorage.getItem(key));
        delete saved.exactNumbers;
        saved.object.values['object-width']='5-';
        sessionStorage.setItem(key,JSON.stringify(saved));
    });
    await page.reload();
    await expect(page.locator('#recovery-description')).toContainText('повторно',{timeout:1500});
    await page.click('#restore-draft');
    await expect(page.locator('#object-name')).toHaveValue('Садовый дом');
    await expect(page.locator('#object-width')).toHaveValue('3');
    await page.fill('#object-width','-');
    await page.reload();
    await page.click('#discard-draft');
    await page.reload();
    await expect(page.locator('#restore-draft')).toBeHidden();
    expect(await page.evaluate(()=>project.objects[0].width)).toBe(3);
});

test('YM-058 ввод возвращается только в формы до применения',async({page})=>{
    const state=()=>page.evaluate(()=>JSON.stringify([YardMap.serializeLayouts(currentLayouts(project)),history.counts(),localStorage]));
    const before=await state();
    await page.fill('#object-name','Мастерская');
    await page.fill('#object-width','');
    await page.click('#assessment-panel summary');
    await page.fill('#assessment-local-road','7');
    await page.reload();
    await expect(page.locator('#restore-draft')).toBeFocused({timeout:2000});
    await page.reload();
    await page.click('#restore-draft');
    await expect(page.locator('#object-name')).toHaveValue('Мастерская');
    await expect(page.locator('#object-width')).toHaveValue('');
    await expect(page.locator('#assessment-local-road')).toHaveValue('7');
    expect(await state()).toBe(before);
    await page.reload();
    await page.click('#discard-draft');
    await page.reload();
    await expect(page.locator('#restore-draft')).toBeHidden();
    expect(await state()).toBe(before);
});

test('YM-058 быстрые свойства сохраняют предыдущий ввод панели',async({page})=>{
    await page.fill('#object-name','Хозблок');
    await page.click('#open-properties');
    await page.fill('#object-name','Мастерская');
    await page.reload();
    await page.click('#restore-draft');
    await expect(page.locator('#quick-properties')).toBeVisible();
    await expect(page.locator('#object-name')).toHaveValue('Мастерская');
    await page.click('#cancel-properties');
    await page.click('#draft-discard');
    await expect(page.locator('#object-name')).toHaveValue('Хозблок');
    await page.click('#apply-object-properties');
    await expect.poll(()=>page.evaluate(key=>JSON.parse(localStorage.getItem(key)).variants[0].project.objects[0].name,key)).toBe('Хозблок');
    await page.reload();
    await expect(page.locator('#restore-draft')).toBeHidden();
    expect(await page.evaluate(()=>project.objects[0].name)).toBe('Хозблок');
});

test('YM-058 незавершённое число и исправление',async({page})=>{
    const width=page.locator('#object-width');
    await width.fill('');
    await width.pressSequentially('1e');
    await page.reload();
    await page.click('#restore-draft');
    await expect(width).toHaveValue('1e');
    await width.fill('4');
    await expect(width).toHaveAttribute('inputmode','decimal');
    await expect(width).toHaveValue('4');
    await page.click('#apply-object-properties');
    expect(await page.evaluate(()=>project.objects[0].width)).toBe(4);
});

test('YM-058 новая вкладка не принимает копию черновика',async({page})=>{
    await page.fill('#object-name','Мастерская');
    await page.reload();
    await expect(page.locator('#restore-draft')).toBeVisible();
    const popup=page.waitForEvent('popup');
    await page.evaluate(()=>{window.open(location.href);});
    const other=await popup;
    await other.waitForLoadState();
    await other.reload();
    await expect(other.locator('#restore-draft')).toBeHidden();
    await expect(page.locator('#restore-draft')).toBeVisible();
});

test('YM-058 файл содержит применённые данные, импорт с тем же ID сбрасывает ввод',async({page})=>{
    await page.fill('#object-name','Мастерская');
    await page.reload();
    await page.click('#restore-draft');
    await page.click('#file-panel summary');
    const download=page.waitForEvent('download');
    await page.click('#export-project');
    await expect(page.locator('#export-omissions')).toContainText('Сарай');
    await page.click('#export-applied');
    const plan=JSON.parse(await require('node:fs/promises').readFile(await (await download).path(),'utf8'));
    expect(plan.objects[0].name).toBe('Сарай');
    plan.objects[0].name='Импорт';
    await page.setInputFiles('#import-project',{name:'plan.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(plan))});
    await page.click('#confirm-import');
    await page.click('#draft-discard');
    await expect.poll(()=>page.evaluate(key=>localStorage.getItem(key),key)).toContain('Импорт');
    await page.reload();
    await expect(page.locator('#restore-draft')).toBeHidden();
    expect(await page.evaluate(()=>project.objects[0].name)).toBe('Импорт');
});

for(const change of ['delete','replace','variant']){
    test('YM-058 другая вкладка меняет сохранённый план — '+change,async({page,context})=>{
        await page.fill('#object-name','Мастерская');
        const other=await context.newPage();
        await other.goto('/');
        await other.evaluate(([key,change])=>{
            const data=JSON.parse(localStorage.getItem(key));
            const variant=data.variants[0];
            if(change==='delete') variant.project.objects=[];
            if(change==='replace') variant.project.objects[0].name='Другой сарай';
            if(change==='variant'){
                data.activeId='variant-'+data.nextVariantId++;
                data.variants.push({...variant,id:data.activeId});
            }
            localStorage.setItem(key,JSON.stringify(data));
        },[key,change]);
        await page.reload();
        await expect(page.locator('#restore-draft')).toBeHidden();
        expect(await page.evaluate(()=>storageBlocked)).toBe(false);
    });
}

test('YM-058 версия изменилась во время выбора',async({page,context})=>{
    await page.fill('#object-name','Мастерская');
    await page.reload();
    await expect(page.locator('#restore-draft')).toBeVisible();
    const other=await context.newPage();
    await other.goto('/');
    await other.evaluate(key=>{
        const data=JSON.parse(localStorage.getItem(key));
        data.variants[0].project.name='Вторая вкладка';
        localStorage.setItem(key,JSON.stringify(data));
    },key);
    await page.click('#restore-draft');
    await expect(page.locator('#save-badge')).toHaveAttribute('data-state','conflict');
    expect(await page.evaluate(()=>objectPanelDirty)).toBe(false);
    await page.reload();
    expect(await page.evaluate(()=>project.name)).toBe('Вторая вкладка');
});

test('YM-058 незавершённое число панели переживает отмену быстрых свойств',async({page})=>{
    const width=page.locator('#object-width');
    await width.fill('');
    await width.pressSequentially('1e');
    await page.click('#open-properties');
    await width.fill('5');
    await page.reload();
    await page.click('#restore-draft');
    await page.click('#cancel-properties');
    await page.click('#draft-discard');
    await expect(width).toHaveValue('1e');
});

test('YM-058 запрет sessionStorage не мешает редактированию',async({page})=>{
    await page.addInitScript(()=>Object.defineProperty(window,'sessionStorage',{get(){throw Error('blocked');}}));
    await page.reload();
    await page.locator('.plot-container .building').first().focus();
    await page.fill('#object-name','Хозблок');
    await page.click('#apply-object-properties');
    expect(await page.evaluate(()=>project.objects[0].name)).toBe('Хозблок');
});
