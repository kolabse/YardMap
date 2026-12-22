// Generate a reproducible snapshot without cookies, URLs, response bodies or user data.
const fs=require('node:fs'), assert=require('node:assert/strict');
const comparison=process.argv[2];
if(comparison && !['before','after'].includes(comparison)) throw Error('Expected before or after');
const dir=comparison?'test-results-65/'+comparison:'test-results-64';
const out=comparison?'../docs/reports/ym065/'+comparison:'../docs/reports/ym064';
const rows=[], traces=[], groups=new Map();
const round=x=>Math.round(x*10)/10;
const stats=values=>{
    const sorted=values.toSorted((a,b)=>a-b), mid=Math.floor(values.length/2);
    return [round((sorted[mid]+sorted[sorted.length-1-mid])/2),sorted.at(-1),values.filter(x=>x>2000).length];
};
for(const name of fs.readdirSync(dir).filter(id=>id.endsWith('.json')).sort()){
    const samples=JSON.parse(fs.readFileSync(dir+'/'+name));
    if(comparison) assert(samples.every(s=>s.route==='normal' && s.mode==='solo'));
    // WebKit can reuse the first context's TLS connection in the second.
    if(samples[0].route!=='normal')assert(samples[0].tunnel.length,'Missing CONNECT for '+name);
    assert.equal(new Set(samples.map(s=>[s.houses,s.visit].join())).size,4);
    for(const s of samples){
        const {engine,version,route,mode,houses,visit,launch,context,page,resources,scripts,trial,frame}=s;
        assert.equal(s.count,houses);
        assert.equal(s.state,houses?'loaded':'empty');
        if(route!=='normal' && visit==='first' && !s.tunnel.length) assert.equal(resources[0][6],0,name);
        const [n,...assets]=resources;
        assert.equal(new Set(assets.map(a=>a[0])).size,26);
        const end=Math.max(...assets.map(a=>a[10]));
        // Parser-blocking JS. Exclude time waiting for the script bytes. The
        // remainder includes parser, scheduling and event dispatch, not CPU time.
        let last=0;
        const windows=scripts.map(([file,time])=>{
            const ready=Math.min(...assets.filter(a=>a[0]===file).map(a=>a[10]));
            assert(Number.isFinite(ready));
            const gap=Math.max(0,time-Math.max(ready,last));
            last=time;
            return round(gap);
        });
        const metrics={launch,context,page,preDNS:n[3],dns:n[4]-n[3],beforeConnect:n[5]-n[4],connect:n[7]-n[5],
            tls:n[6]?n[7]-n[6]:0,request:n[8],waitHTML:n[9]-n[8],bodyHTML:n[10]-n[9],html:n[10],
            assets:end-Math.min(...assets.map(a=>a[1])),assetsEnd:end,
            scriptWindows:windows.reduce((a,b)=>a+b,0),readStart:s.read,restore:s.restored-s.read,
            parsed:s.parsed,frame,afterFrame:trial-frame,trial,wall:s.wall};
        for(const key in metrics){
            assert(Number.isFinite(metrics[key]) && metrics[key]>=0,name+' '+key+' '+metrics[key]);
            metrics[key]=round(metrics[key]);
        }
        const group={engine,route,mode,houses,visit}, id=Object.values(group).join(',');
        if(!groups.has(id))groups.set(id,{group,values:[]});
        groups.get(id).values.push(metrics);
        const row={...group,round:s.round,version,connections:s.tunnel?.length??'',...metrics};
        rows.push(row);
        if(Math.max(...Object.values(metrics))>2000) traces.push(JSON.stringify({...row,
            resources,scripts,windows,long:s.long,tunnel:s.tunnel}));
    }
}
assert(rows.length);
fs.mkdirSync(out,{recursive:true});
function csv(name,data){
    fs.writeFileSync(out+'/'+name,[Object.keys(data[0]).join(','),...data.map(row=>Object.values(row).join(','))].join('\n')+'\n');
}
csv('samples.csv',rows);
const summary=[];
for(const {group,values} of groups.values()){
    for(const key of Object.keys(values[0])){
        const [median,max,over2s]=stats(values.map(v=>v[key]));
        summary.push({...group,key,n:values.length,median,max,over2s});
    }
}
csv('summary.csv',summary);
fs.writeFileSync(out+'/slow.jsonl',traces.join('\n')+(traces.length?'\n':''));
console.log(rows.length,'visits,',traces.length,'traces');
for(const engine of ['edge','webkit']){
    for(const mode of ['solo','parallel']){
        const data=rows.filter(s=>s.engine===engine && s.mode===mode);
        if(data.length) console.log(engine,mode,data.length,...['request','assetsEnd','restore','frame','trial'].map(k=>stats(data.map(r=>r[k]))));
    }
}
if(groups.size!==(comparison?8:48) || [...groups.values()].some(g=>g.values.length<10)){
    console.warn('Partial series. Need at least 10 pairs per configuration.');
    process.exitCode=2;
}
