const {test,expect}=require('@playwright/test');
const model=require('../js/model');
const {createLayoutCollection,serializeLayouts}=require('../js/variants');

async function loadPlan(page,name='Мой участок'){
    const plan=model.createProject();
    plan.name=name;
    model.setPlot(plan,20,35);
    for(const [type,x] of [['house',3],['shed',5]])
        model.placeObject(plan,model.addObject(plan,type,5,6).id,x,x);
    await page.addInitScript(text=>localStorage.setItem('yardmap.project.v1',text),
        serializeLayouts(createLayoutCollection(plan)));
    await page.setViewportSize({width:320,height:640});
    await page.goto('/');
    await page.locator('.plot-container .building').last().focus();
}

async function checkLayout(page){
    expect(await page.evaluate(()=>{
        const errors=[];
        if(document.documentElement.scrollWidth>innerWidth) errors.push('overflow');
        const boxes=[];
        for(const el of document.querySelectorAll('.workspace-header button,#selection-actions button,#history-controls button,#plan-tools button')){
            const r=el.getBoundingClientRect();
            if(!r.width) continue;
            if(r.width<44 || r.height<44 || r.x<0 || r.right>innerWidth || r.bottom>innerHeight ||
                boxes.some(b=>r.left<b.right && r.right>b.left && r.top<b.bottom && r.bottom>b.top) ||
                !el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))) errors.push(el.id);
            boxes.push(r);
        }
        return errors;
    })).toEqual([]);
}

for(const level of ['warning','incomplete']){
    test('YM-075 подпись и номер на узкой панели '+level,async({page},info)=>{
        const plan=model.createProject();
        model.setPlot(plan,20,35);
        for(const x of [3,5]){
            const size=level==='warning'?5:1;
            const item=model.addObject(plan,'shed',size,size);
            item.name='Сарай для хранения садового инвентаря и инструментов';
            model.placeObject(plan,item.id,x,7);
        }
        await page.addInitScript(text=>localStorage.setItem('yardmap.project.v1',text),
            serializeLayouts(createLayoutCollection(plan)));
        await page.setViewportSize({width:320,height:640});
        await page.goto('/');
        await page.locator('.plot-container .building').last().focus();
        const checks=page.locator('#open-object-checks');
        await expect(checks).toHaveAttribute('data-level',level);
        await expect(checks).toHaveAccessibleName(level==='warning'?/предупреждения/i:/не хватает данных/i);
        for(const width of [320,360,375,390,412,480]){
            await page.setViewportSize({width,height:width===480?320:740});
            await expect(checks.locator('strong')).toBeVisible({timeout:1500});
            await expect(checks.locator('strong')).toHaveText('Проверки');
            await expect(page.locator('#selected-number')).toHaveText('№2');
            for(const selector of ['#open-properties','#open-object-checks','#zoom-selected','#history-controls']){
                const el=page.locator(selector);
                await expect(el).toBeInViewport({ratio:.99});
                expect(await el.evaluate(e=>e.scrollWidth<=e.clientWidth && e.scrollHeight<=e.clientHeight)).toBe(true);
            }
            await checkLayout(page);
            if(process.env.SHOTS75 && info.project.name==='touch' &&
                (width===320 && level==='warning' || width===360 && level==='incomplete' || width===480 && level==='warning'))
                await page.screenshot({path:`../docs/reports/ym075/${width}-${level}.png`});
        }
    });
}

test('YM-054 имя и подпись проверок на телефоне',async({page},info)=>{
    await loadPlan(page);
    const name=page.locator('#plan-name-text');
    expect(await name.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
    const checks=page.locator('#open-object-checks');
    await expect(checks.locator('strong')).toBeVisible();
    await expect(checks).toHaveAccessibleName(/Проверки.*предупреждения/i);
    await checkLayout(page);
    if(process.env.SHOTS54 && info.project.name==='touch')
        await page.screenshot({path:'test-results-54/portrait.png'});
    await page.evaluate(()=>showSaveStatus('error','Не сохранено'));
    await expect(page.locator('#save-badge')).toHaveText('Не сохранено');
    await checkLayout(page);
});

test('YM-054 полное имя по нажатию и возврат',async({page,hasTouch})=>{
    const title='Участок '+ 'Я'.repeat(185);
    await loadPlan(page,title);
    const name=page.locator('#show-plan-name');
    if(hasTouch) await name.tap(); else await name.press('Enter');
    const full=page.locator('#full-plan-name');
    await expect(full).toBeVisible({timeout:1700});
    await expect(full).toHaveText(title);
    expect(await full.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
    await page.keyboard.press('Escape');
    await expect(full).toBeHidden();
    if(!hasTouch) await expect(name).toBeFocused();
});

test('YM-054 поворот и ошибки сохранения',async({page},info)=>{
    await loadPlan(page);
    for(const width of [480,539,540,568]){
        await page.setViewportSize({width,height:320});
        await expect(page.locator('#open-zoom')).toBeVisible({timeout:1800});
        await expect(page.locator('#zoom-value')).toBeVisible();
        expect(await page.locator('#plan-name-text').evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
        await expect.poll(async()=> (await page.locator('#plot').boundingBox()).height).toBeGreaterThanOrEqual(170);
        await checkLayout(page);
        if(process.env.SHOTS54 && info.project.name==='touch')
            await page.screenshot({path:'test-results-54/w'+width+'.png'});
        for(const state of ['error','blocked','conflict','saved']){
            await page.evaluate(s=>showSaveStatus(s,s),state);
            await checkLayout(page);
            if(process.env.SHOTS54 && info.project.name==='touch' && state==='blocked' && width===480)
                await page.screenshot({path:'test-results-54/blocked.png'});
            if(state!=='saved') expect(await page.locator('#save-badge').evaluate(el=>
                parseFloat(getComputedStyle(el).fontSize)>=12 && el.scrollWidth<=el.clientWidth)).toBe(true);
        }
    }
    await page.setViewportSize({width:320,height:640});
    await expect(page.locator('#fit-view')).toBeVisible();
    await expect.poll(()=>page.evaluate(()=>document.querySelector('#fit-view').getBoundingClientRect().top >=
        document.querySelector('.workspace-header').getBoundingClientRect().bottom)).toBe(true);
    if(process.env.SHOTS54) await page.screenshot({path:'test-results-54/back-'+info.project.name+'.png'});
    await checkLayout(page);
});
