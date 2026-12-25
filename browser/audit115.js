// Run from browser/. Disposable contexts with synthetic projects only.
const {chromium,webkit}=require('playwright');
const fs=require('node:fs');
const m=require('../js/model');
const {serializeLayouts,createLayoutCollection}=require('../js/variants');
const out='../docs/reports/audit115/', url='https://yardmap.mikefedd.ru/';
fs.mkdirSync(out,{recursive:true});
function plan(name,x){
    const p=m.createProject();
    p.name=name;
    m.setPlot(p,20,35);
    m.placeObject(p,m.addObject(p,'shed',3,6).id,x,7);
    return p;
}
async function audit(browser,engine){
    const data={version:browser.version(),errors:[]};
    const p=await browser.newPage({viewport:{width:1280,height:720},hasTouch:true});
    const save=project=>p.evaluate(v=>localStorage.setItem('yardmap.project.v1',v),serializeLayouts(createLayoutCollection(project)));
    const shot=async(name,node=p)=>{if(engine==='edge')await node.screenshot({path:out+name+'.png'});};
    p.on('pageerror',e=>data.errors.push(e.message));
    p.setDefaultTimeout(20000);
    try {
        await p.goto(url);
        data.load=await p.evaluate(()=>{
            const n=performance.getEntriesByType('navigation')[0];
            return [n.responseStart,n.loadEventEnd].map(Math.round);
        });
        await save(plan('Дача',3));
        await p.reload();
        await p.click('#file-panel summary');
        await p.fill('#project-name','Берег озера');
        data.beforeReload=await p.locator('#save-badge').innerText();
        await p.reload();
        data.afterReload=await p.evaluate(()=>[project.name,document.querySelector('#draft-recovery').open]);
        await p.locator('.plot-container .building').first().focus();
        await p.fill('#object-name','Старая мастерская');
        await save(plan('Дача после изменения',3));
        await p.reload();
        await p.locator('#separate-draft').waitFor();
        await p.click('#file-panel summary');
        await p.setInputFiles('#import-project',{name:'другой.json',mimeType:'application/json',
            buffer:Buffer.from(JSON.stringify(plan('Другой участок',14)))});
        await p.click('#confirm-import');
        await p.waitForFunction(()=>project.name==='Другой участок');
        await p.reload();
        await p.click('#review-entry');
        const field=p.locator('#entry-fields input[value="object-name"]');
        data.oldEditEnabled=await field.isEnabled();
        if(data.oldEditEnabled){
            await field.check();
            await shot('review',p.locator('#entry-review'));
            await p.click('#apply-entry');
            await p.waitForTimeout(600);
            data.applied=await p.evaluate(()=>[project.name,project.objects[0].name,project.objects[0].x]);
        }
        await p.keyboard.press('Escape');
        await p.setViewportSize({width:360,height:740});
        await p.click('#open-registry');
        await p.locator('#registry-content article').first().waitFor();
        const search=p.locator('#registry-search');
        data.search={};
        for(const q of ['S53','ствол','ствол высокорослого','геометрия','Источники и применимость правил размещения','B03']){
            await search.fill(q);
            data.search[q]=await p.locator('#registry-status').innerText();
        }
        await p.setViewportSize({width:568,height:320});
        await p.waitForTimeout(400);
        data.readArea=await p.locator('#registry-content').boundingBox();
        await shot('registry');
        await p.click('#close-registry');
        await p.goto(url+'?dense');
        await p.evaluate(()=>sessionStorage.clear());
        const dense=plan('Шесть объектов',3);
        dense.objects=[];dense.nextObjectId=1;
        for(const x of [9.123456789,10.123456789])for(const y of [16.123456789,17.123456789,18.123456789]){
            m.placeObject(dense,m.addObject(dense,'shed',0.6,0.6).id,x,y);
        }
        await save(dense);
        await p.reload();
        data.sizes=[];
        for(const [width,height] of [[360,740],[568,320],[1280,720]]){
            await p.setViewportSize({width,height});
            await p.waitForTimeout(400);
            await p.locator('.plot-container .building').first().press('Enter');
            await p.locator('#overlap-picker').waitFor();
            data.sizes.push(await p.evaluate(()=>{
                const box=s=>document.querySelector(s).getBoundingClientRect();
                return {width:innerWidth,top:box('.plot-container').top,bottom:box('.plot-container').bottom,
                    panel:box('#overlap-picker').height,button:document.querySelector('#overlap-options button').innerText,
                    overflow:document.documentElement.scrollWidth-innerWidth};
            }));
            await shot(String(width));
            await p.keyboard.press('Escape');
        }
    }finally{
        fs.writeFileSync(out+engine+'.json',JSON.stringify(data,null,2)+'\n');
        console.log(engine,JSON.stringify(data));
        await browser.close();
    }
}
(async()=>{
    for(const engine of ['edge','webkit']){
        const browser=engine==='edge'?await chromium.launch({channel:'msedge'}):await webkit.launch();
        await audit(browser,engine).catch(err=>{console.error(err.message);process.exitCode=1;});
    }
})();
