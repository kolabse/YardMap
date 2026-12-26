// Run from browser/. Only disposable contexts and synthetic data.
const {chromium,webkit}=require('playwright');
const fs=require('node:fs');
const m=require('../js/model');
const out='../docs/reports/audit121/';
fs.mkdirSync(out,{recursive:true});
async function run(engine){
    const edge=engine==='edge';
    const browser=edge?await chromium.launch({channel:'msedge'}):await webkit.launch();
    const d={version:browser.version(),errors:[],objects:{},rules:{}};
    try {
        const p=await browser.newPage({viewport:{width:1280,height:720},hasTouch:!edge,isMobile:!edge});
        p.on('pageerror',e=>d.errors.push(e.message));
        const shot=async name=>{if(edge) await p.screenshot({path:out+name+'.png'});};
        const size=async(width,height)=>{await p.setViewportSize({width,height});await p.waitForTimeout(450);};
        await p.goto('https://yardmap.mikefedd.ru/');
        d.start=await p.evaluate(()=>{
            const n=performance.getEntriesByType('navigation')[0];
            return {response:Math.round(n.responseStart),load:Math.round(n.loadEventEnd),
                scripts:performance.getEntriesByType('resource').filter(r=>r.initiatorType==='script').length};
        });
        await shot('start');
        const plan=m.createProject();
        m.setPlot(plan,20,35);
        for(let i=0;i<12;i++){
            const item=m.addObject(plan,'shed',2,3);
            item.name='Хозяйственный сарай';
            m.placeObject(plan,item.id,2+i%3*6,3+Math.floor(i/3)*8);
        }
        await p.evaluate(v=>localStorage.setItem('yardmap.project.v1',v),JSON.stringify(plan));
        await size(360,740);
        await p.reload();
        await shot('plan');
        await p.click('#open-search');
        for(const q of ['сарай','№12','12','хозяйственный  сарай']){
            await p.fill('#object-search',q);
            d.objects[q]=await p.locator('#search-results button').count();
            if(q==='№12') await shot('number');
        }
        await p.fill('#object-search','сарай');
        await p.locator('#search-results button').last().scrollIntoViewIfNeeded();
        await shot('last');
        await p.locator('#search-results button').last().click();
        d.selected=await p.locator('.plot-container .building[aria-pressed=true]').count();
        await p.click('#open-registry');
        const search=p.locator('#registry-search');
        await search.fill('B03');
        await size(568,320);
        await shot('rule');
        d.height=(await p.locator('#registry-content').boundingBox()).height;
        for(const q of ['S53','ствол высокорослого','Источники и применимость правил размещения','Источники и применимость','границы','B03']){
            await search.fill(q);
            d.rules[q]=await p.innerText('#registry-status');
            if(q==='Источники и применимость') await shot('prefix');
        }
        await search.press('Enter');
        d.next=await p.innerText('#registry-status');
        d.matchOffset=await p.locator('#registry-content').evaluate(el=>{
            const walker=document.createTreeWalker(el.querySelector('[aria-current]'),NodeFilter.SHOW_TEXT);
            while(walker.nextNode()){
                const node=walker.currentNode,i=node.data.indexOf('B03');
                if(i<0)continue;
                const range=document.createRange();
                range.setStart(node,i);
                range.setEnd(node,i+3);
                return range.getBoundingClientRect().top-el.getBoundingClientRect().top;
            }
        });
        await shot('next');
        await p.click('#close-registry');
        await shot('return');
        d.map=await p.locator('.plot-container').boundingBox();
        d.back=await p.locator('#go-plan').boundingBox();
        d.loads=[];
        for(let i=0;i<2;i++){
            const fresh=await browser.newPage();
            await fresh.goto('https://yardmap.mikefedd.ru/',{timeout:60000});
            d.loads.push(await fresh.evaluate(()=>{
                const n=performance.getEntriesByType('navigation')[0];
                return [n.responseStart,n.loadEventEnd].map(Math.round);
            }));
            await fresh.close();
        }
    } finally {
        fs.writeFileSync(out+engine+'.json',JSON.stringify(d,null,2)+'\n');
        console.log(engine,JSON.stringify(d));
        await browser.close();
    }
}
(async()=>{for(const name of ['edge','webkit'])await run(name).catch(e=>{console.error(e.message);process.exitCode=1;});})();
