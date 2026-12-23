// Delay the legacy script after the old HTML has arrived, then change current.
const {chromium,webkit}=require('playwright');
const {execFileSync}=require('node:child_process');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const [container,out]=process.argv.slice(2);
const origin='https://127.0.0.1:8794/';
const shell=cmd=>execFileSync('docker',['exec',container,'sh','-ec','cd /srv; '+cmd]);
async function delayed(browser,pinned){
    shell('ln -s releases/old next; mv -Tf next current; ln -s '+(pinned?'releases/old':'current')+' tmp; mv -Tf tmp legacy');
    const context=await browser.newContext({ignoreHTTPSErrors:true});
    try{
        const page=await context.newPage();
        await page.route(origin+'script.js',async route=>{
            shell('ln -s releases/two next; mv -Tf next current');
            await route.continue();
        },{times:1});
        await page.goto(origin);
        const markers=()=>page.evaluate(()=>[document.documentElement.dataset.build,window.buildMarker]);
        const old=await markers();
        assert.deepEqual(old,['one',pinned?'one':'two']);
        await page.reload();
        assert.deepEqual(await markers(),['two','two']);
        return old;
    }finally{await context.close();}
}
(async()=>{
    const results={};
    for(const engine of ['edge','webkit']){
        const browser=engine==='edge'?await chromium.launch({channel:'msedge'}):await webkit.launch();
        try{
            results[engine]={unprotected:await delayed(browser,false),pinned:await delayed(browser,true)};
        }finally{await browser.close();}
    }
    fs.writeFileSync(out+'/delayed.json',JSON.stringify(results,null,2)+'\n');
})().catch(error=>{console.error(error);process.exitCode=1;});
