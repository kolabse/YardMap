const {test,expect}=require('@playwright/test');
const checkPrintedPlan=require('./check-printed-plan');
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
    await page.evaluate(async()=>{await preparePlanExport();});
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
        await checkPrintedPlan(page,{paper,orientation},process.env.SHOTS78 && info.project.name==='desktop' && '../docs/reports/ym078/plan.png');
    }
});
