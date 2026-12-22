const {test,expect}=require('@playwright/test');
const model=require('../js/model');
const {createLayoutCollection,serializeLayouts}=require('../js/variants');

for(const count of [2,20]) test('YM-049 переход к проверкам и обратно, объектов '+count,async({page,hasTouch})=>{
    const plan=model.createProject();
    model.setPlot(plan,20,35);
    for(let i=0;i<count;i++){
        const o=model.addObject(plan,'shed',3,4);
        model.placeObject(plan,o.id,i===0?8:1+i%4*5,i===0?15:1+Math.floor(i/4)*7);
    }
    await page.addInitScript(text=>localStorage.setItem('yardmap.project.v1',text),
        serializeLayouts(createLayoutCollection(plan)));
    await page.goto('/');
    const press=el=>hasTouch?el.tap():el.press('Enter');
    const menu=page.locator('#open-project-menu');
    const report=page.getByRole('button',{name:'Проверки всего участка'});
    const filter=page.locator('#rule-filter');
    const back=page.locator('#report-to-plan');
    const selected=page.locator('.plot-container .building').first();
    const state=()=>page.evaluate(()=>JSON.stringify([selectedId,viewState,project,history.counts(),localStorage]));
    await press(page.locator('#zoom-in'));
    await selected.focus();
    for(const [width,height] of [[320,640],[360,740],[568,320],[1280,720]]){
        await page.setViewportSize({width,height});
        await expect(selected).toHaveAttribute('aria-pressed','true');
        await expect(menu).toBeInViewport({ratio:.99});
        const before=await state();
        await press(menu);
        await expect(report).toBeInViewport({ratio:.99,timeout:1800});
        await press(report);
        await expect(filter).toBeFocused();
        await expect(menu).toHaveAccessibleName(/Проект.*проверки.*файлы/);
        if(height>520) await expect(page.locator('#placement-report h3')).toBeInViewport({ratio:1,timeout:1200});
        await expect(page.locator('#project-menu')).toBeHidden();
        for(const target of [filter,back]){
            await expect(target).toBeInViewport({ratio:.99});
            const header=await page.locator('.workspace-header').boundingBox();
            expect((await target.boundingBox()).y).toBeGreaterThanOrEqual(header.y+header.height+3);
        }
        const value=width===320||width===568?'all':'violations';
        await filter.selectOption(value);
        await press(back);
        await expect(selected).toBeInViewport({ratio:.99});
        await expect(selected).toHaveAttribute('aria-pressed','true');
        await expect(page.locator(width===568?'#open-zoom':'#fit-view')).toBeFocused();
        await expect(filter).toHaveValue(value);
        expect(await state()).toBe(before);
        expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
    }
});

async function loadLongReport(page){
    const plan=model.createProject();
    model.setPlot(plan,20,35);
    plan.name='Мой сад '.repeat(24);
    for(let i=0;i<20;i++) model.placeObject(plan,model.addObject(plan,'house',3,4).id,1+i%4*5,1+Math.floor(i/4)*7);
    model.addObject(plan,'shed',3,4);
    await page.addInitScript(text=>localStorage.setItem('yardmap.project.v1',text),
        serializeLayouts(createLayoutCollection(plan)));
    await page.goto('/');
    await expect(page.locator('#open-project-menu')).toBeVisible({timeout:2000});
}

