// These controls edit the same model/history/storage as geometry controls.
function assessmentField(id) { return document.getElementById(id); }
function optionalAssessmentNumber(id) { const v=assessmentField(id).value;return v.trim()===''?null:draftNumber(v); }
const assessmentObjectFields=['tree-class','septic-kind','ownership','purpose','standalone','measurement','height','drainage','attached-to',
    'projection-left','projection-right','projection-top','projection-bottom','windows-known'];
let assessmentProjectIdentity=null;
const assessmentSides=['north','east','south','west'];
const roadField=assessmentField('assessment-local-road');
let lastAssessmentField=null;
function assessmentValues(){
    const c=project.assessment;
    return new Map([
        ['assessment-territory',c.territory],['assessment-sewer',c.sewer],
        ['assessment-local-road',c.localRoadMinimum],
        ...assessmentSides.map(side=>['assessment-lanes-'+side,c.lanes[side]])
    ]);
}
function changedAssessmentFields(){
    return [...assessmentValues()].filter(([id,value])=>{
        const field=assessmentField(id);
        return field===roadField ? optionalAssessmentNumber(id)!==value :
            field.value!==value;
    }).map(([id])=>id);
}
function updateAssessmentDraft(field){
    const changed=changedAssessmentFields();
    if(field===roadField || !changed.includes(roadField.id)){
        roadField.setAttribute('aria-invalid','false');
        assessmentField('assessment-error').textContent='';
    }
    if(field) lastAssessmentField=field.id;
    if(!changed.includes(lastAssessmentField)) lastAssessmentField=changed[0];
    assessmentPanelDirty=changed.length>0;
    assessmentField('assessment-pending').hidden=!assessmentPanelDirty;
    assessmentField('assessment-reset').hidden=!assessmentPanelDirty;
    refreshDraftStatus();
}
function focusAssessmentDraft(){
    openPanel('assessment-panel',lastAssessmentField || 'assessment-territory');
}
function discardAssessmentDraft(){
    assessmentPanelDirty=false;
    renderAssessmentControls();
    updateAssessmentDraft();
}
for(const key of assessmentObjectFields) {
    const field=assessmentField('object-'+key);
    for(const event of ['input','change']) field.addEventListener(event,()=>trackObjectDraft(field));
}
for(const id of assessmentValues().keys()){
    const field=assessmentField(id);
    for(const event of ['input','change']) field.addEventListener(event,()=>updateAssessmentDraft(field));
}
assessmentField('assessment-reset').addEventListener('click',discardAssessmentDraft);
assessmentField('apply-assessment').addEventListener('click',applyAssessmentSettings);
const constraintNumbers=['x1','y1','x2','y2','minimum'];
const constraintIds=['kind','name',...constraintNumbers].map(key=>'constraint-'+key);
let lastConstraintField=null;
function constraintLabel(){
    const name=assessmentField('constraint-name').value.trim();
    return 'Линия ограничения'+(name?' «'+name+'»':'');
}
function focusConstraintDraft(){
    openPanel('constraint-panel',lastConstraintField || 'constraint-name');
}
function trackConstraintDraft(id){
    const changed=constraintIds.filter(key=>assessmentField(key).value!==(key==='constraint-kind'?'redline':''));
    lastConstraintField=changed.includes(id)?id:changed[0];
    constraintDirty=changed.length>0;
    assessmentField('add-constraint').disabled=!constraintDirty;
    assessmentField('constraint-pending').hidden=!constraintDirty;
    assessmentField('constraint-error').textContent='';
    for(const key of constraintIds) assessmentField(key).setAttribute('aria-invalid','false');
    refreshDraftStatus();
}
function resetConstraintDraft(){
    for(const id of constraintIds)assessmentField(id).value=id==='constraint-kind'?'redline':'';
    trackConstraintDraft();
}
for(const id of constraintIds){
    assessmentField(id).addEventListener('input',()=>trackConstraintDraft(id));
}
assessmentField('constraint-reset').addEventListener('click',resetConstraintDraft);
assessmentField('add-constraint').addEventListener('click',addAssessmentConstraint);
assessmentField('add-window').addEventListener('click',function addWindow(){
    if (deferForDraft(addWindow)) return;
    editSelectedObject(o=>{
        const x=assessmentField('window-x').value,y=assessmentField('window-y').value;
        if(!x.trim()||!y.trim())throw new Error('Укажите X и Y окна.');
        const a=readObjectAssessment();a.windows=[...(a.windows??[]),{x:Number(x),y:Number(y)}];
        YardMap.updateObject(project,o.id,{assessment:a});
    });
});
assessmentField('rule-filter').addEventListener('change',()=>{
    // Filtering does not change geometry. A full render would cancel the active tool.
    renderer.renderPlacementReport(project,renderer.analysis);
});
function readObjectAssessment() {
    const a=YardMap.objectAssessment(selectedObject()?.assessment);
    for(const key of ['ownership','purpose','standalone','measurement','drainage'])a[key]=assessmentField('object-'+key).value;
    if(selectedObject()?.type==='tree')a.treeClass=assessmentField('object-tree-class').value;
    if(selectedObject()?.type==='septic')a.septicKind=assessmentField('object-septic-kind').value;
    a.height=optionalAssessmentNumber('object-height');
    a.projections=Object.fromEntries(['left','right','top','bottom'].map(s=>[s,optionalAssessmentNumber('object-projection-'+s)]));
    a.attachedTo=assessmentField('object-attached-to').value||null;
    a.windows=assessmentField('object-windows-known').checked?(a.windows??[]):null;
    return YardMap.objectAssessment(a);
}
checksDialog.addEventListener('focusin',event=>{
    const side=event.target.closest('li')?.dataset.boundary;
    const labels={left:'Западная сторона',right:'Восточная сторона',top:'Северная сторона',bottom:'Южная сторона'};
    assessmentField('check-side').textContent=labels[side] || '';
});

