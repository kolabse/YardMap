// Run from browser/. No request interception: routing would disable the HTTP cache.
const {chromium,webkit}=require('playwright');
const fs=require('node:fs'), assert=require('node:assert/strict');
const {performance:clock}=require('node:perf_hooks');
const out='test-results-67';
const live='https://yardmap.mikefedd.ru/';
const target=process.argv[2];
assert(['live','lab'].includes(target));
fs.mkdirSync(out,{recursive:true});

async function visit(page,url,kind,lab){
    if(kind==='back') await page.goto('about:blank');
    if(lab) lab.requests.length=0;
    const start=clock.now();
    if(kind==='back') await page.goBack();
    else if(kind==='reload') await page.reload();
    else await page.goto(url);
    await page.locator('#open-size').click({trial:true});
    const trial=Math.round(clock.now()-start);
    const data=await page.evaluate(()=>{
        const nav=performance.getEntriesByType('navigation')[0];
        const assets=performance.getEntriesByType('resource').filter(a=>/\.(css|js)$/.test(a.name));
        const restored=window.fromHistory;
        const seen=new Set();
        const network=[];
        for(const a of assets){
            seen.add(a.name);
            if(!restored && a.transferSize>0) network.push(a);
        }
        return {restored:Number(restored),assets:seen.size,html:restored?0:nav.transferSize,
            requests:network.length,bytes:network.reduce((v,a)=>v+Math.max(0,a.transferSize-300),0),
            queue:Math.round(Math.max(0,...network.map(a=>a.requestStart-a.fetchStart))),
            end:restored?0:Math.round(Math.max(0,...assets.map(a=>a.responseEnd)))};
    });
    assert.equal(data.assets,await page.locator('script[src],link[rel=stylesheet]').count());
    assert.equal(page.url(),url);
    return {kind,trial,...data,...(lab?lab.summary():{})};
}

async function run(engine,browser,mode,round,lab){
    const context=await browser.newContext();
    try {
        await context.addInitScript(()=>{
            window.fromHistory=false;
            addEventListener('pageshow',event=>window.fromHistory=event.persisted);
        });
        const page=await context.newPage();
        const url=lab?lab.url:live;
        const rows=[];
        for(const kind of ['first','reopen','reload','back']){
            const tab=kind==='reopen'?await context.newPage():page;
            rows.push({engine,version:browser.version(),mode,round,...await visit(tab,url,kind,lab)});
            if(tab!==page) await tab.close();
        }
        const name=[mode,engine,round].join('-');
        fs.writeFileSync(out+'/'+name+'.json',JSON.stringify(rows));
        console.log(name,rows.map(r=>[r.requests,r.bytes,r.trial].join('/')).join(' '));
    } finally {await context.close();}
}

(async()=>{
    const lab=target==='lab'?await require('./cache-lab67').start():null;
    try {
        for(const engine of ['edge','webkit']){
            const browser=engine==='edge'?await chromium.launch({channel:'msedge'}):await webkit.launch();
            try {
                for(let i=1;i<=Number(process.argv[3]||10);i++){
                    for(const mode of lab?(i%2?['plain','hashed']:['hashed','plain']):['live']){
                        if(lab) lab.use(mode);
                        await run(engine,browser,mode,i,lab);
                    }
                }
                if(lab) await lab.rollout(browser,engine);
            } finally {await browser.close();}
        }
    } finally {lab?.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
