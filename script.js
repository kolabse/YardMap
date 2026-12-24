// UI/controller state is deliberately separate from serializable project data.
let project = YardMap.createProject();
let layouts = YardMap.createLayoutCollection(project);
const emptyWorkspace = JSON.stringify(layouts);
let pendingRestore = null;
let pendingVariantDeletion = null;
let pendingNewProject = null;
let pendingObjectDeletion = null;
let objectPanelId = null;
let objectPanelDirty = false;
let assessmentPanelDirty = false;
let plotSizeDirty = false;
let contourDirty = false;
let backgroundDirty = false;
let constraintDirty = false;
let lastPlotSizeField = null;
const plotSizeIds = ['plot-width','plot-length'];
const plotContainer = document.querySelector('.plot-container');
const waitingArea = document.getElementById('waiting-area');
let view = null;
const viewState = YardMap.createViewportState();
let activePan = null;
let selectedId = null;
let highlightedType = null;
let activeDrag = null;
let pendingImport = null;
let fileTarget = null;
let importRequest = 0;
const projectStore = YardMap.createProjectStore(() => window.localStorage);
const history = YardMap.createHistory();
let storageBlocked = false;
let committedSaveStatus = { state: 'empty', text: 'Сохранённого проекта пока нет.' };
const renderer = new YardMap.Renderer(plotContainer, waitingArea, startDrag, highlightBuildings, chooseObject);
const legendDialog = document.getElementById('legend-dialog');
document.getElementById('open-legend').addEventListener('click',()=>{
    legendDialog.appendChild(document.getElementById('buildings-legend'));
    legendDialog.showModal();
});
document.getElementById('close-legend').addEventListener('click',()=>legendDialog.close());
legendDialog.addEventListener('close',()=>{
    document.getElementById('legend-slot').appendChild(document.getElementById('buildings-legend'));
});
for (const id of ['legend-all','legend-placed']) {
    document.getElementById(id).addEventListener('click',()=>{
        renderer.placedOnly = id==='legend-placed';
        highlightedType = null;
        document.getElementById('legend-content').scrollTop = 0;
        renderer.renderLegend(project,highlightedType);
        renderViewport();
    });
}
const overlapPicker = document.getElementById('overlap-picker');
const searchDialog = document.getElementById('search-dialog');
const searchField = document.getElementById('object-search');
const searchResults = document.getElementById('search-results');
document.getElementById('open-search').addEventListener('click',()=>{
    if (activeDrag || pendingPlacement) return;
    searchField.value = '';
    renderSearchResults();
    searchDialog.showModal();
    searchField.focus();
});
document.getElementById('close-search').addEventListener('click',()=>searchDialog.close());
searchField.addEventListener('input',renderSearchResults);
searchField.addEventListener('keydown',event=>{
    if (event.isComposing) return;
    if (event.key === 'Enter' || event.key === 'ArrowDown') {
        event.preventDefault();
        if (event.key === 'Enter') searchResults.firstElementChild?.click();
        else searchResults.firstElementChild?.focus();
    }
});
document.getElementById('close-overlap').addEventListener('click',()=>overlapPicker.close());

function openPanel(panelId, fieldId) {
    document.getElementById(panelId).open = true;
    const field = document.getElementById(fieldId);
    field.focus?.({preventScroll:true});
    field.scrollIntoView?.({block:'center'});
}
document.getElementById('open-size').addEventListener('click',()=>openPanel('plot-settings','plot-width'));
document.getElementById('open-json').addEventListener('click',()=>openPanel('file-panel','import-project'));
const projectMenu = document.getElementById('project-menu');
const compactView=window.matchMedia?.('screen and (min-width: 480px) and (max-width: 1100px) and (max-height: 520px)');
const zoomMenu=document.getElementById('zoom-menu');
const zoomButton=document.getElementById('open-zoom');
function syncViewTools(){
    const buttons=document.getElementById('view-buttons');
    const focus=document.activeElement;
    const compact=compactView.matches;
    if (zoomMenu.matches(':popover-open')) zoomMenu.hidePopover();
    zoomMenu.toggleAttribute('popover',compact);
    if(compact) document.getElementById('compact-tools').append(buttons);
    else document.getElementById('plan-tools').prepend(buttons);
    if(buttons.contains(focus)){
        const target=compact && zoomMenu.contains(focus) ? zoomButton :
            focus===zoomButton ? document.getElementById('fit-view') : focus;
        target.focus({preventScroll:true});
    }
}
if(compactView){
    compactView.addEventListener('change',syncViewTools);
    syncViewTools();
}
function viewAnchor(){
    return compactView?.matches ? zoomButton : document.getElementById('fit-view');
}
for(const node of [zoomMenu,zoomButton]){
    node.addEventListener('keydown',event=>{
        if(compactView?.matches && zoomMenu.matches(':popover-open'))event.stopPropagation();
    });
}
zoomMenu.addEventListener('beforetoggle',event=>{
    if(event.newState==='open'){
        revealPlanControls();
        const box=zoomButton.getBoundingClientRect();
        zoomMenu.style.left=Math.max(8,Math.min(box.left,window.innerWidth-236))+'px';
    }
});
// Escape dismisses the menu without cancelling placement or measurement.
for (const id of ['project-menu','open-project-menu']) {
    document.getElementById(id).addEventListener('keydown',event=>{
        if (projectMenu.matches(':popover-open')) event.stopPropagation();
    });
}
for (const id of ['variants-panel','file-panel','export-panel']) {
    document.getElementById('go-'+id).addEventListener('click',()=>{
        projectMenu.hidePopover();
        const panel = document.getElementById(id);
        panel.open = true;
        panel.querySelector('summary').focus({preventScroll:true});
        panel.scrollIntoView({block:'start'});
    });
}
document.getElementById('go-report').addEventListener('click',()=>{
    projectMenu.hidePopover();
    const filter = document.getElementById('rule-filter');
    filter.focus({preventScroll:true});
    const report = document.getElementById('placement-report');
    const bottom = document.getElementById('report-to-plan').getBoundingClientRect().bottom;
    const room = window.innerHeight - document.querySelector('.workspace-header').offsetHeight;
    const target = bottom - report.getBoundingClientRect().top + 80 <= room ? report : filter;
    target.scrollIntoView({block:'start'});
});
function focusPlanControls() {
    const control = pendingPlacement ? document.getElementById('cancel-placement') : viewAnchor();
    control.focus({preventScroll:true});
    revealPlanControls();
}
document.getElementById('go-plan').addEventListener('click',()=>{
    projectMenu.hidePopover();
    focusPlanControls();
});
document.getElementById('report-to-plan').addEventListener('click',focusPlanControls);
document.getElementById('go-conflict').addEventListener('click',()=>{
    projectMenu.hidePopover();
    document.getElementById('save-conflict-copy').focus({preventScroll:true});
    document.getElementById('conflict-panel').scrollIntoView({block:'start'});
});
const catalog = document.getElementById('catalog-panel');
const quick = document.getElementById('quick-properties');
const propertiesButton = document.getElementById('open-properties');
const checksButton = document.getElementById('open-object-checks');
const checksDialog = document.getElementById('object-checks');
checksButton.addEventListener('click',()=>{
    document.getElementById('check-result').textContent='';
    document.getElementById('check-side').textContent='';
    renderer.renderObjectChecks(project,selectedId);
    checksDialog.showModal();
    checksDialog.scrollTop=0;
});
for (const id of ['close-object-checks','return-to-object']) {
    document.getElementById(id).addEventListener('click',()=>checksDialog.close());
}
checksDialog.addEventListener('close',()=>(checksButton.hidden ? propertiesButton : checksButton).focus({preventScroll:true}));
checksDialog.addEventListener('keydown',event=>event.stopPropagation());
const basicFields = ['name','width','length','x','y','rotation','status'];
let invalidProperty = null;
function showPropertyError(key, message = '') {
    const error = document.getElementById('object-properties-error');
    if (invalidProperty) document.getElementById('object-'+invalidProperty).setAttribute('aria-invalid','false');
    invalidProperty = key;
    if (key) {
        const field = document.getElementById('object-'+key);
        field.setAttribute('aria-invalid','true');
        field.insertAdjacentElement?.('afterend',error);
    } else {
        document.getElementById(propertyDraft ? 'quick-fields' : 'property-error-slot').appendChild(error);
    }
    error.textContent = message;
}
let propertyDraft = null;
const draftChoice = document.getElementById('draft-choice');
const draftActions = document.getElementById('draft-actions');
let pendingDraftAction = null;
let draftField = null;
let originalFields = '';

