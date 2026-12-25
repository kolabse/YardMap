const {test,expect}=require('@playwright/test');
const checkPrintedPlan=require('./check-printed-plan');
const model=require('../js/model');
const {createLayoutCollection,serializeLayouts}=require('../js/variants');

for(const polygon of [false,true]){
    test('YM-085 размеры и ограничения — '+(polygon?'многоугольник':'прямоугольник'),async({page},info)=>{
        const plan=model.createProject();
        model.setPlot(plan,20,35);
        if(polygon)model.setPolygon(plan,[[0,0],[20,0],[20,32],[19,34],[18,35],[0,35]]
            .map(([x,y],i)=>({id:'vertex-'+(i+1),x,y})));
        const line={id:'line-1',kind:'restriction',name:'Проезд',x1:0,y1:0,x2:20,y2:0,minimum:1};
        plan.assessment.constraints=[line];
        const long='Второй проезд <А & Б> '+'Ш'.repeat(175);
        if(polygon)plan.assessment.constraints.push({...line,id:'line-2',name:long});
        for(const x of [3,5]){
            const shed=model.addObject(plan,'shed',1,1);
            model.placeObject(plan,shed.id,x,7);
        }
        await page.addInitScript(data=>{
            if(window===window.top)localStorage.setItem('yardmap.project.v1',data);
        },serializeLayouts(createLayoutCollection(plan)));
        await page.goto('/');
        await page.evaluate(async()=>{await preparePlanExport();});
        for(const paper of ['A4','A3'])for(const orientation of ['landscape','portrait']){
            const options={paper,orientation,scale:polygon?'fit':260};
            const result=await page.evaluate(options=>{
                const {svg,scale}=YardMap.buildPlanSvg(project,options);
                const sheet=document.importNode(new DOMParser().parseFromString(svg,'image/svg+xml').documentElement,true);
                document.body.append(sheet);
                const bounds=sheet.getBoundingClientRect();
                const boxes=[],errors=[],labels=[];
                for(const text of sheet.querySelectorAll('text')){
                    const r=text.getBoundingClientRect();
                    if(r.left<bounds.left || r.top<bounds.top || r.right>bounds.right || r.bottom>bounds.bottom)
                        errors.push('За листом '+text.textContent);
                    for(const b of boxes)if(r.left<b.r.right && r.right>b.r.left && r.top<b.r.bottom && r.bottom>b.r.top)
                        errors.push(b.value+' / '+text.textContent);
                    boxes.push({r,value:text.textContent});
                    labels.push(text.textContent);
                }
                const group=sheet.querySelector('g[transform]');
                const lines=[...group.querySelectorAll('line')].map(el=>['x1','y1','x2','y2'].map(k=>Number(el.getAttribute(k))));
                const factor=group.transform.baseVal.consolidate().matrix.a;
                sheet.remove();
                return {errors,labels,lines,scale,factor,svg};
            },options);
            expect(result.errors,paper+' '+orientation).toEqual([]);
            expect(result.labels).toContain('20.00 м');
            expect(result.labels).toContain('Проезд');
            if(polygon)expect(result.labels.join('')).toContain(long);
            else expect(result.scale).toBe(260);
            expect(result.factor).toBeCloseTo(1000/result.scale,4);
            expect(result.lines).toEqual(plan.assessment.constraints.map(()=>[0,0,20,0]));
            for(const id of ['№1','№2'])expect(result.labels.some(s=>s.startsWith(id))).toBe(true);
            const save=process.env.SHOTS85 && info.project.name==='desktop' && paper==='A4' && orientation==='landscape';
            const path='../docs/reports/ym085/'+(polygon?'polygon':'boundary');
            if(save){
                const fs=require('node:fs/promises');
                await fs.mkdir('../docs/reports/ym085',{recursive:true});
                await fs.writeFile(path+'.svg',result.svg);
            }
            await checkPrintedPlan(page,options,save && path+'.png');
        }
    });
}
