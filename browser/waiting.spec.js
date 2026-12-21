const {test,expect}=require('@playwright/test');
const timing=require('./timing');
const model=require('../js/model');
const {createLayoutCollection,serializeLayouts}=require('../js/variants');

async function loadPlan(page,count){
    const plan=model.createProject();
    model.setPlot(plan,20,35);
    for(let i=0;i<count+3;i++){
        const house=model.addObject(plan,'house',4,4);
        house.name='Дом '+(i+1);
        if(i<3) model.placeObject(plan,house.id,1,1+5*i);
    }
    await page.addInitScript(text=>{
        if(!localStorage.getItem('yardmap.project.v1')) localStorage.setItem('yardmap.project.v1',text);
    },serializeLayouts(createLayoutCollection(plan)));
    await page.goto('/');
    await expect(page.locator('.waiting-building')).toHaveCount(count);
}

test('YM-034 новая карточка видна в длинной ленте',async ({page,hasTouch,browserName})=>{
    await loadPlan(page,16);
    if(hasTouch && browserName==='chromium'){
        const client=await page.context().newCDPSession(page);
        const box=await page.locator('.waiting-caption').first().boundingBox();
        const swipe=async (dx,dy)=>{
            const send=(type,touchPoints)=>client.send('Input.dispatchTouchEvent',{type,touchPoints});
            for(let i=0;i<=8;i++) await send(i?'touchMove':'touchStart',
                [{x:box.x+25+dx*i/8,y:box.y+6+dy*i/8}]);
            await send('touchEnd',[]);
        };
        await swipe(-80,0);
        await expect.poll(()=>page.locator('#waiting-area').evaluate(el=>el.scrollLeft)).toBeGreaterThan(0);
        await page.locator('#waiting-area').evaluate(el=>el.scrollLeft=0);
        await swipe(0,-120);
        await expect.poll(()=>page.evaluate(()=>scrollY)).toBeGreaterThan(0);
        await expect(page.locator('.waiting-building')).toHaveCount(16);
    }
    await page.locator('#open-catalog').click();
    await page.locator('#building-type').selectOption({label:'Дом'});
    await page.locator('#create-building').click();
    await expect(page.locator('.waiting-building')).toHaveCount(17);
    await expect(page.locator('.waiting-card').last()).toBeInViewport({ratio:.99,timeout:2000});
});

for(const [width,height,count] of [[1280,720,2],[1366,768,16]]){
    test('YM-034 размещение из ожидания, карточек '+count,async ({page,hasTouch})=>{
        if(hasTouch){
            await page.setViewportSize({width:count===2?390:320,height:740});
            await timing.observe(page,'open-properties');
            await loadPlan(page,count);
            await expect(page.locator('.waiting-card').first()).toBeInViewport({ratio:.99});
            expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
            await page.locator('.waiting-caption').first().tap();
            await expect(page.locator('#selected-name')).toHaveText('Дом 4');
            await timing.measure(page,()=>page.locator('#open-properties').tap());
            await page.locator('#object-status').selectOption('placed');
            await page.locator('#object-x').fill('11');
            await page.locator('#object-y').fill('15');
            await page.locator('#save-properties').tap();
            await expect(page.locator('.plot-container .selected-building')).toBeInViewport();
            await expect(page.locator('.waiting-building')).toHaveCount(count-1);
            return;
        }
        await page.setViewportSize({width,height});
        await loadPlan(page,count);
        const plot=page.locator('#plot');
        const waiting=page.locator('.waiting-building');
        await expect(plot).toBeInViewport({ratio:.99});
        await expect(waiting.first()).toBeInViewport({ratio:.99,timeout:2000});
        const scroll=()=>page.evaluate(()=>scrollY);
        async function move(item,fraction,cancel=false){
            await expect(item).toBeInViewport({ratio:.99});
            const start=await item.boundingBox(),box=await plot.boundingBox();
            const id=await item.getAttribute('data-id');
            const top=await scroll();
            await page.mouse.move(start.x+start.width/2,start.y+start.height/2);
            await page.mouse.down();
            await page.mouse.move(box.x+box.width*.65,box.y+box.height*fraction,{steps:10});
            await expect(page.locator('.plot-container [data-id="'+id+'"]')).toBeVisible();
            expect(await scroll()).toBe(top);
            expect(await plot.boundingBox()).toEqual(box);
            if(cancel) await page.keyboard.press('Escape');
            await page.mouse.up();
            expect(await scroll()).toBe(top);
            const obj=await page.evaluate(id=>project.objects.find(o=>o.id===id),id);
            expect(obj.status).toBe(cancel?'waiting':'placed');
            if(!cancel) {
                expect(Math.abs(obj.x-11)).toBeLessThan(1);
                expect(Math.abs(obj.y-(35*fraction-2))).toBeLessThan(1);
            }
        }
        await move(waiting.first(),.3,true);
        await move(waiting.first(),.3);
        await page.locator('#open-search').click();
        await page.locator('#object-search').fill('Дом '+(count+3));
        await page.locator('#search-results button').click();
        await expect(plot).toBeInViewport({ratio:.99});
        const caption=page.locator('.waiting-caption').last();
        const rect=await caption.boundingBox(),box=await plot.boundingBox();
        const scrollBefore=await scroll();
        await page.mouse.move(rect.x+rect.width/2,rect.y+rect.height/2);
        await page.mouse.down();
        await page.mouse.move(box.x+box.width*.65,box.y+box.height*.7,{steps:10});
        await page.mouse.up();
        expect(await scroll()).toBe(scrollBefore);
        await expect(waiting).toHaveCount(count-2,{timeout:2000});
        const last=await page.evaluate(()=>project.objects.at(-1));
        expect(Math.abs(last.x-11)).toBeLessThan(1);
        expect(Math.abs(last.y-22.5)).toBeLessThan(1);
        await page.locator('#undo-action').click();
        await expect(waiting).toHaveCount(count-1);
        await page.locator('#redo-action').click();
        await expect(waiting).toHaveCount(count-2);
        await expect.poll(()=>page.evaluate(()=>JSON.parse(localStorage.getItem('yardmap.project.v1'))
            .variants[0].project.objects.filter(o=>o.status==='placed').length)).toBe(5);
        await page.reload();
        await expect(page.locator('.plot-container .building')).toHaveCount(5);
    });
}