// Keep the exact edit in the field. Only a complete decimal can enter the model.
function draftNumber(text) {
    const decimal=text.trim().replace(',','.');
    return /^[+-]?(?:\d+|\d*\.\d+)(?:e[+-]?\d+)?$/i.test(decimal) ? Number(decimal) : NaN;
}
function draftValue(field) {
    return field.type==='checkbox' ? field.checked : field.value;
}
function setDraftValue(field,value) {
    if(field.type==='checkbox') field.checked=value;
    else field.value=value;
}
function objectFieldValues() {
    return JSON.stringify([...basicFields,...assessmentObjectFields].map(key=>draftValue(document.getElementById('object-'+key))));
}
function refreshDraftStatus() {
    YardMap.checkDraftSpace?.();
    draftActions.hidden = !objectPanelDirty || !!propertyDraft;
    showSaveStatus(committedSaveStatus.state,committedSaveStatus.text);
}
function trackObjectDraft(field) {
    const wasDirty=objectPanelDirty;
    if (propertyDraft) {
        propertyDraft.lastField=field;
        refreshQuickDraft();
        return;
    }
    objectPanelDirty = objectFieldValues() !== originalFields;
    draftField = field;
    refreshDraftStatus();
    if (wasDirty!==objectPanelDirty) {
        window.requestAnimationFrame?.(()=>{
            if (document.activeElement===field) field.scrollIntoView({block:'nearest'});
        });
    }
}
function discardObjectDraft() {
    objectPanelDirty=false;
    showPropertyError(null);
    render();
    refreshDraftStatus();
}
function focusDraftField() {
    const field = draftField || document.getElementById('object-name');
    const section = field.closest('details');
    if(section) section.open=true;
    openPanel('object-panel',field.id);
}
// Each resumed project action checks again so each draft gets an independent choice.
function deferProjectChange(action,stopAfterApply=false) {
    if (constraintDirty && !propertyDraft) {
        if (pendingDraftAction) return true;
        const stopAfterAdd=stopAfterApply;
        pendingDraftAction={action,constraint:true,stopAfterAdd};
        document.getElementById('variant-select').value=layouts.activeId;
        document.getElementById('draft-description').textContent=
            constraintLabel()+' ещё не добавлена в вариант «'+project.name+'».'+
            (stopAfterAdd?' После добавления останетесь в текущем плане.':'');
        document.getElementById('draft-apply').textContent=stopAfterAdd?'Добавить линию':'Добавить линию и продолжить';
        document.getElementById('draft-discard').textContent='Отбросить ввод линии и продолжить';
        draftChoice.showModal();
        return true;
    }
    return deferForDraft(action,{stopAfterApply,includeAssessment:true});
}
function deferForDraft(action,{stopAfterApply=false,includeAssessment=false,shapeChange=false,imageAction=''}={}) {
    const assessment=includeAssessment && assessmentPanelDirty && !objectPanelDirty;
    const contour=(includeAssessment || shapeChange) && contourDirty && !objectPanelDirty && !assessment;
    const size=includeAssessment && plotSizeDirty && !objectPanelDirty && !assessment && !contour;
    const background=backgroundDirty && (imageAction || (includeAssessment && !objectPanelDirty && !assessment && !contour && !size));
    if (imageAction ? !background : ((!objectPanelDirty && !assessment && !size && !contour && !background) || propertyDraft)) return false;
    if (pendingDraftAction) return true;
    pendingDraftAction={action,stopAfterApply,assessment,size,contour,shapeChange,background,imageAction};
    document.getElementById('draft-apply').textContent=stopAfterApply?'Применить правки':'Применить и продолжить';
    document.getElementById('object-select').value=selectedId;
    document.getElementById('variant-select').value=layouts.activeId;
    const description=document.getElementById('draft-description');
    if (background) {
        description.textContent='У подложки «'+project.background.name+'» есть неприменённые настройки.'+
            (imageAction==='replace'?' Изменения относятся только к текущей картинке. Вернуть её можно через отмену.':'');
    } else if (contour) {
        description.textContent='Вы изменили контур участка. Применение сохранит многоугольник.'+
            (plotSizeDirty?' Новые размеры прямоугольника при этом будут сброшены.':'')+
            (shapeChange?' Если отбросить правки контура, будут применены размеры прямоугольника.':'');
        document.getElementById('draft-apply').textContent=shapeChange || stopAfterApply ?
            'Применить контур' : 'Применить контур и продолжить';
        document.getElementById('draft-discard').textContent=shapeChange ?
            'Отбросить правки контура и применить размеры' : 'Отбросить правки контура';
    } else if (size) {
        const values=plotSizeIds.map(id=>document.getElementById(id).value.trim() || '…');
        description.textContent='Новые размеры участка — '+values.join(' × ')+' м.';
        if (project.plot?.kind==='polygon') {
            description.textContent+=' Применение заменит контур прямоугольником.';
            document.getElementById('draft-apply').textContent=stopAfterApply ?
                'Сделать прямоугольным' : 'Сделать прямоугольным и продолжить';
        }
    } else description.textContent=assessment ?
        'Вы изменили сведения об участке для проверки правил.' :
        'У объекта '+draftObjectLabel(selectedObject())+' есть неприменённые правки.';
    draftChoice.showModal();
    return true;
}
function resolveDraft(decision) {
    if (!pendingDraftAction) return;
    const {action,stopAfterApply,assessment,size,quickClose,contour,shapeChange,background,imageAction,constraint,stopAfterAdd}=pendingDraftAction;
    draftChoice.close();
    document.getElementById('draft-discard').textContent='Отбросить правки';
    pendingDraftAction=null;
    if (constraint) {
        if (decision==='continue') return focusConstraintDraft();
        if (decision==='discard') resetConstraintDraft();
        else if (!addAssessmentConstraint() || stopAfterAdd) return;
        return action();
    }
    if (quickClose) {
        if (decision==='continue') {
            const field=propertyDraft.lastField || document.getElementById('object-name');
            field.focus();
            field.scrollIntoView({block:'nearest'});
            return;
        }
        if (decision==='discard') return closeProperties(true);
        if (applyObjectProperties()) closeProperties(false);
        return;
    }
    if (background) {
        if (decision==='continue') return focusBackgroundDraft();
        if (decision==='discard') resetBackgroundDraft();
        else if (!commitBackgroundDraft({toggleLock:imageAction==='lock'}) || stopAfterApply || imageAction==='lock') return;
        return action();
    }
    if (contour) {
        if (decision==='continue') return focusContourDraft();
        if (decision==='discard') {
            if (shapeChange && !readDimensions('plot')) {
                focusPlotSizeDraft();
                return;
            }
            resetPlotContour();
            refreshDraftStatus();
        } else if (!commitPlotContour() || stopAfterApply || shapeChange) return;
        return action();
    }
    if (size) {
        if (decision==='continue') return focusPlotSizeDraft();
        if (decision==='discard') {
            resetPlotSize();
            refreshDraftStatus();
        } else if (!createPlot() || stopAfterApply) return;
        return action();
    }
    if (assessment) {
        if (decision==='continue') return focusAssessmentDraft();
        if (decision==='discard') discardAssessmentDraft();
        else if (!applyAssessmentSettings() || stopAfterApply) return;
        return action();
    }
    if (decision==='continue') return focusDraftField();
    if (decision==='discard') discardObjectDraft();
    else {
        document.getElementById('object-panel').open=true;
        if (!applyObjectProperties()) {
            if (!invalidProperty) focusDraftField();
            return;
        }
        // Applying creates a new history entry and clears redo.
        if (stopAfterApply) return;
    }
    action();
}
for(const decision of ['apply','discard','continue']) {
    document.getElementById('draft-'+decision).addEventListener('click',()=>resolveDraft(decision));
}
draftChoice.addEventListener('cancel',event=>{event.preventDefault();resolveDraft('continue');});
draftChoice.addEventListener('keydown',event=>event.stopPropagation());
document.getElementById('draft-save').addEventListener('click',applyObjectProperties);
document.getElementById('draft-reset').addEventListener('click',discardObjectDraft);
propertiesButton.addEventListener('pointerdown', event => event.stopPropagation());
propertiesButton.addEventListener('click', () => {
    if (!selectedObject() || pendingPlacement) return;
    propertyDraft = {
        id: selectedId, dirty: objectPanelDirty,
        values: basicFields.map(key => draftValue(document.getElementById('object-' + key))),
        invalidProperty, error: document.getElementById('object-properties-error').textContent
    };
    document.getElementById('quick-fields').append(document.getElementById('basic-properties'));
    draftActions.hidden=true;
    showPropertyError(propertyDraft.invalidProperty,propertyDraft.error);
    updatePositionInputs();
    refreshQuickDraft();
    quick.showModal();
    document.getElementById('object-name').focus?.();
});
function closeProperties(discard) {
    if (!propertyDraft) return;
    const snapshot = propertyDraft;
    propertyDraft = null;
    quick.close();
    document.getElementById('property-slot').appendChild(document.getElementById('basic-properties'));
    showPropertyError(null);
    if (discard && snapshot.id === selectedId) {
        basicFields.forEach((key,i) => setDraftValue(document.getElementById('object-' + key),snapshot.values[i]));
        objectPanelDirty = snapshot.dirty;
        showPropertyError(snapshot.invalidProperty,snapshot.error);
        updatePositionInputs();
    }
    if (!objectPanelDirty) originalFields=objectFieldValues();
    refreshDraftStatus();
    propertiesButton.focus?.({preventScroll:true});
}
function refreshQuickDraft() {
    // Compare with the values at open, including any earlier sidebar edits.
    const waiting=document.getElementById('object-status').value==='waiting';
    propertyDraft.changed=basicFields.some((key,i)=>{
        if (waiting && (key==='x' || key==='y')) return false;
        const field=document.getElementById('object-'+key);
        return draftValue(field)!==propertyDraft.values[i];
    });
    objectPanelDirty=propertyDraft.changed || propertyDraft.dirty;
    document.getElementById('quick-pending').hidden=!objectPanelDirty;
    refreshDraftStatus();
}
function requestQuickClose() {
    if (!propertyDraft || pendingDraftAction) return;
    refreshQuickDraft();
    if (!propertyDraft.changed) return closeProperties(true);
    pendingDraftAction={quickClose:true};
    document.getElementById('draft-apply').textContent='Применить';
    document.getElementById('draft-description').textContent=
        'Вы изменили свойства объекта '+draftObjectLabel(selectedObject())+'.'+
        (propertyDraft.dirty?' Применятся и правки из боковой панели. При отказе останется прежний черновик.':'');
    draftChoice.showModal();
}
document.getElementById('cancel-properties').addEventListener('click',requestQuickClose);
quick.addEventListener('cancel', event => { event.preventDefault(); requestQuickClose(); });
document.getElementById('save-properties').addEventListener('click', () => {
    if (document.getElementById('object-status').value === 'placed') applyAndShow();
    else if (applyObjectProperties()) closeProperties(false);
});
let pendingPlacement = null;
// Ruler points belong to the view, never to the saved project or its history.
const rulerButton = document.getElementById('ruler-mode');
let ruler = null;
function setRuler(enabled) {
    if (enabled) {
        if (!view || pendingPlacement) return;
        cancelDrag();
        ruler = [];
    } else {
        ruler = null;
    }
    stopPan();
    viewState.panMode = false;
    renderViewControls();
}
function drawRuler() {
    const start = document.getElementById('ruler-start');
    const end = document.getElementById('ruler-end');
    const line = document.getElementById('ruler-line');
    const status = document.getElementById('ruler-status');
    rulerButton.hidden = !view;
    rulerButton.setAttribute('aria-pressed',String(!!ruler));
    plotContainer.classList.toggle('measuring',!!ruler);
    document.getElementById('ruler-bar').hidden = !ruler;
    start.hidden = !ruler?.length;
    end.hidden = line.hidden = ruler?.length !== 2;
    if (!ruler) return;
    const [a,b] = ruler.map(point=>YardMap.toScreen(point,view));
    if (a) Object.assign(start.style,{left:a.x+'px',top:a.y+'px'});
    let message = a ? 'Укажите вторую точку' : 'Укажите первую точку';
    if (b) {
        Object.assign(end.style,{left:b.x+'px',top:b.y+'px'});
        const dx = b.x-a.x, dy = b.y-a.y;
        Object.assign(line.style,{left:a.x+'px',top:a.y+'px',width:Math.hypot(dx,dy)+'px',
            transform:`rotate(${Math.atan2(dy,dx)}rad)`});
        const length = Math.hypot(ruler[1].x-ruler[0].x,ruler[1].y-ruler[0].y);
        message = 'Линейка: '+YardMap.compactDistance(length);
    }
    if (viewState.panMode) message = (b ? message+' · ' : '') + 'Сдвиг включён';
    if (status.textContent !== message) status.textContent = message;
}
rulerButton.addEventListener('click',()=>setRuler(!ruler));
document.getElementById('ruler-exit').addEventListener('click',()=>{
    setRuler(false);
    rulerButton.focus?.({preventScroll:true});
});
document.getElementById('open-catalog').addEventListener('click', function openCatalog() {
    if (deferForDraft(openCatalog)) return;
    if (ruler) setRuler(false);
    cancelPlacement();
    for (const id of ['catalog-x','catalog-y']) {
        document.getElementById(id).value = '';
        setFieldError(id, '');
    }
    document.getElementById('catalog-coordinates').open = false;
    catalog.showModal();
    document.getElementById('building-type').focus?.();
});
document.getElementById('close-catalog').addEventListener('click', () => catalog.close());
document.getElementById('place-on-plan').addEventListener('click', () => createBuilding('point'));
document.getElementById('place-exact').addEventListener('click', () => createBuilding('exact'));
document.getElementById('cancel-placement').addEventListener('click', cancelPlacement);
document.addEventListener('keydown', event => {
    if (pendingPlacement && event.key === 'Escape') cancelPlacement();
});
plotContainer.addEventListener('click', event => {
    if (ruler && view && !viewState.panMode) {
        const point = pointerMetres(event);
        if (ruler.length === 2) ruler = [];
        ruler.push(viewState.snapEnabled ? YardMap.snapPoint(point,viewState.step) : point);
        drawRuler();
        return;
    }
    if (!pendingPlacement || !view || event.target.closest?.('#history-controls')) return;
    const point = pointerMetres(event);
    finishBuilding(pendingPlacement, viewState.snapEnabled ? YardMap.snapPoint(point, viewState.step) : point);
});
document.getElementById('create-plot').addEventListener('click', createPlot);
document.getElementById('create-building').addEventListener('click', () => createBuilding());
document.getElementById('zoom-in').addEventListener('click',()=>changeZoom(1.25));
document.getElementById('zoom-out').addEventListener('click',()=>changeZoom(0.8));
document.getElementById('fit-view').addEventListener('click',()=>{
    if(compactView?.matches) zoomMenu.hidePopover();
    fitView();
});
document.getElementById('zoom-selected').addEventListener('click',()=>{
    if (!view || selectedObject()?.status!=='placed') return;
    cancelDrag();
    centerSelectedObject(true);
});
document.getElementById('pan-mode').addEventListener('click',()=>{
    cancelDrag();stopPan();viewState.panMode=!viewState.panMode;renderViewport();
});
for (const [id,dx,dy] of [['pan-left',-50,0],['pan-right',50,0],['pan-up',0,-50],['pan-down',0,50]]) {
    document.getElementById(id).addEventListener('click',()=>panView(dx,dy));
}
document.getElementById('apply-view-settings').addEventListener('click',applyViewSettings);
plotContainer.addEventListener('pointerdown',startPan);
plotContainer.addEventListener('lostpointercapture',cancelPointerGesture);
document.getElementById('grid-step').value=String(viewState.step);
document.getElementById('grid-visible').checked=viewState.gridVisible;
document.getElementById('snap-enabled').checked=viewState.snapEnabled;
document.getElementById('object-select').addEventListener('change',event=>selectObject(event.target.value));
document.getElementById('apply-object-properties').addEventListener('click',applyObjectProperties);
document.getElementById('apply-and-show').addEventListener('click',applyAndShow);
document.getElementById('rotate-object').addEventListener('click',rotateSelectedObject);
document.getElementById('copy-object').addEventListener('click',copySelectedObject);
document.getElementById('lock-object').addEventListener('click',toggleObjectLock);
document.getElementById('delete-object').addEventListener('click',requestObjectDeletion);
document.getElementById('confirm-delete-object').addEventListener('click',confirmObjectDeletion);
document.getElementById('cancel-delete-object').addEventListener('click',cancelObjectDeletion);
for (const id of ['object-name','object-width','object-length','object-x','object-y','object-rotation','object-status']) {
    for (const type of ['input','change']) document.getElementById(id).addEventListener(type,()=>{
        if (['width','length'].includes(invalidProperty) && ['object-width','object-length'].includes(id)
            && selectedObject()?.geometry?.kind==='line') {
            const error = offsetError(...dimensionValues('object'));
            showPropertyError(error?.key ?? null,error?.message);
        } else if (invalidProperty && (id==='object-'+invalidProperty || id==='object-status')) showPropertyError(null);
        if(id==='object-status' && document.getElementById(id).value==='placed' && selectedObject()?.status==='waiting') {
            for(const field of ['x','y']) if(!document.getElementById(`object-${field}`).value) document.getElementById(`object-${field}`).value='0';
        }
        trackObjectDraft(document.getElementById(id));
        updatePositionInputs();
    });
}
document.addEventListener('keydown',handleObjectKeyDown);
document.addEventListener('keydown',handleHistoryKeyDown);
function bindHistoryButton(id, action) {
    const button = document.getElementById(id);
    button.addEventListener('click', action);
    // Chromium can suppress the click immediately after a fast drag.
    // Consume only a completed single-finger tap and reuse the native button action.
    let start;
    button.addEventListener('touchstart', event => {
        start = !button.disabled && event.touches.length === 1 ? event.touches[0] : null;
    }, {passive:true});
    const isTap = point => start && point && point.identifier === start.identifier &&
        Math.hypot(point.clientX-start.clientX, point.clientY-start.clientY) <= 8;
    button.addEventListener('touchmove', event => {
        if (event.touches.length !== 1 || !isTap(event.touches[0])) start = null;
    }, {passive:true});
    button.addEventListener('touchcancel', () => { start = null; });
    button.addEventListener('contextmenu', () => { start = null; });
    button.addEventListener('touchend', event => {
        const point = event.changedTouches[0];
        const tap = isTap(point);
        start = null;
        if (!tap || event.touches.length || !event.cancelable || button.disabled) return;
        const box = button.getBoundingClientRect();
        if (point.clientX < box.left || point.clientX > box.right ||
            point.clientY < box.top || point.clientY > box.bottom) return;
        event.preventDefault();
        button.click();
    }, {passive:false});
}
bindHistoryButton('undo-action', undoAction);
bindHistoryButton('redo-action', redoAction);
document.getElementById('variant-select').addEventListener('change', event => switchVariant(event.target.value));
const comparison = document.getElementById('comparison');
const compareA = document.getElementById('compare-a');
const compareB = document.getElementById('compare-b');
document.getElementById('compare-variants').addEventListener('click', openComparison);
document.getElementById('close-comparison').addEventListener('click',()=>comparison.close());
document.getElementById('print-comparison').addEventListener('click',()=>window.print());
comparison.addEventListener('keydown',event=>event.stopPropagation());
for (const [select,other] of [[compareA,compareB],[compareB,compareA]]) {
    select.addEventListener('change',()=>{
        if (select.value===other.value) other.value = select.dataset.previous;
        renderComparison();
    });
}
document.getElementById('create-variant').addEventListener('click', createVariant);
document.getElementById('copy-variant').addEventListener('click', copyVariant);
document.getElementById('delete-variant').addEventListener('click', requestVariantDeletion);
document.getElementById('confirm-delete-variant').addEventListener('click', confirmVariantDeletion);
document.getElementById('cancel-delete-variant').addEventListener('click', cancelVariantDeletion);
const projectNameField=document.getElementById('project-name');
const resetNameButton=document.getElementById('reset-project-name');
const nameSwitchWarning='Название варианта нужно исправить или вернуть.';
let nameDraft=null;
function invalidNameDraft(){
    return nameDraft!==null && (!nameDraft.trim() || nameDraft.length>200);
}
function updateNameFeedback(){
    const invalid=invalidNameDraft();
    setFieldError('project-name',invalid ?
        `Введите название до 200 символов. Одних пробелов недостаточно. Пока используется «${project.name}».` : '');
    resetNameButton.hidden=!invalid;
    const status=document.getElementById('variant-status');
    if(!invalid && status.textContent===nameSwitchWarning) status.textContent='';
    showSaveStatus(committedSaveStatus.state,committedSaveStatus.text);
}
function resetProjectName(){
    projectNameField.value=project.name;
    nameDraft=null;
    updateNameFeedback();
}
function cancelProjectName(){
    resetProjectName();
    projectNameField.focus();
}
resetNameButton.addEventListener('click',cancelProjectName);
projectNameField.addEventListener('keydown',event=>{
    if(event.key!=='Escape' || event.isComposing || nameDraft===null) return;
    event.preventDefault();
    event.stopPropagation();
    cancelProjectName();
});
projectNameField.addEventListener('input', event => {
    nameDraft=event.target.value===project.name ? null : event.target.value;
    updateNameFeedback();
    if(nameDraft!==null){
        if(pendingNewProject) cancelNewProject(staleProjectMessage);
        if(pendingVariantDeletion) cancelVariantDeletion();
        if(fileTarget) cancelStaleFile();
    }
    YardMap.invalidatePlanPreview?.();
});
projectNameField.addEventListener('change',()=>{
    if(nameDraft===null || invalidNameDraft()) return;
    project.name=nameDraft;
    nameDraft=null;
    YardMap.invalidatePlanPreview?.();
    renderVariants();
    saveCommittedProject();
});
document.getElementById('retry-autosave').addEventListener('click', saveCommittedProject);
document.getElementById('replace-stored-project').addEventListener('click', () => {
    document.getElementById('storage-replacement-confirmation').hidden = false;
});
document.getElementById('confirm-storage-replacement').addEventListener('click', confirmStorageReplacement);
document.getElementById('cancel-storage-replacement').addEventListener('click', () => {
    document.getElementById('storage-replacement-confirmation').hidden = true;
});
const exportDialog=document.getElementById('export-drafts');
exportDialog.addEventListener('keydown',event=>event.stopPropagation());
document.getElementById('download-conflict').addEventListener('click',()=>requestJson(exportProject));
document.getElementById('export-project').addEventListener('click',()=>requestJson(exportProject));
document.getElementById('export-layouts').addEventListener('click',()=>requestJson(exportLayouts));
document.getElementById('import-project').addEventListener('change', readProjectFile);
document.getElementById('import-layouts').addEventListener('change', event=>readProjectFile(event,true));
document.getElementById('restore-options').addEventListener('change', updateRestoreSelection);
document.getElementById('cancel-restore').addEventListener('click',cancelProjectImport);
document.getElementById('confirm-restore').addEventListener('click',confirmRestore);
document.getElementById('confirm-import').addEventListener('click', confirmProjectImport);
document.getElementById('cancel-import').addEventListener('click', cancelProjectImport);
// Catalog preferences stay outside project snapshots and undo history.
const catalogSizes = new Map();
document.getElementById('building-type').addEventListener('change', () => {
    document.getElementById('building-size-controls').style.display = 'block';
    configureCatalogDimensions();
});
const staleProjectMessage='План изменён. Нажмите «Новый проект» заново.';
document.getElementById('new-project').addEventListener('click',requestNewProject);
document.getElementById('cancel-new-project').addEventListener('click',()=>{
    cancelNewProject();
    document.getElementById('new-project').focus?.();
});
document.getElementById('confirm-new-project').addEventListener('click',()=>confirmNewProject());
function currentPlotSizes() {
    return [String(project.plot?.width ?? 20),String(project.plot?.length ?? 35)];
}
function setPlotSizePending(pending) {
    plotSizeDirty=pending;
    document.getElementById('plot-size-pending').hidden=!pending;
    const error=document.getElementById('plot-contour-error');
    if (!pending && error.dataset.sizePending) {
        delete error.dataset.sizePending;
        error.textContent='';
    }
}
function trackPlotSize(field) {
    if(pendingNewProject) cancelNewProject(staleProjectMessage);
    const original=currentPlotSizes();
    const changed=plotSizeIds.filter((id,i)=>document.getElementById(id).value!==original[i]);
    lastPlotSizeField=changed.includes(field) ? field : changed[0];
    setPlotSizePending(changed.length>0);
    refreshDraftStatus();
}
function focusPlotSizeDraft() {
    openPanel('plot-settings',lastPlotSizeField || 'plot-width');
}
function resetPlotSize() {
    const sizes=currentPlotSizes();
    plotSizeIds.forEach((id,i)=>{
        document.getElementById(id).value=sizes[i];
        setFieldError(id,'');
    });
    lastPlotSizeField=null;
    setPlotSizePending(false);
}
document.getElementById('reset-plot-size').addEventListener('click',()=>{
    resetPlotSize();
    refreshDraftStatus();
    focusPlotSizeDraft();
});
const sizeFields = [...plotSizeIds, 'building-width', 'building-length', 'catalog-x', 'catalog-y'];
for (const id of sizeFields) {
    document.getElementById(id).addEventListener('input', () => {
        if (id.startsWith('building-')) {
            const type = document.getElementById('building-type').value;
            const kind = YardMap.definitions[type]?.shape;
            const [x,y] = dimensionValues('building');
            if (kind==='line') {
                const error = offsetError(x,y);
                if (!error) catalogSizes.set(type,[x,y]);
                if (['width','length'].some(key=>document.getElementById('building-'+key+'-error').textContent)) {
                    showOffsetError(error);
                }
                return;
            }
            if (Number(x)>0 && (kind==='circle' || Number(y)>0)) {
                catalogSizes.set(type,[x,kind==='circle'?x:y]);
            }
        }
        setFieldError(id, '');
        if (plotSizeIds.includes(id)) trackPlotSize(id);
    });
}
for (const side of ['north', 'east', 'south', 'west']) {
    document.getElementById(`${side}-side`).addEventListener('change', event => {
        YardMap.setBorder(project, side, event.target.value);
        render();
        if (project.plot) saveCommittedProject();
    });
}
let lastViewport = {width:window.innerWidth, height:window.innerHeight};
let rotatedDialog = null;
for (const dialog of [quick, catalog]) {
    dialog.addEventListener('close', () => {
        if (rotatedDialog !== dialog) return;
        rotatedDialog = null;
        if (view && committedSaveStatus.state !== 'conflict') revealPlanControls();
    });
}
window.addEventListener('resize',resizeView);
// A software keyboard can resize only the visual viewport, leaving dvh unchanged.
function fitOpenDialog() {
    const viewport = window.visualViewport;
    const dialog = document.querySelector('dialog[open]');
    if (!dialog || !viewport) return;
    dialog.style.setProperty('--visible-top',viewport.offsetTop+'px');
    dialog.style.setProperty('--visible-height',viewport.height+'px');
    const field = document.activeElement;
    if (dialog.contains(field) && field.matches('input,select')) {
        field.scrollIntoView({block:'nearest'});
        if (field.id.startsWith('catalog-')) {
            const button = document.getElementById('place-exact');
            const bottom = button.getBoundingClientRect().bottom;
            dialog.scrollTop += Math.max(0,bottom-dialog.getBoundingClientRect().bottom+6);
        }
    }
}
window.visualViewport?.addEventListener('resize',fitOpenDialog);
window.visualViewport?.addEventListener('scroll',fitOpenDialog);
document.addEventListener('focusin',event=>{
    if (event.target.closest?.('dialog')) fitOpenDialog();
});
if (typeof ResizeObserver !== 'undefined') new ResizeObserver(resizeView).observe(plotContainer);
window.addEventListener('blur',()=>cancelPointerGesture());
document.addEventListener('keydown',event=>{
    if (event.key !== 'Escape') return;
    cancelPointerGesture();
    if (ruler) setRuler(false);
});
const planNameText = document.getElementById('plan-name-text');
const showPlanName = document.getElementById('show-plan-name');
const fullPlanName = document.getElementById('full-plan-name');
function updateNameOverflow() {
    const clipped = planNameText.scrollWidth > planNameText.clientWidth;
    showPlanName.hidden = !clipped;
    planNameText.setAttribute('aria-hidden',String(clipped));
    if (!clipped && fullPlanName.matches?.(':popover-open')) fullPlanName.hidePopover();
}
if (typeof ResizeObserver !== 'undefined') new ResizeObserver(updateNameOverflow).observe(planNameText);
renderCatalogChoices();
restoreSavedProject();
history.reset(project);
render();

