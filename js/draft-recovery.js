// Only the departing document writes a draft. Applying or abandoning changes
// leaves nothing to recover, and opening another tab never offers a copied draft.
(() => {
    const key='yardmap.draft.v1';
    const byId=id=>document.getElementById(id);
    const dialog=byId('draft-recovery');
    const objectIds=[...basicFields,...assessmentObjectFields].map(name=>'object-'+name);
    const siteIds=[...assessmentValues().keys()];
    const workspace=()=>YardMap.serializeLayouts(currentLayouts(project));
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
        if(storageBlocked || !(objectPanelDirty || assessmentPanelDirty || plotSizeDirty || contourDirty) || !projectStore.isCurrent()) return;
        try {
            sessionStorage.setItem(key,JSON.stringify({
                workspace:workspace(),exactNumbers:true,
                object:objectPanelDirty ? {id:selectedId,values:read(objectIds),
                    field:draftField?.id,sidebar:propertyDraft?.values,quickField:propertyDraft?.lastField?.id} : null,
                site:assessmentPanelDirty ? {values:read(siteIds),field:lastAssessmentField} : null,
                size:plotSizeDirty ? {values:read(plotSizeIds),field:lastPlotSizeField} : null,
                contour:contourDirty ? contourSnapshot() : null
            }));
        } catch { remove(); }
    });
    function matches(data){
        if(!data || storageBlocked || !projectStore.isCurrent() || data.workspace!==workspace()) return false;
        const {object,site,size,contour}=data;
        return !!(object || site || size || contour) && (!site || valid(siteIds,site.values)) &&
            (!contour || validContourSnapshot(contour)) &&
            (!size || valid(plotSizeIds,size.values)) &&
            (!object || (project.objects.some(item=>item.id===object.id) && valid(objectIds,object.values) &&
            (!object.sidebar || (Array.isArray(object.sidebar) && object.sidebar.length===basicFields.length &&
                object.sidebar.every(value=>typeof value==='string')))));
    }
    function restore({object,site,size,contour}){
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
        else focusPlotSizeDraft();
    }
    try {
        const data=JSON.parse(sessionStorage.getItem(key));
        if(performance.getEntriesByType('navigation')[0]?.type!=='reload' || !matches(data)) return remove();
        pending=data;
    } catch { return remove(); }
    const scope=[pending.object && 'свойства объекта «'+project.objects.find(o=>o.id===pending.object.id).name+'»',
        pending.site && 'сведения участка',pending.size && 'размеры участка',
        pending.contour && 'контур участка'].filter(Boolean).join(' и ');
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
