const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

// Small DOM boundary; geometry assertions below use real project behaviour,
// not CSS layout. Actual layout and dragging are also checked in the browser.
test('YM-101 compact coordinates and exact values use different precision without clearance labels',()=>{
    const app=editor();
    const choice=near=>app.run(`objectChoice({type:'shed',name:'Сарай',status:'placed',x:-0.003,y:10.1},0,${near}).textContent`);
    assert.match(choice(true),/X ≈\u00a00\u00a0м · Y 10,1\u00a0м/);
    assert.match(choice(false),/X -0,003\u00a0м · Y 10,1\u00a0м/);
});

function editor(options = {}) {
    const ids = new Map();
    const downloads = [], blobs = new Map();
    class Element {
        constructor(tag = 'div') {
            this.tagName = tag;
            this.style = { setProperty() {} };
            this.dataset = {};
            this.children = [];
            this.className = '';
            this.value = '';
            this.textContent = '';
            this.clientWidth = 650;
            this.clientHeight = 500;
            this.listeners = {};
            this.classList = {
                contains: name => this.className.split(' ').includes(name),
                toggle: (name, enabled) => {
                    const names = new Set(this.className.split(' ').filter(Boolean));
                    if (enabled) names.add(name); else names.delete(name);
                    this.className = [...names].join(' ');
                }
            };
        }
        addEventListener(type, fn) { this.listeners[type] = fn; }
        showModal() { this.open=true; }
        close() { this.open=false; }
        removeEventListener(type) { delete this.listeners[type]; }
        setPointerCapture(id) { this.capturedPointer = id; }
        hasPointerCapture(id) { return this.capturedPointer === id; }
        releasePointerCapture(id) { if(this.capturedPointer===id)this.capturedPointer=null; }
        setAttribute(name, value) { this[name] = value; }
        click() { downloads.push({ filename: this.download, blob: blobs.get(this.href) }); }
        appendChild(child) {
            child.remove();
            child.parentElement = this;
            this.children.push(child);
            return child;
        }
        append(...children) { children.forEach(child => this.appendChild(child)); }
        replaceChildren(...children) {
            this.children.forEach(child => { child.parentElement = null; });
            this.children = [];
            this.append(...children);
        }
        remove() {
            if (this.parentElement) {
                const parent = this.parentElement;
                parent.children = parent.children.filter(child => child !== this);
                this.parentElement = null;
            }
        }
        set innerHTML(value) { this.replaceChildren(); }
        get innerHTML() { return ''; }
        get offsetLeft() { return parseFloat(this.style.left) || 0; }
        get offsetTop() { return parseFloat(this.style.top) || 0; }
        get offsetWidth() { return parseFloat(this.style.width) || 0; }
        get offsetHeight() { return parseFloat(this.style.height) || 0; }
        getBoundingClientRect() {
            return {
                left: this.offsetLeft, top: this.offsetTop,
                right: this.offsetLeft + this.offsetWidth,
                bottom: this.offsetTop + this.offsetHeight,
                width: this.offsetWidth || this.clientWidth,
                height: this.offsetHeight || this.clientHeight
            };
        }
    }
    const get = id => {
        if (!ids.has(id)) ids.set(id, new Element());
        return ids.get(id);
    };
    for (const id of ['object-purpose','object-attached-to']) {
        Object.defineProperty(get(id),'options',{get(){return this.children;}});
    }
    const container = get('container');
    container.appendChild(get('plot'));
    const all = () => {
        const found = new Set();
        function visit(el) { if (found.has(el)) return; found.add(el); el.children.forEach(visit); }
        ids.forEach(visit);
        return [...found];
    };
    const document = {
        body: new Element('body'),
        getElementById: get,
        querySelector: () => container,
        querySelectorAll: selector => selector.startsWith('#')
            ? selector.split(',').map(s => get(s.trim().slice(1)))
            : all().filter(el => el.classList.contains(selector.slice(1))),
        createElement: tag => new Element(tag),
        listeners: {},
        addEventListener(type,fn) { this.listeners[type]=fn; }, removeEventListener(type) { delete this.listeners[type]; }
    };
    const alerts = [];
    const storage = options.storage || memoryStorage();
    const testWindow = { addEventListener() {} };
    Object.defineProperty(testWindow,'localStorage',{ get() {
        if (options.storageAccessError) throw new Error('Storage access denied');
        return storage;
    } });
    const context = vm.createContext({ document, console, Blob, crypto:require('node:crypto'),
        URL: { createObjectURL(blob) { const url='blob:'+blobs.size; blobs.set(url,blob); return url; }, revokeObjectURL() {} },
        setTimeout(fn) { fn(); }, clearTimeout() {}, alert(message) { alerts.push(message); }, window: testWindow });
    const root = path.join(__dirname, '..');
    const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
    const run = code => vm.runInContext(code, context);
    get('plot-width').value = '20'; get('plot-length').value = '35';
    get('building-type').value = 'house';
    for (const id of ['building-width', 'building-length']) {
        get(id).value = html.match(new RegExp(`<input[^>]+id="${id}"[^>]+value="([^"]+)"`))[1];
    }
    const initialHtml=html.replace(/<template\b[^>]*>[\s\S]*?<\/template>/g,'');
    const exportSrc=html.match(/<template id="export-script"><script src="([^"]+)"/)[1];
    get('export-script').content={firstElementChild:{src:exportSrc}};
    document.head={append(script){
        assert.equal(script.src,exportSrc);
        run(fs.readFileSync(path.join(root,script.src),'utf8'));
        script.onload();
    }};
    for (const [, src] of initialHtml.matchAll(/<script\s+src="([^"]+)"/g)) {
        vm.runInContext(fs.readFileSync(path.join(root, src), 'utf8'), context, { filename: src });
    }
    if (!options.bootOnly) run('createPlot()');
    return {
        get, run, alerts, downloads,
        add() { run('createBuilding()'); },
        state() {
            return run('typeof project === "undefined" ? {objects: buildings} : project');
        },
        place(x, y) {
            const element = document.querySelectorAll('.building')[0];
            const start = element.getBoundingClientRect();
            context.event = { button: 0, currentTarget: element, clientX: start.left, clientY: start.top, preventDefault() {} };
            run('startDrag(event)');
            const target = run(`typeof view === 'undefined' ? {x:plotElement.offsetLeft + ${x} * scaleFactor, y:plotElement.offsetTop + ${y} * scaleFactor} : YardMap.toScreen({x:${x},y:${y}}, view)`);
            context.event = { clientX: target.x, clientY: target.y };
            run('drag(event); stopDrag()');
        }
    };
}

test('YM-038 catalog keeps valid pairs per type and resets preferences for a new project', () => {
    const app = editor();
    const choose = type => {
        app.get('building-type').value = type;
        app.get('building-type').listeners.change();
        return [app.get('building-width').value, app.get('building-length').value];
    };
    const input = (side, value) => {
        const field = app.get('building-' + side);
        field.value = value;
        field.listeners.input();
    };
    choose('house');
    input('width','8');
    input('length','12');
    input('width','0');
    assert.deepEqual(choose('garage'),['5','6']);
    input('width','3');
    assert.deepEqual(choose('house'),['8','12']);
    assert.deepEqual(choose('garage'),['3','6']);
    choose('gate');
    input('width','-2');
    input('length','');
    app.add();
    assert.equal(app.get('building-length')['aria-invalid'],'true');
    input('length','0');
    assert.equal(app.get('building-length')['aria-invalid'],'false');
    assert.equal(app.get('building-length-error').textContent,'');
    assert.deepEqual(choose('communication'),['4','0']);
    assert.deepEqual(choose('gate'),['-2','0']);
    assert.equal(app.state().objects.length,0);
    app.run('requestNewProject();confirmNewProject()');
    assert.deepEqual(choose('house'),['5','6']);
});

test('YM-017 catalog click placement is cancellable and commits once with grid snapping', () => {
    const storage = memoryStorage(), app = editor({storage});
    const click = id => app.get(id).listeners.click();
    const dialog = app.get('catalog-panel');
    dialog.showModal = () => { dialog.open = true; };
    dialog.close = () => { dialog.open = false; };
    const before = JSON.stringify(app.state()), writes = storage.writes;
    click('open-catalog');
    assert.equal(dialog.open, true);
    click('place-on-plan');
    assert.equal(dialog.open, false);
    click('cancel-placement');
    assert.equal(JSON.stringify(app.state()), before);
    assert.equal(storage.writes, writes);
    app.run('viewState.snapEnabled=true;changeZoom(1.25)');
    click('open-catalog'); click('place-on-plan');
    const p = app.run('YardMap.toScreen({x:4.1,y:6.8},view)');
    const tap = () => app.get('container').listeners.click({clientX:p.x,clientY:p.y,target:app.get('plot')});
    tap(); tap();
    assert.equal(storage.writes, writes + 1);
    assert.deepEqual(Array.from(app.state().objects,o=>[o.x,o.y,o.status]), [[4,7,'placed']]);
    app.run('undoAction()');
    assert.equal(app.state().objects.length,0);
});

test('YM-017 exact coordinates bypass snapping and invalid input creates nothing', () => {
    const app = editor();
    app.get('catalog-panel').close = () => {};
    app.run('viewState.snapEnabled=true');
    const submit = () => app.get('place-exact').listeners.click();
    app.get('catalog-x').value='2.125';
    submit();
    assert.equal(app.state().objects.length,0);
    app.get('catalog-y').value='0';
    submit();
    assert.deepEqual(Array.from(app.state().objects,o=>[o.x,o.y]),[[2.125,0]]);
    app.get('create-building').listeners.click();
    assert.equal(app.state().objects[1].status,'waiting');
});

test('YM-018 quick properties edit only the selected house, preserve view on cancel and focus errors', () => {
    const storage=memoryStorage(), app=editor({storage});
    const get=app.get, dialog=get('quick-properties');
    dialog.showModal=()=>{dialog.open=true;};
    dialog.close=()=>{dialog.open=false;};
    let focus='';
    for (const id of ['object-name','object-x','object-length','open-properties']) get(id).focus=()=>{focus=id;};
    const click=id=>get(id).listeners.click();
    assert.equal(get('open-properties').hidden,true);
    app.add();app.run('YardMap.placeObject(project,selectedId,2,3);render()');app.add();
    app.run('YardMap.placeObject(project,selectedId,11,14);render();changeZoom(1.25);panView(15,10)');
    const before=app.run('JSON.stringify(viewState)'), writes=storage.writes;
    assert.equal(get('open-properties').hidden,false);
    assert.equal(get('selected-name').textContent,'Дом');
    click('open-properties');
    assert.equal(dialog.open,true);
    assert.equal(get('object-x').value,'11');
    get('object-x').value='8';
    click('cancel-properties');
    assert.equal(get('draft-choice').open,true);
    assert.equal(dialog.open,true);
    click('draft-discard');
    assert.equal(dialog.open,false);
    assert.equal(get('object-x').value,'11');
    assert.equal(app.run('JSON.stringify(viewState)'),before);
    assert.equal(storage.writes,writes);
    click('open-properties');
    get('object-x').value='';
    click('save-properties');
    assert.equal(focus,'object-x');
    assert.equal(dialog.open,true);
    get('object-x').value='12';
    get('object-length').value='0';
    click('save-properties');
    assert.equal(focus,'object-length');
    get('object-length').value='6';
    get('object-name').value='Гостевой дом';
    click('save-properties');
    assert.equal(dialog.open,false);
    assert.equal(storage.writes,writes+1);
    assert.equal(get('selected-name').textContent,'Гостевой дом');
    assert.deepEqual(Array.from(app.state().objects,o=>o.x),[2,12]);
    app.run('selectObject(project.objects[0].id)');
    click('open-properties');
    assert.equal(get('object-x').value,'2');
});

