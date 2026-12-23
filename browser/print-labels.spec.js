const {test,expect}=require('@playwright/test');
const {readFile}=require('node:fs/promises');
const model=require('../js/model');
const {createLayoutCollection,serializeLayouts}=require('../js/variants');

const name='Сарай для хранения садового инвентаря';
test('YM-078 два сарая и размеры на листе',async({page},info)=>{
    const plan=model.createProject();
    model.setPlot(plan,20,35);
    model.addObject(plan,'house',4,4).name='В ожидании';
    for(const x of [3,5]){
        const shed=model.addObject(plan,'shed',1,1);
        shed.name=name;
        model.placeObject(plan,shed.id,x,7);
    }
    await page.addInitScript(data=>{
        if(window===window.top)localStorage.setItem('yardmap.project.v1',data);
    },serializeLayouts(createLayoutCollection(plan)));
    await page.goto('/');
    await page.locator('.plot-container .building').last().focus();
    await expect(page.locator('#selected-number')).toHaveText('№3');
    for(const paper of ['A4','A3'])for(const orientation of ['landscape','portrait']){
        const result=await page.evaluate(({paper,orientation})=>{
            const {svg,scale}=YardMap.buildPlanSvg(project,{paper,orientation});
            const sheet=document.importNode(new DOMParser().parseFromString(svg,'image/svg+xml').documentElement,true);
            document.body.append(sheet);
            const bounds=sheet.getBoundingClientRect();
            const boxes=[],errors=[],labels=[];
            for(const text of sheet.querySelectorAll('text')){
                const r=text.getBoundingClientRect();
                if(r.left<bounds.left || r.top<bounds.top || r.right>bounds.right || r.bottom>bounds.bottom)errors.push(text.textContent);
                for(const other of boxes)if(r.left<other.right && r.right>other.left && r.top<other.bottom && r.bottom>other.top)
                    errors.push(text.textContent);
                boxes.push(r);
                labels.push(text.textContent);
            }
            const shapes=[...sheet.querySelectorAll('g[transform] rect')].map(rect=>{
                const r=rect.getBoundingClientRect();
                const mm=sheet.viewBox.baseVal.width/bounds.width;
                return [rect.getAttribute('x'),rect.getAttribute('y'),r.width*mm*scale/1000,r.height*mm*scale/1000];
            });
            sheet.remove();
            return {errors,labels,shapes};
        },{paper,orientation});
        expect(result.errors,paper+' '+orientation).toEqual([]);
        for(const n of [2,3]){
            expect(result.labels).toContain('№'+n);
            expect(result.labels).toContain('№'+n+' '+name);
            const [x,y,w,h]=result.shapes[n-2];
            expect([x,y]).toEqual([n===2?'3':'5','7']);
            expect(w).toBeCloseTo(1,3);
            expect(h).toBeCloseTo(1,3);
        }
        const output=await page.evaluate(async({paper,orientation})=>{
            document.getElementById('export-paper').value=paper;
            document.getElementById('export-orientation').value=orientation;
            const result=await previewPlan();
            const preview=document.getElementById('export-preview');
            await preview.decode();
            const pixels=async src=>new Uint8Array(await (await fetch(src)).arrayBuffer());
            const original=await pixels(preview.src);
            let printed;
            const observer=new MutationObserver(()=>{
                const frame=document.querySelector('iframe.print-frame');
                if(!frame)return;
                observer.disconnect();
                frame.contentWindow.print=()=>{
                    printed=pixels(frame.contentDocument.querySelector('img').src).finally(()=>
                        frame.contentWindow.dispatchEvent(new Event('afterprint')));
                };
            });
            observer.observe(document.body,{childList:true});
            await printPlan();
            const actual=await printed;
            return {same:actual.length===original.length && actual.every((v,i)=>original[i]===v),
                size:[preview.naturalWidth,preview.naturalHeight],mm:[result.widthMm,result.heightMm]};
        },{paper,orientation});
        expect(output.same).toBe(true);
        expect(output.size).toEqual(output.mm.map(mm=>Math.round(mm*150/25.4)));
        if(paper==='A4' && orientation==='landscape'){
            await page.locator('#export-panel').evaluate(panel=>panel.open=true);
            const pending=page.waitForEvent('download');
            await page.click('#export-png');
            const file=await pending;
            const png=await readFile(await file.path());
            const preview=await page.locator('#export-preview').evaluate(async img=>{
                const bytes=new Uint8Array(await (await fetch(img.src)).arrayBuffer());
                return Array.from(bytes);
            });
            expect(png.equals(Buffer.from(preview))).toBe(true);
            if(process.env.SHOTS78 && info.project.name==='desktop')
                await file.saveAs('../docs/reports/ym078/plan.png');
        }
    }
});
