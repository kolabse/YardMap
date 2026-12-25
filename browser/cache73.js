// Started by ops/cache_lab.py with a disposable nginx and a private access log.
const {chromium,webkit}=require('playwright');
const fs=require('node:fs');
const {execFileSync}=require('node:child_process');
const assert=require('node:assert/strict');
const [log,out,container]=process.argv.slice(2);
const tls=process.argv[5]==='https';
const url=mode=>(tls?'https':'http')+'://127.0.0.1:'+(mode==='plain'?8795:8794)+'/';
const newContext=browser=>browser.newContext({ignoreHTTPSErrors:tls});
const csv=out+'/samples.csv';
const fields=['engine','version','round','mode','kind','ms','requests','validated','bytes','html','bfcache'];
fs.writeFileSync(csv,fields.join(',')+'\n');

async function visit(page,mode,kind){
    if(kind==='back') await page.goto('about:blank');
    const before=fs.readFileSync(log,'utf8').length;
    const start=performance.now();
    if(kind==='back') await page.goBack();
    else if(kind==='reload') await page.reload();
    else await page.goto(url(mode));
    await page.locator('#open-size').click({trial:true});
    const ms=Math.round(performance.now()-start);
    const [paths,bfcache]=await page.evaluate(()=>[
        [...document.querySelectorAll('script[src],link[rel=stylesheet]')].map(e=>new URL(e.src||e.href).pathname),
        Number(window.restored)
    ]);
    assert.equal(paths.length,25);
    assert(paths.every(p=>p.startsWith('/assets/')===(mode==='hashed')));
    const rows=fs.readFileSync(log,'utf8').slice(before).trim().split('\n').filter(Boolean)
        .map(row=>row.trim().split(' ')).filter(([port])=>port===(mode==='plain'?'81':'80'));
    const files=rows.filter(([,path])=>paths.includes(path));
    const html=rows.find(([,path])=>path==='/index.html'||path==='/')?.[2]||0;
    assert(files.every(([, ,status])=>['200','304'].includes(status)));
    if(kind==='first')assert.equal(files.length,paths.length);
    if(kind!=='back')assert(html);
    return [mode,kind,ms,files.length,files.filter(r=>r[2]==='304').length,
        files.reduce((total,row)=>total+Number(row[3]),0),html,bfcache];
}

async function pair(browser,engine,round,mode){
    const context=await newContext(browser);
    try{
        await context.addInitScript(()=>{
            window.restored=false;
            addEventListener('pageshow',e=>window.restored=e.persisted);
        });
        const page=await context.newPage();
        for(const kind of ['first','reopen','reload','back']){
            const tab=kind==='reopen'?await context.newPage():page;
            const data=await visit(tab,mode,kind);
            fs.appendFileSync(csv,[engine,browser.version(),round,...data].join(',')+'\n');
            if(tab!==page)await tab.close();
        }
    }finally{await context.close();}
}

async function rollout(browser){
    const context=await newContext(browser);
    function publish(label){
        execFileSync('docker',['exec',container,'sh','-ec',
            'cd /srv; ln -s releases/'+label+' next; mv -Tf next current']);
    }
    const check=async(page,label)=>{
        const markers=await page.evaluate(()=>[document.documentElement.dataset.build,window.buildMarker,
            getComputedStyle(document.documentElement).getPropertyValue('--build-marker').trim(),project.plot.width]);
        assert.deepEqual(markers,[label,label,label,24]);
        await page.locator('#open-catalog').click({trial:true});
    };
    try{
        publish('one');
        const a=await context.newPage();
        await a.goto(url('hashed'));
        await a.click('#open-size');
        await a.fill('#plot-width','24');
        await a.click('#create-plot');
        await check(a,'one');
        publish('two');
        const b=await context.newPage();
        await b.goto(url('hashed'));
        await check(b,'two');
        await check(a,'one');
        publish('three');
        await a.reload();
        await check(a,'three');
        await check(b,'two');
        publish('two');
        await a.reload();
        await check(a,'two');
        await check(b,'two');
    }finally{await context.close();publish('base');}
}

(async()=>{
    for(const engine of ['edge','webkit']){
        const browser=engine==='edge'?await chromium.launch({channel:'msedge'}):await webkit.launch();
        try{
            await rollout(browser);
            for(let round=1;round<=10;round++){
                for(const mode of round%2?['plain','hashed']:['hashed','plain'])
                    await pair(browser,engine,round,mode);
                console.log(engine,round);
            }
        }finally{await browser.close();}
    }
})().catch(error=>{console.error(error);process.exitCode=1;});