// The rule can change when a boundary becomes a road. Keep the same side
// even if the previous check no longer exists.
function resumeObjectChecks(opener,previousTop) {
    const old=opener.closest('li');
    const cards=()=>Array.from(checksDialog.querySelectorAll('#check-incomplete li'))
        .filter(item=>item.querySelector('.check-action'));
    const index=cards().indexOf(old);
    const fieldIndex=Array.from(old.querySelectorAll('.check-action')).indexOf(opener);
    renderer.renderObjectChecks(project,selectedId);
    const current=cards();
    const same=current.find(item=>item.dataset.check===old.dataset.check);
    const boundary=old.dataset.boundary;
    const partner=old.dataset.partner;
    const related=same || (boundary && current.find(item=>item.dataset.boundary===boundary)) ||
        (partner && current.find(item=>item.dataset.partner===partner));
    assessmentField('check-result').textContent='Проверки обновлены';
    if(partner && !related) {
        const overlap=Array.from(checksDialog.querySelectorAll('#check-overlaps li'))
            .find(item=>item.dataset.partner===partner);
        if(overlap) return focusCheckAction(overlap,previousTop);
        return assessmentField('return-to-object').focus({preventScroll:true});
    }
    const card=related || current[index] || current.at(-1);
    if(!card){
        assessmentField('return-to-object').focus({preventScroll:true});
        return;
    }
    const actions=Array.from(card.querySelectorAll('.check-action'));
    const lanes=actions.find(button=>button.dataset.field.startsWith('assessment-lanes-'));
    const target=(related && opener.dataset.field.endsWith('-side') && lanes) ||
        (same && actions[fieldIndex]) || actions[0];
    focusCheckAction(target,previousTop);
}

function focusCheckAction(target,previousTop=0) {
    target.focus({preventScroll:true});
    // Keep the new action near the old one, clear of the sticky controls.
    const top=checksDialog.querySelector('header').getBoundingClientRect().bottom+7;
    const rect=target.getBoundingClientRect();
    const bottom=checksDialog.querySelector('footer').getBoundingClientRect().top-rect.height-7;
    checksDialog.scrollTop+=rect.top-Math.max(top,Math.min(previousTop,bottom));
}

