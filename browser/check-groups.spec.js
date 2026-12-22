const {test,expect}=require('@playwright/test');
const model=require('../js/model');
const {createLayoutCollection,serializeLayouts}=require('../js/variants');

async function openChecks(page,hasTouch,twins=false,firstType='house',extra=false,viewport){
    const plan=model.createProject();
    model.setPlot(plan,20,35);
    plan.assessment.territory='gardening';
    const objects=[[firstType,3],['shed',5]];
    if(extra) objects.push(['house',7]);
    for(const [type,x] of objects){
        const o=model.addObject(plan,type,5,6);
        if(twins) o.name='Постройка';
        model.placeObject(plan,o.id,x,x);
    }
    await page.addInitScript(text=>localStorage.setItem('yardmap.project.v1',text),
        serializeLayouts(createLayoutCollection(plan)));
    if(viewport || hasTouch) await page.setViewportSize(viewport || {width:360,height:740});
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

async function betweenPanels(action){
    expect(await action.evaluate(el=>{
        const dialog=el.closest('dialog'),r=el.getBoundingClientRect();
        return r.top>=dialog.querySelector('header').getBoundingClientRect().bottom &&
            r.bottom<=dialog.querySelector('footer').getBoundingClientRect().top &&
            el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
    })).toBe(true);
}

async function visibleAction(action){
    await expect(action).toBeFocused();
    await betweenPanels(action);
}

for(const [width,height] of [[480,320],[360,740]]){
    test('YM-060 переход из пересечения к полям пары '+width,async({page,hasTouch})=>{
        const press=await openChecks(page,hasTouch,false,'house',false,{width,height});
        const jump=page.locator('#check-overlaps button');
        await expect(jump).toHaveAccessibleName(/Сведения пары.*№1.*№2/,{timeout:1800});
        await betweenPanels(jump);
        const state=()=>page.evaluate(()=>JSON.stringify([project,history.counts(),localStorage,selectedId,viewState]));
        const before=await state();
        if(hasTouch) await jump.tap(); else await jump.press('Enter');
        const first=page.locator('#check-incomplete button[data-target]').first();
        await visibleAction(first);
        if(hasTouch) await first.tap(); else await first.press('Enter');
        await page.selectOption('#check-editor select','house');
        if(hasTouch) await press(page.locator('#cancel-check-edit')); else await page.keyboard.press('Escape');
        await visibleAction(first);
        await press(page.locator('#return-to-object'));
        await expect(page.locator('#open-object-checks')).toBeFocused();
        expect(await state()).toBe(before);
    });
}

test('YM-060 одноимённые пары и исчезновение последнего поля',async({page,hasTouch})=>{
    const press=await openChecks(page,hasTouch,true,'house',true);
    const jumps=page.locator('#check-overlaps button');
    await expect(jumps).toHaveCount(2,{timeout:1800});
    const jump=jumps.last();
    await expect(jump).toHaveAccessibleName(/№2.*№3/);
    const camera=()=>page.evaluate(()=>JSON.stringify([selectedId,viewState]));
    const before=await camera();
    await press(jump);
    const cards=page.locator('#check-incomplete li').filter({hasText:'Постройка · №2 ↔ Постройка · №3'});
    for(const value of ['outbuilding','house','own','own']){
        const action=cards.locator('button').first();
        await visibleAction(action);
        await press(action);
        await page.selectOption('#check-editor select',value);
        await press(page.locator('#check-editor button[type=submit]'));
    }
    await expect(jumps).toHaveCount(1);
    await expect(jumps).toHaveAccessibleName(/№1.*№2/);
    await visibleAction(page.locator('#check-overlaps li').last());
    expect(await camera()).toBe(before);
});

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