function memoryStorage(initial = null) {
    const data = new Map(initial === null ? [] : [['yardmap.project.v1',initial]]);
    return { data, writes: 0, failWrites: false,
        getItem(key) { return data.get(key) ?? null; },
        setItem(key,value) { if(this.failWrites) throw new Error('Quota exceeded'); this.writes++; data.set(key,value); }
    };
}
test('polygon editor commits atomically, keeps edge context, supports history and variants',()=>{
    const storage=memoryStorage(),app=editor({storage});
    assert.equal(app.run('typeof applyPlotContour'),'function');
    app.run('plotDraftRows[2].fields.x.value="12";plotDraftRows[0].fields.border.value="road";plotDraftRows[0].fields.lanes.value="one";plotDraftRows[0].fields.minimum.value="4";applyPlotContour()');
    assert.equal(app.state().plot.kind,'polygon');assert.equal(app.state().version,2);
    assert.equal(app.state().plot.vertices[0].minimum,4);
    assert.match(app.get('plot').style.clipPath,/polygon/);
    const saved=JSON.stringify(app.state()),writes=storage.writes;
    app.run('plotDraftRows[1].fields.x.value="0";plotDraftRows[1].fields.y.value="0";applyPlotContour()');
    assert.equal(JSON.stringify(app.state()),saved);assert.equal(storage.writes,writes);
    assert.ok(app.get('plot-contour-error').textContent);
    app.run('undoAction()');assert.notEqual(app.state().plot.kind,'polygon');
    app.run('redoAction();createVariant()');assert.equal(app.state().plot.kind,'polygon');
    assert.equal(app.state().version,2);
    assert.equal(editor({storage,bootOnly:true}).state().plot.kind,'polygon');
});
function savedProject(text) {
    const data=JSON.parse(text);
    return data.workspaceVersion ? data.variants.find(item=>item.id===data.activeId).project : data;
}
test('canvas history help opens by click or focus, stays current and closes with Escape',()=>{
    const app=editor(),help=app.get('history-help'),popup=app.get('history-tooltip');
    assert.equal(typeof help.listeners.click,'function');assert.equal(popup.hidden,true);
    help.listeners.click();assert.equal(popup.hidden,false);assert.equal(help['aria-expanded'],'true');
    app.add();assert.match(app.get('history-status').textContent,/Действий для отмены: 2/);
    app.run('undoAction()');assert.match(app.get('history-status').textContent,/Действий для отмены: 1/);
    app.get('history-controls').listeners.keydown({key:'Escape',preventDefault(){},stopPropagation(){}});
    assert.equal(popup.hidden,true);assert.equal(help['aria-expanded'],'false');
    app.get('history-controls').listeners.focusin();assert.equal(popup.hidden,false);
    app.get('history-controls').listeners.focusout({relatedTarget:null});assert.equal(popup.hidden,true);
});
test('history overlay stops pointer and wheel gestures from reaching the canvas',()=>{
    const app=editor(),controls=app.get('history-controls');let stopped=0;
    assert.equal(typeof controls.listeners.pointerdown,'function');
    controls.listeners.pointerdown({stopPropagation(){stopped++;}});
    controls.listeners.wheel({stopPropagation(){stopped++;}});assert.equal(stopped,2);
});
test('background controls preserve object geometry, undo calibration and export a standalone print plan',async()=>{
    const storage=memoryStorage(),app=editor({storage});app.add();app.place(3,4);
    const objects=JSON.stringify(app.state().objects);
    assert.equal(app.run('typeof applyBackgroundSettings'),'function');
    app.run('YardMap.setBackground(project,{name:"Фото",dataUrl:null,pixelWidth:100,pixelHeight:80,metresPerPixel:.1,x:0,y:0,opacity:.5,locked:false,visible:false});render();saveCommittedProject()');
    app.get('background-x').value='2';app.get('background-y').value='3';app.get('background-opacity').value='.3';app.get('background-visible').checked=false;
    app.run('applyBackgroundSettings()');assert.equal(app.state().background.x,2);
    for(const [key,value] of Object.entries({ax:'0',ay:'0',bx:'50',by:'0',distance:'10'}))app.get('calibration-'+key).value=value;
    app.run('applyBackgroundCalibration()');assert.equal(app.state().background.metresPerPixel,.2);assert.equal(JSON.stringify(app.state().objects),objects);
    app.run('undoAction()');assert.equal(app.state().background.metresPerPixel,.1);
    app.get('export-paper').value='A4';app.get('export-orientation').value='landscape';app.get('export-scale').value='';
    assert.equal(app.run('typeof YardMap.buildPlanSvg'),'undefined');
    await app.run('downloadPlanSvg()');assert.equal(app.downloads.at(-1).filename,'yardmap-plan.svg');
    assert.match(await app.downloads.at(-1).blob.text(),/Масштабная линейка/);
    const reloaded=editor({storage,bootOnly:true});assert.equal(reloaded.state().background.x,2);assert.equal(reloaded.state().background.dataUrl,null);
});
test('print preview is invalidated when the plan changes',()=>{
    const app=editor();assert.equal(app.run('typeof planExportKey'),'function');
    app.run('planPreviewState=planExportKey();planPreviewBlob=new Blob(["preview"])');app.get('export-preview').hidden=false;
    assert.equal(app.run('outputRaster({sourceKey:planExportKey()})===planPreviewBlob'),true);
    app.run('planRaster=()=>"render"');
    assert.equal(app.run('outputRaster({sourceKey:"changed"})'),'render');
    app.add();assert.equal(app.get('export-preview').hidden,true);
    assert.equal(app.run('planPreviewBlob'),null);
});
test('moving a polygon vertex updates area and checks; selecting a check highlights its edge',()=>{
    const app=editor();app.run('plotDraftRows[0].fields.minimum.value="4";applyPlotContour()');app.add();app.place(3,3);
    app.run('focusPlacementCheck(YardMap.analyzePlacement(project).checks.find(c=>c.ruleId==="U02"&&c.edgeId==="vertex-1"))');
    assert.ok(app.run('document.querySelectorAll(".focused-border").some(e=>e.dataset.edgeId==="vertex-1")'));
    const area=app.run('YardMap.areaSummary(project).plot');
    app.run('plotDraftRows[2].fields.x.value="10";applyPlotContour()');
    assert.ok(app.run('YardMap.areaSummary(project).plot')<area);
    app.run('undoAction()');assert.equal(app.run('YardMap.areaSummary(project).plot'),area);
});

test('YM-040 20 houses share a missing purpose prompt while retaining 190 pair checks',()=>{
    const app=editor();
    app.run(`
        project.assessment.territory='gardening';
        for(let i=0;i<20;i++) YardMap.placeObject(project,YardMap.addObject(project,'house',3,4).id,1+i%4*5,1+Math.floor(i/4)*7);
        render();
    `);
    const rows=app.get('placement-issues').children.filter(row=>row.dataset.ruleId==='P01');
    assert.equal(rows.length,1);
    assert.equal(rows[0].className,'check-group');
    const details=rows[0].children.at(-1);
    assert.equal(details.children[1].children.length,0);
    details.open=true;
    details.listeners.toggle();
    details.listeners.toggle();
    const pairs=app.run('document.querySelectorAll(".rule-result").filter(el=>el.dataset.ruleId==="P01")');
    assert.equal(pairs.length,190);
    assert.match(pairs[0].children[0].textContent,/№1 ↔ Дом · №2 /);
    assert.equal(new Set(pairs.map(item=>item.children[0].textContent)).size,190);
});

test('YM-040 only matching incomplete checks share a row, violations stay separate',()=>{
    const app=editor();
    app.run(`
        for (let i=0;i<5;i++) YardMap.placeObject(project,YardMap.addObject(project,'house',2,2).id,1,1+5*i);
        const checks=YardMap.analyzePlacement(project).checks;
        checks[2].missing=['Назначение объекта'];
        for(const c of checks.slice(3)) Object.assign(c,{status:'violation',missing:[],actual:1,required:2});
        renderer.renderPlacementReport(project,{issues:[],checks,checkedObjects:5,contacts:0});
    `);
    const rows=app.get('placement-issues').children;
    assert.equal(rows.length,4);
    assert.equal(rows[0].className,'check-group');
    assert.equal(rows[1].dataset.status,'insufficient_data');
    assert.equal(rows[2].dataset.status,'violation');
    assert.equal(rows[3].dataset.status,'violation');
    assert.match(app.get('placement-summary').textContent,/отклонений 2, неполных проверок 3/);
});

test('rule settings and object properties recompute warnings, focus pair and persist through undo',()=>{
    const app=editor();app.add();app.place(2,4);
    app.get('assessment-territory').value='gardening';app.get('assessment-sewer').value='no';
    app.get('assessment-local-road').value='';
    for(const side of ['north','east','south','west'])app.get('assessment-lanes-'+side).value='unknown';
    assert.equal(typeof app.get('apply-assessment').listeners.click,'function');
    app.run('applyAssessmentSettings()');app.get('west-side').value='neighbor';
    app.run('YardMap.setBorder(project,"west","neighbor")');
    app.get('object-ownership').value='own';app.get('object-purpose').value='house';
    app.get('object-standalone').value='yes';app.get('object-measurement').value='wall';
    for(const side of ['left','right','top','bottom'])app.get('object-projection-'+side).value='0';
    app.get('object-height').value='3';app.get('object-drainage').value='own';app.get('object-attached-to').value='';
    app.run('applyObjectProperties()');
    assert.ok(app.run('YardMap.analyzePlacement(project).checks.some(c=>c.ruleId==="B01"&&c.status==="violation")'));
    assert.ok(app.run('document.querySelectorAll(".rule-result").some(e=>e.dataset.ruleId==="B01")'));
    app.run('focusPlacementCheck(YardMap.analyzePlacement(project).checks.find(c=>c.ruleId==="B01"))');
    assert.equal(app.run('selectedId'),app.state().objects[0].id);
    assert.ok(app.run('viewState.zoom>=1'));
    const saved=app.run('YardMap.parseProject(YardMap.serializeProject(project))');
    assert.equal(saved.objects[0].assessment.purpose,'house');
    app.run('undoAction()');assert.equal(app.state().objects[0].assessment.purpose,'unknown');
});

test('pointer gestures capture touch on stable canvas and commit one completed movement', () => {
    const storage=memoryStorage(),app=editor({storage});app.add();
    assert.equal(app.run('typeof renderer.elements.get(selectedId).listeners.pointerdown'),'function','pointer input is wired');
    const beforeCounts=app.run('history.counts().undo'),writes=storage.writes;
    app.run(`el=renderer.elements.get(selectedId);r=el.getBoundingClientRect();
        el.listeners.pointerdown({button:0,pointerType:'touch',pointerId:7,isPrimary:true,currentTarget:el,clientX:r.left,clientY:r.top,preventDefault(){}})`);
    assert.equal(app.get('container').capturedPointer,7);
    app.run(`target=YardMap.toScreen({x:4,y:5},view);document.listeners.pointermove({pointerId:7,clientX:target.x,clientY:target.y});
        document.listeners.pointermove({pointerId:7,clientX:target.x,clientY:target.y})`);
    assert.equal(storage.writes,writes);
    app.run('document.listeners.pointerup({pointerId:7})');
    assert.equal(app.run('activeDrag'),null);assert.equal(app.get('container').capturedPointer,null);
    assert.equal(app.run('history.counts().undo'),beforeCounts+1);
    assert.ok(Math.abs(app.state().objects[0].x-4)<1e-9);
    assert.equal(savedProject(storage.data.get('yardmap.project.v1')).objects[0].status,'placed');
});

test('pointer gestures cancel on pointercancel and lost capture without changing history or save', () => {
    const storage=memoryStorage(),app=editor({storage});app.add();app.place(4,5);
    assert.equal(app.run('typeof cancelPointerGesture'),'function','pointer cancellation is available');
    const before=JSON.stringify(app.state()),counts=app.run('JSON.stringify(history.counts())'),writes=storage.writes;
    for(const kind of ['pointercancel','lostpointercapture']) {
        app.run(`el=renderer.elements.get(selectedId);startDrag({button:0,pointerId:7,isPrimary:true,currentTarget:el,clientX:0,clientY:0,preventDefault(){}});
            drag({pointerId:7,clientX:250,clientY:200});`);
        if(kind==='pointercancel')app.run('document.listeners.pointercancel({pointerId:7})');
        else app.get('container').listeners.lostpointercapture({pointerId:7});
        assert.equal(JSON.stringify(app.state()),before);assert.equal(app.run('activeDrag'),null);
        assert.equal(app.run('JSON.stringify(history.counts())'),counts);assert.equal(storage.writes,writes);
    }
});

test('pointer gestures ignore other pointers and non-primary input throughout gesture', () => {
    const app=editor();app.add();assert.equal(app.run('typeof cancelPointerGesture'),'function','pointer ownership is available');
    app.run(`el=renderer.elements.get(selectedId);startDrag({button:0,pointerId:8,isPrimary:false,currentTarget:el,clientX:0,clientY:0,preventDefault(){}})`);
    assert.equal(app.run('activeDrag'),null);
    app.run(`startDrag({button:0,pointerId:7,isPrimary:true,currentTarget:el,clientX:0,clientY:0,preventDefault(){}})`);
    const before=JSON.stringify(app.state());
    app.run(`drag({pointerId:8,clientX:250,clientY:200});stopDrag({pointerId:8});cancelPointerGesture({pointerId:8})`);
    assert.equal(JSON.stringify(app.state()),before);assert.notEqual(app.run('activeDrag'),null);
    app.run('cancelPointerGesture({pointerId:7})');assert.equal(app.run('activeDrag'),null);
});

test('pointer gestures pan with touch and restore view on interruption without model changes', () => {
    const app=editor();assert.equal(app.run('typeof cancelPointerGesture'),'function','pan cancellation is available');
    const before=JSON.stringify(app.state()),left=app.run('view.left');
    app.run(`viewState.panMode=true;startPan({button:0,pointerId:7,isPrimary:true,clientX:100,clientY:100,preventDefault(){}});
        movePan({pointerId:7,clientX:150,clientY:120})`);
    assert.equal(app.run('view.left'),left+50);
    app.run('cancelPointerGesture({pointerId:7})');assert.equal(app.run('view.left'),left);
    assert.equal(JSON.stringify(app.state()),before);assert.equal(app.run('activePan'),null);
});

