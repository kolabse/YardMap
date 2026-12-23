// Only the departing document writes a draft. Applying or abandoning changes
// leaves nothing to recover, and opening another tab never offers a copied draft.
(() => {
    const key='yardmap.draft.v1';
    const byId=id=>document.getElementById(id);
    const dialog=byId('draft-recovery');
    const objectIds=[...basicFields,...assessmentObjectFields].map(name=>'object-'+name);
    const siteIds=[...assessmentValues().keys()];
    // pagehide is synchronous. Keep image fingerprints, never a second copy of the pixels.
    function imageStamp(url){
        let a=2166136261,b=5381;
        for(let i=0;i<url.length;i++){
            const c=url.charCodeAt(i);
            a=Math.imul(a^c,16777619);
            b=Math.imul(b,33)^c;
        }
        return [url.length,a,b];
    }
    function workspace(legacy=false){
        const serialized=YardMap.serializeLayouts(currentLayouts(project));
        if(legacy || !serialized.includes('data:image/')) return serialized;
        const data=JSON.parse(serialized);
        for(const {project} of data.variants){
            const image=project.background;
            if(image?.dataUrl) image.dataUrl=imageStamp(image.dataUrl);
        }
        return JSON.stringify(data);
    }
    const remove=()=>{try {sessionStorage.removeItem(key);} catch {}};
    let pending=null;
    // Older versions guessed badInput from keystrokes, without knowing the selection.
    function uncertain(id,value){
        return byId(id).inputMode==='decimal' && value!=='' && !Number.isFinite(draftNumber(value));
    }

    function read(ids){
        return Object.fromEntries(ids.map(id=>[id,draftValue(byId(id))]));
    }
    function fill(ids,values){
        for(const id of ids) {
            if(exactNumbers || !uncertain(id,values[id])) setDraftValue(byId(id),values[id]);
        }
    }
    function valid(ids,values){
        return values && ids.every(id=>typeof values[id]===(byId(id).type==='checkbox'?'boolean':'string'));
    }
    window.addEventListener('pagehide',()=>{
        if(pending) return;
        remove();
        if(storageBlocked || !(objectPanelDirty || assessmentPanelDirty || plotSizeDirty || contourDirty || backgroundDirty || constraintDirty) || !projectStore.isCurrent()) return;
        try {
            sessionStorage.setItem(key,JSON.stringify({
                workspace:workspace(),exactNumbers:true,
                object:objectPanelDirty ? {id:selectedId,values:read(objectIds),
                    field:draftField?.id,sidebar:propertyDraft?.values,quickField:propertyDraft?.lastField?.id} : null,
                site:assessmentPanelDirty ? {values:read(siteIds),field:lastAssessmentField} : null,
                line:constraintDirty ? {values:read(constraintIds),field:lastConstraintField,variant:layouts.activeId} : null,
                size:plotSizeDirty ? {values:read(plotSizeIds),field:lastPlotSizeField} : null,
                background:backgroundDirty ? {values:read(backgroundIds),field:lastBackgroundField,point:calibrationPointIndex} : null,
                contour:contourDirty ? contourSnapshot() : null
            }));
        } catch { remove(); }
    });
    function matches(data){
        if(!data || storageBlocked || !projectStore.isCurrent()) return false;
        // Earlier drafts stored the full workspace, including embedded images.
        if(data.workspace!==workspace() && (Object.hasOwn(data,'background') || data.workspace!==workspace(true))) return false;
        const {object,site,size,contour,background,line}=data;
        return !!(object || site || size || contour || background || line) &&
            (!line || (line.variant===layouts.activeId && valid(constraintIds,line.values) &&
                [...byId('constraint-kind').options].some(o=>o.value===line.values['constraint-kind']) &&
                line.values['constraint-name'].length<=200)) &&
            (!background || (project.background && valid(backgroundIds,background.values) &&
                Number.isSafeInteger(background.point) && background.point>=0)) && (!site || valid(siteIds,site.values)) &&
            (!contour || validContourSnapshot(contour)) &&
            (!size || valid(plotSizeIds,size.values)) &&
            (!object || (project.objects.some(item=>item.id===object.id) && valid(objectIds,object.values) &&
            (!object.sidebar || (Array.isArray(object.sidebar) && object.sidebar.length===basicFields.length &&
                object.sidebar.every(value=>typeof value==='string')))));
    }
    function restore({object,site,size,contour,background,line}){
        if(line){
            fill(constraintIds,line.values);
            trackConstraintDraft(line.field);
        }
        if(background){
            fill(backgroundIds,background.values);
            calibrationPointIndex=background.point;
            trackBackgroundDraft(background.field);
        }
        if(contour) restoreContourDraft(contour);
        if(size){
            fill(plotSizeIds,size.values);
            trackPlotSize(size.field);
        }
        if(object){
            selectObject(object.id,true);
            const values={...object.values};
            object.sidebar?.forEach((value,i)=>{values['object-'+basicFields[i]]=value;});
            fill(objectIds,values);
            updatePositionInputs();
            trackObjectDraft(byId(objectIds.includes(object.field)?object.field:'object-name'));
        }
        if(site){
            fill(siteIds,site.values);
            updateAssessmentDraft(siteIds.includes(site.field)?byId(site.field):null);
        }
        if(object?.sidebar){
            propertiesButton.click();
            const ids=objectIds.slice(0,basicFields.length);
            fill(ids,object.values);
            updatePositionInputs();
            const field=byId(ids.includes(object.quickField)?object.quickField:'object-name');
            trackObjectDraft(field);
            field.focus();
        } else if(object) focusDraftField();
        else if(site) focusAssessmentDraft();
        else if(contour) focusContourDraft();
        else if(size) focusPlotSizeDraft();
        else if(line) focusConstraintDraft();
        else focusBackgroundDraft();
    }
    try {
        const data=JSON.parse(sessionStorage.getItem(key));
        if(performance.getEntriesByType('navigation')[0]?.type!=='reload' || !matches(data)) return remove();
        pending=data;
    } catch { return remove(); }
    const scope=[pending.object && 'свойства объекта '+draftObjectLabel(project.objects.find(o=>o.id===pending.object.id)),
        pending.site && 'сведения участка',pending.size && 'размеры участка',
        pending.line && 'линию ограничения',
        pending.background && 'настройки подложки',pending.contour && 'контур участка'].filter(Boolean).join(' и ');
    const {exactNumbers,object,site}=pending;
    const retry=exactNumbers ? [] : [...objectIds,...siteIds].filter((id,i)=>{
        const value=object?.values[id] ?? site?.values[id];
        const prior=object?.sidebar?.[i];
        return (value!==undefined && uncertain(id,value)) || (prior!==undefined && uncertain(id,prior));
    });
    const labels=retry.map(id=>'«'+byId(id).labels[0].textContent+'»');
    const warning=labels.length ? ' В старом черновике не удалось прочитать число. Введите повторно '+labels.join(', ')+'.' : '';
    byId('recovery-description').textContent='Вернуть в форму '+scope+'? План изменится только после применения правок.'+warning;
    function finish(accept){
        const data=pending;
        pending=null;
        remove();
        dialog.close();
        if(!accept) return;
        if(matches(data)) restore(data);
        else setSaveStatus('conflict','Сохранённый план изменился. Черновик не восстановлен. Обновите страницу.');
    }
    byId('restore-draft').onclick=()=>finish(true);
    byId('discard-draft').onclick=()=>finish(false);
    dialog.oncancel=event=>event.preventDefault();
    dialog.showModal();
})();
