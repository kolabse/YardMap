const test=require('node:test');
const assert=require('node:assert/strict');
const model=require('../js/model.js');
const variants=require('../js/variants.js');
const {createProjectStore,projectStorageKey}=require('../js/storage.js');
// Characterization of the collection format after the controller cycle.
function fixture() {
    const project=model.createProject(); model.setPlot(project,20,35);
    return variants.createLayoutCollection(project);
}
test('YM-099 project identity survives edits and changes when restoring a backup',()=>{
    const data=fixture();
    const id=data.variants[0].projectId;
    assert.ok(id);
    data.variants[0].project.name='Другое имя';
    const backup=variants.parseLayouts(variants.serializeLayouts(data));
    assert.equal(backup.variants[0].projectId,id);
    const result=variants.appendLayouts(data,backup,new Set([data.activeId]));
    assert.equal(result.variants[0].projectId,id);
    assert.ok(result.variants[1].projectId);
    assert.notEqual(result.variants[1].projectId,id);
    assert.deepEqual(result.variants[1].project,result.variants[0].project);
});
test('YM-084 copies of copies reuse the first available suffix without changing the source',()=>{
    const data=fixture();
    const original=data.variants[0].project;
    original.name='Сад (копия)';
    data.variants.push({id:'variant-3',project:{...original,name:'Сад (копия 3)'}});
    assert.equal(variants.copyVariantName(original.name,data.variants),'Сад (копия 2)');
    assert.equal(original.name,'Сад (копия)');
});
test('YM-084 conflict copies skip names already in the latest workspace',()=>{
    const data=fixture();
    const original=data.variants[0].project.name;
    let text=variants.serializeLayouts(data);
    const store=createProjectStore(()=>({getItem:()=>text,setItem:(_,value)=>{text=value;}}));
    const local=store.load().layouts;
    data.variants.push({id:'variant-2',project:{...data.variants[0].project,name:original+' (копия)'}});
    data.nextVariantId=3;
    text=variants.serializeLayouts(data);
    const saved=store.saveCopies(local);
    assert.equal(saved.variants[2].project.name,original+' (копия 2)');
});
test('YM-029 backup round-trip retains 1 and 50 variants, contours and images',()=>{
    const data=fixture();
    const image={name:'Фон.png',dataUrl:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jk9sAAAAASUVORK5CYII=',
        pixelWidth:1,pixelHeight:1,metresPerPixel:1,x:0,y:0,opacity:.5,locked:false,visible:true};
    model.setBackground(data.variants[0].project,image);
    assert.deepEqual(variants.parseLayouts(variants.serializeLayouts(data)),data);
    for(let i=2;i<=50;i++){
        const project=model.createProject();
        project.name='План '+i;
        model.setPolygon(project,[[0,0],[10,0],[8,6],[2,6]].map(([x,y],j)=>({id:'vertex-'+(j+1),x,y})));
        model.setBackground(project,{...image,x:i});
        data.variants.push({id:'variant-'+i,project});
    }
    data.activeId='variant-23';
    data.nextVariantId=51;
    data.variants.reverse();
    assert.deepEqual(variants.parseLayouts(variants.serializeLayouts(data)),data);
});
test('collection validator rejects missing active variant, duplicate IDs, corrupt inactive project and counters',()=>{
    const mutations=[p=>p.workspaceVersion=2,p=>p.activeId='variant-99',p=>p.nextVariantId=1,
        p=>p.variants.push(p.variants[0]),p=>p.variants=[],
        p=>p.variants.push({id:'variant-2',project:{version:9}}),p=>p.variants[0].id='bad',
        p=>p.variants=Array.from({length:51},(_,i)=>({id:`variant-${i+1}`,project:model.createProject()}))];
    for(const mutate of mutations){const data=fixture(); mutate(data);assert.throws(()=>variants.serializeLayouts(data));}
});
test('collection round-trip retains active ID and every project independently',()=>{
    const data=fixture(); const copy=variants.cloneProject(data.variants[0].project);
    data.variants.push({id:'variant-2',project:copy}); data.activeId='variant-2';data.nextVariantId=3;
    const restored=variants.parseLayouts(variants.serializeLayouts(data));
    assert.deepEqual(restored,data); restored.variants[1].project.plot.borders.north='road';
    assert.equal(restored.variants[0].project.plot.borders.north,'');
});
test('store blocks a damaged inactive variant without writing partial recovery',()=>{
    const data=fixture();data.variants.push({id:'variant-2',project:{version:99}});
    const raw=JSON.stringify(data);let writes=0;
    const store=createProjectStore(()=>({getItem:key=>key===projectStorageKey?raw:null,setItem(){writes++;}}));
    assert.equal(store.load().state,'blocked');assert.equal(writes,0);
});
test('YM-030 selected copies use fresh IDs, preserve active plan and cannot overflow',()=>{
    const source=fixture();
    source.variants.push({id:'variant-2',project:model.createProject()});
    source.nextVariantId=3;
    const ids=new Set(['variant-2']);
    const restored=variants.appendLayouts(null,source,ids);
    assert.equal(restored.activeId,'variant-3');
    restored.variants[0].project.name='Иное имя';
    assert.notEqual(source.variants[1].project.name,'Иное имя');
    const filled=fixture();
    while(filled.nextVariantId<=49) filled.variants.push({id:'variant-'+filled.nextVariantId++,project:model.createProject()});
    const result=variants.appendLayouts(filled,source,ids);
    assert.equal(result.variants.length,50);
    assert.equal(result.activeId,filled.activeId);
    assert.equal(filled.variants.length,49);
    assert.throws(()=>variants.appendLayouts(result,source,ids),/лимит/);
    assert.throws(()=>variants.appendLayouts(filled,source,new Set()),/Выберите/);
});