test('pointer capture failure restores data and clears gesture listeners', () => {
    const app=editor();app.add();const before=JSON.stringify(app.state());
    app.get('container').setPointerCapture=()=>{throw new Error('Capture failed');};
    app.run(`el=renderer.elements.get(selectedId);startDrag({button:0,pointerId:7,isPrimary:true,currentTarget:el,clientX:0,clientY:0,preventDefault(){}})`);
    assert.equal(app.run('activeDrag'),null);assert.equal(JSON.stringify(app.state()),before);
    assert.equal(app.run('typeof document.listeners.pointermove'),'undefined');
    app.run(`viewState.panMode=true;startPan({button:0,pointerId:7,isPrimary:true,clientX:0,clientY:0,preventDefault(){}})`);
    assert.equal(app.run('activePan'),null);assert.equal(app.run('typeof document.listeners.pointerup'),'undefined');
});

test('pointer tap preserves waiting state and completed release ignores subsequent capture loss', () => {
    const app=editor();app.add();const count=app.run('history.counts().undo');
    app.run(`el=renderer.elements.get(selectedId);r=el.getBoundingClientRect();startDrag({button:0,pointerId:7,isPrimary:true,currentTarget:el,clientX:r.left,clientY:r.top,preventDefault(){}});stopDrag({pointerId:7});cancelPointerGesture({pointerId:7})`);
    assert.equal(app.state().objects[0].status,'waiting');assert.equal(app.run('history.counts().undo'),count);
    app.run(`startDrag({button:0,pointerId:7,isPrimary:true,currentTarget:el,clientX:r.left,clientY:r.top,preventDefault(){}});
        target=YardMap.toScreen({x:4,y:5},view);drag({pointerId:7,clientX:target.x,clientY:target.y});stopDrag({pointerId:7})`);
    const before=JSON.stringify(app.state());app.run('cancelPointerGesture({pointerId:7})');
    assert.equal(JSON.stringify(app.state()),before);assert.equal(app.run('history.counts().undo'),count+1);
});

test('YM-020 rotation keeps the active plan in view without scrolling away from an editor', () => {
    const app=editor();
    const moves=[];
    app.get('fit-view').scrollIntoView=options=>moves.push(options.block);
    app.run('window.innerWidth=390;window.innerHeight=844;resizeView()');
    app.run('window.innerWidth=844;window.innerHeight=390;resizeView();resizeView()');
    assert.deepEqual(moves,['start']);
    app.run('window.innerWidth=390;window.innerHeight=844;resizeView()');
    assert.deepEqual(moves,['start','start']);
    app.add();app.place(3,4);
    app.get('object-x').value='5.125';
    app.get('object-x').listeners.input();
    app.run('quick.open=true;document.activeElement=document.getElementById("object-x");window.innerWidth=844;window.innerHeight=390;resizeView()');
    assert.equal(app.get('object-x').value,'5.125');
    assert.equal(app.run('document.activeElement===document.getElementById("object-x")'),true);
    assert.equal(moves.length,2);
    app.run('quick.open=false;document.activeElement=null;plotContainer.getBoundingClientRect=()=>({top:-900,bottom:-200});window.innerWidth=390;window.innerHeight=844;resizeView()');
    assert.equal(moves.length,2);
});

test('YM-020 rotating an open dialog reveals the focused input and restores plan on close', () => {
    const app=editor();
    const moves=[];
    app.get('fit-view').scrollIntoView=()=>moves.push('plan');
    app.get('object-x').scrollIntoView=options=>moves.push(options.block);
    app.run('window.innerWidth=390;window.innerHeight=844;resizeView();quick.open=true;document.activeElement=document.getElementById("object-x");window.innerWidth=844;window.innerHeight=390;resizeView()');
    assert.deepEqual(moves,['center']);
    app.run('quick.open=false;quick.listeners.close()');
    assert.deepEqual(moves,['center','plan']);
});

test('YM-019 undo and redo keep the current grid while restoring positions and coverage', () => {
    const app=editor();
    app.add(); app.place(3,4);
    app.run('changeZoom(1.25);panView(32,-18)');
    const grid=()=>app.run('JSON.stringify(view)');
    const initial=grid();
    app.place(18,4);
    const check=(x,area,expected)=>{
        assert.ok(Math.abs(app.state().objects[0].x-x)<1e-8);
        assert.equal(app.run('renderer.areas.covered'),area);
        assert.equal(grid(),expected);
    };
    check(18,12,initial);
    app.run('undoAction()');
    check(3,30,initial);
    app.run('panView(-20,25);changeZoom(1.25)');
    const afterPan=grid();
    app.run('redoAction()');
    check(18,12,afterPan);
    app.get('fit-view').listeners.click();
    assert.equal(app.run('viewState.zoom===1 && viewState.panX===0 && viewState.panY===0'),true);
});

test('YM-019 history fits a restored plot or changed outline, preserving the view for polygon edits inside it', () => {
    const app=editor();
    const reset=()=>assert.equal(app.run('viewState.zoom===1 && viewState.panX===0 && viewState.panY===0'),true);
    const zoom='changeZoom(2);panView(23,16);';
    app.run(zoom+'undoAction()');
    assert.equal(app.state().plot,null);
    app.run('redoAction()');
    reset();
    app.run('plotDraftRows[2].fields.x.value="12";applyPlotContour()');
    app.run('plotDraftRows[2].fields.x.value="14";applyPlotContour()');
    app.run(zoom+'undoAction()');
    assert.equal(app.state().plot.vertices[2].x,12);
    reset();
    app.run(zoom);
    app.add();
    app.run('undoAction()');
    assert.equal(app.run('viewState.zoom'),2);
});

test('view controls zoom and pan without changing geometry, history or storage', () => {
    const storage=memoryStorage(),app=editor({storage});app.add();app.place(4,5);
    assert.equal(app.run('typeof changeZoom'),'function','zoom is available');
    const before=JSON.stringify(app.state()),counts=app.run('JSON.stringify(history.counts())'),writes=storage.writes;
    const scale=app.run('view.scale'),left=app.run('view.left');
    app.run('changeZoom(2);panView(50,-30)');
    assert.equal(app.run('view.scale'),scale*2);
    assert.notEqual(app.run('view.left'),left);
    assert.equal(JSON.stringify(app.state()),before);
    assert.equal(app.run('JSON.stringify(history.counts())'),counts);assert.equal(storage.writes,writes);
    app.run('fitView()');assert.equal(app.run('view.scale'),scale);assert.equal(app.run('view.left'),left);
    app.place(8,9);assert.ok(Math.abs(app.state().objects[0].x-8)<1e-9);
});

test('view controls snap metre coordinates at different zooms and allow exact inputs', () => {
    const app=editor();app.add();assert.equal(app.run('typeof applyViewSettings'),'function','snap is available');
    app.get('grid-step').value='0.5';app.get('snap-enabled').checked=true;app.get('grid-visible').checked=true;
    app.run('applyViewSettings();changeZoom(2);panView(-50,40)');app.place(4.26,5.24);
    assert.equal(app.state().objects[0].x,4.5);assert.equal(app.state().objects[0].y,5);
    app.get('object-x').value='4.125';app.get('object-y').value='5.375';app.run('applyObjectProperties()');
    assert.equal(app.state().objects[0].x,4.125);
    app.get('snap-enabled').checked=false;app.run('applyViewSettings();changeZoom(0.5)');app.place(7.125,8.375);
    assert.ok(Math.abs(app.state().objects[0].x-7.125)<1e-9);
});

test('view controls grid follows metre scale and rejects invalid step without altering settings', () => {
    const app=editor();assert.equal(app.run('typeof applyViewSettings'),'function','grid controls are available');
    app.get('grid-step').value='2';app.get('grid-visible').checked=true;app.run('applyViewSettings()');
    const size=app.get('plot').style.backgroundSize;
    assert.equal(parseFloat(size),app.run('view.scale')*2);
    app.run('changeZoom(2)');assert.equal(parseFloat(app.get('plot').style.backgroundSize),parseFloat(size)*2);
    const before=app.run('JSON.stringify(viewState)');app.get('grid-step').value='0';app.run('applyViewSettings()');
    assert.equal(app.run('JSON.stringify(viewState)'),before);assert.match(app.get('view-error').textContent,/шаг|Шаг/);
    app.get('grid-step').value='2';app.get('grid-visible').checked=false;app.run('applyViewSettings()');
    assert.equal(app.get('plot').style.backgroundImage,'none');
});

test('view controls distinguish pan gestures from object dragging and cancel transient movement', () => {
    const app=editor();app.add();app.place(4,5);assert.equal(app.run('typeof startPan'),'function','pan mode is available');
    const before=JSON.stringify(app.state()),original=app.run('view.left');
    app.run(`viewState.panMode=true;startDrag({button:0,currentTarget:renderer.elements.get(selectedId),clientX:0,clientY:0,preventDefault(){}});
        startPan({button:0,clientX:100,clientY:100,preventDefault(){}});movePan({clientX:130,clientY:120});stopPan()`);
    assert.equal(app.run('activeDrag'),null);assert.equal(app.run('view.left'),original+30);
    assert.equal(JSON.stringify(app.state()),before);
    app.run('viewState.panMode=false');app.place(8,9);
    const placed=JSON.stringify(app.state());
    app.run(`startDrag({button:0,currentTarget:renderer.elements.get(selectedId),clientX:0,clientY:0,preventDefault(){}});drag({clientX:250,clientY:200});changeZoom(2)`);
    assert.equal(JSON.stringify(app.state()),placed);assert.equal(app.run('activeDrag'),null);
});

test('snapped dragging preserves the grab offset of rotated objects at multiple scales', () => {
    const app=editor();app.add();app.run('rotateSelectedObject()');
    app.get('grid-step').value='0.5';app.get('snap-enabled').checked=true;app.run('applyViewSettings()');
    for(const zoom of [0.5,2]) {
        app.run(`fitView();changeZoom(${zoom});
            el=renderer.elements.get(selectedId);r=el.getBoundingClientRect();
            startDrag({button:0,currentTarget:el,clientX:r.left+r.width/2,clientY:r.top+r.height/2,preventDefault(){}});
            size=YardMap.objectSize(selectedObject());target=YardMap.toScreen({x:4.12+size.width/2,y:5.38+size.length/2},view);
            drag({clientX:target.x,clientY:target.y});stopDrag()`);
        assert.equal(app.state().objects[0].x,4);assert.equal(app.state().objects[0].y,5.5);
    }
});

test('pan mode prevents keyboard object movement as well as mouse dragging', () => {
    const app=editor();app.add();app.place(4,5);const before=JSON.stringify(app.state());
    app.run(`viewState.panMode=true;document.getElementById('object-move-step').value='1';
        handleObjectKeyDown({key:'ArrowRight',target:{tagName:'DIV'},preventDefault(){}})`);
    assert.equal(JSON.stringify(app.state()),before);
});

test('history undoes and redoes add, drag, rotation and deletion with saved state', () => {
    const storage=memoryStorage(),app=editor({storage});
    assert.equal(app.run('typeof undoAction'),'function','undo is available');
    const baseline=JSON.stringify(app.state());
    app.add(); const added=JSON.stringify(app.state());
    app.place(4,5); const placed=JSON.stringify(app.state());
    app.run('rotateSelectedObject()');const rotated=JSON.stringify(app.state());
    app.run('requestObjectDeletion(); confirmObjectDeletion()');const removed=JSON.stringify(app.state());
    for(const expected of [rotated,placed,added,baseline]) {
        app.run('undoAction()');assert.equal(JSON.stringify(app.state()),expected);
        assert.equal(JSON.stringify(savedProject(storage.data.get('yardmap.project.v1'))),expected);
    }
    for(const expected of [added,placed,rotated,removed]) {app.run('redoAction()');assert.equal(JSON.stringify(app.state()),expected);}
    assert.equal(app.get('redo-action').disabled,true);
});

test('history records dimensions, borders, properties and clears redo only for a real edit', () => {
    const app=editor();assert.equal(app.run('typeof undoAction'),'function','undo is available');
    app.add();app.place(18,5);const original=JSON.stringify(app.state());
    app.get('plot-width').value='30';app.run('createPlot()');
    app.get('north-side').listeners.change({target:{value:'road'}});
    app.get('object-name').value='Дом у дороги';app.get('object-width').value='7';app.run('applyObjectProperties()');
    app.run('undoAction()');assert.equal(app.state().objects[0].name,'Дом');
    app.run('undoAction()');assert.equal(app.state().plot.borders.north,'');
    app.run('undoAction()');assert.equal(JSON.stringify(app.state()),original);
    assert.match(app.get('outside-warning').textContent,/За границами/);
    app.get('building-width').value='0';app.add();app.run('render()');
    assert.equal(app.get('redo-action').disabled,false);
    app.get('plot-width').value='25';app.run('createPlot()');
    assert.equal(app.get('redo-action').disabled,true);
});

