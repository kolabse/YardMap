// Run from browser/. Use disposable contexts only.
const {chromium,webkit}=require('playwright');
const fs=require('node:fs');
const model=require('../js/model');
const variants=require('../js/variants');
const out='../docs/reports/audit109/';
fs.mkdirSync(out,{recursive:true});
const url='https://yardmap.mikefedd.ru/';
async function audit(engine,browser){
    const data={version:browser.version(),errors:[],screens:[]};
    const p=await browser.newPage({viewport:{width:1280,height:720},hasTouch:true});
    p.on('pageerror',err=>data.errors.push(err.message));
    p.setDefaultTimeout(15000);
    try{
        await p.goto(url);
        data.navigation=await p.evaluate(()=>{
            const n=performance.getEntriesByType('navigation')[0];
            return {response:Math.round(n.responseStart),load:Math.round(n.loadEventEnd)};
        });
        const plan=model.createProject();
        model.setPlot(plan,20,35);
        for(const [x,y] of [[9,16],[10,16],[9,17],[10,17],[9,18],[10,18]]){
            const o=model.addObject(plan,'shed',0.6,0.6);
            o.name='Инвентарный сарай для садовых инструментов и удобрений';
            model.placeObject(plan,o.id,x,y);
        }
        const save=()=>p.evaluate(v=>localStorage.setItem('yardmap.project.v1',v),variants.serializeLayouts(variants.createLayoutCollection(plan)));
        await save();
        await p.reload();
        const item=p.locator('.plot-container .building').first();
        for(const [width,height] of [[1280,720],[360,740],[568,320]]){
            await p.setViewportSize({width,height});
            await p.waitForTimeout(400);
            await item.press('Enter');
            const picker=p.locator('#overlap-picker');
            await picker.waitFor();
            const sizes=await p.evaluate(()=>{
                const list=document.querySelector('#overlap-options'), b=list.firstElementChild;
                return {count:list.children.length,list:[list.clientWidth,list.scrollWidth],button:[b.clientHeight,b.scrollHeight],
                    mapTop:Math.round(document.querySelector('.plot-container').getBoundingClientRect().top),
                    pageOverflow:document.documentElement.scrollWidth-innerWidth};
            });
            data.screens.push({width,...sizes});
            if(engine==='edge')await p.screenshot({path:out+width+'.png'});
            await p.keyboard.press('Escape');
            await picker.waitFor({state:'hidden'});
        }
        await p.setViewportSize({width:1280,height:720});
        await item.focus();
        await p.fill('#object-name','Новая мастерская');
        plan.name='После другой вкладки';
        await save();
        await p.reload();
        await p.locator('#separate-draft').waitFor();
        const count=()=>p.evaluate(()=>JSON.parse(sessionStorage.getItem('yardmap.separate.v1')||'[]').length);
        data.before=await count();
        await p.reload();
        data.reload=await count();
        await p.goto(url+'?audit=109');
        data.navigate=await count();
        await p.goBack();
        await p.reload();
        data.return=await count();
        await item.focus();
        await p.fill('#object-name','Черновик без конфликта');
        await p.goto(url+'style.css');
        const draft=()=>p.evaluate(()=>!!sessionStorage.getItem('yardmap.draft.v1'));
        data.beforeOpen=await draft();
        await p.goto(url);
        data.draftOnOpen=await draft();
        data.dialog=await p.locator('#draft-recovery').isVisible();
    } finally {
        fs.writeFileSync(out+engine+'.json',JSON.stringify(data,null,2)+'\n');
        console.log(engine,JSON.stringify(data));
        await browser.close();
    }
}
(async()=>{
    await audit('edge',await chromium.launch({channel:'msedge'}));
    await audit('webkit',await webkit.launch());
})();
