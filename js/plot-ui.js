// Coordinates are in metres. Metadata belongs to the outgoing edge of each vertex.
let plotDraftIdentity=null, plotDraftSource=null, plotDraftRows=[], plotDraftCounter=1;
let contourBaseline='', contourField=null;
const contourKeys=['x','y','border','lanes','minimum'];
const contourSides=['north','east','south','west'];

function initialContour() {
    if(project.plot?.kind==='polygon') return project.plot.vertices;
    const w=project.plot?.width??20,h=project.plot?.length??35;
    return [[0,0],[w,0],[w,h],[0,h]].map(([x,y],i)=>({
        id:'vertex-'+(i+1),x,y,border:project.plot?.borders[contourSides[i]]||'',
        lanes:project.assessment.lanes[contourSides[i]],minimum:null
    }));
}
function contourValues() {
    return plotDraftRows.map(({id,fields})=>({id,...Object.fromEntries(
        contourKeys.map(key=>[key,fields[key].value])
    )}));
}
function contourSnapshot(){
    return {vertices:contourValues(),counter:plotDraftCounter,field:contourField};
}
function validContourSnapshot(data){
    const rows=data?.vertices;
    if(!Array.isArray(rows) || rows.length<3 || rows.length>100 ||
        !Number.isSafeInteger(data.counter) || data.counter<1 || data.counter>=Number.MAX_SAFE_INTEGER) return false;
    const original=new Set(initialContour().map(v=>v.id));
    if(data.counter<(project.plot?.nextVertexId??5)) return false;
    return rows.every(v=>v && typeof v.id==='string' &&
        (original.has(v.id) || (/^vertex-[1-9]\d*$/.test(v.id) && Number(v.id.slice(7))<data.counter)) &&
        contourKeys.every(key=>typeof v[key]==='string') &&
        (!v.border || Object.hasOwn(YardMap.borderLabels,v.border)) &&
        ['unknown','one','two'].includes(v.lanes)) && new Set(rows.map(v=>v.id)).size===rows.length;
}
function restoreContourDraft(data){
    plotDraftCounter=data.counter;
    drawPlotDraft(data.vertices);
    trackContour(data.field);
}
function focusContourDraft(){
    document.getElementById('plot-contour-panel').open=true;
    const field=plotDraftRows.flatMap(row=>Object.values(row.fields)).find(el=>el.id===contourField)
        || plotDraftRows[0].fields.x;
    field.focus?.({preventScroll:true});
    field.scrollIntoView?.({block:'center'});
}
function clearContourError(){
    const error=document.getElementById('plot-contour-error');
    error.textContent='';
    delete error.dataset.sizePending;
    document.getElementById('contour-links').replaceChildren();
    for(const {fields,back} of plotDraftRows){
        if(back.hidden)continue;
        back.hidden=true;
        for(const field of Object.values(fields)){
            field.removeAttribute?.('aria-invalid');
            field.removeAttribute?.('aria-describedby');
        }
    }
}
function focusContourError(){
    const error=document.getElementById('plot-contour-error');
    error.focus?.({preventScroll:true});
    document.getElementById('contour-feedback').scrollIntoView?.({block:'center'});
}
function showContourError(error){
    clearContourError();
    document.getElementById('plot-contour-panel').open=true;
    document.getElementById('plot-contour-error').textContent=error.message;
    for(const index of error.indices || []){
        const {fields,back}=plotDraftRows[index];
        back.hidden=false;
        for(const key of error.fields){
            fields[key].setAttribute('aria-invalid','true');
            fields[key].setAttribute('aria-describedby','plot-contour-error');
        }
        const link=document.createElement('button');
        link.type='button';
        link.textContent='Вершина '+(index+1);
        link.addEventListener('click',()=>{
            contourField=fields[error.fields[0]].id;
            focusContourDraft();
        });
        document.getElementById('contour-links').appendChild(link);
    }
    focusContourError();
}
function resetPlotContour() {
    plotDraftIdentity=project;
    plotDraftSource=JSON.stringify(initialContour());
    plotDraftCounter=project.plot?.nextVertexId??5;
    drawPlotDraft(initialContour());
    contourBaseline=JSON.stringify(contourValues());
    contourField=null;
    contourDirty=false;
    document.getElementById('contour-pending').hidden=true;
    clearContourError();
}
function trackContour(id){
    contourDirty=JSON.stringify(contourValues())!==contourBaseline;
    contourField=contourDirty?id:null;
    document.getElementById('contour-pending').hidden=!contourDirty;
    clearContourError();
    refreshDraftStatus();
}
function readPlotDraft() {
    return contourValues().map(v=>({...v,x:draftNumber(v.x),y:draftNumber(v.y),
        minimum:v.minimum.trim()?draftNumber(v.minimum):null}));
}
function updateContourLengths(){
    const vertices=readPlotDraft();
    plotDraftRows.forEach(({legend},i)=>{
        const a=vertices[i],b=vertices[(i+1)%vertices.length];
        const length=Math.hypot(b.x-a.x,b.y-a.y);
        legend.textContent='Вершина '+(i+1)+' → сторона '+(i+1)+': '+
            (Number.isFinite(length)?length.toFixed(2)+' м':'укажите координаты');
    });
}
function editVertices(index,insert){
    const values=contourValues();
    if(insert){
        const a=values[index],b=values[(index+1)%values.length];
        const middle=key=>{
            const value=(draftNumber(a[key])+draftNumber(b[key]))/2;
            return Number.isFinite(value)?String(value):'';
        };
        index++;
        values.splice(index,0,{id:'vertex-'+plotDraftCounter++,x:middle('x'),y:middle('y'),
            border:'',lanes:'unknown',minimum:''});
    } else values.splice(index,1);
    drawPlotDraft(values);
    trackContour(values[Math.min(index,values.length-1)].id+'-x');
}
function drawPlotDraft(vertices) {
    const list=document.getElementById('plot-vertices');
    list.replaceChildren();
    plotDraftRows=[];
    vertices.forEach((vertex,i)=>{
        const row=document.createElement('fieldset'),legend=document.createElement('legend');
        row.appendChild(legend);
        const fields={};
        const actions=document.createElement('div');
        actions.className='vertex-actions';
        const apply=document.createElement('input'),back=document.createElement('input');
        apply.type=back.type='button';
        apply.value='Применить контур';
        apply.addEventListener('click',applyPlotContour);
        back.value='К ошибке';
        back.hidden=true;
        back.addEventListener('click',focusContourError);
        actions.append(apply,back);
        for(const [key,title] of Object.entries({x:'X (м)',y:'Y (м)',border:'Соседство этой стороны',lanes:'Полосы дороги этой стороны',minimum:'Мой минимальный отступ (м)'})) {
            const label=document.createElement('label'),input=document.createElement(['border','lanes'].includes(key)?'select':'input');
            input.id=vertex.id+'-'+key;label.setAttribute('for',input.id);label.textContent=title;
            if(key==='border'||key==='lanes')for(const [value,name] of Object.entries(key==='border'?{'':'Неизвестно',...YardMap.borderLabels}:{unknown:'Неизвестно',one:'Одна',two:'Две'})) {const option=document.createElement('option');option.value=value;option.textContent=name;input.appendChild(option);}
            else {input.type='text';input.inputMode='decimal';}
            input.value=String(vertex[key]??'');
            fields[key]=input;
            row.append(label,input);
            if(key==='y')row.appendChild(actions);
            input.addEventListener('input',()=>{
                if(key==='x'||key==='y') updateContourLengths();
                trackContour(input.id);
            });
        }
        const insert=document.createElement('button');insert.type='button';insert.textContent='Добавить вершину после';insert.disabled=vertices.length>=100;
        insert.addEventListener('click',()=>editVertices(i,true));
        const remove=document.createElement('button');remove.type='button';remove.textContent='Удалить вершину';remove.disabled=vertices.length<=3;
        remove.addEventListener('click',()=>editVertices(i,false));
        row.append(insert,remove);
        list.appendChild(row);
        plotDraftRows.push({id:vertex.id,fields,legend,back});
    });
    updateContourLengths();
}
function renderPlotContour() {
    const source=initialContour();
    const serialized=JSON.stringify(source);
    if(plotDraftIdentity!==project || (!contourDirty && plotDraftSource!==serialized)) resetPlotContour();
    else if(contourDirty && project.plot?.kind!=='polygon' && plotDraftSource!==serialized){
        // Keep independently committed rectangle side settings unless this form also edited them.
        const old=JSON.parse(contourBaseline);
        source.forEach((v,i)=>{
            const row=plotDraftRows.find(r=>r.id===v.id);
            for(const key of ['border','lanes']){
                if(row && row.fields[key].value===old[i][key]) row.fields[key].value=v[key];
                old[i][key]=v[key];
            }
        });
        plotDraftSource=serialized;
        contourBaseline=JSON.stringify(old);
        trackContour(contourField);
    }
    for(const side of contourSides)document.getElementById(side+'-side').disabled=project.plot?.kind==='polygon';
}
function applyPlotContour() {
    if (plotSizeDirty && contourDirty) return choosePlotShape();
    if (plotSizeDirty) {
        const error=document.getElementById('plot-contour-error');
        error.dataset.sizePending='true';
        error.textContent='Чтобы применить контур, сначала сбросьте размеры в разделе «Участок и границы».';
        focusContourError();
        return;
    }
    if (!deferForDraft(applyPlotContour)) commitPlotContour();
}
function commitPlotContour(){
    try {
        cancelDrag();stopPan();
        YardMap.setPolygon(project,readPlotDraft(),plotDraftCounter);
    } catch(error) {
        showContourError(error);
        return false;
    }
    resetPlotContour();
    renderer.focusedCheck=null;
    syncProjectFields();
    render();saveCommittedProject();returnToPlan();
    return true;
}
document.getElementById('apply-plot-contour').addEventListener('click',applyPlotContour);
document.getElementById('reset-plot-contour').addEventListener('click',()=>{
    resetPlotContour();
    refreshDraftStatus();
});
renderPlotContour();render();
