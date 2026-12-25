// From browser/: node startup104.js live | node startup104.js <before> <after>
const {chromium,webkit}=require('playwright');
const fs=require('node:fs'),http=require('node:http'),zlib=require('node:zlib');
const {execFileSync}=require('node:child_process');
const out='../docs/reports/ym104/';
fs.mkdirSync(out,{recursive:true});
const refs=process.argv.slice(2);
const live=refs.length===1 && refs[0]==='live';
const files=new Map();
const server=http.createServer((req,res)=>{
    const file=files.get(req.url);
    if(!file){res.writeHead(404);return res.end();}
    const headers={'Cache-Control':'no-cache','ETag':file.tag,'Content-Type':file.type,'Content-Encoding':'gzip'};
    if(req.headers['if-none-match']===file.tag){res.writeHead(304,headers);return res.end();}
    res.writeHead(200,headers);
    res.end(file.body);
});
function serve(ref){
    const git=(...args)=>execFileSync('git',args,{cwd:'..'});
    const names=git('ls-tree','-r','--name-only',ref,'js','script.js','style.css','index.html').toString().trim().split(/\r?\n/);
    const batch=execFileSync('git',['cat-file','--batch'],{cwd:'..',input:names.map(n=>ref+':'+n+'\n').join('')});
    let offset=0;
    for(const name of names){
        const type=name.endsWith('.js')?'text/javascript':name.endsWith('.css')?'text/css':'text/html';
        const end=batch.indexOf(10,offset);
        const length=Number(batch.toString('ascii',offset,end).split(' ')[2]);
        if(!Number.isInteger(length))throw Error('Missing '+name);
        const body=zlib.gzipSync(batch.subarray(end+1,end+1+length),{level:6});
        offset=end+2+length;
        files.set('/'+ref+'/'+(name==='index.html'?'':name),{type:type+'; charset=utf-8',body,tag:'"'+ref+name+'"'});
    }
}
async function sample(browser,ref){
    const url=live?'https://yardmap.mikefedd.ru/':'http://127.0.0.1:'+server.address().port+'/'+ref+'/';
    const p=await browser.newPage({viewport:{width:1280,height:720}});
    try {
        await p.addInitScript(()=>document.addEventListener('DOMContentLoaded',()=>{
            const button=document.getElementById('open-size');
            if(!button?.getClientRects().length || button.disabled)return;
            button.click();
            if(document.activeElement.id==='plot-width')window.ready104=performance.now();
        }));
        const data={};
        for(const mode of ['fresh','repeat']){
            if(mode==='fresh')await p.goto(url,{timeout:60000});
            else await p.reload({timeout:60000});
            data[mode]=await p.evaluate(()=>{
                const n=performance.getEntriesByType('navigation')[0];
                const assets=performance.getEntriesByType('resource').filter(r=>/\.(css|js)$/.test(r.name));
                if(!window.ready104)throw Error('Size field did not receive focus');
                return {html:Math.round(n.responseStart),assets:Math.round(Math.max(...assets.map(r=>r.responseEnd))),
                    count:assets.length,ready:Math.round(window.ready104),load:Math.round(n.loadEventEnd)};
            });
        }
        await p.click('#create-plot');
        await p.click('#export-panel summary');
        data.svg=await p.evaluate(async()=>{
            const start=performance.now();
            await preparePlanExport();
            return Math.round(performance.now()-start);
        });
        return data;
    } finally {await p.close();}
}
(async()=>{
    if(!live){
        if(refs.length!==2 || refs.some(r=>!/^([a-f0-9]{7,40})$/.test(r)))throw Error('Expected two commit IDs');
        refs.forEach(serve);
        await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    }
    for(const name of ['edge','webkit']){
        const b=name==='edge'?await chromium.launch({channel:'msedge'}):await webkit.launch();
        try {
            const data={version:b.version(),runs:[]};
            for(let i=0;i<5;i++)for(const ref of i%2?[...refs].reverse():refs){
                const row={ref,...await sample(b,ref)};
                console.log(name,i+1,JSON.stringify(row));
                data.runs.push(row);
                fs.writeFileSync(out+(live?'live-':'local-')+name+'.json',JSON.stringify(data,null,2)+'\n');
            }
        } finally {await b.close();}
    }
})().finally(()=>server.close());