// Edit only the requested values. Other unsaved sidebar inputs stay in their panels.
function editCheckFields(name,ids,opener,object=selectedObject()) {
    const previousTop=opener.getBoundingClientRect().top;
    const dialog=assessmentField('check-editor');
    const form=dialog.querySelector('form');
    const host=assessmentField('check-fields');
    const error=dialog.querySelector('[role=alert]');
    const isObject=ids[0].startsWith('object-');
    const isBorder=ids[0].endsWith('-side');
    const data=isObject ? object.assessment : isBorder ? project.plot.borders : project.assessment;
    const keyFor=id=>id.replace(/^(object|assessment)-/,'').replace(/-side$/,'')
        .replace('local-road','localRoadMinimum').replace('tree-class','treeClass').replace('septic-kind','septicKind');
    assessmentField('check-editor-title').textContent=name;
    error.textContent='';
    host.replaceChildren();
    const fields=ids.map(id=>{
        const source=assessmentField(id);
        const input=source.cloneNode(true);
        if(id==='object-purpose') fillPurposeOptions(input,object.type);
        input.id='check-'+id;
        const label=document.createElement('label');
        label.htmlFor=input.id;
        label.textContent=source.labels[0]?.textContent || source.previousElementSibling.textContent;
        const [key,side]=keyFor(id).replace('projection-','projections-').split('-');
        const original=side ? data[key][side] : data[key];
        input.value=original??'';
        if(source.inputMode==='decimal') {
            input.type='number';
            input.step='any';
            input.min='0';
        }
        host.append(label,input);
        return {source,input,key,side,original};
    });
    form.onsubmit=event=>{
        event.preventDefault();
        const next={...data};
        const changed=[];
        for(const field of fields) {
            const {input,key,side,original}=field;
            const value=input.type==='number' ? (input.value===''?null:input.valueAsNumber) : input.value;
            if(value===original) continue;
            if(side) next[key]={...next[key],[side]:value};
            else next[key]=value;
            changed.push(field);
        }
        if(!changed.length) return dialog.close();
        try {
            if(isObject) YardMap.updateObject(project,object.id,{assessment:next});
            else if(isBorder) YardMap.setBorder(project,fields[0].key,fields[0].input.value);
            else project.assessment=YardMap.projectAssessment(next);
        } catch(e) {
            error.textContent=e.message;
            return;
        }
        if(!isObject || object.id===selectedId)
            for(const {source,input} of changed) source.value=input.value;
        if(!isObject && !isBorder) updateAssessmentDraft();
        render();
        saveCommittedProject();
        dialog.close();
        resumeObjectChecks(opener,previousTop);
    };
    opener.focus({preventScroll:true});
    dialog.showModal();
    fields[0].input.focus();
}
const checkEditor=assessmentField('check-editor');
checkEditor.addEventListener('keydown',event=>event.stopPropagation());
assessmentField('cancel-check-edit').addEventListener('click',()=>checkEditor.close());