test('history coalesces drag frames, ignores cancellation and preserves interleaved committed edits', () => {
    const app=editor();assert.equal(app.run('typeof undoAction'),'function','undo is available');
    app.add();app.place(4,5);const original=JSON.stringify(app.state());
    app.run(`event={button:0,currentTarget:renderer.elements.get(selectedId),clientX:0,clientY:0,preventDefault(){}};startDrag(event);
        drag({clientX:250,clientY:200});drag({clientX:260,clientY:210});stopDrag();undoAction()`);
    assert.equal(JSON.stringify(app.state()),original);
    app.run(`event={button:0,currentTarget:renderer.elements.get(selectedId),clientX:0,clientY:0,preventDefault(){}};startDrag(event);
        drag({clientX:250,clientY:200});cancelDrag()`);
    assert.equal(app.get('redo-action').disabled,false);
    app.run(`event={button:0,currentTarget:renderer.elements.get(selectedId),clientX:0,clientY:0,preventDefault(){}};startDrag(event);
        drag({clientX:250,clientY:200})`);
    app.add();app.run('stopDrag();undoAction()');
    assert.equal(app.state().objects.length,2);
    assert.equal(JSON.stringify(app.state().objects[0]),JSON.stringify(JSON.parse(original).objects[0]));
    app.run('undoAction()');assert.equal(JSON.stringify(app.state()),original);
});

test('history resets at variant, import, new-project and reload boundaries', () => {
    const app=editor();assert.equal(app.run('typeof undoAction'),'function','undo is available');
    app.add();const old=JSON.stringify(app.state());
    app.run('copyVariant()');assert.equal(app.get('undo-action').disabled,true);
    app.add();app.run('switchVariant("variant-1")');assert.equal(app.get('undo-action').disabled,true);
    app.run('undoAction()');assert.equal(JSON.stringify(app.state()),old);
    app.add();app.run(`stageProjectImport(${JSON.stringify(old)});cancelProjectImport()`);
    assert.equal(app.get('undo-action').disabled,false);
    app.run(`stageProjectImport(${JSON.stringify(old)});confirmProjectImport()`);
    assert.equal(app.get('undo-action').disabled,true);
    app.add();app.run('requestNewProject();confirmNewProject()');assert.equal(app.get('undo-action').disabled,true);
    const storage=memoryStorage();const first=editor({storage});first.add();
    const reloaded=editor({storage,bootOnly:true});assert.equal(reloaded.get('undo-action').disabled,true);
});

test('history keyboard shortcuts respect text controls and support both redo combinations', () => {
    const app=editor();app.add();assert.equal(app.run('typeof handleHistoryKeyDown'),'function','history shortcuts are available');
    const before=JSON.stringify(app.state());
    app.run(`handleHistoryKeyDown({key:'z',ctrlKey:true,target:{tagName:'INPUT'},preventDefault(){throw Error('text intercepted')}})`);
    assert.equal(JSON.stringify(app.state()),before);
    app.run(`handleHistoryKeyDown({key:'z',ctrlKey:true,target:{tagName:'DIV'},preventDefault(){}})`);
    assert.equal(app.state().objects.length,0);
    app.run(`handleHistoryKeyDown({key:'z',metaKey:true,shiftKey:true,target:{tagName:'DIV'},preventDefault(){}})`);
    assert.equal(JSON.stringify(app.state()),before);
    app.run(`undoAction();handleHistoryKeyDown({key:'y',ctrlKey:true,target:{tagName:'DIV'},preventDefault(){}})`);
    assert.equal(JSON.stringify(app.state()),before);
});

test('history remains usable when autosave fails and does not change another variant', () => {
    const storage=memoryStorage(),app=editor({storage});app.add();
    app.run('copyVariant()');const originalVariant=app.run('JSON.stringify(layouts.variants[0].project)');
    app.add();storage.failWrites=true;app.run('undoAction()');
    assert.equal(app.state().objects.length,1);
    assert.equal(app.get('autosave-status').dataset.state,'error');
    app.run('redoAction()');assert.equal(app.state().objects.length,2);
    assert.equal(app.run('JSON.stringify(layouts.variants[0].project)'),originalVariant);
    storage.failWrites=false;app.run('saveCommittedProject()');
    assert.equal(savedProject(storage.data.get('yardmap.project.v1')).objects.length,2);
});

test('placement coordinate drafts keep empty input until apply instead of replacing it with zero', () => {
    const app=editor();app.add();
    app.get('object-status').value='placed';app.get('object-status').listeners.change();
    app.get('object-x').value='';app.get('object-x').listeners.input();
    assert.equal(app.get('object-x').value,'');
    const before=JSON.stringify(app.state());app.run('applyObjectProperties()');
    assert.equal(JSON.stringify(app.state()),before);
    assert.match(app.get('object-properties-error').textContent,/координаты/);
});

test('object properties select individual objects and apply exact geometry with live offsets', () => {
    const app=editor();app.add();app.place(4,5);app.add();
    assert.equal(app.run('typeof selectObject'),'function','individual object selection is available');
    const id=app.state().objects[0].id;app.run(`selectObject(${JSON.stringify(id)})`);
    assert.equal(app.get('object-name').value,'Дом');
    app.get('object-name').value='Наш дом';app.get('object-width').value='5.25';app.get('object-length').value='6.5';
    app.get('object-x').value='3.125';app.get('object-y').value='4.75';app.get('object-rotation').value='90';
    app.run('applyObjectProperties()');
    const object=app.state().objects[0];
    assert.equal(object.name,'Наш дом');assert.equal(object.width,5.25);assert.equal(object.rotation,90);
    assert.equal(object.x,3.125);assert.equal(object.y,4.75);
    assert.match(app.get('object-offsets').textContent,/10.375/);
    assert.equal(app.run('document.querySelectorAll(".selected-building").length'),1);
    assert.equal(app.run('document.querySelectorAll(".building-name")[0].textContent'),'Наш дом');
});
test('object properties reject invalid edits atomically and synchronize after dragging', () => {
    const app=editor();app.add();app.place(4,5);
    assert.equal(app.run('typeof applyObjectProperties'),'function','validated property edits are available');
    const before=JSON.stringify(app.state());app.get('object-width').value='0';app.get('object-x').value='12';
    app.run('applyObjectProperties()');
    assert.equal(JSON.stringify(app.state()),before);assert.match(app.get('object-properties-error').textContent,/положитель/);
    app.place(8,9);
    assert.ok(Math.abs(Number(app.get('object-x').value)-8)<1e-9);
    assert.ok(Math.abs(Number(app.get('object-y').value)-9)<1e-9);
});
test('object properties rotate contours, copy with new identity and delete after confirmation', () => {
    const app=editor();app.add();app.place(14,28);
    assert.equal(app.run('typeof rotateSelectedObject'),'function','rotation is available');
    const id=app.state().objects[0].id;app.run('rotateSelectedObject()');
    assert.equal(app.state().objects[0].rotation,90);
    assert.equal(app.run('YardMap.objectSize(project.objects[0]).width'),6);
    app.run('copySelectedObject()');const copy=app.state().objects[1];
    assert.notEqual(copy.id,id);assert.equal(copy.rotation,90);assert.equal(copy.status,'waiting');
    app.run('requestObjectDeletion()');assert.equal(app.state().objects.length,2);
    app.run('confirmObjectDeletion()');assert.equal(app.state().objects.length,1);
    assert.equal(app.state().objects[0].id,id);assert.equal(app.run('selectedId'),null);
});
test('object properties lock position across drag, keyboard, JSON and reload', () => {
    const storage=memoryStorage(),app=editor({storage});app.add();app.place(4,5);
    assert.equal(app.run('typeof toggleObjectLock'),'function','position lock is available');
    app.run('toggleObjectLock()');const before=JSON.stringify(app.state().objects[0]);
    app.place(8,9);
    app.run('handleObjectKeyDown({key:"ArrowRight",target:{tagName:"DIV"},preventDefault(){}})');
    assert.equal(JSON.stringify(app.state().objects[0]),before);assert.equal(app.run('activeDrag'),null);
    const restored=editor({storage,bootOnly:true});assert.equal(restored.state().objects[0].locked,true);
    assert.equal(app.run('YardMap.parseProject(YardMap.serializeProject(project)).objects[0].locked'),true);
    app.run('toggleObjectLock()');app.place(8,9);assert.ok(Math.abs(app.state().objects[0].x-8)<1e-9);
});
test('object properties keyboard uses visible metre step and ignores editing controls', () => {
    const app=editor();app.add();app.place(4,5);
    assert.equal(app.run('typeof handleObjectKeyDown'),'function','keyboard movement is available');
    app.get('object-move-step').value='0.25';
    const x=app.state().objects[0].x;
    app.run('handleObjectKeyDown({key:"ArrowRight",target:{tagName:"INPUT"},preventDefault(){throw Error("must not intercept")}})');
    assert.equal(app.state().objects[0].x,x);
    app.run('handleObjectKeyDown({key:"ArrowRight",target:{tagName:"DIV"},preventDefault(){}})');
    assert.equal(app.state().objects[0].x,x+0.25);
    app.get('object-move-step').value='0';const before=JSON.stringify(app.state());
    app.run('handleObjectKeyDown({key:"ArrowRight",target:{tagName:"DIV"},preventDefault(){}})');
    assert.equal(JSON.stringify(app.state()),before);
});

test('variants copy independently, rename, switch and restore every layout on reload', () => {
    const storage=memoryStorage(),app=editor({storage}); app.add(); app.place(4,5);
    assert.equal(app.run('typeof copyVariant'),'function','copy variant action is available');
    const originalId=app.run('layouts.activeId'),original=JSON.stringify(app.state());
    app.run('copyVariant()'); const copyId=app.run('layouts.activeId');
    assert.notEqual(copyId,originalId); app.place(8,9);
    app.get('project-name').listeners.input({target:{value:'Другой дом'}});
    app.get('project-name').listeners.change();
    app.run(`switchVariant(${JSON.stringify(originalId)})`);
    assert.equal(JSON.stringify(app.state()),original);
    app.run(`switchVariant(${JSON.stringify(copyId)})`);
    assert.equal(app.state().name,'Другой дом');
    const copy=JSON.stringify(app.state());
    const restored=editor({storage,bootOnly:true});
    assert.equal(restored.run('layouts.activeId'),copyId);
    assert.equal(JSON.stringify(restored.state()),copy);
    restored.run(`switchVariant(${JSON.stringify(originalId)})`);
    assert.equal(JSON.stringify(restored.state()),original);
    assert.match(restored.get('active-variant-summary').textContent,/700/);
    assert.equal(restored.get('variant-select').children.length,2);
});
test('variants create blank layouts and delete only after confirmation with export available', async () => {
    const storage=memoryStorage(),app=editor({storage}); app.add();
    assert.equal(app.run('typeof createVariant'),'function','new variant action is available');
    const originalId=app.run('layouts.activeId');
    app.run('createVariant()'); const emptyId=app.run('layouts.activeId');
    assert.equal(app.state().objects.length,0); assert.equal(app.state().plot.width,20);
    app.run(`switchVariant(${JSON.stringify(originalId)}); requestVariantDeletion()`);
    assert.equal(app.run('layouts.variants.length'),2);
    app.run('exportProject()');
    assert.equal(JSON.parse(await app.downloads[0].blob.text()).objects.length,1);
    app.run('cancelVariantDeletion()'); assert.equal(app.run('layouts.variants.length'),2);
    app.run('requestVariantDeletion(); confirmVariantDeletion()');
    assert.equal(app.run('layouts.activeId'),emptyId); assert.equal(app.run('layouts.variants.length'),1);
    app.run('requestVariantDeletion(); confirmVariantDeletion()');
    assert.equal(app.run('layouts.variants.length'),1);
    const restored=editor({storage,bootOnly:true});
    assert.equal(restored.run('layouts.variants.length'),1);
});
test('variants migrate old autosave without rewriting it on startup and preserve it on errors', () => {
    const old=fs.readFileSync(path.join(__dirname,'../examples/garden.json'),'utf8');
    const storage=memoryStorage(old),app=editor({storage,bootOnly:true});
    assert.equal(app.run('typeof layouts'),'object','variant collection is available');
    assert.equal(app.run('layouts.variants.length'),1); assert.equal(app.state().name,'Сад у озера');
    assert.equal(storage.getItem('yardmap.project.v1'),old); assert.equal(storage.writes,0);
    app.run('copyVariant()');
    assert.equal(editor({storage,bootOnly:true}).run('layouts.variants.length'),2);
});
test('variants switching cancels unfinished drag and staged import without changing another layout', () => {
    const app=editor(); app.add(); app.place(4,5);
    assert.equal(app.run('typeof copyVariant'),'function','switchable variants are available');
    const id=app.run('layouts.activeId'); app.run('copyVariant()');
    const copyId=app.run('layouts.activeId');
    app.run('activeDrag={id:project.objects[0].id,before:{...project.objects[0]},offsetX:0,offsetY:0}; drag({clientX:view.left+8*view.scale,clientY:view.top+9*view.scale})');
    app.run(`stageProjectImport(YardMap.serializeProject(YardMap.createProject())); switchVariant(${JSON.stringify(id)})`);
    assert.equal(app.run('activeDrag'),null); assert.equal(app.run('pendingImport'),null);
    assert.equal(app.run('selectedId'),null);
    app.run(`switchVariant(${JSON.stringify(copyId)})`);
    assert.ok(Math.abs(app.state().objects[0].x-4)<1e-9);
});

