(() => {
    const key='yardmap.draft.v1';
    const byId=getEl;
    const dialog=byId('draft-recovery');
    const objectIds=[...basicFields,...assessmentObjectFields].map(name=>'object-'+name);
    const siteIds=[...assessmentValues().keys()];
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
    const separateKey='yardmap.separate.v1';
    const warning=byId('draft-storage-warning');
    let entries=[], unavailable=false;
    function readEntries(){
        try {
            const raw=sessionStorage.getItem(separateKey)||'[]';
            if(raw===JSON.stringify(entries)) return;
            const saved=JSON.parse(raw);
            if(!Array.isArray(saved)) throw Error();
            confirm.close();
            byId('entry-review').close();
            entries=saved;
            showEntries();
        } catch { unavailable=true; warning.hidden=false; }
    }
    const missing='Нет данных';
    const fields=(ids,values)=>Object.fromEntries(ids.map((id,i)=>[id,values[i]]));
    function display(field,value){
        if(value===undefined) return missing;
        if(typeof value==='boolean') return value?'Да':'Нет';
        if(field?.options) return [...field.options].find(o=>o.value===value)?.text || missing;
        return value || 'Пусто';
    }
    function describe(entry){
        const card=byId('separate-changes'), source=entry.source, lines=[];
        card.replaceChildren();
        function add(tag,text){
            const node=document.createElement(tag);
            node.textContent=text;
            card.append(node);
            return node;
        }
        add('h3',source?.variant || entry.name);
        add('small',source?.time ? new Date(source.time).toLocaleString('ru-RU') : 'Дата и время — '+missing);
        function section(title,values,before={},vertex=false){
            if(!values) return;
            lines.push(title);
            let first=true;
            for(const [id,value] of Object.entries(values)){
                if(id==='id' || source?.skip?.includes(id)) continue;
                const field=vertex ? plotDraftRows[0]?.fields[id] : byId(id);
                const label=source?.labels?.[id] || field?.labels?.[0]?.textContent.trim().replace(/:$/,'') ||
                    ({x:'X (м)',y:'Y (м)',border:'Соседство',lanes:'Полосы',minimum:'Отступ (м)'})[id] || 'Поле';
                const old=before[id];
                const format=v=>source?.options?.[id]?.[v] ??
                    (id==='object-attached-to' && v ? missing : display(field,v));
                const after=format(value);
                lines.push(label+' — '+after);
                if(old===value) continue;
                if(first) add('h3',title);
                first=false;
                const row=add('p',label);
                const next=document.createElement('b');
                next.textContent=after;
                row.append(document.createElement('br'),format(old)+' → ',next);
            }
        }
        if(entry.rename!=null) section('Название варианта',{'project-name':entry.rename},{'project-name':entry.name});
        section(source?.object || 'Объект — '+missing,entry.object?.values,source?.before);
        if(entry.object?.sidebar) section('До открытия быстрых свойств',
            fields(objectIds.slice(0,basicFields.length),entry.object.sidebar),source?.before);
        section('Сведения участка',entry.site?.values,source?.site);
        section('Размеры участка',entry.size?.values,source?.size);
        section('Линия ограничения',entry.line?.values,source?.line);
        section('Подложка',entry.background?.values,source?.background);
        const vertices=entry.contour?.vertices || [];
        vertices.forEach((row,i)=>section('Вершина '+(i+1),row,
            source?.vertices?.find(v=>v.id===row.id),true));
        source?.vertices?.forEach((v,i)=>{
            if(!vertices.some(row=>row.id===v.id)) add('p','Удалена вершина №'+(i+1));
        });
        return lines.join('\n');
    }
    const picker=byId('separate-select'), confirm=byId('separate-confirm'), error=byId('separate-error');
    picker.onchange=()=>{
        byId('entry-result').textContent='';
        byId('separate-values').value=describe(entries[picker.selectedIndex]);
    };
    function showEntries(index=0){
        byId('separate-draft').hidden=!entries.length;
        byId('separate-count').textContent=entries.length;
        picker.replaceChildren(...entries.map((entry,i)=>new Option('№'+(i+1)+' · '+entry.name)));
        picker.selectedIndex=Math.min(index,entries.length-1);
        if(entries.length) picker.onchange();
        else {
            byId('separate-values').value='';
            byId('separate-changes').replaceChildren();
        }
    }
    byId('download-separate').onclick=()=>downloadJson(JSON.stringify(entries,null,2),'yardmap-input.json');
    const review=byId('review-entry'), result=byId('entry-result');
    review.onclick=()=>{
        result.textContent='';
        const current=()=>entries[picker.selectedIndex];
        const open=()=>YardMap.reviewEntry(current(),{byId,display,workspace,imageStamp,objectIds,siteIds,current});
        if(YardMap.reviewEntry) return open();
        review.disabled=true;
        loadPanel('entry-script',()=>{review.disabled=false;open();},
            ()=>{review.disabled=false;result.textContent=result.dataset.loadError;});
    };
    function ask(all){
        const index=picker.selectedIndex;
        if(index<0 || confirm.open) return;
        error.hidden=true;
        byId('separate-question').textContent=all ? 'Удалить все записи ('+entries.length+')?' :
            'Удалить запись '+picker.options[index].text+'?';
        confirm.returnValue='';
        confirm.onclose=()=>{
            if(confirm.returnValue!=='delete') return;
            const next=all ? [] : entries.filter((_,i)=>i!==index);
            try {
                if(next.length) sessionStorage.setItem(separateKey,JSON.stringify(next));
                else sessionStorage.removeItem(separateKey);
            } catch { error.hidden=false; return; }
            entries=next;
            showEntries(index);
            (entries.length ? picker : viewAnchor()).focus();
        };
        confirm.showModal();
    }
    byId('discard-entry').onclick=()=>ask(false);
    byId('discard-separate').onclick=()=>ask(true);
    function detached({name,rename,variant,object,site,line,size,background,contour,source}){
        return {name,rename,variant,object,site,line,size,background,contour,source};
    }
    function keepSeparate(data){
        entries.push(detached(data));
        showEntries();
        try { sessionStorage.setItem(separateKey,JSON.stringify(entries)); }
        catch { unavailable=true; warning.hidden=false; }
    }
    function capture(){
        if(!hasDraft()) return null;
        const source={time:Date.now(),variant:'Вариант №'+variantLabel(),hasPlot:!!project.plot,projectId:activeVariant().projectId};
        if(objectPanelDirty){
            source.object='Объект '+draftObjectLabel(selectedObject());
            source.type=selectedObject().type;
            source.before=fields(objectIds,JSON.parse(originalFields));
            source.skip=objectIds.filter(id=>byId(id).hidden || byId(id).disabled);
            source.labels=Object.fromEntries(objectIds.map(id=>[id,byId(id).labels?.[0]?.textContent.trim()]));
            source.options={};
            for(const id of ['object-attached-to','object-purpose']){
                source.options[id]=Object.fromEntries([...byId(id).options].filter(o=>
                    o.selected || o.value===source.before[id]).map(o=>[o.value,o.text]));
            }
        }
        if(assessmentPanelDirty) source.site=Object.fromEntries([...assessmentValues()].map(([id,v])=>[id,String(v??'')]));
        if(plotSizeDirty) source.size=fields(plotSizeIds,currentPlotSizes());
        if(constraintDirty) source.line=Object.fromEntries(constraintIds.map(id=>[id,id==='constraint-kind'?'redline':'']));
        if(backgroundDirty){
            source.background=backgroundBaseline;
            source.image=imageStamp(project.background.dataUrl||'');
        }
        if(contourDirty) source.vertices=JSON.parse(contourBaseline);
        return {
                name:project.name,rename:nameDraft,variant:layouts.activeId,exactNumbers:true,source,
                object:objectPanelDirty ? {id:selectedId,values:read(objectIds),
                    field:draftField?.id,sidebar:propertyDraft?.values,quickField:propertyDraft?.lastField?.id} : null,
                site:assessmentPanelDirty ? {values:read(siteIds),field:lastAssessmentField} : null,
                line:constraintDirty ? {values:read(constraintIds),field:lastConstraintField,variant:layouts.activeId} : null,
                size:plotSizeDirty ? {values:read(plotSizeIds),field:lastPlotSizeField} : null,
                background:backgroundDirty ? {values:read(backgroundIds),field:lastBackgroundField,point:calibrationPointIndex} : null,
                contour:contourDirty ? contourSnapshot() : null
        };
    }
    function checkVersion(){
        if(!storageBlocked && committedSaveStatus.state!=='conflict' && projectStore.hasExternalChange()){
            setSaveStatus('conflict','Планы изменены в другой вкладке. Сохраните свои изменения копиями или скачайте JSON. После перезагрузки неприменённый ввод будет показан отдельно.');
            checkSpace();
        }
    }
    window.addEventListener('storage',event=>{
        if(event.key===null || event.key===YardMap.projectStorageKey) checkVersion();
    });
    window.addEventListener('focus',checkVersion);
    window.addEventListener('pageshow',event=>{
        if(event.persisted && !unavailable){
            try {
                if(sessionStorage.getItem(key) || pending || capture()){
                    pending=true;
                    return location.reload();
                }
            } catch { warning.hidden=false; }
            readEntries();
        }
        checkVersion();
    });
    document.addEventListener('visibilitychange',()=>{if(!document.hidden) checkVersion();});
    function checkSpace(){
        if(pending) return;
        const data=capture();
        warning.hidden=!unavailable;
        if(!data) return;
        try {
            const probe=key+'.probe';
            const value=storageBlocked || !projectStore.isCurrent() ? [...entries,detached(data)] : {...data,workspace:workspace()};
            sessionStorage.setItem(probe,JSON.stringify(value));
            sessionStorage.removeItem(probe);
        } catch { warning.hidden=false; }
    }
    let timer;
    YardMap.checkDraftSpace=()=>{
        clearTimeout(timer);
        timer=setTimeout(checkSpace,120);
    };
    window.addEventListener('pagehide',()=>{
        if(pending) return;
        remove();
        const data=capture();
        if(!data) return;
        if(storageBlocked || !projectStore.isCurrent()) return keepSeparate(data);
        try { sessionStorage.setItem(key,JSON.stringify({...data,workspace:workspace()})); }
        catch { keepSeparate(data); }
    });
    function matches(data){
        if(!data || storageBlocked || !projectStore.isCurrent()) return false;
        if(data.workspace!==workspace() && (Object.hasOwn(data,'background') || data.workspace!==workspace(true))) return false;
        const {object,site,size,contour,background,line,rename}=data;
        return !!(rename!=null || object || site || size || contour || background || line) &&
            (rename==null || (typeof rename==='string' && rename.length<=200 && data.name===project.name && rename!==project.name)) &&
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
    function restore({object,site,size,contour,background,line,rename}){
        if(rename!=null){
            projectNameField.value=nameDraft=rename;
            updateNameFeedback();
            applyName.hidden=invalidNameDraft();
            byId('file-panel').open=true;
        }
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
        else if(background) focusBackgroundDraft();
        else openPanel('file-panel','project-name');
    }
    try {
        if(window.opener && window.history.length===1 && performance.getEntriesByType('navigation')[0]?.type==='navigate'){
            sessionStorage.removeItem(separateKey);
            return remove();
        }
        readEntries();
        const data=JSON.parse(sessionStorage.getItem(key));
        if(!matches(data)){
            remove();
            if(data?.variant && data.workspace!==workspace()) keepSeparate(data);
            return;
        }
        pending=data;
    } catch { return remove(); }
    const scope=[pending.object && 'свойства объекта '+draftObjectLabel(project.objects.find(o=>o.id===pending.object.id)),
        pending.rename!=null && 'название варианта',pending.site && 'сведения участка',pending.size && 'размеры участка',
        pending.line && 'линию ограничения',
        pending.background && 'настройки подложки',pending.contour && 'контур участка'].filter(Boolean).join(' и ');
    const {exactNumbers,object,site}=pending;
    const retry=exactNumbers ? [] : [...objectIds,...siteIds].filter((id,i)=>{
        const value=object?.values[id] ?? site?.values[id];
        const prior=object?.sidebar?.[i];
        return (value!==undefined && uncertain(id,value)) || (prior!==undefined && uncertain(id,prior));
    });
    const labels=retry.map(id=>'«'+byId(id).labels[0].textContent+'»');
    const numberWarning=labels.length ? ' В старом черновике не удалось прочитать число. Введите повторно '+labels.join(', ')+'.' : '';
    byId('recovery-description').textContent='Вернуть в форму '+scope+'? План изменится только после применения правок.'+numberWarning;
    function finish(accept){
        const data=pending;
        pending=null;
        remove();
        dialog.close();
        if(!accept) return;
        if(matches(data)) restore(data);
        else {
            keepSeparate(data);
            setSaveStatus('conflict','Сохранённый план изменился. Ввод доступен отдельно.');
        }
    }
    byId('restore-draft').onclick=()=>finish(true);
    byId('discard-draft').onclick=()=>finish(false);
    dialog.oncancel=event=>event.preventDefault();
    dialog.showModal();
})();
