const {test,expect}=require('@playwright/test');
const model=require('../js/model');
const {createLayoutCollection,serializeLayouts}=require('../js/variants');

for(const [width,height,count] of [[360,740,4],[480,320,20],[1280,720,20],[360,740,20],[480,320,4],[1280,720,4]]){
    test(`YM-070 ${width} × ${height}, ${count} вершин`,async({page})=>{
        await page.setViewportSize({width,height});
        const plan=model.createProject();
        model.setPlot(plan,20,35);
        await page.addInitScript(data=>localStorage.setItem('yardmap.project.v1',data),
            serializeLayouts(createLayoutCollection(plan)));
        await page.goto('/');
        await page.click('#plot-contour-panel summary');
        await page.evaluate(n=>{
            for(let i=4;i<n;i++)editVertices(3,true);
        },count);
        const rows=page.locator('#plot-vertices fieldset'),second=rows.nth(1);
        const x=page.locator('#vertex-2-x'),y=page.locator('#vertex-2-y');
        const error=page.locator('#plot-contour-error');
        await x.fill('0');
        const apply=second.getByRole('button',{name:'Применить контур',exact:true});
        await expect(apply).toBeVisible({timeout:1500});
        expect((await apply.boundingBox()).height).toBeGreaterThanOrEqual(44);
        await apply.click();
        await expect(error).toContainText('Сторона 1');
        await expect(error).toContainText('вершины 1 и 2');
        await expect(page.locator('#plot-vertices [aria-invalid=true]')).toHaveCount(4);
        const jump=page.getByRole('button',{name:'Вершина 2',exact:true});
        await expect(jump).toBeInViewport();
        expect((await jump.boundingBox()).height).toBeGreaterThanOrEqual(44);
        await jump.focus();
        await page.keyboard.press('Enter');
        await expect(x).toBeFocused();
        await expect(x).toBeInViewport();
        await x.fill('10');
        await y.fill('40');
        await expect(error).toBeEmpty();
        await apply.click();
        await expect(error).toContainText('Стороны 1 и 3');
        await expect(page.locator('#plot-vertices [aria-invalid=true]')).toHaveCount(8);
        const far=page.getByRole('button',{name:'Вершина 4',exact:true});
        if(test.info().project.name==='touch')await far.tap();else await far.click();
        await expect(page.locator('#vertex-4-x')).toBeFocused();
        await rows.nth(3).getByRole('button',{name:'К ошибке'}).click();
        await expect(error).toBeInViewport();
        await jump.click();
        await y.fill('0');
        await apply.click();
        expect(await page.evaluate(()=>project.plot.vertices.length)).toBe(count);
    });
}

test('YM-070 замыкающая сторона и уменьшение высоты окна',async({page})=>{
    await page.setViewportSize({width:360,height:740});
    await page.goto('/');
    await page.click('#open-size');
    await page.click('#create-plot');
    await page.click('#plot-contour-panel summary');
    await page.fill('#vertex-4-y','0');
    await page.click('#apply-plot-contour');
    await expect(page.locator('#plot-contour-error')).toContainText('вершины 4 и 1');
    await page.setViewportSize({width:360,height:320});
    await page.getByRole('button',{name:'Вершина 4',exact:true}).click();
    const field=page.locator('#vertex-4-x');
    await expect(field).toBeFocused();
    await expect(field).toBeInViewport({ratio:1});
    expect(await field.evaluate(el=>{
        const r=el.getBoundingClientRect();
        return document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)===el;
    })).toBe(true);
    await page.fill('#vertex-4-y','35');
    await expect(page.locator('#plot-vertices [aria-invalid=true]')).toHaveCount(0);
    await page.fill('#vertex-3-minimum','-1');
    await page.click('#apply-plot-contour');
    await page.getByRole('button',{name:'Вершина 3',exact:true}).click();
    await expect(page.locator('#vertex-3-minimum')).toBeFocused();
});
