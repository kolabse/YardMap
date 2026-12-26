const {test,expect}=require('@playwright/test');
const model=require('../js/model');
const {createLayoutCollection,serializeLayouts}=require('../js/variants');

test('YM-106 поиск по текущему номеру, имени и типу',async({page,hasTouch})=>{
    const plan=model.createProject();
    model.setPlot(plan,20,35);
    for(let i=0;i<12;i++){
        const shed=model.addObject(plan,'shed',2,3);
        shed.name='Хозяйственный   сарай';
        if(i<11) model.placeObject(plan,shed.id,2+i%3*6,3+Math.floor(i/3)*8);
    }
    model.addObject(plan,'house',2,2).name='Дом 12';
    await page.addInitScript(text=>localStorage.setItem('yardmap.project.v1',text),
        serializeLayouts(createLayoutCollection(plan)));
    await page.goto('/');
    const press=locator=>hasTouch?locator.tap():locator.click();
    const open=page.locator('#open-search'),query=page.locator('#object-search');
    const results=page.locator('#search-results button');
    const state=()=>page.evaluate(()=>({project,counts:history.counts(),saved:localStorage.getItem('yardmap.project.v1')}));
    const before=await state();
    await press(open);
    async function find(text,label){
        await query.fill(text);
        await expect(results).toHaveCount(1,{timeout:3000});
        await expect(results).toContainText(label);
    }
    await find('№12','№12');
    await find('12','Дом 12');
    await query.fill('  ХОЗЯЙственный     сарай ');
    await expect(results).toHaveCount(12);
    await query.fill('№ 999');
    await expect(results).toHaveCount(0);
    await find('№ 12','Не размещён');
    await press(results.first());
    const waiting=page.locator('#waiting-area .selected-building');
    await expect(waiting).toBeInViewport();
    await expect(waiting).toContainText('Хозяйственный');
    await press(open);
    await find('№1','X 2 м');
    await query.press('Enter');
    await expect(page.locator('#selected-number')).toHaveText('№1');
    expect(await state()).toEqual(before);
    await page.locator('#object-panel').evaluate(panel=>panel.open=true);
    await page.click('#delete-object');
    await page.click('#confirm-delete-object');
    await expect.poll(async()=>(await state()).saved).not.toBe(before.saved);
    const after=await state();
    await press(open);
    await find('№12','Дом 12');
    await find('№11','Не размещён');
    await query.press('Enter');
    await expect(waiting).toContainText('Хозяйственный');
    expect(await state()).toEqual(after);
});

test('YM-031 поиск и переход среди 100 объектов без изменения проекта',async ({page,hasTouch})=>{
    page.on('pageerror',error=>console.error(error.stack));
    page.on('requestfailed',request=>console.error(request.url(),request.failure()?.errorText));
    const plan=model.createProject();
    model.setPlot(plan,20,35);
    for(let i=0;i<100;i++){
        const obj=model.addObject(plan,i<2?'house':'shed',2,2);
        obj.name=i<2?'Летний':'Секция '+i;
        if(i===0) model.placeObject(plan,obj.id,16,30);
    }
    await page.addInitScript(text=>localStorage.setItem('yardmap.project.v1',text),
        serializeLayouts(createLayoutCollection(plan)));
    await page.goto('/');
    const press=locator=>hasTouch?locator.tap():locator.click();
    const open=page.locator('#open-search');
    await expect(open).toBeInViewport();
    const query=page.locator('#object-search');
    const results=page.locator('#search-results button');
    const state=()=>page.evaluate(()=>JSON.stringify([layouts,localStorage,document.querySelector('#history-status').textContent]));
    const before=await state();
    for(let i=0;i<4;i++) await press(page.locator('#zoom-in'));
    await press(open);
    await expect(query).toBeFocused();
    await expect(results).toHaveCount(100);
    await query.fill(' ДОм ');
    await expect(results).toHaveCount(2);
    await expect(results.first()).toContainText('X 16 м · Y 30 м');
    await expect(results.last()).toContainText('Не размещён');
    await query.fill('летНИЙ');
    await expect(results).toHaveCount(2);
    await press(results.first());
    await expect(page.locator('.plot-container .selected-building')).toBeInViewport({ratio:0.99});
    await press(open);
    await query.fill('отсутствует');
    await expect(results).toHaveCount(0);
    await expect(page.locator('#search-count')).toContainText('не найдено');
    await query.fill('Секция 99');
    await query.press('Enter');
    const waiting=page.locator('#waiting-area .selected-building');
    await expect(waiting).toBeInViewport();
    await expect(waiting).toContainText('Секция 99');
    await expect(waiting).toBeFocused();
    await press(open);
    await page.keyboard.press('Escape');
    await expect(page.locator('#search-dialog')).toBeHidden();
    expect(await state()).toBe(before);
    for (const width of [320,360,390,412,480,1280]) {
        await page.setViewportSize({width,height:720});
        await expect(open).toBeVisible();
        const toolbar=page.locator('.view-controls > .view-buttons').first();
        expect(await toolbar.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
        expect(await toolbar.evaluate(el=>Array.from(el.querySelectorAll('button:not(#open-zoom)')).every(b=>
            b.scrollWidth<=b.clientWidth && b.getBoundingClientRect().width>=44 &&
            b.getBoundingClientRect().height>=44))).toBe(true);
        expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    }
});
