const {test,expect}=require('@playwright/test');
const model=require('../js/model');
const {createLayoutCollection,serializeLayouts}=require('../js/variants');
const key='yardmap.project.v1';
const title='  Берег озера  ';
const field='#project-name';
const state=page=>page.evaluate(()=>[project.name,history.counts()]);

test.beforeEach(async({page})=>{
    const plan=model.createProject();
    model.setPlot(plan,20,35);
    model.placeObject(plan,model.addObject(plan,'shed',3,6).id,5,10);
    await page.goto('/');
    await page.evaluate(([k,v])=>localStorage.setItem(k,v),[key,serializeLayouts(createLayoutCollection(plan))]);
    await page.reload();
    await page.click('#file-panel summary');
});

test('YM-100 возврат с другой страницы вместе с правкой объекта',async({page})=>{
    await page.locator('.plot-container .building').last().focus();
    await page.locator('#object-width').evaluate(el=>{
        el.value='3,';
        el.dispatchEvent(new Event('input',{bubbles:true}));
    });
    await page.fill(field,title);
    await page.goto('about:blank');
    await page.goBack();
    await page.click('#restore-draft');
    await expect(page.locator('#object-width')).toHaveValue('3,');
    await expect(page.locator(field)).toHaveValue(title);
    expect((await state(page))[0]).not.toBe(title);
    await page.locator('#apply-name').click();
    expect((await state(page))[0]).toBe(title);
    await expect(page.locator('#object-width')).toHaveValue('3,');
});

test('YM-100 другое название в соседней вкладке',async({page,context})=>{
    const other=await context.newPage();
    await other.goto('/');
    await page.bringToFront();
    await page.fill(field,title);
    await other.evaluate(k=>{
        const data=JSON.parse(localStorage.getItem(k));
        data.variants[0].project.name='Другая версия';
        localStorage.setItem(k,JSON.stringify(data));
    },key);
    await page.reload();
    await page.click('#review-entry');
    await expect(page.locator('#entry-fields input[value="project-name"]')).toBeDisabled();
    await expect(page.locator('#entry-fields')).toContainText('Значение изменилось');
    await expect(page.locator('#entry-fields')).toContainText(title.trim());
    expect((await state(page))[0]).toBe('Другая версия');
});

test('YM-100 точное название, применение и повторная загрузка',async({page})=>{
    await page.fill(field,title);
    await page.reload();
    const before=await state(page);
    await page.click('#restore-draft');
    await expect(page.locator(field)).toHaveValue(title);
    expect(await state(page)).toEqual(before);
    await page.press(field,'Enter');
    await page.waitForFunction(([k,v])=>localStorage.getItem(k).includes(v),[key,title]);
    expect((await state(page))[1].undo).toBe(before[1].undo+1);
    await page.reload();
    expect((await state(page))[0]).toBe(title);
    await expect(page.locator('#restore-draft')).toBeHidden();
});

test('YM-100 пробелы, Escape и отказ',async({page})=>{
    await page.fill(field,'   ');
    await page.reload();
    await page.click('#restore-draft');
    await expect(page.locator(field)).toHaveValue('   ');
    await expect(page.locator(field)).toHaveAttribute('aria-invalid','true');
    await page.press(field,'Escape');
    await expect(page.locator(field)).toHaveValue((await state(page))[0]);
    await page.fill(field,'');
    await page.reload();
    await page.click('#discard-draft');
    await page.reload();
    await expect(page.locator('#restore-draft')).toBeHidden();
});
