const {test,expect}=require('@playwright/test');
const model=require('../js/model');
const {createLayoutCollection,serializeLayouts}=require('../js/variants');

const key='yardmap.project.v1';
test.beforeEach(async({page})=>{
    const plan=model.createProject();
    model.setPlot(plan,20,35);
    plan.assessment.territory='gardening';
    model.placeObject(plan,model.addObject(plan,'shed',3,6).id,5,10);
    await page.addInitScript(([key,data])=>{
        if(!localStorage.getItem(key)) localStorage.setItem(key,data);
    },[key,serializeLayouts(createLayoutCollection(plan))]);
    await page.goto('/');
    await page.click('#assessment-panel summary');
});

test('YM-056 копирование, продолжение ввода и смена варианта',async({page})=>{
    const territory=page.locator('#assessment-territory'),badge=page.locator('#save-badge');
    const variants=page.locator('#variant-select');
    const before=await page.evaluate(()=>JSON.stringify([history.counts(),localStorage]));
    await territory.selectOption('unknown');
    await expect(badge).toHaveText('Есть правки',{timeout:1500});
    await territory.selectOption('gardening');
    await expect(badge).toHaveText('Сохранено');
    await territory.selectOption('unknown');
    await page.click('#variants-panel summary');
    await page.click('#copy-variant');
    await expect(page.locator('#draft-description')).toContainText('участк');
    await page.click('#draft-continue');
    await expect(territory).toBeFocused();
    expect(await page.evaluate(()=>JSON.stringify([history.counts(),localStorage]))).toBe(before);
    await page.click('#copy-variant');
    await page.click('#draft-apply');
    await expect(variants).toHaveValue('variant-2');
    await expect(territory).toHaveValue('unknown');
    await territory.selectOption('other');
    await variants.selectOption('variant-1');
    await expect(variants).toHaveValue('variant-2');
    await page.click('#draft-discard');
    await expect(territory).toHaveValue('unknown');
    await expect(variants).toHaveValue('variant-1');
    await expect.poll(()=>page.evaluate(k=>localStorage.getItem(k),key)).toContain('variant-2');
    await page.reload();
    expect(await page.evaluate(()=>layouts.variants.map(v=>v.project.assessment.territory))).toEqual(['unknown','unknown']);
});

test('YM-056 ошибка, сброс и отмена применения',async({page})=>{
    const road=page.locator('#assessment-local-road');
    await road.fill('-2');
    await page.click('#variants-panel summary');
    await page.click('#create-variant');
    await expect(page.locator('#draft-choice')).toBeVisible({timeout:1500});
    await page.click('#draft-apply');
    await expect(road).toBeFocused();
    await expect(road).toHaveAttribute('aria-invalid','true');
    await expect(page.locator('#assessment-error')).toBeInViewport();
    await expect(page.locator('#variant-select option')).toHaveCount(1);
    await page.click('#assessment-reset');
    await expect(road).toHaveValue('');
    await road.fill('3');
    await page.click('#apply-assessment');
    await road.fill('4');
    await page.click('#undo-action');
    await page.click('#draft-apply');
    await expect(road).toHaveValue('4');
    await page.click('#undo-action');
    await expect(road).toHaveValue('3');
    await page.click('#redo-action');
    await expect(road).toHaveValue('4');
});

test('YM-056 копия без правок и замена проекта',async({page})=>{
    const sewer=page.locator('#assessment-sewer');
    await sewer.selectOption('no');
    await page.click('#variants-panel summary');
    await page.click('#copy-variant');
    await page.click('#draft-discard');
    expect(await page.evaluate(()=>layouts.variants.map(v=>v.project.assessment.sewer))).toEqual(['unknown','unknown']);
    await sewer.selectOption('yes');
    await page.click('#plot-settings summary');
    await page.click('#new-project');
    await page.click('#confirm-new-project');
    await page.click('#draft-continue');
    await expect(sewer).toBeFocused();
    await expect(sewer).toHaveValue('yes');
    await page.click('#file-panel summary');
    const next=model.createProject();
    model.setPlot(next,10,20);
    await page.setInputFiles('#import-project',{name:'plan.json',mimeType:'application/json',
        buffer:Buffer.from(require('../js/project-file').serializeProject(next))});
    await page.click('#confirm-import');
    await page.click('#draft-continue');
    await expect(sewer).toBeFocused();
    expect(await page.evaluate(()=>project.plot.width)).toBe(20);
    await page.click('#confirm-import');
    await page.click('#draft-discard');
    expect(await page.evaluate(()=>project.plot.width)).toBe(10);
    await expect(sewer).toHaveValue('unknown');
    await expect(page.locator('#assessment-reset')).toBeHidden();
});

test('YM-056 два черновика и конфликт вкладок',async({page,context})=>{
    const other=await context.newPage();
    await other.goto('/');
    await other.click('#assessment-panel summary');
    await page.locator('.building').first().focus();
    await page.fill('#object-name','Мастерская');
    await page.selectOption('#assessment-sewer','yes');
    await page.click('#variants-panel summary');
    await page.click('#copy-variant');
    await page.click('#draft-discard');
    await expect(page.locator('#draft-choice')).toBeVisible({timeout:1500});
    await page.keyboard.press('Escape');
    await expect(page.locator('#assessment-sewer')).toBeFocused();
    await other.selectOption('#assessment-territory','other');
    await other.click('#apply-assessment');
    await expect.poll(()=>other.evaluate(k=>localStorage.getItem(k),key)).toContain('"other"');
    await page.click('#apply-assessment');
    await expect(page.locator('#save-badge')).toHaveText('Конфликт');
    await page.selectOption('#assessment-sewer','no');
    await expect(page.locator('#save-badge')).toHaveText('Конфликт');
    expect(await page.evaluate(k=>localStorage.getItem(k),key)).toContain('"other"');
});
