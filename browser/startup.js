// Isolated profiles. Store timings and asset names only, never headers or bodies.
const {chromium,webkit}=require('playwright');
const fs=require('node:fs');
const targets={live:'https://yardmap.mikefedd.ru/',plain:'http://127.0.0.1:8792/',gzip:'http://127.0.0.1:8793/'};
const target=process.argv[2], url=targets[target];
if(!url)throw Error('Choose live, plain or gzip');
const dir='test-results-startup/'+target;
fs.mkdirSync(dir,{recursive:true});

async function pair(browser,mode,round){
    const context=await browser.newContext();
    try {
        const page=await context.newPage();
        await page.addInitScript(()=>{
            const listen=EventTarget.prototype.addEventListener;
            EventTarget.prototype.addEventListener=function(type,...args){
                const result=listen.call(this,type,...args);
                if(this.id==='create-plot' && type==='click'){
                    window.bound=performance.now();
                    EventTarget.prototype.addEventListener=listen;
                }
                return result;
            };
            document.addEventListener('DOMContentLoaded',()=>{
                window.parsed=performance.now();
                requestAnimationFrame(()=>window.frameReady=performance.now());
            },{once:true});
        });
        for(const visit of ['first','reload']){
            if(visit==='first')await page.goto(url);else await page.reload();
            await page.waitForFunction(()=>window.frameReady && window.bound);
            const {metrics,trace}=await page.evaluate(()=>{
                const n=performance.getEntriesByType('navigation')[0];
                const assets=performance.getEntriesByType('resource').filter(a=>/\.(css|js)$/.test(a.name));
                const trace=[n,...assets].map(e=>[e.name.split('/').pop()||'index',e.startTime,e.fetchStart,
                    e.domainLookupStart,e.domainLookupEnd,e.connectStart,e.connectEnd,e.requestStart,
                    e.responseStart,e.responseEnd,e.transferSize,e.encodedBodySize,e.decodedBodySize]);
                return {trace,metrics:{
                    dns:n.domainLookupEnd-n.domainLookupStart,connect:n.connectEnd-n.connectStart,
                    htmlWait:n.responseStart-n.requestStart,htmlEnd:n.responseEnd,
                    maxPreRequest:Math.max(...assets.map(e=>e.requestStart-e.fetchStart)),
                    assetsEnd:Math.max(...assets.map(e=>e.responseEnd)),bound:window.bound,
                    parsed:window.parsed,frame:window.frameReady,load:n.loadEventEnd,
                    bytes:assets.reduce((s,a)=>s+a.transferSize,0),
                    bodies:assets.reduce((s,a)=>s+a.encodedBodySize,0)
                }};
            });
            await page.locator('#create-plot').click({trial:true});
            metrics.trial=await page.evaluate(()=>performance.now());
            const engine=browser.browserType().name();
            const record={target,mode,engine,round,visit,version:browser.version()};
            for(const [key,value] of Object.entries(metrics))record[key]=Math.round(value);
            fs.writeFileSync(dir+'/'+[mode,engine,round,visit].join('-')+'.json',JSON.stringify({record,trace}));
            console.log(JSON.stringify(record));
        }
    } finally {await context.close();}
}

(async()=>{
    const launch=[()=>chromium.launch({channel:'msedge'}),()=>webkit.launch()];
    for(const group of [[0],[1],[0,1]]){
        const browsers=await Promise.all(group.map(i=>launch[i]()));
        try {
            for(let i=1;i<=10;i++)await Promise.all(browsers.map(b=>pair(b,group.length===1?'solo':'parallel',i)));
        } finally {await Promise.all(browsers.map(b=>b.close()));}
    }
})().catch(err=>{console.error(err);process.exitCode=1;});
