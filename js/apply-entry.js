YardMap.reviewEntry=function(entry,{byId,display,workspace,imageStamp,objectIds,siteIds,current}){
    if(!entry) return;
    const dialog=byId('entry-review'), fields=byId('entry-fields'), apply=byId('apply-entry'), error=byId('entry-error');
    const source=entry.source||{}, version=workspace(), stringify=JSON.stringify;
    const same=entry.variant===layouts.activeId && !!source.projectId && source.projectId===activeVariant().projectId;
    const samePlot=source.hasPlot===undefined ? !!project.plot : source.hasPlot===!!project.plot;
    const object=same && project.objects.find(o=>o.id===entry.object?.id && (!source.type || source.type===o.type));
    const text=v=>String(v??'');
    const optional=v=>v===''?null:draftNumber(v);
    const actions=new Map();
    fields.replaceChildren();
    byId('entry-target').textContent=same ? 'Вариант №'+variantLabel()+
        (entry.object ? object?' · '+draftObjectLabel(object):' · Объект не найден':'') :
        entry.variant!==layouts.activeId ? 'Откройте исходный вариант.' :
        source.projectId && activeVariant().projectId ? 'Проект заменён. Запись доступна только для чтения.' :
        'Не удалось подтвердить связь с проектом. Запись доступна только для чтения.';
    error.textContent='';
    apply.disabled=true;
    function row(id,title,old,now,value,action,invalid,format=v=>display(byId(id),v)){
        if(old===value) return;
        const reason=!same || old===undefined || now===undefined?'Нет исходных данных или цели':
            now===value?'Уже применено':old!==now?'Значение изменилось':invalid?'Проверьте ввод или ограничения':'';
        const label=document.createElement('label'), box=document.createElement('input');
        box.type='checkbox';
        box.value=id;
        box.disabled=!!reason;
        if(!reason) actions.set(box,action);
        label.append(box,' '+title);
        for(const [name,v] of [['Было',old],['Сейчас',same?now:undefined],['Предлагается',value]])
            label.append('\n'+name+' — '+(v===undefined?'Нет данных':format(v)));
        if(reason) label.append('\n'+reason);
        fields.append(label);
    }
    const label=id=>source.labels?.[id]||byId(id)?.labels?.[0]?.textContent.trim()||id;
    const number=v=>typeof v==='string'?draftNumber(v):NaN;
    if(entry.rename!=null) row('project-name',label('project-name'),entry.name,project.name,entry.rename,
        ({next})=>next.name=entry.rename,typeof entry.rename!=='string' || !entry.rename.trim() || entry.rename.length>200);
    if(entry.object && entry.object.values){
        const line=object?.geometry?.kind==='line';
        for(const id of objectIds){
            if(source.skip?.includes(id)) continue;
            const key=id.slice(7).replace(/-(.)/g,(_,c)=>c.toUpperCase());
            const basic=basicFields.includes(key), side=id.split('projection-')[1];
            const delta=line && ({width:'dx',length:'dy'})[key];
            const a=object?.assessment;
            const live=delta?object.geometry[delta]:basic?object?.[key]:side?a?.projections[side]:a?.[key];
            const now=!object?undefined:key==='windowsKnown'?a.windows!==null:text(live);
            const raw=entry.object.values[id];
            const numeric=['width','length','rotation','x','y'].includes(key);
            const v=numeric?number(raw):side||key==='height'?optional(raw):raw;
            const invalid=typeof raw!==typeof now || (typeof v==='number' && !Number.isFinite(v)) ||
                (key==='name' && (!raw.trim() || raw.length>200)) ||
                (!line && ['width','length'].includes(key) && v<=0) ||
                (object?.locked && ['x','y','rotation','status'].includes(key)) ||
                (key==='windowsKnown' && a?.windows?.length) ||
                (key==='rotation' && Object.values(a.projections).some(n=>n!==null)) ||
                (key==='status' && v==='waiting' && ['x','y'].some(k=>source.before?.['object-'+k]!==text(object[k])));
            row(id,label(id),source.before?.[id],now,raw,({patch})=>{
                if(delta){
                    patch.geometry??={...object.geometry};
                    patch.geometry[delta]=v;
                    patch[key]=Math.max(.1,Math.abs(v));
                }else if(basic) patch[key]=v;
                else {
                    const data=patch.assessment??=YardMap.objectAssessment(a);
                    if(side) data.projections[side]=v;
                    else if(key==='windowsKnown') data.windows=v?[]:null;
                    else data[key]=key==='attachedTo'?v||null:v;
                }
            },invalid,v=>source.options?.[id]?.[v]??display(byId(id),v));
        }
    }
    if(entry.size) plotSizeIds.forEach((id,i)=>{
        const raw=entry.size.values[id], v=number(raw);
        row(id,'Участок · '+label(id),source.size?.[id],samePlot?currentPlotSizes()[i]:undefined,raw,
            ({sizes})=>sizes[i]=v,project.plot?.kind==='polygon'||!(v>0 && Number.isFinite(v)));
    });
    if(entry.site) for(const id of siteIds){
        const raw=entry.site.values[id], key=id.slice(11);
        row(id,label(id),source.site?.[id],text(assessmentValues().get(id)),raw,({next})=>{
            const data=next.assessment;
            if(key.startsWith('lanes-')) data.lanes[key.slice(6)]=raw;
            else if(key==='local-road') data.localRoadMinimum=optional(raw);
            else data[key]=raw;
        },key==='local-road' && Number.isNaN(optional(raw)));
    }
    function group(id,title,before,now,after,action,invalid){
        try {action({next:YardMap.cloneProject(project)});} catch {invalid=true;}
        row(id,title,stringify(before),stringify(now),stringify(after),action,invalid,s=>{
            const data=JSON.parse(s);
            if(Array.isArray(data)) return data.map((v,i)=>'№'+(i+1)+' ('+[v.x,v.y,
                display(plotDraftRows[0]?.fields.border,v.border),display(plotDraftRows[0]?.fields.lanes,v.lanes),
                v.minimum||'—'].join(', ')+')').join('\n');
            return Object.keys(after).map(k=>label(k)+' '+display(byId(k),data[k])).join(', ');
        });
    }
    if(entry.line){
        const values=entry.line.values;
        group('line','Добавить ограничение',source.line,Object.fromEntries(constraintIds.map(k=>[k,draftValue(byId(k))])),values,({next})=>{
            const lines=next.assessment.constraints;
            let n=1;
            while(lines.some(l=>l.id==='line-'+n)) n++;
            const line={id:'line-'+n,kind:values['constraint-kind'],name:values['constraint-name']};
            for(const k of constraintNumbers) line[k]=number(values['constraint-'+k]);
            if(!line.name.trim() || lines.some(l=>l.name===line.name)) throw Error('Проверьте название линии.');
            lines.push(line);
            next.assessment=YardMap.projectAssessment(next.assessment);
        },!project.plot || entry.line.variant!==entry.variant);
    }
    if(entry.contour) group('contour','Контур целиком',source.vertices,samePlot?contourValues():undefined,entry.contour.vertices,({next})=>{
        YardMap.setPolygon(next,entry.contour.vertices.map(v=>({...v,x:number(v.x),y:number(v.y),minimum:optional(v.minimum)})),entry.contour.counter);
    },!validContourSnapshot(entry.contour));
    if(entry.background){
        const values=entry.background.values, read=k=>number(values[k]);
        group('background','Подложка',source.background,backgroundBaseline,values,({next})=>{
            YardMap.updateBackground(next,{x:read('background-x'),y:read('background-y'),
                visible:values['background-visible'],opacity:read('background-opacity')});
            if(calibrationIds.some(k=>values[k]!==backgroundBaseline[k])){
                const point=p=>({x:read('calibration-'+p+'x'),y:read('calibration-'+p+'y')});
                YardMap.calibrateBackground(next,point('a'),point('b'),read('calibration-distance'));
            }
        },!project.background?.dataUrl || project.background.locked || stringify(source.image)!==stringify(imageStamp(project.background.dataUrl)));
    }
    const selected=()=>[...actions.keys()].filter(box=>box.checked);
    let saving=false;
    fields.onchange=()=>{apply.disabled=saving||!selected().length;};
    dialog.onkeydown=event=>event.stopPropagation();
    byId('cancel-entry').onclick=()=>dialog.close();
    apply.onclick=function commit(){
        const boxes=selected();
        if(saving || !boxes.length) return;
        saving=true;
        apply.disabled=true;
        withStorageLock(()=>{
            if(!dialog.open || apply.onclick!==commit) return;
            try {
                if(stringify(boxes.map(b=>b.value))!==stringify(selected().map(b=>b.value)))
                    throw Error('Выбор изменился. Проверьте поля и повторите попытку.');
                if(!same || entry!==current() || layouts.activeId!==entry.variant || workspace()!==version ||
                    storageBlocked || !projectStore.isCurrent()) throw Error('План изменился или хранилище недоступно. Откройте сравнение заново.');
                if(activeDrag || pendingPlacement || propertyDraft || hasDraft())
                    throw Error('Сначала завершите текущую правку плана.');
                const next=YardMap.cloneProject(project), patch={}, sizes=currentPlotSizes().map(Number);
                const has=id=>boxes.some(b=>b.value===id);
                for(const box of boxes) actions.get(box)({next,patch,sizes});
                if(plotSizeIds.some(has)){
                    if(has('contour')) throw Error('Выберите контур или размеры участка.');
                    YardMap.setPlot(next,...sizes);
                }
                next.assessment=YardMap.projectAssessment(next.assessment);
                if(Object.keys(patch).length){
                    if((patch.status??object.status)==='waiting' && ('x' in patch || 'y' in patch))
                        throw Error('Для координат выберите размещение на участке.');
                    if('rotation' in patch && boxes.some(b=>b.value.startsWith('object-projection-')))
                        throw Error('Примените поворот отдельно от выступов.');
                    YardMap.updateObject(next,entry.object.id,patch);
                }
                const updated=currentLayouts(next);
                const result=projectStore.save(updated);
                if(!result.ok) throw Error(result.error||'Не удалось сохранить план.');
                layouts=updated;
                project=next;
            }catch(e){
                error.textContent=e.message;
                saving=false;
                fields.onchange();
                return;
            }
            cancelProjectImport();
            cancelVariantDeletion();
            renderer.focusedCheck=null;
            syncProjectFields({keepView:true});
            history.record(project);
            setSaveStatus('saved','Сохранено в этом браузере.');
            render();
            dialog.close();
            byId('entry-result').textContent='Правки применены. Запись сохранена отдельно.';
        });
    };
    dialog.showModal();
};