function render() {
    if (ruler) setRuler(false);
    if (pendingPlacement) cancelPlacement();
    if (propertyDraft && propertyDraft.id !== selectedId) closeProperties(false);
    const selection = selectedObject();
    propertiesButton.hidden = !selection;
    document.getElementById('zoom-selected').hidden = selection?.status!=='placed';
    document.getElementById('selection-actions').hidden = !selection;
    document.getElementById('selected-name').textContent = selection?.name || '';
    const number=selection ? objectNumber(project.objects.indexOf(selection)) : '';
    document.getElementById('selected-number').textContent=number;
    document.getElementById('quick-title').textContent=('Свойства объекта '+number).trim();
    if (!project.plot && catalog.open) catalog.close();
    if(typeof assessmentProjectIdentity!=='undefined'&&assessmentProjectIdentity!==project)renderer.focusedCheck=null;
    document.getElementById('plot-start').hidden = !!project.plot;
    document.getElementById('open-project-menu').hidden = !project.plot;
    document.getElementById('open-catalog').hidden = !project.plot;
    document.getElementById('open-search').hidden = !project.plot;
    renderHistory();
    renderVariants();
    const waitingCount = project.objects.filter(item=>item.status==='waiting').length;
    // Keep the map transform stable until the last waiting object is released.
    document.getElementById('waiting-section').hidden = !waitingCount && activeDrag?.before.status !== 'waiting';
    document.getElementById('waiting-count').textContent = waitingCount ? '(' + waitingCount + ')' : '';
    view = renderer.render(project, selectedId, highlightedType, viewState);
    renderViewControls();
    renderObjectProperties();
    if(typeof renderAssessmentControls==='function')renderAssessmentControls();
    if (selection && !objectPanelDirty && !propertyDraft && typeof renderAssessmentControls==='function') {
        originalFields=objectFieldValues();
        draftField=null;
    }
    if (!objectPanelDirty && !draftActions.hidden) refreshDraftStatus();
    if(typeof plotDraftIdentity!=='undefined')renderPlotContour();
    YardMap.renderBackgroundControls?.();
    YardMap.invalidatePlanPreview?.();
    if (project.plot) {
        document.getElementById('create-plot').textContent = project.plot.kind==='polygon'?'Сделать прямоугольным':'Изменить размеры';
        document.getElementById('plot-summary').textContent = project.plot.kind==='polygon'?`Контур: ${project.plot.vertices.length} сторон, ${YardMap.plotArea(project.plot).toFixed(2)} м²`:`Текущий участок: ${project.plot.width} × ${project.plot.length} м`;
        document.getElementById('new-project').hidden = false;
    } else {
        document.getElementById('create-plot').textContent = 'Создать участок';
        document.getElementById('plot-summary').textContent = '';
        document.getElementById('new-project').hidden = true;
    }
}

function setFieldError(id, message) {
    document.getElementById(id).setAttribute('aria-invalid', message ? 'true' : 'false');
    document.getElementById(`${id}-error`).textContent = message;
}

function readDimensions(prefix) {
    const dimensions = [];
    let valid = true;
    for (const side of ['width', 'length']) {
        const id = `${prefix}-${side}`;
        const raw = document.getElementById(id).value;
        const value = prefix==='plot' ? draftNumber(raw) : Number(raw);
        const error = !Number.isFinite(value) || value <= 0;
        setFieldError(id, error ? 'Укажите конечное число больше нуля в метрах.' : '');
        if (error) valid = false;
        dimensions.push(value);
    }
    return valid ? dimensions : null;
}

