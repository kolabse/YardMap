// Run from browser/. Isolated contexts, synthetic layouts, timing data only.
const {chromium,webkit}=require('playwright');
const fs=require('node:fs'), http=require('node:http'), net=require('node:net');
const model=require('../js/model'), variants=require('../js/variants');
const host='yardmap.mikefedd.ru', ip='217.198.171.20';
const plan=model.createProject();
model.setPlot(plan,20,35);
for(let i=0;i<20;i++) model.placeObject(plan,model.addObject(plan,'house',3,4).id,1+i%4*5,1+Math.floor(i/4)*7);
const seed=variants.serializeLayouts(variants.createLayoutCollection(plan));
const comparison=process.argv[3];
if(comparison && !['before','after'].includes(comparison)) throw Error('Expected before or after');
const out=comparison?'test-results-65/'+comparison:'test-results-64';
fs.mkdirSync(out,{recursive:true});

// CONNECT only to this site's HTTPS port. The browser still verifies TLS.
async function tunnel(route){
    const server=http.createServer((req,res)=>res.writeHead(403).end());
    const times=[];
    server.on('connect',(req,client,head)=>{
        if(req.url!==host+':443') return client.destroy();
        const start=performance.now();
        const upstream=net.connect(443,route==='pin'?ip:host,()=>{
            times.push(Math.round(performance.now()-start));
            client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
            upstream.write(head);
            client.pipe(upstream).pipe(client);
        });
        for(const socket of [client,upstream]){
            socket.on('error',()=>socket.destroy());
            socket.on('close',()=>{client.destroy();upstream.destroy();});
        }
    });
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    return {server,times,proxy:{server:'http://127.0.0.1:'+server.address().port}};
}

function instrument(){
    const t=window.measure={scripts:[],long:null};
    const now=()=>performance.now();
    if(PerformanceObserver.supportedEntryTypes.includes('longtask')){
        t.long=[];
        new PerformanceObserver(list=>{
            for(const e of list.getEntries()) t.long.push([e.startTime,e.duration]);
        }).observe({type:'longtask'});
    }
    document.addEventListener('load',event=>{
        if(event.target.tagName==='SCRIPT') t.scripts.push([event.target.src.split('/').pop(),now()]);
    },true);
    // Intercept the store factory before storage.js exports it, without routing assets.
    const api=window.YardMap={};
    Object.defineProperty(api,'createProjectStore',{configurable:true,set(factory){
        Object.defineProperty(api,'createProjectStore',{value:(...args)=>{
            const store=factory(...args), load=store.load;
            store.load=function(){
                t.read=now();
                const result=load.call(this);
                t.restored=now();
                t.state=result.state;
                return result;
            };
            return store;
        }});
    }});
    document.addEventListener('DOMContentLoaded',()=>{
        t.parsed=now();
        requestAnimationFrame(()=>{t.frame=now();});
    },{once:true});
}

function collect(){
    const n=performance.getEntriesByType('navigation')[0];
    const assets=performance.getEntriesByType('resource').filter(a=>/\.(css|js)$/.test(a.name));
    const t=window.measure;
    const stages=e=>[e.name.split('/').pop()||'index',e.startTime,e.fetchStart,e.domainLookupStart,
        e.domainLookupEnd,e.connectStart,e.secureConnectionStart,e.connectEnd,e.requestStart,
        e.responseStart,e.responseEnd,e.transferSize];
    return {trial:performance.now(),...t,count:project.objects.length,
        resources:[n,...assets].map(stages)};
}

async function pair(engine,route,mode,round){
    const file=out+'/'+[engine,route,mode,round].join('-')+'.json';
    if(fs.existsSync(file)) return;
    const proxy=route==='normal'?null:await tunnel(route);
    let browser;
    const records=[];
    try {
        const start=performance.now();
        browser=await (engine==='edge'?chromium:webkit).launch({
            ...(engine==='edge'?{channel:'msedge'}:{}),proxy:proxy?.proxy});
        const launch=performance.now()-start;
        for(const houses of (round%2?[0,20]:[20,0])){
            const before=performance.now();
            const context=await browser.newContext({storageState:{cookies:[],origins:houses?
                [{origin:'https://'+host,localStorage:[{name:'yardmap.project.v1',value:seed}]}]:[]}});
            await context.addInitScript(instrument);
            const created=performance.now();
            const page=await context.newPage();
            const opened=performance.now();
            page.setDefaultTimeout(60000);
            for(const visit of ['first','reload']){
                const begin=performance.now();
                const response=visit==='first'?await page.goto('https://'+host+'/'):await page.reload();
                if(!response.ok()) throw Error('HTTP '+response.status());
                await page.waitForFunction(()=>window.measure.frame);
                await page.locator(houses?'#open-catalog':'#open-size').click({trial:true});
                const sample=await page.evaluate(collect);
                if(sample.count!==houses || !sample.restored || sample.scripts.length!==25)
                    throw Error(JSON.stringify([sample.count,sample.state,sample.scripts.length]));
                records.push({engine,version:browser.version(),route,mode,round,houses,visit,launch,
                    context:created-before,page:opened-created,wall:performance.now()-begin,
                    tunnel:proxy?.times.splice(0),...sample});
            }
            await context.close();
        }
        fs.writeFileSync(file,JSON.stringify(records,(_,v)=>typeof v==='number'?Math.round(v*10)/10:v));
        console.log(file,records.map(r=>Math.round(r.trial)));
    } finally {proxy?.server.close();await browser?.close();}
}

(async()=>{
    const engines=['webkit','edge'];
    for(let i=1;i<=Number(process.argv[2]||10);i++){
        for(const route of comparison?['normal']:i%2?['pin','normal','dns']:['dns','normal','pin']){
            const run=engine=>pair(engine,route,'solo',i);
            for(const engine of engines) await run(engine);
            if(!comparison) await Promise.all(engines.map(engine=>pair(engine,route,'parallel',i)));
        }
        engines.reverse();
    }
})().catch(err=>{console.error(err);process.exitCode=1;});