const sizes=[[320,640],[360,740],[390,844],[568,320],[1280,720]];
test.describe.parallel('YM-061',()=>{
    for (const [width,height] of sizes) test('YM-039 переходы поверх длинного отчёта '+width,async({context,hasTouch},info)=>{
        const start=performance.now();
        const page=await context.newPage();
        const pageMs=Math.round(performance.now()-start);
        await page.setViewportSize({width,height});
        const timing=process.env.YARDMAP_MENU_TIMING;
        if(timing) await page.addInitScript(()=>{
            for(const event of ['pointerdown','click']) document.addEventListener(event,e=>{
                const times=window.menuTimes;
                if(!times || e.target.closest('button')?.id!==times.id) return;
                times[event]=performance.now();
                if(event==='click') requestAnimationFrame(()=>{times.frame=performance.now();});
            },true);
        });
        await loadLongReport(page);
        const menu=page.locator('#open-project-menu');
        const press=async id=>{
            if(timing) await page.evaluate(id=>{
                window.menuTimes={id,start:performance.now()};
            },id);
            if(hasTouch) await page.tap('#'+id); else await page.click('#'+id);
            if(timing){
                const data=await page.evaluate(async()=>{
                    await new Promise(requestAnimationFrame);
                    const {start,pointerdown,click,frame}=window.menuTimes;
                    const load=performance.getEntriesByType('navigation')[0].loadEventEnd;
                    return {load:Math.round(load),wait:Math.round(pointerdown-start),
                        input:Math.round(click-pointerdown),frame:Math.round(frame-click)};
                });
                console.log('YM061',JSON.stringify({run:timing,project:info.project.name,width,id,pageMs,...data}));
                expect(Object.values(data).every(Number.isFinite)).toBe(true);
            }
        };
        await page.locator('#placement-report').evaluate(el=>el.scrollIntoView());
        await expect(menu).toBeInViewport({ratio:1});
        const box=await menu.boundingBox();
        expect(Math.min(box.width,box.height)).toBeGreaterThanOrEqual(44);
        for(const target of ['variants-panel','file-panel','export-panel']) {
            await press('open-project-menu');
            await press('go-'+target);
            const summary=page.locator('#'+target+' summary').first();
            await expect(summary).toBeFocused();
            await expect(summary).toBeInViewport({ratio:.99});
            expect(await summary.evaluate(el=>{
                const r=el.getBoundingClientRect();
                return r.top>=document.querySelector('.workspace-header').getBoundingClientRect().bottom &&
                    el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)) &&
                    document.documentElement.scrollWidth<=innerWidth;
            })).toBe(true);
        }
        await press('open-project-menu');
        await press('go-plan');
        const view=width===568?'#open-zoom':'#fit-view';
        await expect(page.locator(view)).toBeFocused();
        for(const id of ['#save-badge',view,'#plot','.waiting-card']) {
            await expect(page.locator(id)).toBeInViewport({ratio:.99});
        }
        if(width<1100) await expect(page.locator('#open-legend')).toBeInViewport({ratio:1});
        await menu.press('Enter');
        await page.keyboard.press('Escape');
        await expect(menu).toBeFocused();
    });
});

test('YM-061 поворот с сохранением плана и выбора',async({page,hasTouch})=>{
    await page.setViewportSize({width:360,height:740});
    await loadLongReport(page);
    const menu=page.locator('#open-project-menu');
    const press=id=>hasTouch?page.tap('#'+id):page.click('#'+id);
    await press('zoom-in');
    await page.locator('.plot-container .building').first().focus();
    // Rotation changes pixel offsets to preserve the same centre in metres.
    const state=()=>page.evaluate(()=>{
        const {panX,panY,...settings}=viewState;
        const center=YardMap.toMetres({x:view.width/2,y:view.height/2},view);
        return {center,data:JSON.stringify([selectedId,settings,project,history.counts(),localStorage])};
    });
    const before=await state();
    await press('open-project-menu');
    await press('go-variants-panel');
    for(const [width,height] of [[568,320],[360,740]]){
        await page.setViewportSize({width,height});
        await press('open-project-menu');
        await press('go-plan');
        await expect(page.locator(width===568?'#open-zoom':'#fit-view')).toBeFocused();
        await expect(page.locator('.plot-container .building').first()).toHaveAttribute('aria-pressed','true');
        const after=await state();
        expect(after.data).toBe(before.data);
        expect(after.center.x).toBeCloseTo(before.center.x,5);
        expect(after.center.y).toBeCloseTo(before.center.y,5);
    }
    await menu.press('Enter');
    await page.keyboard.press('Escape');
    await expect(menu).toBeFocused();
});

test('YM-039 статус после создания, свойств и конфликта записи',async({page})=>{
    await page.setViewportSize({width:360,height:740});
    await page.goto('/');
    await page.click('#open-size');
    await page.click('#create-plot');
    const badge=page.locator('#save-badge');
    await expect(badge).toBeInViewport({ratio:1,timeout:2000});
    await page.click('#open-catalog');
    await page.selectOption('#building-type','house');
    await page.click('#catalog-coordinates summary');
    await page.fill('#catalog-x','3');
    await page.fill('#catalog-y','4');
    await page.click('#place-exact');
    await page.click('#open-properties');
    await page.fill('#object-width','7');
    await page.click('#save-properties');
    await expect(badge).toBeInViewport({ratio:1});
    await expect(page.locator('#open-legend')).toBeInViewport({ratio:1});
    await page.evaluate(()=>localStorage.removeItem('yardmap.project.v1'));
    await page.click('#undo-action');
    await expect(badge).toHaveText('Конфликт');
    await page.locator('#placement-report').evaluate(el=>el.scrollIntoView());
    await page.click('#open-project-menu');
    await page.click('#go-conflict');
    await expect(page.locator('#save-conflict-copy')).toBeFocused();
    await expect(page.locator('#autosave-status')).toBeInViewport({ratio:1});
});
