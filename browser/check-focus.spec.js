const {test,expect}=require('@playwright/test');
const model=require('../js/model');
const {createLayoutCollection,serializeLayouts}=require('../js/variants');

async function openChecks(page,hasTouch,territory){
    const plan=model.createProject();
    model.setPlot(plan,20,35);
    plan.assessment.territory=territory;
    model.placeObject(plan,model.addObject(plan,'shed',3,6).id,5,10);
    await page.addInitScript(text=>localStorage.setItem('yardmap.project.v1',text),
        serializeLayouts(createLayoutCollection(plan)));
    await page.goto('/');
    await page.locator('.plot-container .building').focus();
    const press=async el=>{
        await el.evaluate(node=>node.scrollIntoView({block:'center'}));
        if(hasTouch) await el.tap();
        else await el.press('Enter');
    };
    await press(page.locator('#open-object-checks'));
    return press;
}

async function visibleFocus(button){
    await expect(button).toBeFocused({timeout:1800});
    expect(await button.evaluate(el=>{
        const dialog=el.closest('dialog'), r=el.getBoundingClientRect();
        return r.top>=dialog.querySelector('header').getBoundingClientRect().bottom &&
            r.bottom<=dialog.querySelector('footer').getBoundingClientRect().top &&
            el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
    })).toBe(true);
}

test('YM-052 возврат к стороне при замене правила и отмене',async({page,hasTouch})=>{
    const press=await openChecks(page,hasTouch,'gardening');
    const editor=page.locator('#check-editor');
    const before=await page.evaluate(()=>JSON.stringify([selectedId,viewState]));
    for(const [width,height] of hasTouch?[[360,740],[568,320]]:[[1280,720]]){
        await page.setViewportSize({width,height});
        for(const side of ['южной','западной','восточной']){
            const card=page.locator('#check-incomplete li').filter({hasText:side+' стороны'});
            const action=card.getByRole('button',{name:'Указать соседство '+side+' стороны'});
            await press(action);
            if(hasTouch) await press(editor.getByText('Отмена'));
            else await page.keyboard.press('Escape');
            await visibleFocus(action);
            await press(action);
            await editor.locator('select').selectOption('road');
            await press(editor.getByText('Применить'));
            await visibleFocus(card.getByRole('button',{name:/Указать полосность/}));
            await expect(page.locator('#check-update')).toContainText('обновлен');
            await expect(page.locator('#check-side')).toContainText(new RegExp(side.slice(0,-2),'i'));
            const other=page.locator('#check-incomplete li').filter({hasText:'северной стороны'});
            await other.locator('button').first().focus();
            await expect(page.locator('#check-side')).toHaveText('Северная сторона',{timeout:1000});
        }
        expect(await page.evaluate(()=>JSON.stringify([selectedId,viewState]))).toBe(before);
        if(width===360){
            await press(page.locator('#return-to-object'));
            for(let i=0;i<3;i++) await press(page.locator('#undo-action'));
            await page.locator('.plot-container .building').focus();
            await press(page.locator('#open-object-checks'));
        }
    }
});

test('YM-052 переход к следующему полю и выход при исчезновении проверок',async({page,hasTouch})=>{
    const press=await openChecks(page,hasTouch,'unknown');
    const edit=async value=>{
        await press(page.locator('#check-incomplete button').first());
        await page.locator('#check-editor select').selectOption(value);
        await press(page.locator('#check-editor button[type=submit]'));
    };
    await edit('gardening');
    await visibleFocus(page.locator('#check-incomplete button').first());
    await edit('own');
    await visibleFocus(page.locator('#check-incomplete button').first());
    await press(page.locator('#return-to-object'));
    for(let i=0;i<2;i++) await press(page.locator('#undo-action'));
    await press(page.locator('#open-object-checks'));
    await edit('other');
    await expect(page.locator('#check-update')).toContainText('обновлен');
    await expect(page.locator('#return-to-object')).toBeFocused();
    await press(page.locator('#return-to-object'));
    await expect(page.locator('#open-properties')).toBeFocused();
});