function applyAssessmentSettings() {
    cancelDrag();stopPan();
    try {
        if(Number.isNaN(optionalAssessmentNumber(roadField.id))) throw new Error('Местный отступ: введите число или оставьте поле пустым.');
        project.assessment=YardMap.projectAssessment({...project.assessment,
            territory:assessmentField('assessment-territory').value,sewer:assessmentField('assessment-sewer').value,
            localRoadMinimum:optionalAssessmentNumber('assessment-local-road'),
            lanes:Object.fromEntries(assessmentSides.map(s=>[s,assessmentField('assessment-lanes-'+s).value]))});
    }catch(e){
        assessmentField('assessment-error').textContent=e.message;
        roadField.setAttribute('aria-invalid','true');
        openPanel('assessment-panel','assessment-local-road');
        return false;
    }
    updateAssessmentDraft();
    render();saveCommittedProject();
    return true;
}
function addAssessmentConstraint() {
    if(!project.plot){assessmentField('constraint-error').textContent='Сначала создайте участок.';focusConstraintDraft();return false;}
    cancelDrag();stopPan();
    let invalid='constraint-name';
    try {
        const lines=project.assessment.constraints;
        let number=1;while(lines.some(l=>l.id==='line-'+number))number++;
        const line={id:'line-'+number,kind:assessmentField('constraint-kind').value,name:assessmentField('constraint-name').value};
        if(!line.name.trim())throw new Error('Укажите название линии.');
        for(const k of constraintNumbers) {
            invalid='constraint-'+k;
            line[k]=draftNumber(assessmentField(invalid).value);
            if(!Number.isFinite(line[k]))throw new Error('Укажите все координаты и отступ линии числами.');
        }
        if(line.x1===line.x2 && line.y1===line.y2)invalid='constraint-x2';
        if(lines.length>=100)invalid=null;
        project.assessment=YardMap.projectAssessment({...project.assessment,constraints:[...lines,line]});
    }catch(e){
        assessmentField('constraint-error').textContent=e.message;
        lastConstraintField=invalid;
        if(invalid)assessmentField(invalid).setAttribute('aria-invalid','true');
        focusConstraintDraft();
        return false;
    }
    resetConstraintDraft();
    render();saveCommittedProject();
    return true;
}
function fillPurposeOptions(purpose,type) {
    const allowed=YardMap.purposesForType(type);
    const labels={unknown:'Неизвестно',house:'Садовый / жилой дом',outbuilding:'Хозяйственная постройка',poultry:'Птица / кролики',outdoor_toilet:'Надворный туалет',biotoilet:'Биотуалет',bath:'Баня / сауна',shower:'Душ',well:'Колодец',garage:'Гараж',carport:'Навес для автомобиля',open_parking:'Открытая стоянка',veranda:'Веранда',tree:'Дерево / кустарник',septic:'Система стоков',compost:'Компост',zone:'Зона / дорожка',infrastructure:'Линия / ворота'};
    purpose.replaceChildren();for(const value of allowed){const option=document.createElement('option');option.value=value;option.textContent=labels[value];purpose.appendChild(option);}
}
function renderAssessmentControls() {
    if(assessmentProjectIdentity!==project){
        assessmentPanelDirty=false;assessmentProjectIdentity=project;renderer.focusedCheck=null;
        resetConstraintDraft();
    }
    const c=project.assessment;
    if(!assessmentPanelDirty) {
        for(const [id,value] of assessmentValues()) assessmentField(id).value=value??'';
    }
    const list=assessmentField('constraint-list');list.replaceChildren();
    for(const line of c.constraints) {
        const li=document.createElement('li'),button=document.createElement('button');button.type='button';
        li.textContent=`${line.name}: (${line.x1}; ${line.y1}) → (${line.x2}; ${line.y2}), мой отступ ${line.minimum} м. `;
        button.textContent='Удалить линию';button.addEventListener('click',()=>{
            cancelDrag();stopPan();project.assessment.constraints=project.assessment.constraints.filter(l=>l.id!==line.id);render();saveCommittedProject();
        });li.appendChild(button);list.appendChild(li);
    }
    const o=selectedObject();if(!o)return;
    for(const [key,type] of [['tree-class','tree'],['septic-kind','septic']]){assessmentField('object-'+key).hidden=o.type!==type;assessmentField('object-'+key+'-label').hidden=o.type!==type;}
    if(!objectPanelDirty) {
        const a=o.assessment;
        fillPurposeOptions(assessmentField('object-purpose'),o.type);
        assessmentField('object-tree-class').value=a.treeClass??'unknown';assessmentField('object-septic-kind').value=a.septicKind??'unknown';
        for(const k of ['ownership','purpose','standalone','measurement','drainage'])assessmentField('object-'+k).value=a[k];
        assessmentField('object-height').value=a.height===null?'':String(a.height);
        for(const s of ['left','right','top','bottom'])assessmentField('object-projection-'+s).value=a.projections[s]===null?'':String(a.projections[s]);
        const select=assessmentField('object-attached-to');select.replaceChildren();
        const none=document.createElement('option');none.value='';none.textContent='Связь не задана';select.appendChild(none);
        for(const other of project.objects)if(other.id!==o.id&&!other.geometry){const option=document.createElement('option');option.value=other.id;option.textContent=other.name;select.appendChild(option);}
        select.value=a.attachedTo||'';
        assessmentField('object-windows-known').checked=a.windows!==null;
    }
    const windows=assessmentField('window-list');windows.replaceChildren();
    for(const [index,w] of (o.assessment.windows??[]).entries()) {
        const li=document.createElement('li'),button=document.createElement('button');button.type='button';li.textContent=`Окно ${index+1}: ${w.x}; ${w.y} м. `;
        button.textContent='Удалить окно';
        button.addEventListener('click',function removeWindow(){
            if (deferForDraft(removeWindow)) return;
            editSelectedObject(current=>YardMap.updateObject(project,current.id,{
                assessment:{...current.assessment,windows:current.assessment.windows?.filter((_,i)=>i!==index)??null}
            }));
        });
        li.appendChild(button);windows.appendChild(li);
    }
}
function focusPlacementCheck(c) {
    if (deferForDraft(()=>focusPlacementCheck(c))) return;
    cancelDrag();stopPan();objectPanelDirty=false;objectPanelId=null;renderer.focusedCheck=c;
    selectedId=c.objectIds[0]??null;assessmentField('object-panel').open=true;
    const objects=project.objects.filter(o=>c.objectIds.includes(o.id)&&o.status==='placed');
    const points=objects.flatMap(o=>{const r=YardMap.objectRect(o);return [{x:r.left,y:r.top},{x:r.right,y:r.bottom}];});
    const line=project.assessment.constraints.find(l=>l.id===c.lineId);
    const edge=project.plot&&YardMap.plotEdges(project.plot).find(e=>e.id===c.edgeId);
    if(edge)points.push(edge.a,edge.b);
    if(line)points.push({x:line.x1,y:line.y1},{x:line.x2,y:line.y2});
    if(c.side&&objects[0]){
        const r=YardMap.objectRect(objects[0]),centre={x:(r.left+r.right)/2,y:(r.top+r.bottom)/2};
        points.push({...centre,...(c.side==='left'?{x:0}:c.side==='right'?{x:project.plot.width}:c.side==='top'?{y:0}:{y:project.plot.length})});
    }
    if(points.length&&project.plot) {
        const left=Math.min(...points.map(p=>p.x)),right=Math.max(...points.map(p=>p.x));
        const top=Math.min(...points.map(p=>p.y)),bottom=Math.max(...points.map(p=>p.y));
        viewState.panX=0;viewState.panY=0;
        const base=YardMap.overview(project.plot,plotContainer.clientWidth,plotContainer.clientHeight);
        viewState.zoom=Math.max(.25,Math.min(8,Math.min((plotContainer.clientWidth-80)/Math.max(1,right-left),(plotContainer.clientHeight-80)/Math.max(1,bottom-top))/base.scale));
        const next=YardMap.viewForPlot(project.plot,plotContainer.clientWidth,plotContainer.clientHeight,viewState);
        const centre=YardMap.toScreen({x:(left+right)/2,y:(top+bottom)/2},next);
        viewState.panX+=plotContainer.clientWidth/2-centre.x;viewState.panY+=plotContainer.clientHeight/2-centre.y;
    }
    render();plotContainer.scrollIntoView?.({block:'center'});
    assessmentField('interaction-status').textContent=`Выбрана проверка: ${c.title}. ${c.missing.join(', ')}`;
}
renderAssessmentControls();render();
