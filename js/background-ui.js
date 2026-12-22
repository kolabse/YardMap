let backgroundPanelIdentity=null,backgroundPanelSource=null,backgroundLoadId=0,calibrationPointIndex=0;
const backgroundField=id=>document.getElementById(id);
const calibrationIds=['ax','ay','bx','by','distance'].map(key=>'calibration-'+key);
const backgroundIds=['background-x','background-y','background-opacity','background-visible',...calibrationIds];
let lastBackgroundField,backgroundBaseline={};
function calibrationChanged(){
    return calibrationIds.some(id=>backgroundField(id).value!==backgroundBaseline[id]);
}
function trackBackgroundDraft(id){
    lastBackgroundField=backgroundIds.includes(id)?id:'background-opacity';
    backgroundDirty=!!project.background && backgroundIds.some(key=>draftValue(backgroundField(key))!==backgroundBaseline[key]);
    backgroundField('background-pending').hidden=!backgroundDirty;
    refreshDraftStatus();
}
function resetBackgroundDraft(){
    backgroundPanelIdentity=null;
    renderBackgroundControls();
    refreshDraftStatus();
}
function focusBackgroundDraft(){
    backgroundField('background-panel').open=true;
    const field=backgroundField(lastBackgroundField);
    field.focus();
    field.scrollIntoView({block:'nearest'});
}
function guardImage(action,imageAction){
    if(!deferForDraft(action,{imageAction})) action();
}
function renderBackgroundControls() {
    const image=project.background,source=JSON.stringify(image);
    backgroundField('background-controls').hidden=!image;
    if(backgroundPanelIdentity!==project||backgroundPanelSource!==source) {
        backgroundPanelIdentity=project;backgroundPanelSource=source;calibrationPointIndex=0;
        backgroundField('background-error').textContent='';backgroundField('calibration-selection').textContent='';
        backgroundDirty=false;
        backgroundField('background-pending').hidden=true;
        if(image) {
            const defaults=[0,0,image.pixelWidth,0,Number((image.pixelWidth*image.metresPerPixel).toPrecision(12))];
            calibrationIds.forEach((id,i)=>backgroundField(id).value=String(defaults[i]));
            for(const key of ['x','y','opacity'])backgroundField('background-'+key).value=String(image[key]);
            backgroundField('background-visible').checked=image.visible;
            backgroundBaseline=Object.fromEntries(backgroundIds.map(id=>[id,draftValue(backgroundField(id))]));
            backgroundField('background-preview').src=image.dataUrl??'';backgroundField('background-preview').hidden=!image.dataUrl;
        }
    }
    backgroundField('background-summary').textContent=image?`${image.name}: ${image.pixelWidth} × ${image.pixelHeight} px; ${Number(image.metresPerPixel.toPrecision(8))} м/px; размер ${Number((image.pixelWidth*image.metresPerPixel).toPrecision(8))} × ${Number((image.pixelHeight*image.metresPerPixel).toPrecision(8))} м.${!image.dataUrl?' Изображение отсутствует: загрузите повторно или скройте подложку перед экспортом.':''}`:'Подложка не загружена.';
    for(const id of ['background-x','background-y','calibrate-background','background-file'])backgroundField(id).disabled=!!image?.locked;
    for(const key of ['ax','ay','bx','by','distance'])backgroundField('calibration-'+key).disabled=!!image?.locked;
    backgroundField('background-preview').setAttribute('aria-disabled',String(!!image?.locked));
    backgroundField('lock-background').textContent=image?.locked?'Разблокировать подложку':'Закрепить положение подложки';
}
function backgroundAction(action) {
    try {
        cancelDrag();stopPan();action();
        backgroundPanelIdentity=null;
        render();saveCommittedProject();
        return true;
    } catch(error){
        backgroundField('background-error').textContent=error.message;
        return false;
    }
}
function commitBackgroundDraft({calibrate=false,toggleLock=false}={}) {
    return backgroundAction(()=>{
        // Validate both groups before changing the project or recording history.
        const candidate={background:project.background};
        const value=id=>{
            const n=draftNumber(backgroundField(id).value);
            if(!Number.isFinite(n)){
                lastBackgroundField=id;
                focusBackgroundDraft();
                throw new Error('Введите число в выделенном поле подложки.');
            }
            return n;
        };
        const patch={opacity:value('background-opacity'),visible:backgroundField('background-visible').checked};
        if(!candidate.background.locked) {
            patch.x=value('background-x');
            patch.y=value('background-y');
        }
        YardMap.updateBackground(candidate,patch);
        if(calibrate || calibrationChanged()){
            const point=p=>({x:value('calibration-'+p+'x'),y:value('calibration-'+p+'y')});
            YardMap.calibrateBackground(candidate,point('a'),point('b'),value('calibration-distance'));
        }
        if(toggleLock) candidate.background.locked=!candidate.background.locked;
        project.background=candidate.background;
    });
}
function applyBackgroundSettings(){return commitBackgroundDraft();}
function applyBackgroundCalibration(){return commitBackgroundDraft({calibrate:true});}
function decodedLocalImage(dataUrl) {
    return new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>resolve(image);image.onerror=()=>reject(new Error('Не удалось прочитать изображение. Выберите исправное PNG/JPEG/WebP.'));image.src=dataUrl;});
}
async function loadBackgroundFile(event) {
    const file=event.target.files?.[0];if(!file)return;
    const identity=project,previous=project.background,id=++backgroundLoadId;
    try {
        if(previous?.locked)throw new Error('Сначала разблокируйте положение подложки.');
        if(!project.plot)throw new Error('Сначала создайте участок.');
        if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>YardMap.maxImageBytes)throw new Error('Выберите PNG/JPEG/WebP до 1 МиБ.');
        const dataUrl=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(new Error('Не удалось прочитать файл.'));reader.readAsDataURL(file);});
        const image=await decodedLocalImage(dataUrl);
        if(id!==backgroundLoadId||identity!==project||previous!==project.background)throw new Error('План изменился во время загрузки. Выберите изображение повторно.');
        const next=YardMap.normalizeBackground({name:file.name.slice(0,200),dataUrl,pixelWidth:image.naturalWidth,pixelHeight:image.naturalHeight,metresPerPixel:Math.min(project.plot.width/image.naturalWidth,project.plot.length/image.naturalHeight),x:0,y:0,opacity:.5,locked:false,visible:true});
        guardImage(()=>backgroundAction(()=>YardMap.setBackground(project,next)),'replace');
    }catch(error){backgroundField('background-error').textContent=error.message;}
    finally {event.target.value='';}
}
backgroundField('background-preview').addEventListener('click',event=>{
    const image=project.background;if(!image?.dataUrl||image.locked)return;
    const rect=event.currentTarget.getBoundingClientRect(),point={x:(event.clientX-rect.left)*image.pixelWidth/rect.width,y:(event.clientY-rect.top)*image.pixelHeight/rect.height},prefix=calibrationPointIndex%2===0?'a':'b';
    backgroundField('calibration-'+prefix+'x').value=String(Number(point.x.toFixed(3)));backgroundField('calibration-'+prefix+'y').value=String(Number(point.y.toFixed(3)));calibrationPointIndex++;
    trackBackgroundDraft('calibration-'+prefix+'x');
    backgroundField('calibration-selection').textContent=prefix==='a'?'Первая точка выбрана. Выберите вторую.':'Обе точки выбраны. Укажите известное расстояние и нажмите «Калибровать подложку».';
});
backgroundField('background-preview').addEventListener('error',()=>{if(project.background?.dataUrl)backgroundField('background-error').textContent='Изображение подложки не читается. Загрузите его повторно или скройте перед экспортом.';});
backgroundField('background-file').addEventListener('change',loadBackgroundFile);
backgroundField('apply-background').addEventListener('click',applyBackgroundSettings);
backgroundField('calibrate-background').addEventListener('click',applyBackgroundCalibration);
for(const id of backgroundIds){
    backgroundField(id).addEventListener('input',()=>trackBackgroundDraft(id));
}
backgroundField('reset-background').addEventListener('click',resetBackgroundDraft);
backgroundField('lock-background').addEventListener('click',()=>guardImage(
    ()=>backgroundAction(()=>YardMap.updateBackground(project,{locked:!project.background.locked})),'lock'));
backgroundField('remove-background').addEventListener('click',()=>guardImage(
    ()=>backgroundAction(()=>{backgroundLoadId++;YardMap.setBackground(project,null);}),'replace'));
YardMap.renderBackgroundControls=renderBackgroundControls;
renderBackgroundControls();render();
