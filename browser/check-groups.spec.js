const {test,expect}=require('@playwright/test');
const model=require('../js/model');
const {createLayoutCollection,serializeLayouts}=require('../js/variants');

async function openChecks(page,hasTouch,twins=false,firstType='house'){
    const plan=model.createProject();
    model.setPlot(plan,20,35);
    plan.assessment.territory='gardening';
    for(const [type,x] of [[firstType,3],['shed',5]]){
        const o=model.addObject(plan,type,5,6);
        if(twins) o.name='Постройка';
        model.placeObject(plan,o.id,x,x);
    }
    await page.addInitScript(text=>localStorage.setItem('yardmap.project.v1',text),
        serializeLayouts(createLayoutCollection(plan)));
    if(hasTouch) await page.setViewportSize({width:360,height:740});
    await page.goto('/');
    await page.locator('.plot-container .building').nth(1).focus();
    const press=async el=>{
        await el.evaluate(node=>node.scrollIntoView({block:'center'}));
        if(hasTouch) await el.tap();
        else await el.press('Enter');
    };
    await press(page.locator('#open-object-checks'));
    return press;
}

test('YM-053 общие поля один раз, четыре стороны и источники',async({page,hasTouch})=>{
    const press=await openChecks(page,hasTouch);
    const list=page.locator('#check-incomplete');
    for(const name of ['принадлежность объекта','назначение объекта','контур стены и выступы']){
        await expect(list.getByRole('button',{name:'Указать '+name,exact:true})).toHaveCount(1,{timeout:1600});
    }
    await expect(list.getByRole('button',{name:/^Указать /})).toHaveCount(7);
    await expect(list).not.toContainText('Дом до соседней границы');
    await expect(list).toContainText('Назначение не указано');
    for(const side of ['западной','восточной','северной','южной']){
        const row=list.locator('li').filter({hasText:side+' стороны'});
        await expect(row.getByRole('button',{name:'Указать соседство '+side+' стороны'})).toHaveCount(1);
        await expect(row.locator('a').first()).toHaveAttribute('href',/^https:/);
    }
    await press(list.getByRole('button',{name:'Указать назначение объекта',exact:true}));
    await page.selectOption('#check-editor select','outbuilding');
    await press(page.locator('#check-editor button[type=submit]'));
    await expect(list).toContainText('Хозпостройка до соседней границы');
    await expect(list.getByRole('button',{name:'Указать контур стены и выступы'})).toBeFocused();
});

test('YM-053 назначения зависят от типа участника пары',async({page,hasTouch})=>{
    const press=await openChecks(page,hasTouch,false,'greenhouse');
    await press(page.locator('#check-incomplete').getByRole('button',{name:/Назначение · .*№1/}));
    const options=page.locator('#check-editor select option');
    await expect(options).toHaveCount(2);
    expect(await options.evaluateAll(nodes=>nodes.map(o=>o.value))).toEqual(['unknown','outbuilding']);
    await expect(page.locator('#object-purpose option[value=house]')).toHaveCount(1);
});

test('YM-053 выбор участника одноимённой пары и отмена',async({page,hasTouch})=>{
    const press=await openChecks(page,hasTouch,true);
    const pair=page.locator('#check-incomplete li').filter({hasText:'Постройка · №1 ↔ Постройка · №2'}).first();
    const first=pair.getByRole('button',{name:/Постройка · №1/});
    await expect(first).toBeVisible({timeout:1600});
    await expect(pair.getByRole('button',{name:/Постройка · №2/})).toBeVisible();
    const state=()=>page.evaluate(()=>JSON.stringify([project,history.counts(),localStorage,selectedId,viewState]));
    const before=await state();
    const camera=()=>page.evaluate(()=>JSON.stringify([selectedId,viewState]));
    const view=await camera();
    await press(first);
    await expect(page.locator('#check-editor-title')).toContainText('Постройка · №1');
    await page.selectOption('#check-editor select','house');
    await press(page.locator('#cancel-check-edit'));
    await expect(first).toBeFocused();
    expect(await state()).toBe(before);
    await press(first);
    await page.selectOption('#check-editor select','house');
    await press(page.locator('#check-editor button[type=submit]'));
    await expect(pair.getByRole('button',{name:/Постройка · №2/})).toBeFocused();
    expect(await camera()).toBe(view);
    expect(await page.evaluate(()=>project.objects.map(o=>o.assessment.purpose))).toEqual(['house','unknown']);
    await expect(page.locator('#object-purpose')).toHaveValue('unknown');
    await press(page.locator('#return-to-object'));
    await press(page.locator('#undo-action'));
    expect(await page.evaluate(()=>project.objects.map(o=>o.assessment.purpose))).toEqual(['unknown','unknown']);
});