test('autosave restores completed geometry, borders, names and waiting objects on reload', () => {
    const storage=memoryStorage(), app=editor({storage}); app.add(); app.place(4.25,5.5); app.add();
    assert.equal(typeof app.get('project-name').listeners.change,'function','finished name edits trigger persistence');
    app.get('project-name').listeners.input({target:{value:'Сад'}});
    app.get('project-name').listeners.change({target:{value:'Сад'}});
    app.get('north-side').value='road'; app.get('north-side').listeners.change({target:app.get('north-side')});
    app.get('plot-width').value='25.5'; app.run('createPlot()');
    assert.ok(storage.writes>0,'completed changes are written to storage');
    const restored=editor({storage,bootOnly:true});
    assert.equal(JSON.stringify(restored.state()),JSON.stringify(app.state()));
    assert.equal(restored.get('project-name').value,'Сад');
    assert.equal(restored.get('plot-width').value,'25.5');
    assert.equal(restored.get('north-side').value,'road');
    assert.equal(restored.run('document.querySelectorAll(".waiting-building").length'),1);
    assert.equal(restored.get('autosave-status').dataset.state,'saved');
});

// Additional variant checks after the unchanged focused cycle.
test('active-layout import and new project preserve other variants and failed writes retain all layouts in memory', () => {
    const storage=memoryStorage(),app=editor({storage}); app.add();
    const originalId=app.run('layouts.activeId'),original=JSON.stringify(app.state());
    app.run('copyVariant(); requestNewProject();confirmNewProject()');
    assert.equal(app.state().objects.length,0);
    app.run(`stageProjectImport(${JSON.stringify(original)}); confirmProjectImport()`);
    app.run(`switchVariant(${JSON.stringify(originalId)})`);
    assert.equal(JSON.stringify(app.state()),original);
    const saved=storage.getItem('yardmap.project.v1');storage.failWrites=true;
    app.run('copyVariant()');
    assert.equal(app.run('layouts.variants.length'),3);
    assert.equal(app.get('autosave-status').dataset.state,'error');
    assert.equal(storage.getItem('yardmap.project.v1'),saved);
    storage.failWrites=false;app.run('saveCommittedProject()');
    assert.equal(editor({storage,bootOnly:true}).run('layouts.variants.length'),3);
});
test('YM-083 an invalid name stays outside applied geometry and undo/redo snapshots', () => {
    const app=editor();
    const input=app.get('project-name').listeners;
    input.input({target:{value:'Сад'}});
    input.change();
    for (const value of ['', '   ', 'Я'.repeat(201)]) {
        input.input({target:{value}});
        input.change();
        assert.equal(app.state().name,'Сад');
    }
    app.get('plot-width').value='24';
    app.run('createPlot()');
    for (const [action,width] of [['undoAction()',20],['redoAction()',24]]) {
        app.run(action);
        assert.equal(app.state().plot.width,width);
        assert.equal(app.state().name,'Сад');
        assert.equal(app.get('project-name').value,'Сад');
    }
});

test('invalid layout name prevents switching and switching cancels a stale deletion confirmation', () => {
    const app=editor();const originalId=app.run('layouts.activeId');app.run('copyVariant()');
    const copyId=app.run('layouts.activeId');
    app.get('project-name').listeners.input({target:{value:''}});
    app.run(`switchVariant(${JSON.stringify(originalId)})`);
    assert.equal(app.run('layouts.activeId'),copyId);
    assert.match(app.get('variant-status').textContent,/Название/);
    app.get('project-name').listeners.input({target:{value:'Копия'}});
    app.run(`requestVariantDeletion(); switchVariant(${JSON.stringify(originalId)}); confirmVariantDeletion()`);
    assert.equal(app.run('layouts.variants.length'),2);
});

test('autosave stores only finished drags and preserves the saved snapshot on cancellation', () => {
    const storage=memoryStorage(), app=editor({storage}); app.add(); app.place(4,5);
    const before=storage.getItem('yardmap.project.v1'), writes=storage.writes;
    assert.ok(before,'a committed project is saved');
    app.run('activeDrag={id:project.objects[0].id,before:{...project.objects[0]},offsetX:0,offsetY:0}; drag({clientX:view.left+8*view.scale,clientY:view.top+9*view.scale})');
    assert.equal(storage.getItem('yardmap.project.v1'),before); assert.equal(storage.writes,writes);
    const reloaded=editor({storage,bootOnly:true});
    assert.equal(reloaded.state().objects[0].x,savedProject(before).objects[0].x);
    app.run('cancelDrag()');
    assert.equal(storage.getItem('yardmap.project.v1'),before);
    app.run('activeDrag={id:project.objects[0].id,before:{...project.objects[0]},offsetX:0,offsetY:0}; drag({clientX:view.left+8*view.scale,clientY:view.top+9*view.scale}); stopDrag()');
    assert.equal(savedProject(storage.getItem('yardmap.project.v1')).objects[0].x,app.state().objects[0].x);
});

test('autosave protects damaged or unsupported saved data until explicit replacement', () => {
    for(const raw of ['{','{"version":99}']) {
        const storage=memoryStorage(raw),app=editor({storage,bootOnly:true});
        assert.equal(app.get('autosave-status').dataset.state,'blocked');
        app.run('createPlot(); createBuilding()');
        assert.equal(storage.getItem('yardmap.project.v1'),raw); assert.equal(storage.writes,0);
        app.run('confirmStorageReplacement()');
        assert.notEqual(storage.getItem('yardmap.project.v1'),raw);
        assert.equal(app.get('autosave-status').dataset.state,'saved');
    }
});

test('autosave failure leaves editor and JSON export usable and retry can succeed', async () => {
    const storage=memoryStorage(),app=editor({storage}); const before=storage.getItem('yardmap.project.v1');
    storage.failWrites=true; app.add();
    assert.equal(app.get('autosave-status').dataset.state,'error');
    assert.equal(storage.getItem('yardmap.project.v1'),before);
    app.run('exportProject()');
    assert.equal(JSON.parse(await app.downloads[0].blob.text()).objects.length,1);
    storage.failWrites=false; app.run('saveCommittedProject()');
    assert.equal(app.get('autosave-status').dataset.state,'saved');
    assert.equal(savedProject(storage.getItem('yardmap.project.v1')).objects.length,1);
    const denied=editor({storageAccessError:true}); denied.add();
    assert.equal(denied.state().objects.length,1);
    assert.notEqual(denied.get('autosave-status').dataset.state,'saved');
});

for(const change of ['rename','add','move','size','undo','switch','cancel','external','silent','id']){
    test('YM-087 stale new project cannot clear '+change,()=>{
        const storage=memoryStorage(), app=editor({storage});
        app.add(); app.place(4,5);
        const original=app.run('layouts.activeId');
        app.run('copyVariant()');
        app.add();
        app.get('new-project').listeners.click();
        assert.equal(app.get('new-project-confirmation').hidden,false);
        switch(change){
            case 'rename':
                app.get('project-name').listeners.input({target:{value:'Важная версия'}});
                app.get('project-name').listeners.change();
                break;
            case 'add': app.add();break;
            case 'move': app.place(8,9);break;
            case 'size': app.get('plot-width').value='24';app.run('createPlot()');break;
            case 'undo': app.run('undoAction()');break;
            case 'switch': app.run('switchVariant('+JSON.stringify(original)+')');break;
            case 'cancel': app.get('cancel-new-project').listeners.click();break;
            case 'external': storage.setItem('yardmap.project.v1',storage.getItem('yardmap.project.v1')+' ');break;
            case 'silent': app.state().objects[0].name='Мастерская';break;
            case 'id': app.run('layouts.activeId=layouts.variants[0].id');break;
        }
        const state=()=>[app.run('JSON.stringify([layouts,project,history.counts()])'),storage.writes,storage.getItem('yardmap.project.v1')];
        const before=state();
        if(!['external','silent','id'].includes(change))assert.equal(app.get('new-project-confirmation').hidden,true);
        app.run('confirmNewProject();confirmNewProject()');
        assert.deepEqual(state(),before);
        assert.equal(app.get('new-project-confirmation').hidden,true);
    });
}
test('YM-087 recheck storage after waiting for a lock and reject a new request during conflict',()=>{
    const storage=memoryStorage(),app=editor({storage});
    app.add();
    app.get('new-project').listeners.click();
    app.run('window.navigator={locks:{request:(_,run)=>{window.resume=run;return Promise.resolve()}}};confirmNewProject()');
    const before=JSON.stringify(app.state());
    storage.setItem('yardmap.project.v1',storage.getItem('yardmap.project.v1')+' ');
    app.run('window.resume()');
    assert.equal(JSON.stringify(app.state()),before);
    app.get('new-project').listeners.click();
    assert.equal(app.get('new-project-confirmation').hidden,true);
    assert.equal(app.get('save-badge').dataset.state,'conflict');
});
for(const field of ['objectPanelDirty','assessmentPanelDirty','constraintDirty','contourDirty','backgroundDirty','plotSizeDirty']){
    test('YM-088 discard only resolves '+field,()=>{
        const storage=memoryStorage(), app=editor({storage});
        app.add();
        if(field==='backgroundDirty') app.run("project.background={name:'plan.png',pixelWidth:20,pixelHeight:35,metresPerPixel:1,x:0,y:0,opacity:.5,locked:false,visible:true};renderBackgroundControls()");
        const snapshot=()=>app.run('JSON.stringify([project,history.counts()])');
        const before=snapshot(), writes=storage.writes;
        app.run(field+'=true;requestNewProject()');
        assert.equal(app.get('draft-choice').open,true);
        assert.equal(app.get('new-project-confirmation').hidden,true);
        app.run("resolveDraft('discard');confirmNewProject()");
        assert.equal(app.run(field),false);
        assert.equal(snapshot(),before);
        assert.equal(storage.writes,writes);
    });
}
test('YM-088 applying size retains object and requires separate confirmation with final size',()=>{
    const app=editor();
    app.add();
    app.get('plot-width').value='24';
    app.run("trackPlotSize('plot-width');requestNewProject();resolveDraft('apply');confirmNewProject()");
    assert.equal(app.state().plot.width,24);
    assert.equal(app.state().objects.length,1);
    app.run('requestNewProject()');
    assert.match(app.get('new-project-summary').textContent,/24 × 35 м/);
    app.run('confirmNewProject()');
    assert.equal(app.state().objects.length,0);
    assert.equal(app.state().plot.width,24);
});
test('YM-088 a second draft cannot continue the previous clearing request',()=>{
    const app=editor();
    app.add();
    app.run("requestNewProject();assessmentPanelDirty=true;objectPanelDirty=true;confirmNewProject();resolveDraft('discard')");
    assert.equal(app.run('assessmentPanelDirty'),true);
    assert.equal(app.get('draft-choice').open,false);
    assert.equal(app.get('new-project-confirmation').hidden,true);
    app.run("requestNewProject();resolveDraft('discard');confirmNewProject()");
    assert.equal(app.state().objects.length,1);
});

test('YM-087 failed write retains plan and history',()=>{
    const storage=memoryStorage(),app=editor({storage});
    app.add();
    const snapshot=()=>app.run('JSON.stringify([project,layouts,history.counts()])');
    const before=snapshot();
    storage.failWrites=true;
    app.run('requestNewProject();confirmNewProject()');
    assert.equal(snapshot(),before);
    assert.ok(app.get('new-project-status').textContent);
});

test('autosave changes stored project only after new-project or import confirmation', () => {
    const storage=memoryStorage(),app=editor({storage}); app.add();
    const before=storage.getItem('yardmap.project.v1');
    assert.ok(before,'current project is saved');
    app.get('new-project').listeners.click(); app.get('cancel-new-project').listeners.click();
    assert.equal(storage.getItem('yardmap.project.v1'),before);
    app.run('requestNewProject();confirmNewProject()');
    assert.equal(savedProject(storage.getItem('yardmap.project.v1')).objects.length,0);
    app.run(`stageProjectImport(${JSON.stringify(JSON.stringify(savedProject(before)))}); cancelProjectImport()`);
    assert.equal(savedProject(storage.getItem('yardmap.project.v1')).objects.length,0);
    app.run(`stageProjectImport(${JSON.stringify(JSON.stringify(savedProject(before)))}); confirmProjectImport()`);
    assert.equal(savedProject(storage.getItem('yardmap.project.v1')).objects.length,1);
});

