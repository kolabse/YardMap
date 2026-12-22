const {test,expect}=require('@playwright/test');
const model=require('../js/model');
const {createLayoutCollection,serializeLayouts}=require('../js/variants');

test('YM-048 из проверки сарая к сведениям и обратно',async({page,hasTouch})=>{
    const plan=model.createProject();
    model.setPlot(plan,20,35);
    model.placeObject(plan,model.addObject(plan,'house',5,6).id,3,3);
    model.placeObject(plan,model.addObject(plan,'shed',5,6).id,5,5);
    await page.addInitScript(text=>localStorage.setItem('yardmap.project.v1',text),
        serializeLayouts(createLayoutCollection(plan)));
    if(hasTouch) await page.setViewportSize({width:320,height:640});
    await page.goto('/');
    const press=el=>hasTouch?el.tap():el.press('Enter');
    await press(page.locator('#zoom-in'));
    await page.locator('.plot-container .building').nth(1).focus();
    const view=()=>page.evaluate(()=>JSON.stringify([selectedId,view,viewState]));
    const state=()=>page.evaluate(()=>JSON.stringify([project,history.counts(),localStorage]));
    const before=await state(),camera=await view();
    await press(page.locator('#open-object-checks'));
    const action=name=>page.locator('#check-incomplete').getByRole('button',{name}).first();
    const territory=action('Указать назначение территории');
    await expect(territory).toBeVisible({timeout:1800});
    const editor=page.locator('#check-editor');
    const field=editor.getByRole('combobox');
    const apply=()=>press(editor.getByRole('button',{name:'Применить'}));
    await press(territory);
    await expect(field).toBeFocused();
    await apply();
    expect(await state()).toBe(before);
    await press(territory);
    await field.selectOption('gardening');
    if(hasTouch) await press(editor.getByRole('button',{name:'Отмена'}));
    else await page.keyboard.press('Escape');
    await expect(territory).toBeFocused();
    expect(await state()).toBe(before);
    await press(territory);
    await field.selectOption('gardening');
    await apply();
    await expect(territory).toHaveCount(0);
    const owner=action('Указать принадлежность объекта');
    await press(owner);
    await expect(field).toBeFocused();
    await field.selectOption('own');
    await apply();
    await expect(owner).toHaveCount(0);
    expect(await page.evaluate(()=>project.objects.map(o=>o.assessment.ownership))).toEqual(['unknown','own']);
    await expect(page.locator('#object-check-title')).toContainText('Сарай');
    await press(page.locator('#return-to-object'));
    await expect(page.locator('#open-object-checks')).toBeFocused();
    expect(await view()).toBe(camera);
    await expect(page.locator('#object-ownership')).toHaveValue('own');
    await page.keyboard.press('Control+z');
    await expect(page.locator('#object-ownership')).toHaveValue('unknown');
    await expect(page.locator('#assessment-territory')).toHaveValue('gardening');
});

test('YM-048 граница, полосность и черновик сведений',async({page})=>{
    const plan=model.createProject();
    model.setPlot(plan,20,35);
    plan.assessment.territory='gardening';
    model.placeObject(plan,model.addObject(plan,'shed',3,6).id,5,10);
    await page.addInitScript(text=>localStorage.setItem('yardmap.project.v1',text),
        serializeLayouts(createLayoutCollection(plan)));
    await page.goto('/');
    await page.locator('#assessment-sewer').evaluate(el=>{
        el.value='yes';
        el.dispatchEvent(new Event('change'));
    });
    await page.locator('.plot-container .building').focus();
    await page.click('#open-object-checks');
    const editor=page.locator('#check-editor');
    for(const [name,value] of [['соседство западной стороны','road'],['полосность','one']]) {
        await page.locator('#check-incomplete').getByRole('button',{name:'Указать '+name}).first().click();
        await expect(editor.getByRole('combobox')).toBeFocused({timeout:1500});
        await editor.getByRole('combobox').selectOption(value);
        await editor.getByText('Применить').click();
    }
    await expect(page.locator('#assessment-sewer')).toHaveValue('yes');
    await expect(page.locator('#save-badge')).toHaveText('Есть правки');
    expect(await page.evaluate(()=>project.assessment.sewer)).toBe('unknown');
    expect(await page.evaluate(()=>Object.values(project.assessment.lanes))).toContain('one');
    await page.locator('#check-incomplete').getByRole('button',{name:'Указать контур стены'}).first().click();
    await editor.getByRole('combobox').selectOption('wall');
    for(const field of await editor.getByRole('spinbutton').all()) await field.fill('0');
    await editor.getByText('Применить').click();
    await expect(page.locator('#check-incomplete')).not.toContainText('Контур стены и выступы');
    expect(await page.evaluate(()=>project.objects[0].assessment.projections))
        .toEqual({left:0,right:0,top:0,bottom:0});
});
