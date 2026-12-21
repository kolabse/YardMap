const {test, expect} = require('@playwright/test');
const model = require('../js/model');
const {createLayoutCollection, serializeLayouts} = require('../js/variants');

test('YM-042 подписи и значки при наложении и увеличении', async ({page,hasTouch}) => {
    const plan = model.createProject();
    model.setPlot(plan,20,35);
    const long = 'Очень длинное название гостевого дома у северной границы';
    for (const [name,x,y,size] of [['Дом',5,9,7],['Дом',5,9,7],['Баня',10,13,6],
        [long,6,21,3],['А',14,8,0.5]]) {
        const object = model.addObject(plan,'house',size,size);
        object.name = name;
        model.placeObject(plan,object.id,x,y);
    }
    await page.addInitScript(text=>localStorage.setItem('yardmap.project.v1',text),
        serializeLayouts(createLayoutCollection(plan)));
    if (hasTouch) await page.setViewportSize({width:320,height:640});
    await page.goto('/');
    const objects = page.locator('.plot-container .building');
    const names = objects.locator('.building-name');
    await expect(objects).toHaveCount(5);
    await expect(names.nth(3)).toBeHidden({timeout:1500});
    await expect(names.last()).toBeHidden();
    const check = async () => {
        const collisions = await page.evaluate(()=>{
            const boxes = [...document.querySelectorAll('.plot-container .building-name, .building-mark')]
                .filter(el=>el.getClientRects().length).map(el=>el.getBoundingClientRect());
            return boxes.filter((a,i)=>boxes.slice(i+1).some(b=>a.left<b.right && a.right>b.left &&
                a.top<b.bottom && a.bottom>b.top));
        });
        expect(collisions).toEqual([]);
    };
    await check();
    const box = await objects.first().boundingBox();
    const point = [box.x+box.width/3,box.y+box.height/3];
    if (hasTouch) await page.touchscreen.tap(...point);
    else await page.mouse.click(...point);
    await page.locator('#overlap-options button').first().click();
    await expect(objects.first()).toHaveAttribute('aria-pressed','true');
    await expect(objects.first().locator('.building-mark:visible')).toHaveCount(2);
    await check();
    const snapshot = async suffix => {
        if (process.env.YARDMAP_LABEL_SHOTS) {
            await page.locator('.plot-container').screenshot({
                path: `../docs/reports/ym042/${page.viewportSize().width}-${suffix}.png`
            });
        }
    };
    await snapshot('plan');
    await page.click('#zoom-in');
    await expect(names.first()).toBeVisible();
    await expect(names.nth(1)).toBeHidden();
    await expect(names.nth(2)).toBeVisible();
    const houseBox = await objects.first().boundingBox();
    const bathName = await names.nth(2).boundingBox();
    expect(bathName.y >= houseBox.y+houseBox.height+6 ||
        bathName.x >= houseBox.x+houseBox.width+6).toBeTruthy();
    await check();
    await snapshot('zoom');
    await page.click('#zoom-out');
    if (!hasTouch) {
        // The shared area opens the picker. Drag from the bath's free corner.
        const bath = await objects.nth(2).boundingBox();
        const x = bath.x + bath.width*0.75, y = bath.y + bath.height*0.75;
        await page.mouse.move(x,y);
        await page.mouse.down();
        await page.mouse.move(x+bath.width/3,y,{steps:8});
        await page.mouse.up();
        await expect(page.locator('#interaction-status')).toHaveText('Перенос завершён.');
        expect(await page.evaluate(()=>project.objects[2].x)).toBeGreaterThan(10);
        expect(await page.evaluate(()=>project.objects[0].x)).toBe(5);
        expect(await page.evaluate(()=>project.objects[1].x)).toBe(5);
        await check();
    }
    await objects.nth(3).focus();
    await page.click('#open-properties');
    await expect(page.locator('#object-name')).toHaveValue(long);
    expect(await page.evaluate(()=>project.objects.map(o=>[o.width,o.length]))).toEqual(
        plan.objects.map(o=>[o.width,o.length]));
});