// Additional characterization after the focused autosave cycle.
test('storage writes exclude invalid forms, selection and resize, and preserve a dragged footprint during another edit', () => {
    const storage=memoryStorage(),app=editor({storage}); app.add(); app.place(4,5);
    const before=storage.getItem('yardmap.project.v1'),writes=storage.writes;
    app.get('plot-width').value='0'; app.run('createPlot(); highlightBuildings("house"); render()');
    assert.equal(storage.writes,writes); assert.equal(storage.getItem('yardmap.project.v1'),before);
    app.run('activeDrag={id:project.objects[0].id,before:{...project.objects[0]},offsetX:0,offsetY:0}; drag({clientX:view.left+8*view.scale,clientY:view.top+9*view.scale})');
    app.add();
    assert.equal(savedProject(storage.getItem('yardmap.project.v1')).objects[0].x,savedProject(before).objects[0].x);
    assert.equal(savedProject(storage.getItem('yardmap.project.v1')).objects.length,2);
    assert.equal(app.get('autosave-status').dataset.state,'dirty');
    app.run('cancelDrag()');
    assert.equal(app.get('autosave-status').dataset.state,'saved');
});
test('storage restore does not write and a fully removed object reloads as waiting', () => {
    const storage=memoryStorage(),app=editor({storage}); app.add(); app.place(4,5); app.place(-100,-100);
    const writes=storage.writes,restored=editor({storage,bootOnly:true});
    assert.equal(storage.writes,writes);
    assert.equal(restored.state().objects[0].status,'waiting');
    assert.equal(restored.state().objects[0].x,null);
    assert.equal(restored.run('document.querySelectorAll(".waiting-building").length'),1);
});

test('project objects are DOM-free data with stable identity and waiting state', () => {
    const app = editor(); app.add();
    const object = app.state().objects[0];
    assert.equal('element' in object, false, 'DOM must stay outside the project model');
    assert.equal(typeof object.id, 'string');
    assert.equal(object.name, 'Дом');
    assert.equal(object.status, 'waiting');
    assert.equal(object.rotation, 0);
    const id = object.id;
    app.place(3.25, 4.75);
    assert.equal(app.state().objects[0].id, id);
    assert.doesNotThrow(() => JSON.stringify(app.state()));
});

test('JSON import stages replacement, cancellation keeps current plan and confirmation resets UI', () => {
    const app=editor(); app.add(); app.place(4,5);
    assert.equal(app.run('typeof stageProjectImport'),'function','import action is available');
    const originalX=app.state().objects[0].x;
    const incoming=JSON.parse(JSON.stringify(app.state()));
    incoming.name='Другой сад'; incoming.settings={units:'m'};
    incoming.plot.width=40; incoming.plot.borders.north='road'; incoming.objects[0].x=12;
    app.run(`stageProjectImport(${JSON.stringify(JSON.stringify(incoming))})`);
    assert.equal(app.state().plot.width,20);
    app.run('cancelProjectImport()');
    assert.equal(app.state().objects[0].x,originalX);
    app.run(`stageProjectImport(${JSON.stringify(JSON.stringify(incoming))}); confirmProjectImport()`);
    assert.equal(app.state().objects[0].x,12); assert.equal(app.state().name,'Другой сад');
    assert.equal(app.get('plot-width').value,'40'); assert.equal(app.get('north-side').value,'road');
    assert.equal(app.run('selectedId'),null);
    app.get('plot-length').value='50'; app.run('createPlot()');
    assert.equal(app.state().plot.borders.north,'road');
});

test('JSON import errors preserve model and empty import clears rendered objects', () => {
    const app=editor(); app.add(); app.place(4,5);
    assert.equal(app.run('typeof stageProjectImport'),'function','safe import action is available');
    const before=JSON.stringify(app.state());
    app.run('stageProjectImport("{")');
    assert.equal(JSON.stringify(app.state()),before);
    assert.match(app.get('project-file-status').textContent,/JSON/);
    const text=app.run('YardMap.serializeProject(YardMap.createProject())');
    app.run(`stageProjectImport(${JSON.stringify(text)}); confirmProjectImport()`);
    assert.equal(app.state().plot,null);
    assert.equal(app.run('document.querySelectorAll(".building").length'),0);
    assert.equal(app.get('create-plot').textContent,'Создать участок');
});

// Characterization of the actual file adapter after the serializer/controller cycle.
test('JSON download contains the current named project as a portable file', async () => {
    const app=editor(); app.add(); app.place(4,5);
    app.get('project-name').listeners.input({target:{value:'Мой сад'}});
    app.get('project-name').listeners.change();
    assert.equal(app.state().name,'Мой сад');
    app.run('exportProject()');
    assert.equal(app.downloads.length,1);
    assert.equal(app.downloads[0].filename,'yardmap-project.json');
    assert.deepEqual(JSON.parse(await app.downloads[0].blob.text()),JSON.parse(JSON.stringify(app.state())));
});
test('JSON file adapter ignores stale reads and protects current plan on read errors', async () => {
    const app=editor(); app.add();
    const before=JSON.stringify(app.state());
    const input=app.get('import-project');
    let resolveOld;
    input.files=[{size:1,text:()=>new Promise(resolve=>{resolveOld=resolve;})}];
    const oldRead=input.listeners.change({target:input});
    input.files=[{size:1,text:()=>Promise.resolve('{')}];
    await input.listeners.change({target:input});
    resolveOld(app.run('YardMap.serializeProject(YardMap.createProject())'));
    await oldRead;
    assert.equal(app.run('pendingImport'),null);
    assert.match(input.value,/^$/); assert.equal(JSON.stringify(app.state()),before);
    input.files=[{size:1,text:()=>Promise.reject(new Error('Ошибка чтения'))}];
    await input.listeners.change({target:input});
    assert.match(app.get('project-file-status').textContent,/Ошибка чтения/);
    assert.equal(JSON.stringify(app.state()),before);
});

test('drag stores precise metre coordinates relative to the plot', () => {
    const app = editor(); app.add(); app.place(3.25, 4.75);
    const object = app.state().objects[0];
    assert.ok(Math.abs(object.x - 3.25) < 1e-9, `expected 3.25 m, got ${object.x}`);
    assert.ok(Math.abs(object.y - 4.75) < 1e-9, `expected 4.75 m, got ${object.y}`);
    assert.equal(object.status, 'placed');
});

test('changing plot size rerenders objects without changing their metre geometry', () => {
    const app = editor(); app.add(); app.place(3.25, 4.75);
    const object = app.state().objects[0];
    const oldWidth = app.run('document.querySelectorAll(".building")[0].style.width');
    const oldX = object.x, oldY = object.y;
    app.get('plot-width').value = '40'; app.get('plot-length').value = '70';
    app.run('createPlot()');
    const newWidth = app.run('document.querySelectorAll(".building")[0].style.width');
    assert.ok(Math.abs(parseFloat(newWidth) * 2 - parseFloat(oldWidth)) < 1e-9,
        `screen width must follow scale: ${oldWidth} -> ${newWidth}`);
    assert.equal(app.state().objects[0].width, 5);
    assert.equal(app.state().objects[0].length, 6);
    assert.equal(app.state().objects[0].x, oldX);
    assert.equal(app.state().objects[0].y, oldY);
});

test('multiple pending objects have separate cards outside the plot canvas', () => {
    const app = editor(); app.add(); app.add();
    const objects = app.run('document.querySelectorAll(".building")');
    assert.equal(objects.length, 2);
    assert.notEqual(objects[0].parentElement, objects[1].parentElement,
        'waiting objects need separate cards, not overlapping canvas positions');
    assert.equal(objects[0].parentElement.parentElement, app.get('waiting-area'));
    assert.equal(objects[1].parentElement.parentElement, app.get('waiting-area'));
});

test('drop entirely outside plot returns object to waiting without losing identity', () => {
    const app = editor(); app.add();
    const id = app.state().objects[0].id;
    app.place(50, 50);
    const object = app.state().objects[0];
    assert.equal(object.id, id);
    assert.equal(object.status, 'waiting');
    assert.equal(object.x, null); assert.equal(object.y, null);
});

test('waiting objects do not participate in measurements', () => {
    const app = editor(); app.add(); app.place(3.25, 4.75);
    assert.equal(app.run('document.querySelectorAll(".distance-label").length'), 4);
    app.add();
    assert.equal(app.run('document.querySelectorAll(".distance-label").length'), 0);
    const id = app.state().objects[0].id;
    app.run(`selectedId = '${id}'; render()`);
    assert.equal(app.run('document.querySelectorAll(".distance-label").length'), 4);
});

test('building dimensions are entered directly in metres including fractions', () => {
    const app = editor();
    app.get('building-width').value = '5.25'; app.get('building-length').value = '6.5';
    app.add();
    assert.equal(app.state().objects[0].width, 5.25);
    assert.equal(app.state().objects[0].length, 6.5);
});

test('invalid plot dimensions report errors at each field without mutating the project', () => {
    const app = editor(); app.add();
    const before = JSON.stringify(app.state());
    for (const bad of ['', '0', '-1', 'Infinity', 'NaN']) {
        app.get('plot-width').value = bad; app.get('plot-length').value = bad;
        app.run('createPlot()');
        assert.equal(JSON.stringify(app.state()), before);
        assert.equal(app.get('plot-width')['aria-invalid'], 'true');
        assert.equal(app.get('plot-length')['aria-invalid'], 'true');
        assert.match(app.get('plot-width-error').textContent, /больше нуля/);
        assert.match(app.get('plot-length-error').textContent, /больше нуля/);
    }
    assert.equal(app.alerts.length, 0);
    app.get('plot-width').value = '20.5'; app.get('plot-length').value = '35.75';
    app.run('createPlot()');
    assert.equal(app.get('plot-width-error').textContent, '');
    assert.equal(app.get('plot-width')['aria-invalid'], 'false');
    assert.equal(app.state().plot.width, 20.5); assert.equal(app.state().plot.length, 35.75);
});

test('invalid building dimensions leave model and legend untouched and report inline errors', () => {
    const app = editor(); app.add();
    const before = JSON.stringify(app.state());
    for (const bad of ['', '0', '-0.25', 'Infinity', 'NaN']) {
        app.get('building-width').value = bad; app.get('building-length').value = bad;
        app.add();
        assert.equal(JSON.stringify(app.state()), before);
        assert.equal(app.get('building-width')['aria-invalid'], 'true');
        assert.equal(app.get('building-length')['aria-invalid'], 'true');
        assert.match(app.get('building-width-error').textContent, /больше нуля/);
        assert.equal(app.run('document.querySelectorAll(".legend-count")[0].textContent'), '1');
    }
    assert.equal(app.alerts.length, 0);
});

test('shrinking the plot preserves objects and marks all outside objects without selection', () => {
    const app = editor(); app.add(); app.place(12, 20);
    const before = JSON.stringify(app.state().objects[0]);
    app.add(); // selected object is now waiting; warning must cover the entire plan
    app.get('plot-width').value = '10'; app.get('plot-length').value = '15';
    app.run('createPlot()');
    assert.equal(JSON.stringify(app.state().objects[0]), before);
    assert.equal(app.run('document.querySelectorAll(".outside-building").length'), 1);
    assert.match(app.get('outside-warning').textContent, /1/);
    app.get('plot-width').value = '20'; app.get('plot-length').value = '35';
    app.run('createPlot()');
    assert.equal(app.run('document.querySelectorAll(".outside-building").length'), 0);
    assert.equal(app.get('outside-warning').textContent, '');
});

test('new project has explicit confirmation and cancellation retains current objects', () => {
    const app = editor(); app.add(); app.place(3.25, 4.75);
    const before = JSON.stringify(app.state());
    assert.equal(typeof app.get('new-project').listeners.click, 'function', 'separate new-project action is required');
    app.get('new-project').listeners.click();
    assert.equal(app.get('new-project-confirmation').hidden, false);
    assert.equal(JSON.stringify(app.state()), before);
    app.get('cancel-new-project').listeners.click();
    assert.equal(app.get('new-project-confirmation').hidden, true);
    assert.equal(JSON.stringify(app.state()), before);
    app.get('plot-width').value = '25.5'; app.get('plot-length').value = '40';
    app.get('new-project').listeners.click();
    app.get('north-side').value = 'road';
    app.get('confirm-new-project').listeners.click();
    assert.equal(app.state().objects.length, 0);
    assert.equal(app.state().plot.width, 25.5);
    assert.equal(app.state().plot.borders.north, '');
    assert.equal(app.get('north-side').value, '');
    assert.equal(app.run('document.querySelectorAll(".building").length'), 0);
    assert.equal(app.get('new-project-confirmation').hidden, true);
});

test('invalid new-project dimensions cannot erase the existing project', () => {
    const app = editor(); app.add();
    const before = JSON.stringify(app.state());
    assert.equal(typeof app.get('new-project').listeners.click, 'function', 'separate new-project action is required');
    app.get('new-project').listeners.click();
    app.get('plot-width').value = '';
    app.get('confirm-new-project').listeners.click();
    assert.equal(JSON.stringify(app.state()), before);
    assert.equal(app.get('new-project-confirmation').hidden, false);
    assert.equal(app.get('plot-width')['aria-invalid'], 'true');
});

test('container resize rerenders screen geometry without changing the project or measurements', () => {
    const app = editor(); app.add(); app.place(3.25, 4.75);
    const before = JSON.stringify(app.state());
    const oldWidth = app.run('document.querySelectorAll(".building")[0].style.width');
    const labels = app.run('document.querySelectorAll(".distance-label").map(el => el.textContent).join("|")');
    app.get('container').clientWidth = 300;
    app.run('render()');
    assert.equal(JSON.stringify(app.state()), before);
    assert.notEqual(app.run('document.querySelectorAll(".building")[0].style.width'), oldWidth);
    assert.equal(app.run('document.querySelectorAll(".distance-label").map(el => el.textContent).join("|")'), labels);
});

