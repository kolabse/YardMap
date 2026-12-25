// Run from browser/. Simulate a missing deferred script in one isolated context.
const {chromium,webkit}=require('playwright');
const fs=require('node:fs');
const out='../docs/reports/audit115/';
fs.mkdirSync(out,{recursive:true});
(async()=>{
    for(const engine of ['edge','webkit']){
        const b=engine==='edge'?await chromium.launch({channel:'msedge'}):await webkit.launch();
        try{
            const p=await b.newPage({viewport:{width:360,height:740}});
            p.setDefaultTimeout(20000);
            await p.goto('https://yardmap.mikefedd.ru/');
            await p.click('#open-size');
            await p.click('#create-plot');
            await p.click('#file-panel summary');
            const name=p.locator('#project-name');
            await name.focus();
            await name.selectText();
            await p.keyboard.type('River');
            await p.waitForTimeout(1200);
            const data={typed:await name.inputValue(),focused:await name.evaluate(e=>document.activeElement===e)};
            await p.reload();
            data.after=await p.evaluate(()=>[project.name,document.querySelector('#draft-recovery').open]);
            await p.route('**/js/registry.js',r=>r.abort(),{times:1});
            await p.click('#open-registry');
            await p.waitForFunction(()=>document.querySelector('#registry-status').textContent.includes('Не удалось'));
            data.failed=await p.locator('#registry').boundingBox();
            if(engine==='edge')await p.screenshot({path:out+'offline.png'});
            await p.click('#close-registry');
            await p.click('#open-registry');
            await p.locator('#registry-content article').first().waitFor();
            data.recovered=true;
            data.list=await p.locator('#registry-content').evaluate(el=>[el.querySelectorAll('li').length,el.querySelectorAll('a').length]);
            console.log(engine,data);
            fs.writeFileSync(out+engine+'-extra.json',JSON.stringify(data,null,2)+'\n');
        }finally{await b.close();}
    }
})();
