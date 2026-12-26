// Run from browser/ after both cache67.js modes have completed.
const fs=require('node:fs'),assert=require('node:assert/strict');
const out='../docs/reports/ym067';
const samples=[],summary=[];
const kinds=['first','reopen','reload','back'];
function median(rows,key){
    const values=rows.map(r=>r[key]).sort((a,b)=>a-b);
    assert(values.every(Number.isFinite));
    return (values[4]+values[5])/2;
}
for(const engine of ['edge','webkit']){
    for(const mode of ['live','plain','hashed']){
        const group=[];
        for(let i=1;i<=10;i++){
            const rows=JSON.parse(fs.readFileSync('test-results-67/'+[mode,engine,i].join('-')+'.json'));
            assert.deepEqual(rows.map(r=>r.kind),kinds);
            for(const r of rows){
                assert(r.engine===engine && r.mode===mode && r.round===i && (mode==='live'?[25,26]:[26]).includes(r.assets));
                assert(r.trial>0 && r.queue>=0 && r.bytes>=0);
                if(mode!=='live'){
                    assert(r.validated<=r.serverRequests && r.body>=0);
                    if(r.kind==='first') assert(r.serverRequests===26 && r.body>0);
                }
                group.push(r);
            }
        }
        samples.push(...group);
        for(const kind of kinds){
            const rows=group.filter(r=>r.kind===kind);
            const row={engine,mode,kind,n:rows.length};
            for(const key of ['requests','bytes','queue','end','trial','serverRequests','validated','body']){
                row[key]=rows[0][key]===undefined?'':median(rows,key);
            }
            row.maxTrial=Math.max(...rows.map(r=>r.trial));
            row.restored=rows.filter(r=>r.restored).length;
            summary.push(row);
        }
    }
}
fs.mkdirSync(out,{recursive:true});
for(const [name,rows] of Object.entries({samples,summary})){
    const keys=Object.keys(rows.at(-1));
    const csv=[keys.join(','),...rows.map(r=>keys.map(k=>r[k]??'').join(','))].join('\n');
    fs.writeFileSync(out+'/'+name+'.csv',csv+'\n');
}
console.log(samples.length,'visits',summary.length,'groups');
