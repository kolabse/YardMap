const {test,expect}=require('@playwright/test');

// Inspect the whole target before any action can auto-scroll the page.
async function visible(page,...ids){
    await expect.poll(()=>page.evaluate(ids=>ids.flatMap(id=>{
        const el=document.getElementById(id);
        const {left,right,top,bottom,height}=el.getBoundingClientRect();
        const v=visualViewport;
        const clear=[top+4,bottom-4].every(y=>el.contains(document.elementFromPoint((left+right)/2,y)));
        return clear && height>=44 && left>=0 && right<=v.width+1 && top>=v.offsetTop &&
            bottom<=v.offsetTop+v.height+1 ? [] : [[id,top,bottom,height]];
    }),ids),{timeout:2500}).toEqual([]);
}

for(const [width,height] of [[480,320],[568,320],[360,740]]){
    test('YM-066 создание и размещение '+width,async({page,hasTouch},info)=>{
        const press=async id=>{
            if(hasTouch) return page.tap('#'+id);
            await page.focus('#'+id);
            await page.keyboard.press('Enter');
        };
        const shot=async label=>{
            if(process.env.YM066_SHOTS && info.project.name==='webkit' && width===480)
                await page.screenshot({path:'../docs/reports/ym066/'+label+'.png'});
        };
        await page.setViewportSize({width,height});
        await page.goto('/');
        await press('open-size');
        await expect(page.locator('#plot-width')).toBeFocused();
        await shot('size');
        await visible(page,'plot-width','plot-length','create-plot');
        await page.fill('#plot-width','0');
        await press('create-plot');
        await expect(page.locator('#plot-width')).toBeFocused();
        await expect(page.locator('#plot-width-error')).not.toBeEmpty();
        await visible(page,'plot-width','create-plot');
        await page.fill('#plot-width','20');
        await press('create-plot');
        await press('open-catalog');
        await page.selectOption('#building-type','house');
        await shot('catalog');
        await visible(page,'close-catalog','building-type','building-width','building-length','place-on-plan');
        await press('place-on-plan');
        await visible(page,'cancel-placement');
        await expect(page.locator('#plot')).toBeInViewport();
        await press('cancel-placement');
        expect(await page.evaluate(()=>project.objects.length)).toBe(0);
    });
}

test('YM-066 поворот, координаты и уменьшение видимой области',async({page})=>{
    await page.setViewportSize({width:360,height:740});
    await page.goto('/');
    await page.click('#open-size');
    await page.click('#create-plot');
    await page.click('#open-catalog');
    await page.selectOption('#building-type','house');
    await page.setViewportSize({width:568,height:320});
    await visible(page,'building-type','place-on-plan','close-catalog');
    await page.click('#catalog-coordinates summary');
    await page.fill('#catalog-x','2');
    await page.fill('#catalog-y','3');
    await page.evaluate(()=>{
        Object.defineProperty(visualViewport,'height',{value:230,configurable:true});
        visualViewport.dispatchEvent(new Event('resize'));
    });
    await visible(page,'catalog-y','place-exact','close-catalog');
    await page.click('#place-exact');
    expect(await page.evaluate(()=>project.objects.map(o=>[o.x,o.y]))).toEqual([[2,3]]);
});
