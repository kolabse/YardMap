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

    // Number inputs expose an empty value during incomplete edits such as "1e".
    document.addEventListener('beforeinput',event=>{
        const field=event.target;
        if(field.type!=='number' || (!objectIds.includes(field.id) && field!==roadField)) return;
        const previous=field.validity.badInput ? unfinishedNumbers.get(field)||'' : field.value;
        if(event.data) unfinishedNumbers.set(field,previous+event.data);
        else if(event.inputType==='deleteContentBackward') unfinishedNumbers.set(field,previous.slice(0,-1));
    });
    document.addEventListener('input',event=>{
        const field=event.target;
        if(field.dataset?.unfinished && (!field.value || /^-?(?:\d+|\d*\.\d+)(?:e[+-]?\d+)?$/i.test(field.value)))
            resetNumberInputs([field.id]);
    },true);
    function read(ids){
        return Object.fromEntries(ids.map(id=>[id,draftValue(byId(id))]));
    }
    function fill(ids,values){
        for(const id of ids) setDraftValue(byId(id),values[id]);
    }
    function valid(ids,values){
        return values && ids.every(id=>typeof values[id]===(byId(id).type==='checkbox'?'boolean':'string'));
    }
    window.addEventListener('pagehide',()=>{
        if(pending) return;
        remove();
        if(storageBlocked || !(objectPanelDirty || assessmentPanelDirty) || !projectStore.isCurrent()) return;
        try {
            sessionStorage.setItem(key,JSON.stringify({
                workspace:workspace(),
                object:objectPanelDirty ? {id:selectedId,values:read(objectIds),
                    field:draftField?.id,sidebar:propertyDraft?.values,quickField:propertyDraft?.lastField?.id} : null,
                site:assessmentPanelDirty ? {values:read(siteIds),field:lastAssessmentField} : null
            }));
        } catch { remove(); }
    });
    function matches(data){
        if(!data || storageBlocked || !projectStore.isCurrent() || data.workspace!==workspace()) return false;
        const {object,site}=data;
        return !!(object || site) && (!site || valid(siteIds,site.values)) &&
            (!object || (project.objects.some(item=>item.id===object.id) && valid(objectIds,object.values) &&
            (!object.sidebar || (Array.isArray(object.sidebar) && object.sidebar.length===basicFields.length &&
                object.sidebar.every(value=>typeof value==='string')))));
    }
    function restore({object,site}){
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
        else focusAssessmentDraft();
    }
    try {
        const data=JSON.parse(sessionStorage.getItem(key));
        if(performance.getEntriesByType('navigation')[0]?.type!=='reload' || !matches(data)) return remove();
        pending=data;
    } catch { return remove(); }
    const scope=[pending.object && 'свойства объекта «'+project.objects.find(o=>o.id===pending.object.id).name+'»',
        pending.site && 'сведения участка'].filter(Boolean).join(' и ');
    byId('recovery-description').textContent='Вернуть в форму '+scope+'? План изменится только после применения правок.';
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