function returnToPlan() {
    if (committedSaveStatus.state === 'conflict') return;
    const fit = viewAnchor();
    fit.focus?.({preventScroll:true});
    if (window.matchMedia?.('(max-width: 1100px)').matches) revealPlanControls();
}
function choosePlotShape() {
    deferForDraft(createPlot,{shapeChange:true});
}
function createPlot() {
    if (contourDirty) {
        choosePlotShape();
        return false;
    }
    const dimensions = readDimensions('plot');
    if (!dimensions) {
        openPanel('plot-settings',plotSizeIds.find(id=>document.getElementById(id+'-error').textContent));
        return false;
    }
    cancelDrag();
    YardMap.setPlot(project, ...dimensions);
    resetPlotSize();
    viewState.zoom=1;viewState.panX=0;viewState.panY=0;
    // Borders can be selected before a plot exists; preserve these selections.
    for (const side of ['north', 'east', 'south', 'west']) {
        YardMap.setBorder(project, side, document.getElementById(`${side}-side`).value);
    }
    document.getElementById('building-section').style.display = 'block';
    document.getElementById('rules-info').style.display = 'block';
    document.getElementById('waiting-section').style.display = 'block';
    document.getElementById('plot-settings').open=false;
    render();
    saveCommittedProject();
    returnToPlan();
    return true;
}

function cancelPlacement() {
    pendingPlacement = null;
    document.getElementById('placement-bar').hidden = true;
    plotContainer.classList.toggle('placing', false);
    document.getElementById('open-catalog').focus?.({preventScroll:true});
}

function finishBuilding(draft, point) {
    const object = draft.objects.at(-1);
    if (point) YardMap.placeObject(draft, object.id, point.x, point.y);
    project.objects.push(object);
    project.nextObjectId = draft.nextObjectId;
    if (pendingPlacement) cancelPlacement();
    if (catalog.open) catalog.close();
    selectedId = object.id;
    render();
    if (!point) revealWaitingCard(object.id);
    saveCommittedProject();
    document.getElementById('interaction-status').textContent =
        object.name + (point ? ' на участке.' : ' в зоне ожидания.');
}

function dimensionValues(prefix) {
    return ['width','length'].map(key=>document.getElementById(prefix+'-'+key).value);
}

function offsetError(x,y) {
    for (const [key,value] of [['width',x],['length',y]]) {
        if (!value.trim() || !Number.isFinite(draftNumber(value))) return {key,message:'Укажите смещение в метрах.'};
    }
    if (!draftNumber(x) && !draftNumber(y)) return {key:'width',message:'Хотя бы одно смещение должно отличаться от нуля.'};
    return null;
}

function showOffsetError(error) {
    for (const key of ['width','length']) setFieldError('building-'+key,error?.key===key ? error.message : '');
}

function createBuilding(mode = 'waiting') {
    const type = document.getElementById('building-type').value;
    const validType = Object.hasOwn(YardMap.definitions, type);
    setFieldError('building-type', validType ? '' : 'Выберите тип постройки.');
    const kind=YardMap.definitions[type]?.shape;
    let dimensions;
    if (kind==='circle') {
        const field=document.getElementById('building-width');
        const diameter=Number(field.value);
        if (!Number.isFinite(diameter) || diameter<=0) {
            setFieldError(field.id,'Укажите диаметр больше нуля в метрах.');
            field.focus?.();
            return;
        }
        dimensions=[diameter,diameter];
    } else if (kind==='line') {
        const offsets=dimensionValues('building');
        const error=offsetError(...offsets);
        showOffsetError(error);
        if (error) {
            document.getElementById('building-'+error.key).focus?.();
            return;
        }
        dimensions=offsets.map(value=>Math.max(.1,Math.abs(Number(value))));
    } else dimensions=readDimensions('building');
    if (!dimensions || !validType || !project.plot) return;
    const draft = {...project, objects: [...project.objects]};
    try {
        YardMap.addObject(draft,type,...dimensions,kind==='line'?{kind:'line',dx:Number(document.getElementById('building-width').value),dy:Number(document.getElementById('building-length').value)}:undefined);
    }catch(error){setFieldError('building-type',error.message);return;}
    if (mode === 'point') {
        pendingPlacement = draft;
        catalog.close();
        document.getElementById('placement-hint').textContent =
            draft.objects.at(-1).name + ' — укажите ' + placementAnchor(kind);
        document.getElementById('placement-bar').hidden = false;
        plotContainer.classList.toggle('placing', true);
        document.getElementById('cancel-placement').focus?.({preventScroll:true});
    } else if (mode === 'exact') {
        const point = {};
        for (const axis of ['x','y']) {
            const field = document.getElementById('catalog-' + axis);
            point[axis] = Number(field.value);
            const valid = field.value.trim() && Number.isFinite(point[axis]);
            setFieldError('catalog-' + axis, valid ? '' : 'Введите координату в метрах.');
            if (!valid) { field.focus?.(); return; }
        }
        finishBuilding(draft, point);
    } else finishBuilding(draft);
}

function placementAnchor(kind) {
    return kind === 'circle' ? 'центр ствола' : kind === 'line' ? 'начало линии' : 'северо-западный угол';
}

function cancelNewProject(message='') {
    pendingNewProject=null;
    document.getElementById('new-project-confirmation').hidden=true;
    document.getElementById('new-project-status').textContent=message;
}
function newProjectConflict() {
    if(committedSaveStatus.state!=='conflict' && !projectStore.hasExternalChange()) return false;
    setSaveStatus('conflict','Планы изменены в другой вкладке. Сохраните свои правки и обновите страницу.');
    cancelNewProject('Очистка остановлена из-за конфликта вкладок.');
    return true;
}
function resolveBeforeNewProject() {
    if(pendingDraftAction || propertyDraft) return true;
    if(nameDraft!==null){
        cancelNewProject();
        openPanel('file-panel','project-name');
        return true;
    }
    // Neither applying nor discarding a draft authorizes a later clear.
    if(!deferProjectChange(()=>openPanel('plot-settings','new-project'),true)) return false;
    cancelNewProject();
    document.getElementById('draft-description').textContent+=
        ' План не будет очищен. Для очистки снова нажмите «Новый проект».';
    if(pendingDraftAction.constraint)
        document.getElementById('draft-discard').textContent='Отбросить ввод линии';
    return true;
}
function requestNewProject() {
    cancelNewProject();
    if(newProjectConflict() || resolveBeforeNewProject()) return;
    const active=layouts.variants.find(item=>item.id===layouts.activeId);
    if(!active || !project.plot) return;
    cancelDrag();
    const dimensions=readDimensions('plot');
    if(!dimensions) return focusPlotSizeDraft();
    pendingNewProject={...confirmationTarget(),dimensions};
    const size=dimensions.map(value=>String(value).replace('.',',')).join(' × ');
    document.getElementById('new-project-summary').textContent=
        `Очистить вариант «${variantLabel(active)}»? Объектов будет удалено: ${project.objects.length}. Новый участок — ${size} м.`;
    document.getElementById('new-project-confirmation').hidden=false;
    document.getElementById('cancel-new-project').focus?.();
}
function validNewProjectRequest(request) {
    if(!request || request!==pendingNewProject || newProjectConflict()) return false;
    if(!sameTarget(request,confirmationTarget()) || !layouts.variants.some(item=>item.id===request.id)){
        cancelNewProject(staleProjectMessage);
        return false;
    }
    return true;
}
function confirmNewProject() {
    const request=pendingNewProject;
    if(!validNewProjectRequest(request) || resolveBeforeNewProject()) return;
    const {dimensions}=request;
    if(!readDimensions('plot')) return;
    withStorageLock(()=>{
        if(!validNewProjectRequest(request)) return;
        if(activeDrag || objectPanelDirty || plotSizeDirty || contourDirty || backgroundDirty ||
            assessmentPanelDirty || constraintDirty || propertyDraft || nameDraft!==null ||
            dimensions.some((value,i)=>value!==draftNumber(document.getElementById(plotSizeIds[i]).value))){
            cancelNewProject(staleProjectMessage);
            return;
        }
        const next=YardMap.createProject();
        YardMap.setPlot(next,...dimensions);
        // Do not discard the current editor or its history if the write loses a race.
        if(!storageBlocked){
            const result=projectStore.save(currentLayouts(next));
            if(result.conflict){
                setSaveStatus('conflict','Планы изменены в другой вкладке. Очистка отменена.');
                return;
            }
            if(!result.ok){
                cancelNewProject('Очистка отменена. '+result.error);
                return;
            }
            setSaveStatus('saved','Сохранено в этом браузере.');
        }
        startNewProject(next);
    });
}
function startNewProject(next) {
    cancelProjectImport();
    project = next;
    layouts.variants.find(item => item.id === layouts.activeId).project = project;
    cancelVariantDeletion();
    selectedId = null;
    highlightedType = null;
    syncProjectFields();
    catalogSizes.clear();
    document.getElementById('building-type').value = '';
    document.getElementById('building-width').value = '5';
    document.getElementById('building-length').value = '6';
    document.getElementById('building-size-controls').style.display = 'none';
    render();
    document.getElementById('storage-replacement-confirmation').hidden = true;
    history.reset(project);
    renderHistory();
    returnToPlan();
}

function objectsAtPoint(point) {
    // A zero-radius circle lets the geometry engine test the actual shape,
    // including the transparent corners of a crown or a diagonal line.
    const probe = {...point,geometry:{kind:'circle',radius:0}};
    return project.objects.filter(object => {
        if (object.status !== 'placed') return false;
        const tolerance = object.geometry?.kind === 'line' ? 6/view.scale : YardMap.geometryEpsilon;
        return YardMap.objectMeasurement(probe,object).distance <= tolerance;
    });
}

// Display numbers follow the current variant's order, never the object's stored ID.
function objectNumber(index) { return '№'+(index+1); }
function draftObjectLabel(object) {
    return objectNumber(project.objects.indexOf(object))+' «'+object.name+'»';
}
function objectChoice(item,index) {
    const option = document.createElement('button');
    option.type = 'button';
    const metres = value => String(value).replace('.',',')+' м';
    const position = item.status === 'placed' ? 'X '+metres(item.x)+' · Y '+metres(item.y) : 'Не размещён';
    option.textContent = item.name+' · '+objectNumber(index)+'\n'+
        YardMap.definitions[item.type].name+' · '+position+(item.locked ? ' · Закреплён' : '');
    return option;
}

function revealWaitingCard(id) {
    renderer.elements.get(id)?.parentElement?.scrollIntoView?.({block:'nearest',inline:'nearest'});
    if (window.innerHeight > 520 && plotContainer.getBoundingClientRect().top < 0) {
        plotContainer.scrollIntoView?.({block:'start'});
    }
}

function renderSearchResults() {
    const query = searchField.value.trim().toLowerCase();
    searchResults.replaceChildren();
    project.objects.forEach((item,index)=>{
        if (![item.name,YardMap.definitions[item.type].name].some(name=>name.toLowerCase().includes(query))) return;
        const option = objectChoice(item,index);
        option.addEventListener('click',()=>{
            searchDialog.close();
            if (ruler || viewState.panMode) setRuler(false);
            selectObject(item.id,false,()=>{
                if (item.status === 'placed') centerSelectedObject();
                else revealWaitingCard(item.id);
            });
        });
        searchResults.appendChild(option);
    });
    searchResults.scrollTop = 0;
    const count = searchResults.childElementCount;
    document.getElementById('search-count').textContent = count ? 'Найдено объектов — '+count : 'Объектов не найдено';
}

function chooseObject(id,event) {
    if (pendingPlacement || ruler || viewState.panMode || overlapPicker.open) return;
    const object = project.objects.find(item=>item.id===id);
    if (!object) return;
    if (event?.type === 'focus' || object.status !== 'placed') return selectObject(id);
    // Keyboard activation has no pointer location. Include all shapes touching
    // the focused object, even when their centres are outside the intersection.
    const candidates = event?.detail
        ? objectsAtPoint(pointerMetres(event))
        : project.objects.filter(item => item.status === 'placed' &&
            (item.id === id || YardMap.objectMeasurement(object,item).distance <= YardMap.geometryEpsilon));
    if (candidates.length < 2) {
        if (candidates.length) selectObject(candidates[0].id);
        return;
    }
    const list = document.getElementById('overlap-options');
    list.replaceChildren();
    for (const item of candidates) {
        const option = objectChoice(item,project.objects.indexOf(item));
        option.addEventListener('click',()=>{
            overlapPicker.close();
            selectObject(item.id,true);
        });
        list.appendChild(option);
    }
    overlapPicker.showModal();
    list.children[0].focus?.();
}

function startDrag(event) {
    if (pendingPlacement || ruler) return;
    if (event.button !== 0 || event.isPrimary===false || !view || activeDrag || activePan) return;
    if (viewState.panMode) return;
    let object = project.objects.find(item => item.id === event.currentTarget.dataset.id);
    if (!object) return;
    if (object.status === 'placed') {
        const hits = objectsAtPoint(pointerMetres(event));
        // Keep the native hit on a rendered border despite subpixel rounding.
        // Transparent space inside a diagonal line's box is not a target.
        if (hits.length > 1 || (!hits.length && object.geometry?.kind === 'line')) {
            event.preventDefault();
            return;
        }
        object = hits[0] || object;
    }
    const id = object.id;
    if (deferForDraft(()=>selectObject(id,true))) {
        event.preventDefault();
        return;
    }
    const element = renderer.elements.get(id);
    const fromCard = object.status === 'waiting' && event.currentTarget !== element;
    const rect = element.getBoundingClientRect();
    selectObject(id,true);
    element.focus?.({preventScroll:true});
    if (object.locked) { event.preventDefault(); return; }
    const size = YardMap.objectSize(object);
    const footprint=YardMap.objectRect({...object,x:object.x??0,y:object.y??0});
    const drawScale=Number(element.dataset.renderScale)||rect.width/size.width;
    activeDrag = {
        id, before: { ...object }, pointerId:event.pointerId ?? null,
        offsetX: (fromCard ? size.width/2 : (event.clientX - rect.left) / drawScale) - ((object.x??0)-footprint.left),
        offsetY: (fromCard ? size.length/2 : (event.clientY - rect.top) / drawScale) - ((object.y??0)-footprint.top)
    };
    selectedId = id;
    document.addEventListener('pointermove', drag);
    document.addEventListener('pointerup', stopDrag);
    document.addEventListener('pointercancel',cancelPointerGesture);
    capturePointer(activeDrag.pointerId);
    if(!activeDrag)return;
    document.getElementById('interaction-status').textContent='Перенос объекта. Отпустите указатель для сохранения; Escape — отмена.';
    event.preventDefault();
}

