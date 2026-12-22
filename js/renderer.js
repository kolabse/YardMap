(() => {
    const api = globalThis.YardMap;
    const sideNames = { left: 'западной', right: 'восточной', top: 'северной', bottom: 'южной' };
    function boundary(c) {
        return c.edgeLabel?' — '+c.edgeLabel:c.side?' — у '+sideNames[c.side]+' стороны':'';
    }
    function checkMetric(c) {
        if (c.metric==='condition') return 'Условие соединения/стока';
        if (c.actual===null) return 'Расстояние не определено';
        return distanceText(c.actual,c.required??0)+' м'+(c.required===null?'':'; минимум '+c.required+' м');
    }
    function appendSource(item,c) {
        if (!c.source) return;
        const link=document.createElement('a');
        link.href=c.source.url;link.target='_blank';link.rel='noopener';
        link.textContent=`${c.source.document}, п. ${c.clause}; редакция ${c.source.revision||"не сверена"}; проверено ${c.source.checkedAt}`;
        item.appendChild(link);
        if(c.source.amendmentUrl){
            const amendment=document.createElement('a');
            amendment.href=c.source.amendmentUrl;amendment.target='_blank';amendment.rel='noopener';
            amendment.textContent=' Изменение №1';item.appendChild(amendment);
        }
    }
    // Group missing inputs, never measured pairs or violations.
    function reportRows(checks, filter) {
        const rows = [], groups = new Map();
        for (const check of checks) {
            if (filter==='warnings' && ['pass','not_applicable'].includes(check.status)) continue;
            if (filter==='violations' && check.status!=='violation') continue;
            const pair=check.objectIds.length===2 && check.actual===null && check.required===null &&
                ['P01','F01'].includes(check.ruleId);
            if (check.status!=='insufficient_data' || !(check.objectIds.length===1 || pair) || !check.missing.length) {
                rows.push([check]);
                continue;
            }
            const {ruleId,side,edgeId,lineId,windowIndex,metric,actual,required,missing,reason,clause,sourceStatus}=check;
            const key=JSON.stringify([ruleId,pair,side,edgeId,lineId,windowIndex,metric,actual,required,missing,reason,clause,sourceStatus]);
            if (!groups.has(key)) {
                const row=[];
                groups.set(key,row);
                rows.push(row);
            }
            groups.get(key).push(check);
        }
        return rows;
    }

    const projectFields = {
        'Назначение территории':'assessment-territory',
        'Наличие централизованной канализации':'assessment-sewer',
        'Местный градостроительный отступ':'assessment-local-road'
    };
    const objectFields = {
        'Принадлежность объекта':'ownership',
        'Назначение объекта':'purpose',
        'Назначение компостного сооружения':'purpose',
        'Назначение системы стоков':'purpose',
        'Категория взрослого дерева / кустарника':'tree-class',
        'Категория взрослого растения':'tree-class',
        'Тип и состав стоков':'septic-kind',
        'Контур стены и выступы':'measurement',
        'Контур сооружения':'measurement',
        'Высота стороны постройки':'height',
        'Направление стока с крыши':'drainage'
    };
    function addAction(parent, text, action) {
        const button=document.createElement('button');
        button.type='button';
        button.className='check-action';
        button.textContent=text;
        button.addEventListener('click',action);
        parent.appendChild(button);
        return button;
    }
    function addDataLink(parent, check) {
        const missing = check.missing.find(name=>projectFields[name]);
        if (missing) addAction(parent,'Указать '+missing.toLowerCase(),
            ()=>globalThis.openPanel('assessment-panel',projectFields[missing]));
        const side={left:'west',right:'east',top:'north',bottom:'south'}[check.side];
        if (side && check.missing.includes('Соседство стороны')) {
            addAction(parent,'Указать соседство стороны',()=>globalThis.openPanel('plot-settings',side+'-side'));
        }
        if (side && check.missing.includes('Полосность улицы/проезда')) {
            addAction(parent,'Указать полосность',()=>globalThis.openPanel('assessment-panel','assessment-lanes-'+side));
        }
    }
    function checkTitle(check) {
        if(check.ruleId==='B01' && check.missing.includes('Назначение объекта'))
            return 'Назначение не указано. Отступ до границы';
        if(check.ruleId==='P01' && check.missing.includes('Назначение объектов'))
            return 'Назначение не указано. Применимость условия «'+check.title+'» не определена';
        return check.title;
    }
    function addPairFields(item,check,objects,names) {
        for(const targetId of check.objectIds) {
            const object=objects.get(targetId);
            const a=object.assessment;
            const fields=[];
            for(const name of check.missing) {
                if(a.purpose==='unknown' && (name==='Назначение объектов' ||
                    name==='Назначение соседнего объекта' && a.ownership==='neighbor'))
                    fields.push(['purpose','Назначение']);
                if(name==='Принадлежность объектов' && a.ownership==='unknown')
                    fields.push(['ownership','Принадлежность']);
                if(a.measurement==='unknown' && (name==='Измеряемые контуры стен' ||
                    name==='Стена соседнего объекта' && a.ownership==='neighbor'))
                    fields.push(['measurement','Контур стены']);
                if(name==='Отдельно стоящее сооружение' && a.purpose!=='house' && a.standalone==='unknown')
                    fields.push(['standalone','Отдельно стоящий объект']);
            }
            for(const [field,label] of fields) {
                const id='object-'+field;
                const title=label+' · '+names.get(targetId);
                const button=addAction(item,title,event=>
                    globalThis.editCheckFields(title,[id],event.currentTarget,object));
                button.dataset.field=id;
                button.dataset.target=targetId;
            }
        }
    }
    function addCheckFields(item,check,shared) {
        const side={left:'west',right:'east',top:'north',bottom:'south'}[check.side];
        for(const name of check.missing) {
            let id=projectFields[name];
            if(side && name==='Соседство стороны') id=side+'-side';
            if(side && name==='Полосность улицы/проезда') id='assessment-lanes-'+side;
            if(check.objectIds.length===1 && objectFields[name]) id='object-'+objectFields[name];
            if(!id) continue;
            const ids=[id];
            if(name==='Контур стены и выступы') {
                for(const direction of ['left','right','top','bottom']) ids.push('object-projection-'+direction);
            }
            const common=id.startsWith('object-');
            if(common && shared.querySelector('[data-field="'+id+'"]')) continue;
            const label=id.endsWith('-side') ? 'соседство '+sideNames[check.side]+' стороны' :
                id.startsWith('assessment-lanes-') ? 'полосность у '+sideNames[check.side]+' стороны' : name.toLowerCase();
            const button=addAction(common?shared:item,'Указать '+label,
                event=>globalThis.editCheckFields(name,ids,event.currentTarget));
            button.dataset.field=id;
        }
    }
    function metres(value) {
        return String(value).replace('.', ',') + ' м';
    }

    function compactDistance(value) {
        if (value !== 0 && Math.abs(value) < 0.01) {
            return value < 0 ? 'Выход < 0,01 м' : '< 0,01 м';
        }
        const rounded = Number(value.toFixed(2));
        // Screen-to-metre conversion can add a few floating-point bits.
        const noise = 8 * Number.EPSILON * Math.max(1, Math.abs(value));
        return (Math.abs(rounded - value) <= noise ? '' : '≈ ') + metres(rounded);
    }

    function showMeasurements(notes, full) {
        document.getElementById('measurement-summary').textContent =
            notes.length ? 'Геометрические измерения. ' + notes.join(' · ') : '';
        const details = document.getElementById('measurement-details');
        details.hidden = !full.length;
        if (details.hidden) details.open = false;
        document.getElementById('measurement-values').textContent = full.join(' · ');
    }

    // Reserve badges first. The selected object paints above the others, then
    // equal z-index objects paint in DOM order. Never reorder drag targets.
    function fitObjectLabels(container) {
        const bounds = container.getBoundingClientRect();
        const objects = [...container.children].filter(el=>el.classList.contains('building'))
            .reverse().sort((a,b)=>b.style.zIndex-a.style.zIndex);
        const occupied = [];
        const changes = [];
        const fits = box => box.left>=bounds.left && box.right<=bounds.right &&
            box.top>=bounds.top && box.bottom<=bounds.bottom &&
            !occupied.some(r=>box.left<r.right+2 && box.right>r.left-2 &&
                box.top<r.bottom+2 && box.bottom>r.top-2);
        for (const object of objects) {
            for (const mark of object.children) {
                if (!mark.classList.contains('building-mark')) continue;
                const box = mark.getBoundingClientRect();
                if (fits(box)) occupied.push(box);
                else changes.push(()=>{ mark.hidden=true; });
            }
        }
        for (const object of objects) {
            const rect = object.getBoundingClientRect();
            const name = object.children[0];
            const box = name.getBoundingClientRect();
            const gap = object.classList.contains('circle-object') ? rect.width*0.15 : 2;
            const space = rect.height - box.height;
            const left = rect.left + (rect.width-box.width)/2;
            let placed = false;
            if (box.width+2*gap<=rect.width && space>=2*gap) {
                for (const offset of [gap, space-gap, space/2]) {
                    const top = rect.top+offset;
                    const candidate = {left,top,right:left+box.width,bottom:top+box.height};
                    if (!fits(candidate)) continue;
                    occupied.push(candidate);
                    const inset = offset-object.clientTop;
                    changes.push(()=>{ name.style.top = inset+'px'; });
                    placed = true;
                    break;
                }
            }
            if (!placed) changes.push(()=>{ name.hidden=true; });
            // Allow for the warning and focus outlines outside the border box.
            occupied.push({left:rect.left-6, right:rect.right+6, top:rect.top-6, bottom:rect.bottom+6});
        }
        changes.forEach(apply=>apply());
    }

    // Measure once after inserting all labels, then hide collisions in the same
    // order as the measurements. The summary retains every hidden value.
    function fitMeasurements(container) {
        const bounds = container.getBoundingClientRect();
        const buildings = [...container.children].filter(el => el.classList.contains('building'));
        const occupied = [...buildings, ...document.querySelectorAll('.building-mark'), document.getElementById('history-controls'), document.getElementById('selection-actions')]
            .filter(el => !el.hidden)
            .map(el => el.getBoundingClientRect());
        const changes = [];
        for (const label of document.querySelectorAll('.distance-label')) {
            const box = label.getBoundingClientRect();
            let placed = false;
            for (const fraction of [0, -0.25, 0.25, -0.5, 0.5]) {
                const dx = fraction * label.dataset.dx, dy = fraction * label.dataset.dy;
                const left = box.left + dx, right = box.right + dx;
                const top = box.top + dy, bottom = box.bottom + dy;
                if (left < bounds.left + 3 || right > bounds.left + bounds.width - 3 ||
                    top < bounds.top + 3 || bottom > bounds.top + bounds.height - 3 ||
                    occupied.some(r => left < r.right + 5 && right > r.left - 5 &&
                        top < r.bottom + 5 && bottom > r.top - 5)) continue;
                occupied.push({left, right, top, bottom});
                if (fraction) changes.push(() => {
                    label.style.left = (parseFloat(label.style.left) + dx) + 'px';
                    label.style.top = (parseFloat(label.style.top) + dy) + 'px';
                });
                placed = true;
                break;
            }
            if (!placed) changes.push(() => { label.hidden = true; });
        }
        changes.forEach(apply => apply());
    }
    function distanceText(actual, required) {
        const value = Math.abs(actual) <= api.geometryEpsilon ? 0 : actual;
        let precision = 3;
        while (precision < 9 && ((value < 0 && Number(value.toFixed(precision)) === 0)
            || (value < required && Number(value.toFixed(precision)) >= required))) {
            precision++;
        }
        return value.toFixed(precision);
    }
    class Renderer {
        constructor(container, waitingArea, onDrag, onHighlight, onSelect) {
            this.container = container;
            this.waitingArea = waitingArea;
            this.plot = document.getElementById('plot');
            this.elements = new Map();
            this.onDrag = onDrag;
            this.onHighlight = onHighlight;
            this.onSelect = onSelect;
        }
        render(project, selectedId, highlightedType, viewState = api.createViewportState()) {
            this.analysis = api.analyzePlacement(project);
            const button=document.getElementById('open-object-checks');
            const warning=this.analysis.invalidObjectIds.has(selectedId);
            button.hidden=!selectedId || !warning && !this.analysis.checks.some(c=>c.objectIds.includes(selectedId) &&
                ['insufficient_data','source_pending'].includes(c.status));
            document.getElementById('check-symbol').textContent=warning?'!':'?';
            button.dataset.level=warning?'warning':'incomplete';
            button.title=warning?'Проверки объекта. Есть предупреждения':'Проверки объекта. Не хватает данных';
            button.setAttribute('aria-label',button.title);
            this.renderAreas(project);
            this.renderPlacementReport(project, this.analysis);
            this.renderLegend(project,highlightedType);
            return this.renderViewport(project, selectedId, highlightedType, viewState);
        }
        // Only camera and grid changes can reuse the last full analysis.
        renderViewport(project, selectedId, highlightedType, viewState) {
            const analysis = this.analysis;
            this.plot.hidden = !project.plot;
            if (!project.plot) {
                showMeasurements([], []);
                this.plot.replaceChildren();
                this.elements.forEach(element => element.remove()); this.elements.clear();
                this.waitingArea.replaceChildren();
                document.querySelectorAll('.distance-line').forEach(element => element.remove());
                document.querySelectorAll('.plot-border').forEach(element => element.remove());
                document.querySelectorAll('.restriction-line').forEach(element=>element.remove());
                document.getElementById('outside-warning').textContent = '';
                return null;
            }
            const view = api.viewForPlot(project.plot, this.container.clientWidth, this.container.clientHeight, viewState);
            const gridPixels = viewState.step * view.scale;
            this.plot.style.backgroundImage = viewState.gridVisible && gridPixels >= 4
                ? 'linear-gradient(to right, #90a4ae66 1px, transparent 1px), linear-gradient(to bottom, #90a4ae66 1px, transparent 1px)' : 'none';
            this.plot.style.backgroundSize = `${gridPixels}px ${gridPixels}px`;
            this.plot.classList.toggle('polygon-plot',project.plot.kind==='polygon');
            this.plot.style.clipPath=project.plot.kind==='polygon'?`polygon(${project.plot.vertices.map(v=>`${v.x/project.plot.width*100}% ${v.y/project.plot.length*100}%`).join(',')})`:'';
            Object.assign(this.plot.style, {
                width: project.plot.width * view.scale + 'px', height: project.plot.length * view.scale + 'px',
                left: view.left + 'px', top: view.top + 'px'
            });
            this.renderBackground(project,view);
            this.renderBorders(project.plot, view);
            this.renderConstraints(project, view);
            const waitingScroll = this.waitingArea.scrollLeft;
            this.waitingArea.replaceChildren();
            const liveIds = new Set(project.objects.map(object => object.id));
            const outsideObjects = [];
            for (const [id, element] of this.elements) {
                if (!liveIds.has(id)) { element.remove(); this.elements.delete(id); }
            }
            for (const object of project.objects) {
                let element = this.elements.get(object.id);
                if (!element) {
                    element = document.createElement('div');
                    element.dataset.id = object.id;
                    element.addEventListener('pointerdown', this.onDrag);
                    element.addEventListener('click',event=>this.onSelect(object.id,event));
                    element.addEventListener('focus',event=>this.onSelect(object.id,event));
                    element.addEventListener('keydown',event=>{
                        if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); this.onSelect(object.id,event); }
                    });
                    element.setAttribute('role','button'); element.tabIndex=0;
                    const label = document.createElement('span'); label.className='building-name'; element.appendChild(label);
                    this.elements.set(object.id, element);
                }
                const definition = api.definitions[object.type];
                const size = api.objectSize(object);
                const waiting = object.status === 'waiting';
                const outside = !waiting && object.assessment?.ownership!=='neighbor' && !api.isInsidePlot(project.plot, object);
                if (outside) outsideObjects.push(object);
                element.className = 'building' + (waiting ? ' waiting-building' : '')
                    + (outside ? ' outside-building' : '')
                    + (analysis.invalidObjectIds.has(object.id) ? ' invalid-building' : '')
                    + (object.id === selectedId ? ' selected-building' : '');
                if (object.locked) element.className += ' locked-building';
                if(object.assessment?.ownership==='neighbor')element.className+=' neighbor-building';
                if(this.focusedCheck?.objectIds.includes(object.id))element.className+=' focused-building';
                element.children[0].textContent = object.name;
                element.children[0].hidden = waiting;
                element.setAttribute('aria-pressed',String(object.id === selectedId));
                element.dataset.type = object.type;
                if(object.geometry?.kind==='circle')element.className+=' circle-object';
                if(object.geometry?.kind==='line')element.className+=' line-object';
                if(!definition.solid)element.className+=' overlay-object';
                element.title = object.geometry?.kind==='circle'?`${object.name}: крона диаметром ${object.width} м; координаты ствола`:object.geometry?.kind==='line'?`${object.name}: линия ${Math.hypot(object.geometry.dx,object.geometry.dy).toFixed(2)} м`:`${object.name} ${object.width} × ${object.length} м`;
                if (outside) element.title += ' — За границами участка';
                else if (analysis.invalidObjectIds.has(object.id)) element.title += ' — Есть предупреждение';
                if (object.locked) element.title += ' — Положение закреплено';
                element.setAttribute('aria-label', element.title);
                element.style.backgroundColor = definition.color;
                element.style.borderColor = definition.color.replace('0.7', '1');
                if (highlightedType === object.type && (!this.placedOnly || !waiting)) element.className += ' highlighted-type';
                const scale = waiting ? Math.min(12, 48 / Math.max(size.width, size.length)) : view.scale;
                element.dataset.renderScale=String(scale);
                element.style.width = Math.max(object.geometry?.kind==='line'?12:0,size.width * scale) + 'px';
                element.style.height = Math.max(object.geometry?.kind==='line'?12:0,size.length * scale) + 'px';
                while(element.children.length>1)element.children[1].remove();
                if(object.geometry?.kind==='circle') {
                    const trunk=document.createElement('span');trunk.className='tree-trunk';trunk.setAttribute('aria-hidden','true');element.appendChild(trunk);
                }
                if(object.geometry?.kind==='line') {
                    const points=api.linePoints({...object,x:0,y:0}),bounds=api.objectRect({...object,x:0,y:0});
                    const line=document.createElement('span');line.className='object-line';line.setAttribute('aria-hidden','true');
                    Object.assign(line.style,{left:(points[0].x-bounds.left)*scale+'px',top:(points[0].y-bounds.top)*scale+'px',width:Math.hypot(object.geometry.dx,object.geometry.dy)*scale+'px',backgroundColor:definition.color.replace('0.7','1'),transform:`rotate(${Math.atan2(points[1].y-points[0].y,points[1].x-points[0].x)}rad)`});element.appendChild(line);
                }
                if (waiting) {
                    const card = document.createElement('div');
                    card.className = 'waiting-card';
                    card.title = element.title;
                    card.dataset.id = object.id;
                    card.addEventListener('pointerdown',event=>{
                        if (event.pointerType === 'mouse' && !element.contains(event.target)) this.onDrag(event);
                    });
                    card.addEventListener('click',event=>{
                        if (!element.contains(event.target)) this.onSelect(object.id,event);
                    });
                    const caption = document.createElement('div');
                    caption.className = 'waiting-caption';
                    caption.textContent = element.title;
                    element.style.left = ''; element.style.top = '';
                    card.append(element, caption);
                    this.waitingArea.appendChild(card);
                } else {
                    const bounds=api.objectRect(object);
                    const mark = symbol => {
                        const badge = document.createElement('span');
                        badge.className = 'building-mark ' + (symbol==='!'?'warning-mark':'selection-mark');
                        badge.setAttribute('aria-hidden','true');
                        badge.textContent = symbol;
                        element.appendChild(badge);
                    };
                    if (object.id===selectedId) mark('✓');
                    if (outside || analysis.invalidObjectIds.has(object.id)) mark('!');
                    const position = api.toScreen({x:bounds.left,y:bounds.top}, view);
                    element.style.left = position.x + 'px';
                    element.style.top = position.y + 'px';
                    if (element.parentElement !== this.container) this.container.appendChild(element);
                }
                element.style.zIndex = object.id === selectedId ? '100' : '10';
            }
            this.waitingArea.scrollLeft = waitingScroll;
            document.getElementById('outside-warning').textContent = outsideObjects.length
                ? `За границами участка: ${outsideObjects.length} (${outsideObjects.map(object => object.name).join(', ')}). Объекты сохранены. Увеличьте участок или переместите их.` : '';
            fitObjectLabels(this.container);
            this.renderMeasurements(project, selectedId, view, analysis);
            return view;
        }
        renderAreas(project) {
            const summary=api.areaSummary(project),text=document.getElementById('area-summary');
            text.textContent=project.plot?`Участок: ${summary.plot.toFixed(2)} м² (${summary.sotkas.toFixed(2)} соток). Покрытие внутри участка: ≈${summary.covered.toFixed(2)} м² (${summary.percent.toFixed(2)}%).`:'Создайте участок для расчёта площади.';
            const list=document.getElementById('area-categories');list.replaceChildren();
            for(const [category,value] of Object.entries(summary.categories)){const item=document.createElement('li');item.textContent=`${api.categoryLabels[category]}: ≈${value.toFixed(2)} м²`;list.appendChild(item);}
            this.areas=summary;
        }
        renderBorders(plot, view) {
            document.querySelectorAll('.plot-border').forEach(element => element.remove());
            if(plot.kind==='polygon') {
                for(const edge of api.plotEdges(plot)) {
                    const a=api.toScreen(edge.a,view),b=api.toScreen(edge.b,view),border=document.createElement('div'),label=document.createElement('div');
                    border.className=`plot-border polygon-border border-${edge.border}`;border.dataset.edgeId=edge.id;
                    if(this.focusedCheck?.edgeId===edge.id)border.className+=' focused-border';
                    Object.assign(border.style,{left:a.x+'px',top:a.y+'px',width:Math.hypot(b.x-a.x,b.y-a.y)+'px',transform:`rotate(${Math.atan2(b.y-a.y,b.x-a.x)}rad)`});
                    label.className='plot-border polygon-edge-label';label.textContent=`${edge.label}: ${edge.length.toFixed(2)} м${edge.border?' · '+api.borderLabels[edge.border]:''}`;
                    Object.assign(label.style,{left:(a.x+b.x)/2+'px',top:(a.y+b.y)/2+'px'});this.container.append(border,label);
                }
                return;
            }
            this.container.style.setProperty('--plot-left', view.left + 'px');
            this.container.style.setProperty('--plot-top', view.top + 'px');
            this.container.style.setProperty('--plot-width', plot.width * view.scale + 'px');
            this.container.style.setProperty('--plot-height', plot.length * view.scale + 'px');
            for (const [side, type] of Object.entries(plot.borders)) {
                if (!type) continue;
                const border = document.createElement('div');
                border.className = `plot-border ${side}-border border-${type}`;
                if({left:'west',right:'east',top:'north',bottom:'south'}[this.focusedCheck?.side]===side)border.className+=' focused-border';
                border.textContent = api.borderLabels[type];
                this.container.appendChild(border);
            }
        }
        renderBackground(project,view) {
            const background = project.background;
            if (!background?.visible || !background.dataUrl) {
                this.plot.replaceChildren();
                return;
            }
            let image = this.plot.children[0];
            if (!image) {
                image = document.createElement('img');
                image.className = 'plot-background';
                image.alt = '';
                this.plot.appendChild(image);
            }
            if (image.src !== background.dataUrl) image.src = background.dataUrl;
            Object.assign(image.style,{left:background.x*view.scale+'px',top:background.y*view.scale+'px',width:background.pixelWidth*background.metresPerPixel*view.scale+'px',height:background.pixelHeight*background.metresPerPixel*view.scale+'px',opacity:String(background.opacity)});
        }
        renderConstraints(project,view) {
            document.querySelectorAll('.restriction-line').forEach(el=>el.remove());
            for(const c of project.assessment.constraints) {
                const a=api.toScreen({x:c.x1,y:c.y1},view),b=api.toScreen({x:c.x2,y:c.y2},view);
                const line=document.createElement('div');line.className='restriction-line';line.title=c.name;
                if(this.focusedCheck?.lineId===c.id)line.className+=' focused-constraint';
                Object.assign(line.style,{left:a.x+'px',top:a.y+'px',width:Math.hypot(b.x-a.x,b.y-a.y)+'px',transform:`rotate(${Math.atan2(b.y-a.y,b.x-a.x)}rad)`});
                this.container.appendChild(line);
            }
        }
        renderLegend(project,highlightedType) {
            const legend = document.getElementById('legend-content');
            const scroll = legend.scrollTop;
            legend.replaceChildren();
            const counts = new Map();
            let placed = 0;
            for (const object of project.objects) {
                if (object.status==='placed') placed++;
                else if (this.placedOnly) continue;
                counts.set(object.type,(counts.get(object.type)||0)+1);
            }
            document.getElementById('legend-all').setAttribute('aria-pressed',String(!this.placedOnly));
            document.getElementById('legend-placed').setAttribute('aria-pressed',String(!!this.placedOnly));
            document.getElementById('legend-summary').textContent =
                this.placedOnly && !placed ? 'На плане пока нет объектов' :
                `На плане — ${placed} · В ожидании — ${project.objects.length-placed}`;
            let lastCategory=null;
            for (const [type, definition] of Object.entries(api.definitions).sort(([,a],[,b])=>Object.keys(api.categoryLabels).indexOf(a.category)-Object.keys(api.categoryLabels).indexOf(b.category))) {
                if (this.placedOnly && !counts.has(type)) continue;
                if(lastCategory!==definition.category){const heading=document.createElement('h3');heading.className='legend-category';heading.textContent=api.categoryLabels[definition.category];legend.appendChild(heading);lastCategory=definition.category;}
                const item = document.createElement('button');
                item.type = 'button';
                item.setAttribute('aria-pressed',String(type===highlightedType));
                item.className = 'legend-item'; item.dataset.type = type;
                const swatch = document.createElement('div');
                swatch.className = 'legend-color'; swatch.style.backgroundColor = definition.color;
                const name = document.createElement('div');
                name.className = 'legend-name'; name.textContent = definition.name;
                const count = document.createElement('div');
                count.className = 'legend-count';
                count.textContent = String(counts.get(type)||0);
                item.append(swatch, name, count);
                item.addEventListener('click', () => this.onHighlight(type));
                legend.appendChild(item);
            }
            legend.scrollTop = scroll;
        }
        renderObjectChecks(project, selectedId) {
            const objectsById=new Map(project.objects.map(o=>[o.id,o]));
            const names=new Map(project.objects.map((o,i)=>[o.id,o.name+' · №'+(i+1)]));
            document.getElementById('object-check-title').textContent=names.get(selectedId);
            const related=c=>c.objectIds.includes(selectedId);
            const issues=this.analysis.issues.filter(related);
            // Every card here includes selectedId, so the other ID identifies the pair.
            const overlaps=new Map();
            const groups={
                overlaps:issues.filter(c=>c.kind==='overlap'),
                violations:issues.filter(c=>c.kind!=='overlap'),
                incomplete:this.analysis.checks.filter(c=>related(c) && ['insufficient_data','source_pending'].includes(c.status))
            };
            const shared=document.createElement('li');
            shared.dataset.check='object-fields';
            const heading=document.createElement('strong');
            heading.textContent='Общие сведения об объекте';
            shared.appendChild(heading);
            for(const [key,checks] of Object.entries(groups)) {
                const section=document.getElementById('check-'+key);
                section.hidden=!checks.length;
                const list=section.querySelector('ul');
                list.replaceChildren();
                for(const check of checks) {
                    const item=document.createElement('li');
                    const title=document.createElement('strong');
                    const objects=check.objectIds.map(id=>names.get(id)).join(' ↔ ');
                    title.textContent=check.objectIds.length>1 ? objects : checkTitle(check) || 'Выход за границы';
                    item.appendChild(title);
                    if(check.objectIds.length===2) {
                        const partner=check.objectIds.find(id=>id!==selectedId);
                        item.dataset.partner=partner;
                        if(key==='overlaps') {
                            item.tabIndex=-1;
                            overlaps.set(partner,item);
                        }
                    }
                    const text=document.createElement('p');
                    if(check.kind==='overlap') text.textContent='Разместите объекты без перекрытия.';
                    else if(check.kind==='outside') text.textContent='Объект выходит за контур участка'+
                        (check.sides.length?' ('+check.sides.map(side=>sideNames[side]).join(', ')+')':'')+'.';
                    else {
                        const parts=[];
                        if(check.objectIds.length>1) parts.push(checkTitle(check)+'.');
                        else title.textContent+=boundary(check);
                        if(check.category==='user' && !check.reason) parts.push('Пользовательское ограничение.');
                        if(check.status==='source_pending') parts.push('Источник не проверен полностью.');
                        if(check.actual!==null || check.metric==='condition') parts.push(checkMetric(check).replace(/(\d)\.(\d)/g,'$1,$2')+'.');
                        if(check.reason) parts.push(check.reason);
                        const missing=check.status==='insufficient_data' && check.objectIds.length===1
                            ? check.missing.filter(name=>!objectFields[name]) : check.missing;
                        if(missing.length) parts.push('Нужно указать: '+missing.join(', ')+'.');
                        text.textContent=parts.join(' ');
                    }
                    item.appendChild(text);
                    appendSource(item,check);
                    if(key==='incomplete' && check.status==='insufficient_data') {
                        item.dataset.boundary=check.side || check.edgeId || '';
                        item.dataset.check=JSON.stringify([check.ruleId,check.objectIds,check.side,
                            check.edgeId,check.lineId,check.windowIndex,check.metric]);
                        addCheckFields(item,check,shared);
                        if(check.objectIds.length>1) {
                            addPairFields(item,check,objectsById,names);
                            const overlap=overlaps.get(item.dataset.partner);
                            const first=item.querySelector('.check-action');
                            if(overlap && first && !overlap.querySelector('button')) {
                                const jump=addAction(overlap,'Сведения пары',()=>globalThis.focusCheckAction(first));
                                jump.setAttribute('aria-label','Сведения пары «'+objects+'»');
                            }
                        }
                    }
                    list.appendChild(item);
                }
                if(key==='incomplete' && shared.childElementCount>1) list.prepend(shared);
            }
        }
        renderPlacementReport(project, analysis) {
            document.getElementById('placement-report').hidden = !project.plot;
            const summary = document.getElementById('placement-summary');
            summary.dataset.checkedObjects = String(analysis.checkedObjects);
            const count = kind => analysis.issues.filter(issue => issue.kind === kind).length;
            summary.textContent = `Размещено: ${analysis.checkedObjects}. Пересечений: ${count('overlap')}. Выходов за участок: ${count('outside')}. Недостаточных отступов: ${count('border-gap') + count('object-gap')}. Касаний: ${analysis.contacts}.`;
            const list = document.getElementById('placement-issues');
            list.replaceChildren();
            for (const issue of analysis.issues) {
                const names = issue.objectIds.map(id => project.objects.find(object => object.id === id).name);
                if(issue.ruleId)continue;
                const item = document.createElement('li');
                item.className = 'placement-issue';
                item.dataset.kind = issue.kind;
                if (issue.kind === 'outside') {
                    item.textContent = `${names[0]} выходит за контур участка${issue.sides.length?' ('+issue.sides.map(side=>sideNames[side]).join(', ')+')':''}.`;
                } else if (issue.kind === 'overlap') {
                    item.textContent = `${names.join(' ↔ ')}: контуры пересекаются. Нулевой отступ не разрешает перекрытие.`;
                } else if (issue.kind === 'object-gap') {
                    item.textContent = `${names.join(' ↔ ')}: ${distanceText(issue.actual, issue.required)} м между контурами; задано ${issue.required} м.`;
                } else {
                    item.textContent = `${names[0]}: ${distanceText(issue.actual, issue.required)} м до ${sideNames[issue.side]} границы; задано ${issue.required} м.`;
                }
                const button=document.createElement('button');button.type='button';button.textContent=item.textContent;item.textContent='';
                button.addEventListener('click',()=>globalThis.focusPlacementCheck({...issue,title:'Геометрия размещения',missing:[]}));item.appendChild(button);
                list.appendChild(item);
            }
            const labels={pass:'Расстояние выдержано по пункту',violation:'Меньше значения пункта',insufficient_data:'Недостаточно данных',source_pending:'Источник не проверен полностью',not_applicable:'Не применяется'};
            const countStatus=s=>analysis.checks.filter(c=>c.status===s).length;
            summary.textContent+=` По правилам: отклонений ${countStatus('violation')}, неполных проверок ${countStatus('insufficient_data')+countStatus('source_pending')}. Это не заключение о законности или безопасности участка.`;
            const filter=document.getElementById('rule-filter').value||'warnings';
            const objects = new Map(project.objects.map((object,i)=>[object.id,{name:object.name,number:i+1}]));
            const byNumber = (a,b)=>objects.get(a).number-objects.get(b).number;
            for(const row of reportRows(analysis.checks,filter)) {
                const first=row[0];
                if(row.length===1) {
                    const item=renderCheck(first,false);
                    addDataLink(item,first);
                    list.appendChild(item);
                    continue;
                }
                const group=document.createElement('li');
                group.className='check-group';
                group.dataset.ruleId=first.ruleId;
                const heading=document.createElement('strong');
                heading.textContent=first.ruleId==='PROFILE'?'Назначение территории':checkTitle(first)+boundary(first);
                const reason=document.createElement('p');
                reason.textContent=first.ruleId==='PROFILE'
                    ? 'Выберите назначение участка, чтобы определить, какие правила применимы.'
                    : 'Недостаточно данных. Нужно указать: '+first.missing.join(', ')+'.';
                const details=document.createElement('details');
                const toggle=document.createElement('summary');
                const pairs=first.objectIds.length===2;
                toggle.textContent=(pairs?'Пары и источники':'Объекты и источники')+' ('+row.length+')';
                const items=document.createElement('ul');
                // Pair counts grow quadratically. Build their links only on first expansion.
                const populate=()=>{
                    if (!details.open || items.children.length) return;
                    const entries=row.map(check=>({check,ids:[...check.objectIds].sort(byNumber)}));
                    entries.sort((a,b)=>byNumber(a.ids[0],b.ids[0]) || (pairs ? byNumber(a.ids[1],b.ids[1]) : 0));
                    for(const {check,ids} of entries) items.appendChild(renderCheck(check,ids));
                };
                details.addEventListener('toggle',populate);
                details.append(toggle,items);
                group.append(heading,reason);
                addDataLink(group,first);
                if (pairs) {
                    const field=first.ruleId==='P01'?'purpose':'ownership';
                    const ids=new Set(row.flatMap(check=>check.objectIds));
                    const target=project.objects.find(o=>ids.has(o.id) && o.assessment[field]==='unknown');
                    if (target) addAction(group,'Указать сведения для №'+objects.get(target.id).number,
                        ()=>openObjectField(target.id,field));
                }
                group.appendChild(details);
                list.appendChild(group);
            }
            function openObjectField(id,field) {
                globalThis.selectObject(id,true,()=>{
                    document.querySelector('.assessment-properties').open=true;
                    globalThis.openPanel('object-panel','object-'+field);
                });
            }
            function renderCheck(c,groupedIds) {
                const grouped=!!groupedIds;
                const item=document.createElement('li');item.className='rule-result'+(c.status==='violation'?' placement-issue':'');
                item.dataset.ruleId=c.ruleId;item.dataset.status=c.status;item.dataset.kind=c.side||c.edgeId?'border-gap':'object-gap';
                const button=document.createElement('button');button.type='button';
                const names=(groupedIds || c.objectIds).map(id=>{
                    const object=objects.get(id);
                    return grouped ? object.name+' · №'+object.number : object.name;
                }).join(' ↔ ');
                const metric=checkMetric(c);
                button.textContent=grouped ? `${names} — Показать на плане` :
                    `${names}${boundary(c)}: ${checkTitle(c)}. ${labels[c.status]}. ${metric}.`;
                button.addEventListener('click',()=>globalThis.focusPlacementCheck(c));
                item.appendChild(button);
                if (!grouped || c.reason || c.actual!==null || c.required!==null) {
                    const explanation=document.createElement('p');
                    explanation.textContent=grouped ? [c.reason,metric+'.'].filter(Boolean).join(' ') :
                        `${c.category==='user'?'Пользовательское ограничение':c.category==='geometry'?'Геометрия соединения':'Требование документа'}. ${c.reason||''}${c.missing.length?' Нужно указать: '+c.missing.join(', ')+'.':''}`;
                    item.appendChild(explanation);
                }
                const field=c.missing.find(name=>objectFields[name]);
                if (field && c.objectIds.length===1) {
                    addAction(item,'Указать сведения об объекте',()=>openObjectField(c.objectIds[0],objectFields[field]));
                }
                appendSource(item,c);
                return item;
            }
        }
        renderMeasurements(project, selectedId, view, analysis) {
            document.querySelectorAll('.distance-line').forEach(element => element.remove());
            const object = project.objects.find(item => item.id === selectedId);
            if (!object || object.status !== 'placed') return showMeasurements([], []);
            const rect = api.objectRect(object);
            const centre = { x: (rect.left + rect.right) / 2, y: (rect.top + rect.bottom) / 2 };
            const distances = api.borderDistances(project.plot, object);
            const segments = {
                left: [{ x: 0, y: centre.y }, { x: rect.left, y: centre.y }],
                right: [{ x: rect.right, y: centre.y }, { x: project.plot.width, y: centre.y }],
                top: [{ x: centre.x, y: 0 }, { x: centre.x, y: rect.top }],
                bottom: [{ x: centre.x, y: rect.bottom }, { x: centre.x, y: project.plot.length }]
            };
            const notes = [], full = [];
            const measure = (prefix, start, end, actual, required = null, options = {}) => {
                const {text, exact} = this.distanceLine(start, end, actual, required, view, options);
                notes.push(prefix + text);
                full.push(prefix + exact);
            };
            const names = {left:'Запад', right:'Восток', top:'Север', bottom:'Юг'};
            if (project.plot.kind === 'polygon') {
                for (const m of api.boundaryMeasurements(project.plot, object)) {
                    measure(m.label + ' ', m.start, m.end, m.actual);
                }
            } else {
                for (const [side, points] of Object.entries(segments)) {
                    measure(names[side] + ' ', ...points, distances[side]);
                }
            }
            const current=analysis.checks.find(c=>this.focusedCheck&&c.ruleId===this.focusedCheck.ruleId&&c.edgeId===this.focusedCheck.edgeId&&c.side===this.focusedCheck.side&&c.lineId===this.focusedCheck.lineId&&c.windowIndex===this.focusedCheck.windowIndex&&c.objectIds.join('|')===this.focusedCheck.objectIds.join('|'));
            if (current?.start && current.end) {
                measure(current.title + ' — ', current.start, current.end, current.actual,
                    current.required, {pair:true, status:current.status});
            }
            const objects = new Map(project.objects.map(item => [item.id, item.name]));
            for (const pair of analysis.pairs) {
                if (!pair.objectIds.includes(object.id)) continue;
                const reversed = pair.objectIds[1] === object.id;
                measure(objects.get(pair.objectIds[reversed ? 0 : 1]) + ' — ',
                    reversed ? pair.end : pair.start, reversed ? pair.start : pair.end,
                    pair.distance, pair.required, { pair: true, status: pair.relation });
            }
            showMeasurements(notes, full.some((value, i) => value !== notes[i]) ? full : []);
            fitMeasurements(this.container);
        }
        distanceLine(start, end, actual, required, view, options = {}) {
            const a = api.toScreen(start, view), b = api.toScreen(end, view);
            const ok = options.status !== 'overlap' && (required===null || actual >= required);
            const color=options.status==='overlap'?'#f44336':required===null?'#546e7a':ok?'#4caf50':'#f44336';
            const line = document.createElement('div');
            line.className = 'distance-line' + (options.pair ? ' pair-measurement' : '');
            if (options.status) line.dataset.status = options.status;
            Object.assign(line.style, {
                left: a.x + 'px', top: a.y + 'px', width: Math.hypot(b.x - a.x, b.y - a.y) + 'px',
                height: '2px', backgroundColor: color, transformOrigin: '0 0',
                transform: `rotate(${Math.atan2(b.y - a.y, b.x - a.x)}rad)`
            });
            this.container.appendChild(line);
            const label = document.createElement('div');
            label.className = 'distance-line distance-label';
            label.dataset.dx = b.x - a.x;
            label.dataset.dy = b.y - a.y;
            label.textContent = options.status === 'allowed-overlay' ? 'Наложение' :
                options.status === 'overlap' ? 'Пересечение' : compactDistance(actual);
            Object.assign(label.style, {
                left: (a.x + b.x) / 2 + 'px', top: (a.y + b.y) / 2 + 'px',
                borderColor: color
            });
            this.container.appendChild(label);
            if (options.status === 'allowed-overlay' || options.status === 'overlap') {
                const text = options.status === 'overlap' ? 'Пересечение контуров' : 'Наложение зон / кроны (разрешено геометрией)';
                return {text, exact:text};
            }
            const minimum = required == null ? '' : ` (минимум по выбранному правилу ${required} м)`;
            const suffix = minimum + (options.status === 'touching' ? ' — касание' : '');
            return {text:label.textContent + suffix, exact:metres(actual) + suffix};
        }
    }
    api.compactDistance = compactDistance;
    api.Renderer = Renderer;
})();
