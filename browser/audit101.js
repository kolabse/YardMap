// Run with node audit101.js in browser/. All edits stay in disposable contexts.
const {chromium,webkit}=require('playwright');
const fs=require('node:fs');
const model=require('../js/model');
const variants=require('../js/variants');
const out='../docs/reports/audit101/';
const key='yardmap.project.v1';
const url='https://yardmap.mikefedd.ru/';
fs.mkdirSync(out,{recursive:true});
async function audit(browser,engine){
    const data={engine,version:browser.version(),errors:[]};
    const plan=model.createProject();
    plan.name='Летний план';
    model.setPlot(plan,20,35);
    for(const x of [3,5])model.placeObject(plan,model.addObject(plan,'shed',1,1).id,x,7);
    const set=variants.createLayoutCollection(plan);
    set.variants.push({id:'variant-7',project:structuredClone(plan)});
    set.nextVariantId=8;
    set.activeId='variant-7';
    const initial=variants.serializeLayouts(set);
    const ctx=await browser.newContext({viewport:{width:360,height:740},isMobile:true,hasTouch:true});
    const p=await ctx.newPage();
    p.setDefaultTimeout(15000);
    p.on('pageerror',err=>data.errors.push(err.message));
    const click=id=>p.click('#'+id);
    const loc=id=>p.locator('#'+id);
    const panel=async id=>{if(!await loc(id).evaluate(el=>el.open))await click(id+' summary');};
    const shot=async(name,id)=>{
        if(engine!=='edge')return;
        const path=out+name+'.png';
        if(id)await loc(id).screenshot({path});
        else await p.screenshot({path});
    };
    const reset=async()=>{
        await p.evaluate(([k,v])=>{localStorage.setItem(k,v);sessionStorage.clear();},[key,initial]);
        await p.goto(url);
    };
    const rename=async value=>{
        await panel('file-panel');
        await loc('project-name').fill(value);
        await loc('project-name').blur();
    };
    const current=()=>p.evaluate(()=>({name:project.name,active:layouts.activeId,objects:project.objects.map(o=>o.name),history:history.counts()}));
    try{
        await p.goto(url);
        await shot('start');
        await reset();
        await shot('mobile');
        await p.setViewportSize({width:1366,height:768});
        await shot('wide');
        await p.setViewportSize({width:568,height:320});
        await shot('landscape');
        await p.setViewportSize({width:360,height:740});
        await panel('file-panel');
        await loc('import-project').setInputFiles({name:'plan.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(plan))});
        await loc('import-confirmation').waitFor();
        await shot('import','import-confirmation');
        data.import={active:await loc('active-variant-summary').textContent(),message:await loc('import-summary').textContent()};
        await click('cancel-import');
        await panel('plot-settings');
        await click('new-project');
        await rename('Важная версия');
        await p.waitForFunction(k=>localStorage.getItem(k).includes('Важная версия'),key);
        data.replace={before:await current(),stillOpen:await loc('confirm-new-project').isVisible()};
        if(data.replace.stillOpen){
            await shot('replace','new-project-confirmation');
            await click('confirm-new-project');
            data.replace.after=await current();
        }
        await reset();
        await panel('plot-settings');
        await loc('plot-width').fill('24');
        await click('new-project');
        await click('confirm-new-project');
        data.sizeDialog=await loc('draft-choice').isVisible();
        if(data.sizeDialog){
            await shot('size','draft-choice');
            await click('draft-apply');
            data.afterApply=await current();
        }
        await reset();
        await p.locator('.plot-container .building').last().focus();
        await loc('object-name').fill('Новая мастерская');
        await panel('plot-settings');
        await click('new-project');
        await click('confirm-new-project');
        await shot('object','draft-choice');
        data.objectDialog=await loc('draft-choice').innerText();
        await click('draft-apply');
        data.objectAfter=await current();
        await reset();
        await p.locator('.plot-container .building').last().focus();
        await loc('object-name').fill('Мастерская');
        const other=await ctx.newPage();
        await other.goto(url);
        await other.click('#file-panel summary');
        await other.fill('#project-name','Соседняя вкладка');
        await other.locator('#project-name').blur();
        await p.bringToFront();
        await loc('conflict-panel').waitFor();
        await p.reload();
        await loc('separate-draft').waitFor();
        data.detached=await loc('separate-values').inputValue();
        await shot('detached','separate-draft');
        await p.locator('.plot-container .building').first().focus();
        await loc('object-name').fill('Вторая правка');
        await other.bringToFront();
        await other.fill('#project-name','Ещё одна версия');
        await other.locator('#project-name').blur();
        await p.bringToFront();
        await loc('conflict-panel').waitFor();
        await p.reload();
        await loc('separate-draft').waitFor();
        data.beforeDiscard=await p.evaluate(()=>JSON.parse(sessionStorage.getItem('yardmap.separate.v1')).map(e=>[e.name,e.object.values['object-name']]));
        await shot('multiple','separate-draft');
        await click('discard-separate');
        data.afterDiscard={visible:await loc('separate-draft').isVisible(),stored:await p.evaluate(()=>sessionStorage.getItem('yardmap.separate.v1')),focus:await p.evaluate(()=>document.activeElement.tagName)};
        await other.close();
        await reset();
        await panel('export-panel');
        for(const value of ['300.123456789','1e308']){
            await loc('export-scale').fill(value);
            await click('preview-plan');
            await p.waitForFunction(()=>!document.getElementById('export-preview').hidden || !!document.getElementById('export-scale-error').textContent);
            data[value]=await loc('export-status').textContent();
        }
    } finally {
        fs.writeFileSync(out+engine+'.json',JSON.stringify(data,null,2)+'\n');
        await ctx.close();
    }
}
(async()=>{
    for(const engine of ['edge','webkit']){
        const browser=engine==='edge'?await chromium.launch({channel:'msedge',args:['--host-resolver-rules=MAP yardmap.mikefedd.ru 217.198.171.20']}):await webkit.launch();
        try{await audit(browser,engine);}
        catch(error){console.error(engine,error);process.exitCode=1;}
        finally{await browser.close();}
    }
})();