function pointerMetres(event) {
    const containerRect = plotContainer.getBoundingClientRect();
    return YardMap.toMetres({
        x: event.clientX - containerRect.left - (plotContainer.clientLeft || 0),
        y: event.clientY - containerRect.top - (plotContainer.clientTop || 0)
    }, view);
}
function drag(event) {
    if (!activeDrag || !ownsPointer(activeDrag,event) || !view) return;
    const point = pointerMetres(event);
    const desired = { x: point.x - activeDrag.offsetX, y: point.y - activeDrag.offsetY };
    const placed = viewState.snapEnabled ? YardMap.snapPoint(desired,viewState.step) : desired;
    YardMap.placeObject(project, activeDrag.id, placed.x, placed.y);
    objectPanelDirty=false;
    // Keep coordinates current even when release comes before the next paint.
    if (!window.requestAnimationFrame) render();
    else if (activeDrag.frame == null) {
        const gesture = activeDrag;
        gesture.frame = window.requestAnimationFrame(() => {
            gesture.frame = null;
            if (activeDrag === gesture) render();
        });
    }
    if (!storageBlocked && committedSaveStatus.state !== 'conflict') showSaveStatus('dirty','Перемещение не сохранено. Отпустите мышь для сохранения.');
}

function stopDrag(event) {
    if (!activeDrag || !ownsPointer(activeDrag,event)) return;
    const pointerId=activeDrag.pointerId;
    const object = project.objects.find(item => item.id === activeDrag.id);
    const before = activeDrag.before;
    const activeFramePending = activeDrag.frame != null;
    const moved = object.status !== before.status || object.x !== before.x || object.y !== before.y;
    if (moved && object.status === 'placed' && object.assessment?.ownership!=='neighbor' && !YardMap.touchesPlot(project.plot, object)) {
        YardMap.returnToWaiting(project, object.id);
    }
    if (activeDrag.frame != null) window.cancelAnimationFrame(activeDrag.frame);
    activeDrag = null;
    document.removeEventListener('pointermove', drag);
    document.removeEventListener('pointerup', stopDrag);
    document.removeEventListener('pointercancel',cancelPointerGesture);
    releasePointer(pointerId);
    if (!moved) {
        if (activeFramePending) render();
        showSaveStatus(committedSaveStatus.state, committedSaveStatus.text);
        document.getElementById('interaction-status').textContent = '';
        return;
    }
    render();
    saveCommittedProject();
    document.getElementById('interaction-status').textContent='Перенос завершён.';
}

function cancelDrag() {
    if (!activeDrag) return;
    const pointerId=activeDrag.pointerId;
    Object.assign(project.objects.find(item => item.id === activeDrag.id), activeDrag.before);
    if (activeDrag.frame != null) window.cancelAnimationFrame(activeDrag.frame);
    activeDrag = null;
    document.removeEventListener('pointermove', drag);
    document.removeEventListener('pointerup', stopDrag);
    document.removeEventListener('pointercancel',cancelPointerGesture);
    releasePointer(pointerId);
    render();
    showSaveStatus(committedSaveStatus.state,committedSaveStatus.text);
    document.getElementById('interaction-status').textContent='Перенос отменён. Исходное положение восстановлено.';
}

function highlightBuildings(type) {
    highlightedType = highlightedType===type ? null : type;
    renderer.renderLegend(project,highlightedType);
    renderViewport();
    document.querySelector(`.legend-item[data-type="${type}"]`)?.focus?.({preventScroll:true});
}

function confirmationTarget(plan=project) {
    // Keep the image by reference instead of copying its data URL into every comparison.
    const image = plan.background?.dataUrl;
    const data = image ? {...plan,background:{...plan.background,dataUrl:null}} : plan;
    return {id:layouts.activeId, image, data:JSON.stringify(data)};
}
function sameTarget(a,b) {
    return a.id===b.id && a.image===b.image && a.data===b.data;
}
function cancelStaleFile() {
    cancelProjectImport();
    document.getElementById('project-file-status').textContent = 'План изменён. Выберите файл заново.';
}
function invalidateStaleConfirmations(plan=project) {
    if (!pendingVariantDeletion && !fileTarget && !pendingNewProject) return;
    const current = confirmationTarget(plan);
    if(pendingNewProject && !sameTarget(pendingNewProject,current)) cancelNewProject(staleProjectMessage);
    if (pendingVariantDeletion && !sameTarget(pendingVariantDeletion,current)) {
        cancelVariantDeletion();
        document.getElementById('variant-status').textContent = 'План изменён. Запросите удаление заново.';
    }
    if (fileTarget && !sameTarget(fileTarget,current)) cancelStaleFile();
}
function stageProjectImport(text) {
    pendingImport = null;
    document.getElementById('import-confirmation').hidden = true;
    try {
        pendingImport = YardMap.parseProject(text);
        fileTarget = confirmationTarget();
        document.getElementById('import-summary').textContent = `Заменить «${project.name}» на «${pendingImport.name}» (${pendingImport.plot ? `${pendingImport.plot.width} × ${pendingImport.plot.length} м` : 'без участка'}, объектов: ${pendingImport.objects.length})?`;
        document.getElementById('import-confirmation').hidden = false;
        document.getElementById('project-file-status').textContent = 'Файл проверен. Подтвердите замену текущего плана.';
    } catch (error) {
        document.getElementById('project-file-status').textContent = error.message;
    }
}
function freshWorkspace() {
    return committedSaveStatus.state === 'empty' && JSON.stringify(currentLayouts(project)) === emptyWorkspace;
}
function stageRestore(text) {
    const backup = YardMap.parseLayouts(text);
    const fresh = freshWorkspace();
    const names = new Set(fresh ? [] : layouts.variants.map(item=>item.project.name.trim()));
    const seen = new Set();
    for (const {project:plan} of backup.variants) {
        const name = plan.name.trim();
        if (seen.has(name)) names.add(name);
        seen.add(name);
    }
    const options = document.getElementById('restore-options');
    options.replaceChildren();
    const inputs = backup.variants.map((item,index)=>{
        const label = document.createElement('label');
        const input = document.createElement('input');
        input.type = 'checkbox';
        input.value = item.id;
        input.checked = true;
        const notes = [`объектов — ${item.project.objects.length}`];
        if (item.id === backup.activeId) notes.push('активный в копии');
        if (names.has(item.project.name.trim())) notes.push('название совпадает');
        if (item.project.background?.dataUrl === null) notes.push('без изображения подложки');
        label.append(input, ` ${index+1}. `+[item.project.name, ...notes].join(' · '));
        options.appendChild(label);
        return input;
    });
    pendingRestore = {backup,inputs};
    fileTarget = confirmationTarget();
    document.getElementById('restore-confirmation').hidden = false;
    document.getElementById('project-file-status').textContent = 'Копия проверена. Выберите варианты для добавления.';
    updateRestoreSelection();
}
function updateRestoreSelection() {
    if (!pendingRestore) return;
    const selected = new Set(pendingRestore.inputs.filter(input=>input.checked).map(input=>input.value));
    const fresh = freshWorkspace();
    const free = YardMap.maxVariants - (fresh ? 0 : layouts.variants.length);
    const excess = selected.size > free;
    document.getElementById('restore-summary').textContent =
        (fresh ? '' : `Активным останется «${project.name}». `) +
        `Выбрано ${selected.size} из ${pendingRestore.inputs.length}. Свободных мест — ${free}.` +
        (free === 0 ? ' Достигнут лимит в 50 вариантов.' : excess ? ' Снимите лишние отметки.' : '');
    document.getElementById('confirm-restore').disabled = !selected.size || excess;
    return selected;
}
function confirmRestore() {
    if (!pendingRestore) return;
    cancelDrag();
    invalidateStaleConfirmations();
    if (!pendingRestore || deferProjectChange(confirmRestore,true)) return;
    const request = pendingRestore;
    withStorageLock(()=>{
        if (request !== pendingRestore) return;
        const status = document.getElementById('project-file-status');
        try {
            if (storageBlocked) throw new Error('Автосохранение приостановлено. Проверьте сохранённую запись.');
            cancelDrag();
            invalidateStaleConfirmations();
            if (request !== pendingRestore) return;
            const selected = updateRestoreSelection();
            const fresh = freshWorkspace();
            const next = YardMap.appendLayouts(fresh ? null : currentLayouts(project), request.backup, selected);
            const saved = projectStore.save(next);
            if (saved.conflict) throw new Error('Данные изменились в другой вкладке. Сохраните свои изменения и обновите страницу.');
            if (!saved.ok) throw new Error(saved.error);
            layouts = next;
            cancelProjectImport();
            cancelVariantDeletion();
            if (fresh) {
                project = layouts.variants.find(item=>item.id===layouts.activeId).project;
                selectedId = highlightedType = null;
                history.reset(project);
                syncProjectFields();
                render();
            } else renderVariants();
            setSaveStatus('saved','Сохранено в этом браузере.');
            status.textContent = `Добавлено вариантов — ${selected.size}. Откройте «Варианты планировки» для выбора.`;
        } catch (error) { status.textContent = 'Не удалось восстановить копию. ' + error.message; }
    });
}
async function readProjectFile(event, backup = false) {
    const file = event.target.files[0];
    cancelProjectImport();
    if (!file) return;
    const request = importRequest;
    const target = confirmationTarget();
    const originalNameDraft=nameDraft;
    document.getElementById('project-file-status').textContent = 'Чтение файла…';
    try {
        if (backup) {
            if (file.size > YardMap.maxProjectFileBytes * YardMap.maxVariants + 65536) throw new Error('Файл резервной копии слишком большой.');
        } else if (file.size > YardMap.maxProjectFileBytes) throw new Error('Файл проекта слишком большой (максимум 2 МиБ).');
        const text = await file.text();
        if (request === importRequest) {
            if (nameDraft!==originalNameDraft || !sameTarget(target,confirmationTarget())) {
                event.target.value = '';
                cancelStaleFile();
                return;
            }
            if (backup) stageRestore(text);
            else stageProjectImport(text);
        }
    } catch (error) {
        if (request === importRequest) document.getElementById('project-file-status').textContent = `Не удалось открыть файл: ${error.message}`;
    } finally {
        if (request === importRequest) event.target.value = '';
    }
}
function cancelProjectImport() {
    importRequest++;
    fileTarget = null;
    pendingRestore = null;
    document.getElementById('restore-confirmation').hidden = true;
    document.getElementById('restore-options').textContent = '';
    pendingImport = null;
    document.getElementById('import-confirmation').hidden = true;
    document.getElementById('project-file-status').textContent = '';
}
function confirmProjectImport() {
    if (!pendingImport) return;
    cancelDrag();
    invalidateStaleConfirmations();
    if (!pendingImport || deferProjectChange(confirmProjectImport,true)) return;
    project = pendingImport;
    layouts.variants.find(item => item.id === layouts.activeId).project = project;
    cancelVariantDeletion();
    cancelProjectImport();
    selectedId = null; highlightedType = null;
    syncProjectFields();
    history.reset(project);
    render();
    document.getElementById('storage-replacement-confirmation').hidden = true;
    saveCommittedProject();
    if (project.plot) returnToPlan();
    document.getElementById('project-file-status').textContent = `Открыт проект «${project.name}».`;
}
function syncProjectFields({keepView = false} = {}) {
    document.getElementById('plot-settings').open=!project.plot;
    stopPan();
    if (!keepView) resetViewTransform();
    objectPanelId = null; objectPanelDirty = false; cancelObjectDeletion();
    resetProjectName();
    cancelNewProject();
    for (const side of ['north','east','south','west']) document.getElementById(`${side}-side`).value = project.plot?.borders[side] || '';
    resetPlotSize();
    for (const id of [...sizeFields,'building-type']) setFieldError(id,'');
    for (const id of ['building-section','waiting-section','rules-info']) document.getElementById(id).style.display = project.plot ? 'block' : 'none';
}
function requestJson(download) {
    const title=download===exportLayouts ? 'Скачать все варианты?' : 'Скачать текущий вариант?';
    return requestExport(download,title,'Скачать применённую версию');
}
function requestExport(action,title,confirmLabel) {
    const drafts=[];
    if(invalidNameDraft()) drafts.push(['Название варианта',()=>openPanel('file-panel','project-name')]);
    if(plotSizeDirty){
        const sizes=plotSizeIds.map(id=>document.getElementById(id).value.trim() || '…');
        drafts.push(['Размеры участка — '+sizes.join(' × ')+' м',focusPlotSizeDraft]);
    }
    if(contourDirty) drafts.push(['Контур участка',focusContourDraft]);
    if(objectPanelDirty) {
        const name=selectedObject().name;
        const input=document.getElementById('object-name').value.trim();
        const rename=input && input!==name ? ' → «'+input+'»' : '';
        drafts.push(['Свойства объекта '+draftObjectLabel(selectedObject())+rename,focusDraftField]);
    }
    if(assessmentPanelDirty) drafts.push(['Сведения об участке для проверки правил',focusAssessmentDraft]);
    if(backgroundDirty) drafts.push(['Настройки и калибровка подложки',focusBackgroundDraft]);
    if(constraintDirty) drafts.push([constraintLabel(),focusConstraintDraft]);
    if(!drafts.length) return action();

    document.getElementById('export-title').textContent=title;
    document.getElementById('export-applied').textContent=confirmLabel;
    const dimensions=plotSizeDirty && project.plot ? ' Размеры участка — '+currentPlotSizes().join(' × ')+' м.' : '';
    function returnToDraft(focusField){
        exportDialog.close();
        focusField();
    }
    const nameNote=invalidNameDraft() ? ` Название варианта — «${project.name}».` : '';
    document.getElementById('export-note').textContent='Будут использованы применённые данные из этой вкладки.'+nameNote+dimensions;
    document.getElementById('export-excluded').textContent=drafts.length>1 ?
        'Эти правки не попадут в результат. Выберите раздел, чтобы продолжить редактирование.' :
        'Эти правки останутся в редакторе и не попадут в результат';
    document.getElementById('export-omissions').replaceChildren(...drafts.map(([label,focusField])=>{
        const item=document.createElement('li');
        if(drafts.length===1)item.textContent=label;
        else{
            const button=document.createElement('button');
            button.type='button';
            button.className='secondary-button';
            button.textContent=label;
            button.onclick=()=>returnToDraft(focusField);
            item.appendChild(button);
        }
        return item;
    }));
    document.getElementById('export-applied').onclick=()=>{
        exportDialog.close();
        action();
    };
    const back=document.getElementById('export-return');
    back.textContent=drafts.length===1?'Вернуться к правкам':'К первой правке';
    back.onclick=()=>returnToDraft(drafts[0][1]);
    exportDialog.showModal();
    exportDialog.scrollTop=0;
}
function downloadJson(text, filename) {
    const url = URL.createObjectURL(new Blob([text],{type:'application/json;charset=utf-8'}));
    const link = document.createElement('a');
    link.href = url; link.download = filename;
    document.body.appendChild(link);
    try { link.click(); }
    finally {
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url),1000);
    }
}
function exportLayouts() {
    cancelDrag();
    const status = document.getElementById('project-file-status');
    try {
        const collection = currentLayouts(project);
        const text = YardMap.serializeLayouts(collection);
        const missing = collection.variants
            .filter(item => item.project.background?.dataUrl === null)
            .map(item => '«' + item.project.name + '»');
        downloadJson(text, 'yardmap-backup.json');
        status.textContent = `Копия подготовлена. Вариантов в файле — ${collection.variants.length}.` +
            (missing.length ? ` Подложки без изображения у вариантов ${missing.join(', ')}. Сохранены только настройки.` : '');
    } catch (error) { status.textContent = 'Не удалось подготовить копию. ' + error.message; }
}
function exportProject() {
    cancelDrag();
    try {
        downloadJson(YardMap.serializeProject(project), 'yardmap-project.json');
        document.getElementById('project-file-status').textContent = 'JSON подготовлен для скачивания. Сохраните файл на устройстве.';
    } catch (error) { document.getElementById('project-file-status').textContent = error.message; }
}

