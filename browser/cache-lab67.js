// Loopback only. Simulate a fixed delay for each response, including 304.
const http=require('node:http'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {gzipSync}=require('node:zlib');
const {createHash}=require('node:crypto');
const revision='b85c8972bb202eaf72730dbb1fc07c51213986e7';
const digest=data=>createHash('sha256').update(data).digest('hex');
function sources(){
    const files=['index.html','style.css','script.js',...execFileSync('git',
        ['ls-tree','--full-tree','-r','--name-only',revision,'js'],{encoding:'utf8'}).trim().split('\n')];
    const batch=execFileSync('git',['cat-file','--batch'],{
        input:files.map(name=>revision+':'+name+'\n').join('')});
    const map=new Map();
    let offset=0;
    for(const name of files){
        const start=batch.indexOf(10,offset)+1;
        const size=Number(batch.toString('ascii',offset,start).trim().split(' ')[2]);
        assert(size>0);
        map.set(name,batch.toString('utf8',start,start+size));
        offset=start+size+1;
    }
    return map;
}

function build(original,store,mode,marker){
    let html=original.get('index.html');
    let count=0;
    html=html.replace(/(src|href)="([^"]+\.(?:css|js))"/g,(_,attr,path)=>{
        let text=original.get(path);
        assert(text,path);
        if(marker && path==='script.js') text+='\nwindow.buildMarker="'+marker+'";';
        if(marker && path==='style.css') text+='\n:root {--build-marker:'+marker+'}';
        const key=mode==='hashed'?'assets/'+digest(text)+'/'+path:path;
        store.set('/'+key,{text,immutable:mode==='hashed'});
        count++;
        return attr+'="'+key+'"';
    });
    assert.equal(count,26);
    if(marker) html=html.replace('<html ', '<html data-build="'+marker+'" ');
    store.set('/',{text:html,immutable:false});
}

exports.start=async function(){
    const original=sources(),store=new Map(),requests=[];
    const server=http.createServer((req,res)=>{
        const file=store.get(req.url);
        if(!file) return res.writeHead(404).end();
        const tag='"'+digest(file.text)+'"';
        const cached=req.headers['if-none-match']===tag;
        const body=cached?null:gzipSync(file.text,{level:6});
        if(req.url!=='/') requests.push({cached,bytes:body?.length||0});
        const headers={'Cache-Control':file.immutable?'public, max-age=31536000, immutable':'no-cache',
            'ETag':tag,'Vary':'Accept-Encoding','Content-Encoding':'gzip',
            'Content-Type':req.url==='/'?'text/html; charset=utf-8':req.url.endsWith('.css')?'text/css':'application/javascript'};
        if(body) headers['Content-Length']=body.length;
        setTimeout(()=>res.writeHead(cached?304:200,headers).end(body),60);
    });
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    const url='http://127.0.0.1:'+server.address().port+'/';
    return {
        url,requests,
        close(){server.close();},
        use(mode){store.clear();build(original,store,mode);},
        summary(){return {serverRequests:requests.length,validated:requests.filter(r=>r.cached).length,
            body:requests.reduce((n,r)=>n+r.bytes,0)};},
        async rollout(browser,engine){
            const context=await browser.newContext();
            const publish=marker=>build(original,store,'hashed',marker);
            const check=async(page,marker)=>{
                const result=await page.evaluate(()=>[document.documentElement.dataset.build,window.buildMarker,
                    getComputedStyle(document.documentElement).getPropertyValue('--build-marker').trim(),
                    project.plot.width,document.scripts.length]);
                assert.deepEqual(result,[marker,marker,marker,24,25]);
                await page.locator('#open-catalog').click({trial:true});
            };
            try {
                store.clear();
                publish('one');
                const old=await context.newPage();
                await old.goto(url);
                await old.click('#open-size');
                await old.fill('#plot-width','24');
                await old.click('#create-plot');
                await check(old,'one');
                const previous=await old.locator('script[src$="/script.js"]').getAttribute('src');
                publish('two');
                const next=await context.newPage();
                await next.goto(url);
                await check(next,'two');
                await check(old,'one');
                assert((await context.request.get(url+previous)).ok());
                await old.reload();
                await check(old,'two');
                const newer=await next.locator('script[src$="/script.js"]').getAttribute('src');
                assert.notEqual(newer,previous);
                publish('one');
                await old.reload();
                await check(old,'one');
                await check(next,'two');
                assert((await context.request.get(url+newer)).ok());
                await next.reload();
                await check(next,'one');
                console.log(engine,'rollout/rollback OK');
            } finally {await context.close();}
        }
    };
};
