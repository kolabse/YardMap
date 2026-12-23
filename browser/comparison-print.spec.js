const {test,expect}=require('@playwright/test');
const timing=require('./timing');
const model=require('../js/model');
const {createLayoutCollection,serializeLayouts}=require('../js/variants');

test('YM-033 печать выбранной пары с длинными именами',async ({page,hasTouch,browserName},info)=>{
    const first=model.createProject(),second=model.createProject();
    model.setPlot(first,20,35);
    model.setPlot(second,10,35);
    first.name=('Летний сад и гостевой дом у пруда — '.repeat(6)).slice(0,193)+' АЛЬФА';
    second.name='Северный участок '+ 'Я'.repeat(177)+' БЕТА';
    const house=model.addObject(first,'house',5,6);
    model.placeObject(first,house.id,3,4);
    const data=createLayoutCollection(first);
    data.variants.push({id:'variant-2',project:second});
    data.nextVariantId=3;
    await page.addInitScript(text=>{
        localStorage.setItem('yardmap.project.v1',text);
        window.print=()=>window.printRequested=true;
    },serializeLayouts(data));
    await timing.observe(page,'print-plan');
    await page.goto('/');
    const press=id=>hasTouch?page.locator(id).tap():page.locator(id).click();
    await press('#variants-panel summary');
    await press('#compare-variants');
    await page.locator('#compare-a').selectOption('variant-2');
    await page.setViewportSize({width:320,height:640});
    expect(await page.locator('#comparison').evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
    const state=()=>page.evaluate(()=>JSON.stringify([localStorage,layouts,compareA.value,compareB.value]));
    const before=await state();
    await expect(page.locator('#print-comparison')).toBeVisible({timeout:3000});
    await press('#print-comparison');
    expect(await page.evaluate(()=>window.printRequested)).toBe(true);
    await page.emulateMedia({media:'print'});
    await expect(page.locator('#comparison-name-a')).toHaveText('А — 2 · '+second.name,{timeout:1500});
    await expect(page.locator('#comparison-name-b')).toHaveText('Б — 1 · '+first.name);
    await expect(page.locator('.editor-surface')).toBeHidden();
    await expect(page.locator('button:visible,select:visible')).toHaveCount(0);
    const report=page.locator('table:visible');
    await expect(report.locator('tbody tr:has(td)')).toHaveCount(14);
    await expect(report).toContainText('+350,00 м²');
    await expect(report).toContainText('+4,29 п. п.');
    await expect(report).toContainText('Отклонения');
    const text=await page.locator('body').innerText();
    expect(text.indexOf('БЕТА')).toBeGreaterThan(-1);
    expect(text.indexOf('АЛЬФА')).toBeGreaterThan(text.indexOf('БЕТА'));
    if(browserName==='chromium' && !hasTouch){
        const pdf=await page.pdf({preferCSSPageSize:true,path:info.outputPath('comparison.pdf')});
        expect(pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)).toHaveLength(1);
    }
    await page.emulateMedia({media:'screen'});
    await expect(page.locator('#comparison')).toBeVisible();
    expect(await state()).toBe(before);
    await press('#close-comparison');
    if(browserName==='chromium' && !hasTouch){
        // Intercept the plan's separate print window without sending a job to a printer.
        await page.evaluate(()=>{
            const times=window.ymTiming;
            if(times){
                const raster=window.planRaster;
                window.planRaster=async result=>{
                    times.svgReady=performance.now();
                    const blob=await raster(result);
                    times.imageReady=performance.now();
                    return blob;
                };
            }
            const printFrame=new MutationObserver(()=>{
                const frame=document.querySelector('iframe.print-frame');
                if(!frame) return;
                printFrame.disconnect();
                if(times) times.frameReady=performance.now();
                frame.contentWindow.print=()=>{
                    if(times) times.done=performance.now();
                    window.planPrinted=frame.contentDocument.querySelector('img')?.naturalWidth>0;
                    if(times) times.after=performance.now();
                    frame.contentWindow.dispatchEvent(new Event('afterprint'));
                    if(times && !frame.isConnected) times.cleaned=performance.now();
                };
            });
            printFrame.observe(document.body,{childList:true});
        });
        await press('#export-panel summary');
        await timing.measure(page,async()=>{
            await press('#print-plan');
            await expect.poll(()=>page.evaluate(()=>window.planPrinted)).toBe(true);
        });
        await expect(page.locator('iframe.print-frame')).toHaveCount(0);
    }
});