function showSaveStatus(state,text) {
    if(nameDraft!==null && ['saved','empty'].includes(state)){
        state='dirty';
        text=invalidNameDraft() ? `Название не изменено. Используется «${project.name}».` :
            'Название изменено. Сохранение — после завершения ввода.';
    }
    const objectDraft=objectPanelDirty;
    if ((objectDraft || assessmentPanelDirty || plotSizeDirty || contourDirty || backgroundDirty || constraintDirty) && ['saved','empty'].includes(state)) {
        state='dirty';
        const where=[objectDraft && 'свойствах объекта', assessmentPanelDirty && 'сведениях участка',
            plotSizeDirty && 'размерах участка',contourDirty && 'контуре участка',
            backgroundDirty && 'настройках подложки',constraintDirty && 'линии ограничения'].filter(Boolean).join(' и ');
        text='Есть неприменённые правки в '+where+'.';
    }
    const badge = document.getElementById('save-badge');
    badge.dataset.state = state;
    badge.textContent = {saved:'Сохранено',empty:'Новый план',dirty:'Есть правки',error:'Не сохранено',
        conflict:'Конфликт',blocked:'Запись остановлена'}[state] || text;
    badge.title = text;
    const status = document.getElementById('autosave-status');
    status.dataset.state = state; status.textContent = text;
    document.getElementById('retry-autosave').hidden = state !== 'error';
    document.getElementById('replace-stored-project').hidden = !storageBlocked;
}
function setSaveStatus(state,text) {
    if(state==='conflict' && pendingNewProject) cancelNewProject('Очистка остановлена из-за конфликта вкладок.');
    document.getElementById('save-conflict-copy').hidden = state !== 'conflict';
    const conflict = document.getElementById('conflict-panel');
    const hasConflict = state === 'conflict';
    document.getElementById('go-conflict').hidden = !hasConflict;
    conflict.hidden = !hasConflict;
    const status = document.getElementById('autosave-status');
    const host = hasConflict ? conflict : document.getElementById('save-indicator');
    if (status.parentElement !== host) host.prepend?.(status);
    const reveal = hasConflict && committedSaveStatus.state !== 'conflict';
    committedSaveStatus = { state,text };
    showSaveStatus(state,text);
    if (reveal) conflict.scrollIntoView?.({block:'nearest'});
}
function restoreSavedProject() {
    const result = projectStore.load();
    if (result.state === 'loaded') {
        layouts = result.layouts;
        project = result.project;
        syncProjectFields();
        setSaveStatus('saved','Проект восстановлен из хранилища этого браузера.');
    } else if (result.state === 'blocked') {
        storageBlocked = true;
        setSaveStatus('blocked',`Сохранённый проект не удалось открыть: ${result.error} Автосохранение приостановлено; прежняя запись сохранена до подтверждения замены.`);
    } else setSaveStatus('empty','Сохранённого проекта пока нет. Изменения будут сохраняться в этом браузере.');
}
function currentLayouts(snapshot) {
    return { ...layouts, variants: layouts.variants.map(item =>
        item.id === layouts.activeId ? { ...item, project: snapshot } : item) };
}
function saveCommittedProject(recordHistory = true) {
    // Other completed edits may occur during a drag; persist its starting footprint.
    const snapshot = activeDrag ? { ...project, objects: project.objects.map(object =>
        object.id === activeDrag.id ? activeDrag.before : object) } : project;
    if (recordHistory !== false) history.record(snapshot);
    invalidateStaleConfirmations(snapshot);
    renderHistory();
    if (storageBlocked) return;
    const storedLayouts = currentLayouts(snapshot);
    try {
        const source = layouts;
        const text = YardMap.serializeLayouts(storedLayouts);
        withStorageLock(() => {
            if (source !== layouts) return;
            const result = projectStore.saveSerialized(text);
            if (result.conflict) {
                setSaveStatus('conflict','Планы изменены в другой вкладке. Ваши правки пока только здесь. Сохраните копии или скачайте JSON.');
            } else if (result.ok) {
                setSaveStatus('saved','Сохранено в этом браузере.');
                if (activeDrag) showSaveStatus('dirty','Перемещение сохранится после отпускания указателя.');
            } else saveError(result.error);
        });
    } catch (error) { saveError(error.message); }
}

function saveError(message) {
    setSaveStatus('error',`Не удалось сохранить проект: ${message} Скачайте JSON или повторите сохранение.`);
}

function withStorageLock(action) {
    const locks = window.navigator?.locks;
    if (!locks) return action();
    locks.request(YardMap.projectStorageKey, action).catch(error => saveError(error.message));
}

document.getElementById('save-conflict-copy').addEventListener('click', function saveConflictCopy() {
    if (deferProjectChange(saveConflictCopy)) return;
    withStorageLock(() => {
        if (committedSaveStatus.state !== 'conflict') return;
        cancelDrag();
        try {
            layouts = projectStore.saveCopies(layouts);
            project = layouts.variants.find(item=>item.id===layouts.activeId).project;
            selectedId = highlightedType = null;
            cancelProjectImport();
            cancelVariantDeletion();
            history.reset(project);
            syncProjectFields();
            render();
            setSaveStatus('saved','Копии сохранены. Откройте «Варианты планировки» для выбора.');
        } catch (error) {
            setSaveStatus('conflict','Копия не сохранена. ' + error.message);
        }
    });
});
function confirmStorageReplacement() {
    cancelDrag();
    storageBlocked = false;
    document.getElementById('storage-replacement-confirmation').hidden = true;
    saveCommittedProject();
}

function variantLabel(variant) {
    const plan=variant.id===layouts.activeId ? project : variant.project;
    return `${layouts.variants.indexOf(variant)+1} · ${plan.name}`;
}
function renderVariants() {
    const title = project.name || 'Без названия';
    if (planNameText.textContent !== title) {
        planNameText.textContent = fullPlanName.textContent = title;
        showPlanName.setAttribute('aria-label','Показать полное название плана «'+title+'»');
        updateNameOverflow();
    }
    const single = layouts.variants.length < 2;
    document.getElementById('compare-variants').disabled = single;
    document.getElementById('compare-hint').hidden = !single;
    const select = document.getElementById('variant-select');
    select.replaceChildren();
    for (const variant of layouts.variants) {
        const plan = variant.id === layouts.activeId ? project : variant.project;
        const option = document.createElement('option'); option.value = variant.id;
        const area = plan.plot ? `${Number(YardMap.plotArea(plan.plot).toFixed(2))} м²` : 'без участка';
        option.textContent = `${variantLabel(variant)} — объектов: ${plan.objects.length}, ${area}`;
        select.appendChild(option);
        if (variant.id === layouts.activeId) document.getElementById('active-variant-summary').textContent = `Активный вариант: ${option.textContent}`;
    }
    select.value = layouts.activeId;
    document.getElementById('delete-variant').disabled = layouts.variants.length <= 1;
    for (const id of ['create-variant','copy-variant']) document.getElementById(id).disabled = layouts.variants.length >= YardMap.maxVariants;
}
function openComparison() {
    if (layouts.variants.length < 2 || activeDrag) return;
    for (const select of [compareA,compareB]) {
        select.replaceChildren();
        layouts.variants.forEach(variant=>{
            const option = document.createElement('option');
            option.value = variant.id;
            option.textContent = variantLabel(variant);
            select.appendChild(option);
        });
    }
    compareA.value = layouts.activeId;
    compareB.value = layouts.variants.find(item=>item.id!==layouts.activeId).id;
    renderComparison();
    comparison.showModal();
    comparison.scrollTop = 0;
}

function renderComparison() {
    const names = [], summaries = [];
    for (const select of [compareA,compareB]) {
        select.dataset.previous = select.value;
        const variant = layouts.variants.find(item=>item.id===select.value);
        const plan = variant.id===layouts.activeId ? project : variant.project;
        names.push(variantLabel(variant));
        summaries.push(YardMap.compareSummary(plan));
    }
    document.getElementById('comparison-name-a').textContent = 'А — '+names[0];
    document.getElementById('comparison-name-b').textContent = 'Б — '+names[1];
    const rows = document.getElementById('comparison-rows');
    rows.replaceChildren();
    function row(label, read, unit='шт.') {
        const tr = document.createElement('tr');
        const th = document.createElement('th');
        th.scope = 'row';
        th.textContent = label;
        tr.appendChild(th);
        const values = summaries.map(read);
        for (const value of values) {
            const td = document.createElement('td');
            td.textContent = value===null ? '—' : unit==='шт.' ? String(value) : number(value);
            tr.appendChild(td);
        }
        const difference = document.createElement('td');
        difference.textContent = YardMap.formatDifference(values[0],values[1],unit);
        tr.appendChild(difference);
        rows.appendChild(tr);
    }
    function section(label) {
        const tr = document.createElement('tr');
        const th = document.createElement('th');
        th.colSpan = 4;
        th.textContent = label;
        tr.appendChild(th);
        rows.appendChild(tr);
    }
    const number = value => value.toFixed(2).replace('.',',');
    const area = (label,read,unit='м²') => row(label, s=>s.plot===null ? null : read(s),unit);
    row('Размещено',s=>s.placed);
    row('В ожидании',s=>s.waiting);
    area('Площадь участка, м²',s=>s.plot);
    area('Доля покрытия, %',s=>s.percent,'п. п.');
    section('Покрытие внутри участка, м²');
    area('Всего',s=>s.covered);
    for (const [key,label] of Object.entries(YardMap.categoryLabels)) area(label,s=>s.categories[key]);
    section('Проверки правил');
    const labels = {violation:'Отклонения', insufficient_data:'Недостаточно данных',
        source_pending:'Источник не проверен полностью', pass:'Расстояние выдержано',
        not_applicable:'Не применяется'};
    for (const [key,label] of Object.entries(labels)) row(label,s=>s.plot===null ? null : s.statuses[key]);
}