test('placement report rejects parking overlap even with zero required gap and no selected object', () => {
    const app = editor(); app.add(); app.place(3, 4);
    app.get('building-type').value = 'parking';
    app.get('building-width').value = '2'; app.get('building-length').value = '2'; app.add();
    app.run('YardMap.placeObject(project, project.objects[1].id, 4, 5); selectedId = null; render()');
    assert.equal(app.run('document.querySelectorAll(".placement-issue").filter(el => el.dataset.kind === "overlap").length'), 1);
    assert.equal(app.run('document.querySelectorAll(".invalid-building").length'), 2);
    app.run('selectedId = project.objects[0].id; render()');
    assert.equal(app.run('document.querySelectorAll(".pair-measurement")[0].dataset.status'), 'overlap');
});

test('placement report distinguishes allowed parking contact from overlap and insufficient gaps', () => {
    const app = editor(); app.add(); app.place(3, 4);
    app.get('building-type').value = 'parking';
    app.get('building-width').value = '2'; app.get('building-length').value = '2'; app.add();
    app.run('YardMap.placeObject(project, project.objects[1].id, 8, 4); selectedId = null; render()');
    assert.match(app.get('placement-summary').textContent, /Касаний: 1/);
    assert.equal(app.run('document.querySelectorAll(".placement-issue").length'), 0);
    assert.equal(app.run('document.querySelectorAll(".invalid-building").length'), 0);
    app.run('project.assessment.territory="gardening"; project.objects.slice(0,2).forEach((o,i)=>Object.assign(o.assessment,{ownership:"own",purpose:i?"bath":"house",standalone:"yes",measurement:"wall",projections:{left:0,right:0,top:0,bottom:0}})); project.objects[1].type = "banya"; render()');
    assert.equal(app.run('document.querySelectorAll(".placement-issue").filter(el => el.dataset.kind === "object-gap").length'), 1);
});

test('placement report checks all placed objects and excludes waiting objects', () => {
    const app = editor(); app.add(); app.place(3, 4);
    app.add();
    app.run('project.assessment.territory="gardening"; project.objects.slice(0,2).forEach((o,i)=>Object.assign(o.assessment,{ownership:"own",purpose:i?"bath":"house",standalone:"yes",measurement:"wall",projections:{left:0,right:0,top:0,bottom:0}})); YardMap.setPlot(project,40,40); YardMap.placeObject(project, project.objects[1].id, 9, 4); selectedId = null; render()');
    app.add(); // waiting object is now selected
    assert.equal(app.run('document.querySelectorAll(".placement-issue").filter(el => el.dataset.kind === "object-gap").length'), 1);
    assert.equal(app.get('placement-summary').dataset.checkedObjects, '2');
    app.run('YardMap.placeObject(project, project.objects[1].id, 16, 4); render()');
    assert.equal(app.run('document.querySelectorAll(".placement-issue").length'), 0);
});

test('placement report detects exits at every plot side independently of selection', () => {
    const app = editor(); app.add();
    for (const point of [{x:-0.1,y:4}, {x:3,y:-0.1}, {x:15.1,y:4}, {x:3,y:29.1}]) {
        app.run(`YardMap.placeObject(project, project.objects[0].id, ${point.x}, ${point.y}); selectedId = null; render()`);
        assert.equal(app.run('document.querySelectorAll(".placement-issue").filter(el => el.dataset.kind === "outside").length'), 1);
    }
});

test('pair measurement connects closest rectangle points for a diagonal gap', () => {
    const app = editor(); app.add(); app.place(3, 4); app.add();
    app.run('YardMap.placeObject(project, project.objects[1].id, 11, 14); selectedId = project.objects[0].id; render()');
    const line = app.run('document.querySelectorAll(".distance-line").filter(el => !el.classList.contains("distance-label")).at(-1)');
    const scale = app.run('view.scale');
    assert.ok(Math.abs(parseFloat(line.style.width) - 5 * scale) < 1e-9,
        'diagonal 3-4-5 gap must measure 5 m, not the distance between centres');
    assert.ok(Math.abs(parseFloat(line.style.left) - app.run('view.left + 8 * view.scale')) < 1e-9);
    assert.ok(Math.abs(parseFloat(line.style.top) - app.run('view.top + 10 * view.scale')) < 1e-9);
});

test('YM-016 compact offsets and a single readable summary even at the boundary', () => {
    const app = editor(); app.add(); app.place(3, 4);
    const labels = () => app.run('document.querySelectorAll(".distance-label").map(el => el.textContent).join("|")');
    assert.equal(labels(), '3 м|12 м|4 м|25 м');
    const summary = app.get('measurement-summary');
    assert.match(summary.textContent, /Запад 3 м · Восток 12 м · Север 4 м · Юг 25 м/);
    assert.doesNotMatch(summary.textContent, /минимум/);
    app.place(0, 0.00001);
    assert.equal(labels(), '0 м|15 м|< 0,01 м|≈ 29 м');
    assert.match(summary.textContent, /Запад 0 м .*Север < 0,01 м/);
    app.run('selectedId = null; render()');
    assert.equal(summary.textContent, '');
});

test('YM-016 shifts a short offset clear of the house and hides an obstructed label', () => {
    const app = editor(); app.add(); app.place(3, 4);
    app.run(`
        const building = document.querySelectorAll('.building')[0];
        const create = document.createElement;
        document.createElement = tag => {
            const el = create(tag);
            const rect = el.getBoundingClientRect.bind(el);
            el.getBoundingClientRect = () => {
                if (!el.classList.contains('distance-label')) return rect();
                const x = el.offsetLeft, y = el.offsetTop;
                return {left:x-16,right:x+16,top:y-9,bottom:y+9};
            };
            return el;
        };
        render();
    `);
    const west = () => app.run('document.querySelectorAll(".distance-label")[0]');
    assert.ok(!west().hidden);
    assert.ok(west().getBoundingClientRect().right <= app.run('building.offsetLeft') - 4);
    app.place(0, 4);
    assert.equal(west().hidden, true);
});

test('near-threshold labels do not round an insufficient offset up to its threshold', () => {
    const app = editor(); app.add(); app.place(2.99999, 4);
    app.run('project.assessment.territory="gardening"; project.plot.borders.west="neighbor"; Object.assign(project.objects[0].assessment,{ownership:"own",purpose:"house",measurement:"wall",projections:{left:0,right:0,top:0,bottom:0}}); render()');
    assert.match(app.run('document.querySelectorAll(".rule-result").find(el=>el.dataset.ruleId==="B01"&&el.dataset.status==="violation").children[0].textContent'), /2\.99999 м/);
    app.place(-0.00001, 4);
    assert.equal(app.run('document.querySelectorAll(".distance-label")[0].textContent'), 'Выход < 0,01 м');
});

test('YM-024 compact labels preserve exact values across property save and JSON', () => {
    const app = editor(); app.add();
    app.run('YardMap.placeObject(project, project.objects[0].id, 7.998649691234, 4.25); render()');
    assert.match(app.get('measurement-summary').textContent, /Запад ≈ 8 м .*Север 4,25 м/);
    const details = app.get('measurement-details');
    assert.equal(details.hidden,false);
    assert.match(app.get('measurement-values').textContent,/Запад 7,998649691234 м/);
    app.run('applyObjectProperties()');
    assert.equal(app.run('YardMap.parseProject(YardMap.serializeProject(project)).objects[0].x'),7.998649691234);
    app.run('selectedId=null; render()');
    assert.equal(details.hidden,true);
    assert.equal(app.get('measurement-values').textContent,'');
});

test('YM-024 identical rounded offsets still have different rule results', () => {
    const app = editor(); app.add();
    app.run('project.assessment.territory="gardening"; project.plot.borders.west="neighbor"; Object.assign(project.objects[0].assessment,{ownership:"own",purpose:"house",measurement:"wall",projections:{left:0,right:0,top:0,bottom:0}})');
    for (const [x,status] of [[2.99999,'violation'],[3.00001,'pass']]) {
        app.place(x,4);
        assert.match(app.get('measurement-summary').textContent,/Запад ≈ 3 м/);
        assert.equal(app.run('renderer.analysis.checks.find(c=>c.ruleId==="B01" && c.required===3 && c.actual!=null).status'),status);
    }
});

test('user restriction lines persist, focus and undo independently of normative profile',()=>{
    const app=editor();app.add();app.place(3,4);
    for(const [id,value] of Object.entries({kind:'redline',name:'Мой отступ',x1:'1',y1:'0',x2:'1',y2:'35',minimum:'3'}))app.get('constraint-'+id).value=value;
    app.get('add-constraint').listeners.click();
    assert.equal(app.state().assessment.constraints.length,1);
    assert.equal(app.run('renderer.elements.size'),1);
    assert.equal(app.run('document.querySelectorAll(".restriction-line").length'),1);
    app.run('focusPlacementCheck(YardMap.analyzePlacement(project).checks.find(c=>c.ruleId==="U01"))');
    assert.equal(app.run('document.querySelectorAll(".focused-constraint").length'),1);
    app.run('undoAction()');assert.equal(app.state().assessment.constraints.length,0);
    app.run('redoAction()');assert.equal(app.state().assessment.constraints.length,1);
    app.get('constraint-y2').value='0';
    app.get('add-constraint').listeners.click();
    assert.equal(app.state().assessment.constraints.length,1);
    assert.ok(app.get('constraint-error').textContent);
});

test('garden and line controls preserve shape anchors, coverage and undo across reload',()=>{
    const storage=memoryStorage(),app=editor({storage});
    app.get('building-type').value='tree';app.get('building-type').listeners.change();
    app.get('building-width').value='4';app.add();app.place(3,3);
    assert.equal(app.state().objects[0].geometry.radius,2);
    assert.equal(app.state().objects[0].x,5);assert.equal(app.state().objects[0].y,5);
    assert.match(app.get('area-summary').textContent,/сот/);
    assert.equal(app.run('document.querySelectorAll(".tree-trunk").length'),1);
    app.get('object-width').value='6';app.get('apply-object-properties').listeners.click();
    assert.equal(app.state().objects[0].geometry.radius,3);
    app.run('undoAction()');assert.equal(app.state().objects[0].geometry.radius,2);
    app.get('building-type').value='communication';app.get('building-type').listeners.change();
    app.get('building-width').value='-4';app.get('building-length').value='0';app.add();
    app.get('object-status').value='placed';app.get('object-x').value='8';app.get('object-y').value='5';app.get('apply-object-properties').listeners.click();
    assert.equal(app.state().objects[1].geometry.dx,-4);
    assert.equal(app.run('document.querySelectorAll(".object-line").length'),1);
    assert.ok(Math.abs(app.run('YardMap.areaSummary(project).covered')-4*Math.PI)<.001);
    const restored=editor({storage});assert.deepEqual(JSON.parse(JSON.stringify(restored.state())),JSON.parse(JSON.stringify(app.state())));
    app.get('object-width').value='0';app.get('object-length').value='0';app.get('apply-object-properties').listeners.click();
    assert.equal(app.state().objects[1].geometry.dx,-4);assert.ok(app.get('object-properties-error').textContent);
});

test('protected storage survives import and new project until separate replacement', () => {
    const storage=memoryStorage('{'), app=editor({storage});
    app.run('stageProjectImport(YardMap.serializeProject(project)); confirmProjectImport()');
    assert.equal(storage.writes,0);
    app.run('requestNewProject();confirmNewProject()');
    assert.equal(storage.writes,0);
    app.run('confirmStorageReplacement()');
    assert.equal(storage.writes,1);
});

test('new project starts in full view and stops a previous pan', () => {
    const app=editor();
    app.run('changeZoom(4); panView(500,500); viewState.panMode=true; startPan({button:0,clientX:1,clientY:2,preventDefault(){}}); requestNewProject();confirmNewProject()');
    assert.equal(app.run('activePan'),null);
    assert.equal(app.run('viewState.zoom'),1);
    assert.equal(app.run('viewState.panX'),0);
});

test('first polygon enables the catalog, waiting area and rules', () => {
    const app=editor({bootOnly:true});
    app.run('applyPlotContour()');
    assert.equal(app.state().plot.kind,'polygon');
    for(const id of ['building-section','waiting-section','rules-info'])assert.equal(app.get(id).style.display,'block');
});

test('viewport navigation preserves reports and edits recompute them', () => {
    const app=editor();
    app.run('let calls=0; for(const key of ["areaSummary","analyzePlacement"]){const original=YardMap[key]; YardMap[key]=p=>{calls++;return original(p)}}');
    app.run('changeZoom(2); panView(20,30); fitView()');
    assert.equal(app.run('calls'),0);
    app.add();app.place(2,3);
    assert.equal(app.run('renderer.areas.covered'),30);
    assert.equal(app.get('placement-summary').dataset.checkedObjects,'1');
});

test('Russian keyboard shortcuts work outside text fields', () => {
    const app=editor();app.add();
    app.run("handleHistoryKeyDown({ctrlKey:true,key:'я',code:'KeyZ',preventDefault(){}})");
    assert.equal(app.state().objects.length,0);
    app.run("handleHistoryKeyDown({ctrlKey:true,key:'н',code:'KeyY',preventDefault(){}})");
    assert.equal(app.state().objects.length,1);
});