function prepareVariantChange() {
    cancelDrag();
    if(invalidNameDraft()){
        document.getElementById('variant-status').textContent=nameSwitchWarning;
        renderVariants();
        openPanel('file-panel','project-name');
        return false;
    }
    try { YardMap.serializeProject(project); }
    catch (error) {
        document.getElementById('variant-status').textContent = error.message;
        renderVariants(); return false;
    }
    cancelProjectImport(); cancelVariantDeletion();
    document.getElementById('variant-status').textContent = '';
    cancelNewProject();
    return true;
}
function switchVariant(id) {
    if (deferProjectChange(()=>switchVariant(id))) return;
    const variant = layouts.variants.find(item => item.id === id);
    if (!variant || id === layouts.activeId || !prepareVariantChange()) return;
    layouts.activeId = id; project = variant.project;
    selectedId = null; highlightedType = null;
    history.reset(project);
    syncProjectFields(); render(); saveCommittedProject();
}
function addVariant(plan) {
    if (layouts.nextVariantId >= Number.MAX_SAFE_INTEGER - 1) {
        document.getElementById('variant-status').textContent = 'Исчерпаны номера вариантов.';
        return;
    }
    const id = `variant-${layouts.nextVariantId++}`;
    layouts.variants.push({ id, project: plan }); layouts.activeId = id; project = plan;
    selectedId = null; highlightedType = null;
    history.reset(project);
    syncProjectFields(); render(); saveCommittedProject();
}
function createVariant() {
    if (deferProjectChange(createVariant)) return;
    if (layouts.variants.length >= YardMap.maxVariants || !prepareVariantChange()) return;
    const plan = YardMap.createProject();
    plan.version=project.version;
    plan.name = `Вариант ${layouts.nextVariantId}`;
    plan.plot = project.plot ? JSON.parse(JSON.stringify(project.plot)) : null;
    plan.settings = { ...project.settings };
    if(project.background)plan.background=JSON.parse(JSON.stringify(project.background));
    addVariant(plan);
}
function copyVariant() {
    if (deferProjectChange(copyVariant)) return;
    if (layouts.variants.length >= YardMap.maxVariants || !prepareVariantChange()) return;
    const plan = YardMap.cloneProject(project);
    plan.name = YardMap.copyVariantName(project.name,layouts.variants);
    addVariant(plan);
}
function requestVariantDeletion() {
    if (layouts.variants.length <= 1) return;
    cancelDrag();
    pendingVariantDeletion = confirmationTarget();
    const active=layouts.variants.find(item=>item.id===layouts.activeId);
    document.getElementById('variant-delete-summary').textContent = `Удалить вариант «${variantLabel(active)}» (${project.objects.length} объектов)?`;
    document.getElementById('variant-delete-confirmation').hidden = false;
}
function cancelVariantDeletion() {
    pendingVariantDeletion = null;
    document.getElementById('variant-delete-confirmation').hidden = true;
}
function confirmVariantDeletion() {
    if (!pendingVariantDeletion) return;
    cancelDrag();
    invalidateStaleConfirmations();
    if (!pendingVariantDeletion || layouts.variants.length <= 1 || deferProjectChange(confirmVariantDeletion,true)) return;
    cancelProjectImport();
    layouts.variants = layouts.variants.filter(item => item.id !== pendingVariantDeletion.id);
    cancelVariantDeletion();
    layouts.activeId = layouts.variants[0].id; project = layouts.variants[0].project;
    selectedId = null; highlightedType = null;
    history.reset(project);
    syncProjectFields(); render(); saveCommittedProject();
}

function selectedObject() { return project.objects.find(object=>object.id===selectedId); }
function renderViewport() {
    view = renderer.renderViewport(project, selectedId, highlightedType, viewState);
    renderViewControls();
}
function revealPlanControls() {
    const toolbar = pendingPlacement ? document.getElementById('cancel-placement') :
        compactView?.matches ? plotContainer : viewAnchor();
    toolbar.scrollIntoView?.({block:'start'});
}
function resizeView() {
    const {width, height} = lastViewport;
    lastViewport = {width:window.innerWidth, height:window.innerHeight};
    // A soft keyboard can change height alone. Keep the form and focus intact.
    // Same-orientation resizing can also switch the compact toolbar layout.
    const layoutChanged = width && height && width !== window.innerWidth &&
        ((width > height) !== (window.innerWidth > window.innerHeight) ||
         (height <= 520) !== (window.innerHeight <= 520));
    cancelDrag();
    stopPan();
    // At non-default transforms keep the same point in metres at the centre.
    if (view && (viewState.zoom!==1 || viewState.panX || viewState.panY)) {
        const w=plotContainer.clientWidth,h=plotContainer.clientHeight;
        if (w && h && (w!==view.width || h!==view.height)) {
            const point=YardMap.toMetres({x:view.width/2,y:view.height/2},view);
            const next=YardMap.viewForPlot(project.plot,w,h,viewState);
            const center=YardMap.toScreen(point,next);
            viewState.panX+=w/2-center.x;
            viewState.panY+=h/2-center.y;
        }
    }
    renderViewport();
    if (!layoutChanged || !view || committedSaveStatus.state === 'conflict') return;
    const active = document.activeElement;
    if (catalog.open || quick.open) {
        rotatedDialog = quick.open ? quick : catalog;
        active?.scrollIntoView?.({block:'center'});
        return;
    }
    if (active?.matches?.('input, select, textarea, [contenteditable]')) return;
    const bounds = plotContainer.getBoundingClientRect();
    if ((bounds.top < 0 && bounds.bottom <= 0) || bounds.top >= window.innerHeight) return;
    // Let media queries move the controls and the browser finish restoring scroll.
    if (compactView) requestAnimationFrame(()=>{
        if (document.activeElement===active && committedSaveStatus.state!=='conflict') revealPlanControls();
    });
    else revealPlanControls();
}
function renderViewControls() {
    drawRuler();
    zoomButton.disabled=!view;
    const percent=Math.round(viewState.zoom*100)+'%';
    document.getElementById('zoom-value').textContent=percent;
    zoomButton.setAttribute('aria-label','Масштаб '+percent);
    document.getElementById('zoom-in').disabled=!view || viewState.zoom>=YardMap.maxZoom;
    document.getElementById('zoom-out').disabled=!view || viewState.zoom<=YardMap.minZoom;
    for(const id of ['fit-view','pan-mode','pan-left','pan-right','pan-up','pan-down']) document.getElementById(id).disabled=!view;
    document.getElementById('pan-mode').setAttribute('aria-pressed',String(viewState.panMode));
    plotContainer.classList.toggle('pan-mode',viewState.panMode);
    document.getElementById('view-status').textContent=view
        ? `Масштаб: ${Number(view.scale.toFixed(2))} px/м (${Number((viewState.zoom*100).toFixed(1))}% общего вида). Участок: ${project.plot.width} × ${project.plot.length} м. Шаг: ${viewState.step} м.${viewState.gridVisible && viewState.step*view.scale<4?' Сетка слишком мелкая для этого масштаба; увеличьте вид.':''}`
        : 'Создайте участок для управления видом.';
}
function changeZoom(factor) {
    if (!view || !Number.isFinite(factor) || factor<=0)return;
    cancelDrag();stopPan();
    const next=Math.max(YardMap.minZoom,Math.min(YardMap.maxZoom,viewState.zoom*factor));
    const ratio=next/viewState.zoom;
    viewState.panX*=ratio;viewState.panY*=ratio;viewState.zoom=next;renderViewport();
}
function panView(dx,dy) {
    if(!view || ![dx,dy].every(Number.isFinite))return;
    cancelDrag();stopPan();viewState.panX+=dx;viewState.panY+=dy;renderViewport();
}
function resetViewTransform() {
    viewState.zoom = 1;
    viewState.panX = viewState.panY = 0;
}
function fitView() {
    cancelDrag();stopPan();resetViewTransform();renderViewport();
}
function applyViewSettings() {
    try {
        const step=Number(document.getElementById('grid-step').value);YardMap.validateGridStep(step);
        cancelDrag();stopPan();viewState.step=step;
        viewState.gridVisible=document.getElementById('grid-visible').checked;
        viewState.snapEnabled=document.getElementById('snap-enabled').checked;
        document.getElementById('view-error').textContent='';renderViewport();
    } catch(error) { document.getElementById('view-error').textContent=error.message; }
}
function startPan(event) {
    if (pendingPlacement) return;
    if(!view || !viewState.panMode || event.button!==0 || event.isPrimary===false || activePan || activeDrag)return;
    activePan={x:event.clientX,y:event.clientY,panX:viewState.panX,panY:viewState.panY,pointerId:event.pointerId ?? null};
    document.addEventListener('pointermove',movePan);document.addEventListener('pointerup',stopPan);
    document.addEventListener('pointercancel',cancelPointerGesture);capturePointer(activePan.pointerId);event.preventDefault();
    if(!activePan)return;
    document.getElementById('interaction-status').textContent='Перемещение вида. Escape — отмена.';
}
function movePan(event) {
    if(!activePan || !ownsPointer(activePan,event))return;
    viewState.panX=activePan.panX+event.clientX-activePan.x;viewState.panY=activePan.panY+event.clientY-activePan.y;renderViewport();
}
function stopPan(event) {
    if(!activePan || !ownsPointer(activePan,event))return;
    const pointerId=activePan.pointerId;activePan=null;
    document.removeEventListener('pointermove',movePan);document.removeEventListener('pointerup',stopPan);
    document.removeEventListener('pointercancel',cancelPointerGesture);releasePointer(pointerId);
    document.getElementById('interaction-status').textContent='Перемещение вида завершено.';
}
function ownsPointer(gesture,event) { return !event || event.pointerId===undefined || gesture.pointerId===null || gesture.pointerId===event.pointerId; }
function capturePointer(id) {
    if(id===null)return;
    try { plotContainer.setPointerCapture(id); }
    catch { cancelPointerGesture({pointerId:id}); }
}
function releasePointer(id) {
    if(id===null)return;
    try { if(plotContainer.hasPointerCapture(id))plotContainer.releasePointerCapture(id); } catch { /* Capture may already have been lost. */ }
}
function cancelPointerGesture(event) {
    if(activeDrag && ownsPointer(activeDrag,event))cancelDrag();
    if(activePan && ownsPointer(activePan,event)) {
        viewState.panX=activePan.panX;viewState.panY=activePan.panY;stopPan();renderViewport();
        document.getElementById('interaction-status').textContent='Перемещение вида отменено.';
    }
}
function renderHistory() {
    const counts = history.counts();
    document.getElementById('undo-action').disabled = counts.undo === 0;
    document.getElementById('redo-action').disabled = counts.redo === 0;
    document.getElementById('history-status').textContent = `Действий для отмены: ${counts.undo}; для повтора: ${counts.redo}. История текущего варианта: до 100 действий, до смены варианта или перезагрузки.`;
}
// Border settings affect checks, but only the outline affects the camera.
function samePlotOutline(a, b) {
    if (!a || !b || a.width !== b.width || a.length !== b.length) return false;
    if (a.kind !== 'polygon' || b.kind !== 'polygon') {
        return a.kind !== 'polygon' && b.kind !== 'polygon';
    }
    return a.vertices.length === b.vertices.length && a.vertices.every(({x, y}, i) =>
        x === b.vertices[i].x && y === b.vertices[i].y);
}
function restoreHistory(direction) {
    if (deferProjectChange(()=>restoreHistory(direction),true)) return;
    cancelDrag();
    const restored = history[direction]();
    if (!restored) return;
    cancelProjectImport(); cancelVariantDeletion(); cancelObjectDeletion();
    const keepView = samePlotOutline(project.plot, restored.plot);
    project = restored;
    layouts.variants.find(item=>item.id===layouts.activeId).project = project;
    if (!project.objects.some(object=>object.id===selectedId)) selectedId = null;
    syncProjectFields({keepView}); render(); saveCommittedProject(false);
}
function undoAction() { restoreHistory('undo'); }
function redoAction() { restoreHistory('redo'); }
function handleHistoryKeyDown(event) {
    if (quick.open || catalog.open || overlapPicker.open || searchDialog.open || legendDialog.open) return;
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.isComposing) return;
    const target = event.target;
    if (['INPUT','SELECT','TEXTAREA'].includes(target?.tagName) || target?.isContentEditable) return;
    const key = event.key.toLowerCase();
    if (key === 'z' || key === 'я') { event.preventDefault(); event.shiftKey ? redoAction() : undoAction(); }
    else if ((key === 'y' || key === 'н') && event.ctrlKey && !event.shiftKey) { event.preventDefault(); redoAction(); }
}
function selectObject(id,preventScroll=false,afterSelect) {
    if(selectedId===id && !activeDrag) return afterSelect?.();
    if(deferForDraft(()=>selectObject(id,preventScroll,afterSelect)))return;
    cancelDrag(); cancelObjectDeletion();
    renderer.focusedCheck=null;
    selectedId = project.objects.some(object=>object.id===id) ? id : null;
    objectPanelDirty=false; objectPanelId=null;
    document.getElementById('object-panel').open=true;
    render();
    renderer.elements.get(selectedId)?.focus?.({preventScroll});
    afterSelect?.();
}
function renderObjectProperties() {
    const select=document.getElementById('object-select');select.replaceChildren();
    const empty=document.createElement('option');empty.value='';empty.textContent='Выберите объект';select.appendChild(empty);
    for(const [index,object] of project.objects.entries()) {
        const option=document.createElement('option');option.value=object.id;
        option.textContent=`${objectNumber(index)} ${object.name} — ${object.width} × ${object.length} м${object.locked?' (закреплён)':''}`;
        select.appendChild(option);
    }
    const object=selectedObject(); select.value=object?.id || '';
    document.getElementById('object-properties').hidden=!object;
    if (!object) { objectPanelId=null; cancelObjectDeletion(); return; }
    if (objectPanelId!==object.id || !objectPanelDirty) {
        if(objectPanelId!==object.id) showPropertyError(null);
        objectPanelId=object.id;objectPanelDirty=false;
        configureObjectDimensions(object);
        for(const field of ['name','width','length','x','y','rotation','status']) document.getElementById(`object-${field}`).value=object[field]===null?'':String(object[field]);
        if(object.geometry?.kind==='line'){document.getElementById('object-width').value=String(object.geometry.dx);document.getElementById('object-length').value=String(object.geometry.dy);}
    }
    updatePositionInputs();
    document.getElementById('rotate-object').disabled=object.locked;
    document.getElementById('lock-object').textContent=object.locked?'Разблокировать положение':'Закрепить положение';
    document.getElementById('lock-object').setAttribute('aria-pressed',String(object.locked));
    const offsets=object.status==='placed'?YardMap.borderDistances(project.plot,object):null;
    const names={left:'Запад',top:'Север',right:'Восток',bottom:'Юг'};
    document.getElementById('object-offsets').textContent=offsets
        ? (object.geometry?.kind==='circle'?'Отступы края кроны до сторон (правило дерева — от ствола): ':'Отступы до сторон: ')+Object.entries(offsets).map(([side,value])=>`${names[side]}: ${Number(value.toPrecision(12))} м`).join('; ')
        : 'Объект в ожидании: координаты и отступы не заданы.';
    const area=renderer.areas?.objects.find(item=>item.id===object.id)?.area;
    if(offsets&&project.plot.kind==='polygon')document.getElementById('object-offsets').textContent='Расстояния до сторон контура: '+YardMap.boundaryMeasurements(project.plot,object).map(e=>`${e.label}: ${e.actual.toFixed(3)} м`).join('; ');
    if(area!==undefined)document.getElementById('object-offsets').textContent+=` Площадь внутри участка: ≈${area.toFixed(2)} м².`;
}
function updatePositionInputs() {
    const object=selectedObject();if(!object)return;
    const waiting=document.getElementById('object-status').value==='waiting';
    // Replacing the tapped text on input blur can cancel WebKit's pending click.
    const save = document.getElementById('save-properties');
    const label = waiting ? 'Применить' : 'Применить и показать на плане';
    if (save.textContent !== label) save.textContent = label;
    document.getElementById('apply-and-show').hidden=waiting;
    for(const field of ['x','y']) {
        const input=document.getElementById(`object-${field}`); input.disabled=waiting || object.locked;
    }
    document.getElementById('object-status').disabled=object.locked;
    document.getElementById('object-rotation').disabled=object.locked;
    if (propertyDraft) previewNudge(object, waiting);
}

const nudgeDirections = {west:['x',-1], north:['y',-1], south:['y',1], east:['x',1]};
for (const [direction,[axis,sign]] of Object.entries(nudgeDirections)) {
    document.getElementById('nudge-'+direction).addEventListener('click', () => {
        const object = selectedObject();
        if (!object || propertyDraft?.id !== object.id || object.locked ||
            document.getElementById('object-status').value !== 'placed') return;
        const field = document.getElementById('object-'+axis);
        const step = Number(document.getElementById('nudge-step').value);
        if (!Number.isFinite(draftNumber(field.value)) || !(step > 0)) return;
        // Accumulate whole centimetres from the original draft, including after a free drag.
        const previous = propertyDraft[axis];
        const move = previous?.result === field.value ? previous : {origin:draftNumber(field.value), cm:0};
        move.cm += sign * Math.round(step * 100);
        const hundredths = Math.round(move.origin * 100);
        const next = hundredths / 100 === move.origin
            ? (hundredths + move.cm) / 100 : move.origin + move.cm / 100;
        move.result = field.value = String(next);
        propertyDraft[axis] = move;
        trackObjectDraft(field);
        updatePositionInputs();
    });
}

function draftPlacement(object) {
    const value = field => document.getElementById('object-'+field).value;
    const line = object.geometry?.kind === 'line';
    const width = draftNumber(value('width')), length = draftNumber(value('length'));
    const status = value('status');
    return {
        width:line ? Math.max(.1,Math.abs(width)) : width,
        length:line ? Math.max(.1,Math.abs(length)) : length,
        ...(line ? {geometry:{kind:'line',dx:width,dy:length}} : {}),
        rotation:Number(value('rotation')), status,
        x:status==='waiting' ? null : draftNumber(value('x')),
        y:status==='waiting' ? null : draftNumber(value('y'))
    };
}

function previewNudge(object, waiting) {
    const preview = document.getElementById('nudge-preview');
    document.getElementById('nudge-panel').hidden = waiting;
    const missing = ['x','y'].some(axis => !Number.isFinite(draftNumber(document.getElementById('object-'+axis).value)));
    for (const direction of Object.keys(nudgeDirections)) {
        document.getElementById('nudge-'+direction).disabled = waiting || object.locked || missing;
    }
    document.getElementById('nudge-step').disabled = object.locked;
    preview.classList.toggle('outside',false);
    if (waiting) { preview.textContent = ''; return; }
    if (object.locked) { preview.textContent = 'Положение объекта закреплено.'; return; }
    if (missing) { preview.textContent = 'Укажите обе координаты.'; return; }
    const draft = {...object};
    try {
        const objects = project.objects.map(item => item.id === object.id ? draft : item);
        YardMap.updateObject({objects},object.id,draftPlacement(object));
    } catch (error) {
        preview.textContent = error.message;
        return;
    }
    const plot = project.plot;
    const outside = !YardMap.isInsidePlot(plot,draft);
    const names = {left:'Запад',right:'Восток',top:'Север',bottom:'Юг'};
    const offsets = plot.kind === 'polygon'
        ? YardMap.boundaryMeasurements(plot,draft).map(edge => edge.label+' '+YardMap.compactDistance(edge.actual))
        : Object.entries(YardMap.borderDistances(plot,draft)).map(([side,d]) => names[side]+' '+YardMap.compactDistance(d));
    preview.classList.toggle('outside',outside);
    preview.textContent = (outside ? 'За границей участка. ' : '') + offsets.join(' · ');
}
function editSelectedObject(action) {
    cancelDrag();
    const object=selectedObject();if(!object)return;
    try {
        action(object);objectPanelDirty=false;cancelObjectDeletion();
        showPropertyError(null);
        render();saveCommittedProject();
        return true;
    } catch(error) { document.getElementById('object-properties-error').textContent=error.message; }
}
function applyAndShow() {
    if (document.getElementById('object-status').value !== 'placed' || !applyObjectProperties()) return;
    closeProperties(false);
    if (committedSaveStatus.state === 'conflict') return;
    centerSelectedObject();
}
function centerSelectedObject(zoomToObject=false) {
    stopPan();
    renderer.focusedCheck = null;
    const bounds = YardMap.objectRect(selectedObject());
    const width = plotContainer.clientWidth, height = plotContainer.clientHeight;
    const fit = Math.min((width-48)/Math.max(1,bounds.right-bounds.left),
        (height-48)/Math.max(1,bounds.bottom-bounds.top));
    const ratio = zoomToObject ? fit/view.scale : Math.min(1,fit/view.scale);
    viewState.zoom = Math.min(YardMap.maxZoom,Math.max(YardMap.minZoom, viewState.zoom * ratio));
    const next = YardMap.viewForPlot(project.plot,width,height,viewState);
    const center = YardMap.toScreen({x:(bounds.left+bounds.right)/2,y:(bounds.top+bounds.bottom)/2},next);
    viewState.panX += width/2-center.x;
    viewState.panY += height/2-center.y;
    renderViewport();
    renderer.elements.get(selectedId)?.focus?.({preventScroll:true});
    plotContainer.scrollIntoView?.({block:'center'});
}

function applyObjectProperties() {
    const value=field=>document.getElementById(`object-${field}`).value;
    const kind = selectedObject()?.geometry?.kind;
    const invalid = (key,message) => {
        showPropertyError(key,message);
        document.getElementById('object-' + key).focus?.();
        if (propertyDraft) {
            const error=document.getElementById('object-properties-error');
            const footer=quick.querySelector?.('footer');
            if (footer) {
                const overlap=error.getBoundingClientRect().bottom-footer.getBoundingClientRect().top;
                if (overlap>0) quick.scrollTop+=Math.ceil(overlap)+8;
            }
        }
        return false;
    };
    if (!value('name').trim()) return invalid('name','Укажите название объекта.');
    if (kind==='line') {
        const error=offsetError(...dimensionValues('object'));
        if (error) return invalid(error.key,error.message);
    } else {
        for (const key of kind === 'circle' ? ['width'] : ['width','length']) {
            if (!value(key).trim() || !Number.isFinite(draftNumber(value(key)))) return invalid(key,'Укажите размеры объекта.');
            if (draftNumber(value(key)) <= 0) return invalid(key,'Размеры должны быть положительными.');
        }
    }
    if (value('status') === 'placed') {
        for (const axis of ['x','y']) {
            if (!value(axis).trim() || !Number.isFinite(draftNumber(value(axis)))) return invalid(axis,'Укажите координаты X и Y.');
        }
    }
    return editSelectedObject(object=>{
        YardMap.updateObject(project,object.id,{name:value('name'),...draftPlacement(object),
            assessment:readObjectAssessment()});
    });
}
function rotateSelectedObject() {
    if (deferForDraft(rotateSelectedObject)) return;
    editSelectedObject(object=>YardMap.updateObject(project,object.id,{rotation:(object.rotation+90)%360}));
}
function copySelectedObject() {
    if (deferForDraft(copySelectedObject)) return;
    if (editSelectedObject(object=>{ selectedId=YardMap.copyObject(project,object.id).id; })) revealWaitingCard(selectedId);
}
function toggleObjectLock() {
    if (deferForDraft(toggleObjectLock)) return;
    editSelectedObject(object=>YardMap.updateObject(project,object.id,{locked:!object.locked}));
}
function requestObjectDeletion() {
    if (deferForDraft(requestObjectDeletion)) return;
    cancelDrag();const object=selectedObject();if(!object)return;
    pendingObjectDeletion=object.id;
    document.getElementById('object-delete-summary').textContent=`Удалить объект ${objectNumber(project.objects.indexOf(object))} «${object.name}» из активного варианта?`;
    document.getElementById('object-delete-confirmation').hidden=false;
}
function cancelObjectDeletion() { pendingObjectDeletion=null; document.getElementById('object-delete-confirmation').hidden=true; }
function confirmObjectDeletion() {
    if(!pendingObjectDeletion || pendingObjectDeletion!==selectedId)return;
    editSelectedObject(object=>{YardMap.deleteObject(project,object.id);selectedId=null;});
}
function handleObjectKeyDown(event) {
    if (event.target === waitingArea || ruler || quick.open || catalog.open || overlapPicker.open || searchDialog.open || legendDialog.open) return;
    const directions={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]};
    if(!directions[event.key] || activeDrag || viewState.panMode || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey)return;
    const target=event.target;
    if(['INPUT','SELECT','TEXTAREA','BUTTON'].includes(target?.tagName) || target?.isContentEditable)return;
    const object=selectedObject();if(!object || object.status!=='placed' || object.locked)return;
    if (objectPanelDirty) { event.preventDefault(); focusDraftField(); return; }
    event.preventDefault();const step=Number(document.getElementById('object-move-step').value);
    if(!Number.isFinite(step) || step<=0) {document.getElementById('object-properties-error').textContent='Шаг перемещения должен быть положительным числом.';return;}
    const [dx,dy]=directions[event.key];
    editSelectedObject(item=>YardMap.placeObject(project,item.id,item.x+dx*step,item.y+dy*step));
}

function renderCatalogChoices() {
    const select=document.getElementById('building-type'),value=select.value;select.replaceChildren();
    const empty=document.createElement('option');empty.value='';empty.textContent='Выбрать';select.appendChild(empty);
    for(const [category,name] of Object.entries(YardMap.categoryLabels)) {
        const group=document.createElement('optgroup');group.label=name;
        for(const [type,d] of Object.entries(YardMap.definitions))if(d.category===category){const option=document.createElement('option');option.value=type;option.textContent=d.name;group.appendChild(option);}
        select.appendChild(group);
    }
    select.value=Object.hasOwn(YardMap.definitions,value)?value:'';
}
function configureDimensionLabels(prefix,kind) {
    document.getElementById(prefix+'-width-label').textContent=kind==='circle'?'Диаметр кроны (м)':kind==='line'?'Смещение конца по X (м)':'Ширина (м)';
    document.getElementById(prefix+'-length-label').textContent=kind==='line'?'Смещение конца по Y (м)':'Длина (м)';
    document.getElementById(prefix+'-length').hidden=kind==='circle';document.getElementById(prefix+'-length-label').hidden=kind==='circle';
    for(const key of ['width','length']) {
        const field=document.getElementById(prefix+'-'+key);field.setAttribute('aria-label',kind==='line'?'Смещение конца по '+(key==='width'?'X':'Y')+' (м)':kind==='circle'?'Диаметр кроны (м)':key==='width'?'Ширина (м)':'Длина (м)');
        if(prefix==='building') {
            if(kind==='line')field.removeAttribute?.('min');else field.setAttribute('min','0');
        }
    }
}
function configureCatalogDimensions() {
    for (const id of ['building-type','building-width','building-length']) setFieldError(id,'');
    const type=document.getElementById('building-type').value,kind=YardMap.definitions[type]?.shape;
    configureDimensionLabels('building',kind);
    document.getElementById('catalog-anchor').textContent = 'Точка размещения — ' + placementAnchor(kind) + '.';
    const defaults = {rectangle:['5','6'],circle:['4','4'],line:['4','0']};
    const [width,length] = catalogSizes.get(type) ?? defaults[kind] ?? defaults.rectangle;
    document.getElementById('building-width').value=width;
    document.getElementById('building-length').value=length;
}
function configureObjectDimensions(object) {
    const kind=object.geometry?.kind;configureDimensionLabels('object',kind);
    document.getElementById('object-anchor-note').textContent=kind==='circle'?'X / Y — положение ствола. Круг — проекция кроны.':kind==='line'?'X / Y — начало линии. Смещения задаются до поворота; отрицательные значения разрешены. Линия не занимает площадь.':'X / Y — северо-западный угол прямоугольника.';
}