test('tap on an outside object after shrinking the plot preserves placement without writing', () => {
    const storage=memoryStorage(), app=editor({storage});
    app.add();app.place(10,12);
    app.get('plot-width').value='5';
    app.run('createPlot()');
    const before=JSON.stringify(app.state()), writes=storage.writes;
    app.run('startDrag({button:0,currentTarget:renderer.elements.get(selectedId),clientX:0,clientY:0,preventDefault(){}}); stopDrag()');
    assert.equal(app.state().objects[0].status,'placed');
    assert.equal(JSON.stringify(app.state()),before);
    assert.equal(storage.writes,writes);
});

test('renaming a plan invalidates its print preview immediately', () => {
    const app=editor();
    app.run('planPreviewState=planExportKey()');
    app.get('export-preview').hidden=false;
    app.get('project-name').listeners.input({target:{value:'Сад'}});
    assert.equal(app.get('export-preview').hidden,true);
});

test('two tabs keep both edits through an explicit conflict copy', () => {
    const storage=memoryStorage(), a=editor({storage}), b=editor({storage,bootOnly:true});
    a.add();
    b.get('plot-width').value='42';
    b.run('createPlot()');
    assert.equal(b.get('autosave-status').dataset.state,'conflict');
    assert.equal(savedProject(storage.getItem('yardmap.project.v1')).objects.length,1);
    const original=storage.getItem('yardmap.project.v1');
    storage.failWrites=true;
    b.get('save-conflict-copy').listeners.click();
    assert.equal(storage.getItem('yardmap.project.v1'),original);
    assert.equal(b.state().plot.width,42);
    assert.equal(b.get('conflict-panel').hidden,false);
    storage.failWrites=false;
    b.get('save-conflict-copy').listeners.click();
    assert.equal(b.get('conflict-panel').hidden,true);
    const restored=editor({storage,bootOnly:true});
    assert.equal(restored.state().plot.width,42);
    restored.run("switchVariant('variant-1')");
    assert.equal(restored.state().objects.length,1);
    assert.equal(restored.state().plot.width,20);
});

test('drag coalesces frames, commits last position and cancels pending work', () => {
    const app=editor();app.add();
    app.run(`
        const frames=new Map();let seq=0;
        window.requestAnimationFrame=fn=>{frames.set(++seq,fn);return seq};
        window.cancelAnimationFrame=id=>frames.delete(id);
        const begin=()=>startDrag({button:0,currentTarget:renderer.elements.get(selectedId),clientX:0,clientY:0,preventDefault(){}});
        const move=x=>drag({clientX:view.left+x*view.scale,clientY:view.top+view.scale});
        begin();move(1);move(2);move(3);
    `);
    assert.equal(app.run('frames.size'),1);
    app.run('stopDrag()');
    assert.equal(app.run('frames.size'),0);
    assert.ok(Math.abs(app.state().objects[0].x-3)<1e-8);
    app.run('begin();move(8);cancelDrag()');
    assert.equal(app.run('frames.size'),0);
    assert.ok(Math.abs(app.state().objects[0].x-3)<1e-8);
});

test('apply and show centers the edited object once and preserves the form on failure', () => {
    const storage=memoryStorage(), app=editor({storage});app.add();
    const button=app.get('apply-and-show');
    assert.equal(button.hidden,true);
    const status=app.get('object-status');
    status.value='placed';status.listeners.change();
    assert.equal(button.hidden,false);
    app.run('changeZoom(2);panView(500,500)');
    const writes=storage.writes;
    let scrolls=0;
    app.get('container').scrollIntoView=()=>scrolls++;
    app.get('object-x').value='';
    button.listeners.click();
    assert.equal(scrolls,0);
    assert.equal(storage.writes,writes);
    assert.match(app.get('object-properties-error').textContent,/координаты/);
    app.get('object-x').value='13';app.get('object-y').value='19';
    button.listeners.click();
    assert.equal(scrolls,1);
    assert.equal(storage.writes,writes+1);
    assert.equal(app.run('viewState.zoom'),2);
    assert.ok(app.run('Math.abs(YardMap.toScreen({x:15.5,y:22},view).x-plotContainer.clientWidth/2)<1e-6'));
    assert.ok(app.run('Math.abs(YardMap.toScreen({x:15.5,y:22},view).y-plotContainer.clientHeight/2)<1e-6'));
    app.run('undoAction()');
    assert.equal(app.state().objects[0].status,'waiting');
});

test('YM-023 only a completed single touch activates history without a browser click', () => {
    const app = editor();
    app.add();
    app.place(3,4);
    const button = app.get('undo-action');
    const handlers = button.listeners;
    button.getBoundingClientRect = () => ({left:0,top:0,right:44,bottom:44});
    button.click = () => handlers.click();
    const point = {identifier:1,clientX:40,clientY:20};
    const start = () => handlers.touchstart({touches:[point]});
    let consumed = 0;
    const end = (overrides={}) => handlers.touchend({
        changedTouches:[point],touches:[],cancelable:true,
        preventDefault:()=>consumed++, ...overrides
    });
    const counts = () => app.run('JSON.stringify(history.counts())');
    const before = counts();
    start(); handlers.touchcancel(); end();
    start(); handlers.contextmenu(); end();
    start(); handlers.touchmove({touches:[{...point,clientX:25}]}); end();
    start(); end({changedTouches:[{...point,clientX:46}]});
    start(); end({changedTouches:[{...point,identifier:2}]});
    start(); end({cancelable:false});
    handlers.touchstart({touches:[point,{...point,identifier:2}]}); end();
    assert.equal(counts(),before);
    assert.equal(consumed,0);
    start(); end(); end();
    assert.equal(consumed,1);
    assert.equal(app.run('history.counts().redo'),1);
    app.get('redo-action').listeners.click();
    assert.equal(counts(),before);
});

test('YM-025 nudges preview unsaved offsets and commit as one history step', () => {
    const storage=memoryStorage(), app=editor({storage}), get=app.get;
    const dialog=get('quick-properties');
    dialog.showModal=()=>{dialog.open=true;};
    dialog.close=()=>{dialog.open=false;};
    const click=id=>get(id).listeners.click();
    app.add();
    app.run('YardMap.placeObject(project,selectedId,3,4); render(); saveCommittedProject()');
    const count=()=>app.run('history.counts().undo');
    const before=count(), writes=storage.writes;
    click('open-properties');
    get('nudge-step').value='0.1';
    assert.equal(typeof get('nudge-west').listeners.click,'function','missing precise move control');
    get('object-x').value='7.998649691234';
    click('nudge-east');
    click('nudge-west');
    assert.equal(get('object-x').value,'7.998649691234');
    get('object-status').value='waiting';
    get('object-status').listeners.change();
    assert.equal(get('nudge-panel').hidden,true);
    get('object-status').value='placed';
    get('object-status').listeners.change();
    assert.equal(get('nudge-panel').hidden,false);
    get('object-x').value='0.1';
    click('nudge-west');
    assert.match(get('nudge-preview').textContent,/Запад 0 м/);
    click('nudge-west');
    assert.match(get('nudge-preview').textContent,/за границ/i);
    assert.equal(storage.writes,writes);
    assert.equal(count(),before);
    click('cancel-properties');
    assert.equal(get('draft-choice').open,true);
    click('draft-discard');
    assert.equal(app.state().objects[0].x,3);
    click('open-properties');
    for (const dir of ['east','east','north','south','north']) click('nudge-'+dir);
    assert.equal(get('object-x').value,'3.2');
    assert.equal(get('object-y').value,'3.9');
    assert.match(get('nudge-preview').textContent,/Восток 11,8 м/);
    click('save-properties');
    assert.equal(count(),before+1);
    assert.equal(storage.writes,writes+1);
    assert.equal(app.state().objects[0].x,3.2);
    app.run('undoAction()');
    assert.equal(app.state().objects[0].x,3);
    app.run('redoAction()');
    assert.equal(app.state().objects[0].y,3.9);
    app.run('toggleObjectLock()');
    click('open-properties');
    assert.equal(get('nudge-east').disabled,true);
    click('nudge-east');
    assert.equal(get('object-x').value,'3.2');
});

test('YM-026 ruler keeps metre points through zoom and pan without editing the project', () => {
    const storage=memoryStorage(), app=editor({storage}), get=app.get;
    app.add(); app.place(3,4);
    const snapshot=()=>app.run('JSON.stringify([project,selectedId,history.counts()])');
    const before=snapshot(), writes=storage.writes;
    const click=id=>get(id).listeners.click();
    const tap=(x,y)=>{
        const p=app.run(`YardMap.toScreen({x:${x},y:${y}},view)`);
        get('container').listeners.click({clientX:p.x,clientY:p.y,target:get('plot')});
    };
    assert.equal(typeof get('ruler-mode').listeners.click,'function','missing ruler control');
    click('ruler-mode');
    tap(4,5);
    click('zoom-in'); click('pan-right');
    tap(7,9);
    const line=get('ruler-line');
    const check=()=>{
        assert.equal(line.hidden,false);
        assert.match(get('ruler-status').textContent,/5 м/);
        assert.ok(Math.abs(parseFloat(line.style.width)-5*app.run('view.scale'))<1e-8);
        assert.ok(Math.abs(parseFloat(line.style.left)-app.run('YardMap.toScreen({x:4,y:5},view).x'))<1e-8);
    };
    check();
    click('pan-left'); click('zoom-out'); check();
    tap(1,1);
    assert.equal(line.hidden,true);
    click('ruler-exit');
    assert.equal(get('ruler-bar').hidden,true);
    assert.equal(snapshot(),before);
    assert.equal(storage.writes,writes);
});

test('YM-092 nearby touch does not start a drag, mouse and zoom keep precise hits',()=>{
    const app=editor();
    app.run(`for(const x of [8,10]) YardMap.placeObject(project,YardMap.addObject(project,'shed',1,1).id,x,16);
        render();view.scale=10`);
    const top=app.run('renderer.elements.get(project.objects[0].id)');
    const point=app.run('YardMap.toScreen({x:8.5,y:16.5},view)');
    const event={currentTarget:top,clientX:point.x,clientY:point.y,button:0,preventDefault(){}};
    top.listeners.pointerdown({...event,pointerType:'touch'});
    assert.equal(app.run('!!activeDrag'),false);
    top.listeners.pointerdown({...event,pointerType:'mouse'});
    assert.equal(app.run('!!activeDrag'),true);
    app.run('cancelDrag();view.scale=40');
    assert.equal(app.run('objectsAtPoint({x:8.5,y:16.5},true).length'),1);
});

test('YM-027 overlapping houses offer a choice before drag and preserve history and order', () => {
    const storage=memoryStorage(), app=editor({storage}), get=app.get;
    app.add(); app.add();
    app.run('YardMap.placeObject(project,project.objects[0].id,3,4); YardMap.placeObject(project,project.objects[1].id,4,5); project.objects[0].locked=true; selectedId=null; render()');
    const dialog=get('overlap-picker');
    dialog.showModal=()=>{dialog.open=true;};
    dialog.close=()=>{dialog.open=false;};
    const snapshot=()=>app.run('JSON.stringify([project,history.counts()])');
    const before=snapshot(), writes=storage.writes;
    const top=app.run('renderer.elements.get(project.objects[1].id)');
    const point=app.run('YardMap.toScreen({x:5,y:6},view)');
    const event={currentTarget:top,clientX:point.x,clientY:point.y,button:0,detail:1,preventDefault(){}};
    top.listeners.pointerdown(event);
    assert.equal(app.run('!!activeDrag'),false,'overlapping objects must not start a drag');
    top.listeners.click(event);
    assert.equal(dialog.open,true);
    const choices=get('overlap-options').children;
    assert.equal(choices.length,2);
    assert.match(choices[0].textContent,/Дом.*3.*4.*закрепл/i);
    assert.match(choices[1].textContent,/Дом.*4.*5/);
    choices[0].listeners.click();
    assert.equal(dialog.open,false);
    assert.equal(app.run('selectedId===project.objects[0].id'),true);
    assert.equal(snapshot(),before);
    assert.equal(storage.writes,writes);
});

test('YM-027 tree and path hits respect the crown and exclude waiting objects', () => {
    const app=editor(); app.add();
    app.run('YardMap.placeObject(project,YardMap.addObject(project,"path",6,6).id,2,2); YardMap.placeObject(project,YardMap.addObject(project,"tree",4,4).id,5,5); render()');
    assert.equal(app.run('typeof objectsAtPoint'),'function');
    const types=(x,y)=>app.run(`objectsAtPoint({x:${x},y:${y}}).map(o=>o.type).join(",")`);
    assert.equal(types(5,5),'path,tree');
    assert.equal(types(3.1,3.1),'path');
    assert.equal(types(1,1),'');
    app.run('YardMap.placeObject(project,YardMap.addObject(project,"communication",6,6,{kind:"line",dx:6,dy:6}).id,2,2); render()');
    assert.equal(types(5,5),'path,tree,communication');
    assert.equal(types(2.5,7.5),'path');
});
