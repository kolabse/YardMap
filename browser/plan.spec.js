const { test, expect } = require('@playwright/test');

async function visible(page, ...selectors) {
    for (const selector of selectors) {
        await expect(page.locator(selector)).toBeInViewport({ratio: 0.99});
    }
}

async function start(page, touch) {
    const press = async selector => {
        const button = page.locator(selector);
        if (touch) await button.tap();
        else await button.click();
    };
    await page.goto('/');
    await press('#open-size');
    await press('#create-plot');
    await visible(page, '#fit-view', '#plot', '#open-catalog', '#history-controls');
    await press('#open-catalog');
    await page.locator('#building-type').selectOption({label:'Дом'});
    await press('#catalog-coordinates summary');
    await page.locator('#catalog-x').fill('3');
    await page.locator('#catalog-y').fill('4');
    await press('#place-exact');
    await expect(page.locator('#measurement-summary')).toContainText('Запад 3 м · Восток 12 м · Север 4 м · Юг 25 м');
    await expect(page.locator('#area-summary')).toContainText('30.00 м²');
    return press;
}

test('Отступы, история, второй объект и восстановление', async ({page, hasTouch}) => {
    const press = await start(page, hasTouch);
    await visible(page, '#open-properties', '#undo-action', '#open-catalog');
    const labels = await page.locator('.distance-label:visible').allTextContents();
    expect(labels.sort()).toEqual(['3 м','12 м','4 м','25 м'].sort());
    const conflicts = await page.evaluate(() => {
        const field = document.querySelector('.plot-container').getBoundingClientRect();
        const boxes = Array.from(document.querySelectorAll('.selected-building, .distance-label:not([hidden])'),
            el=>el.getBoundingClientRect());
        return boxes.some((b,i)=>b.left<field.left || b.right>field.right || b.top<field.top || b.bottom>field.bottom ||
            boxes.slice(0,i).some(r=>b.left<r.right && b.right>r.left && b.top<r.bottom && b.bottom>r.top));
    });
    expect(conflicts).toBe(false);
    await press('#zoom-in');
    await expect(page.locator('#view-status')).toContainText('125%');
    const transform = () => page.locator('#plot').evaluate(el=>[el.offsetLeft,el.offsetTop,el.offsetWidth,el.offsetHeight]);
    const zoomed = await transform();
    await press('#undo-action');
    await expect(page.locator('.building')).toHaveCount(0);
    expect(await transform()).toEqual(zoomed);
    await press('#redo-action');
    expect(await transform()).toEqual(zoomed);
    await press('#fit-view');
    await press('#open-catalog');
    await press('#place-on-plan');
    const plot = await page.locator('#plot').boundingBox();
    const point = [plot.x+plot.width*0.6,plot.y+plot.height*0.5];
    if (hasTouch) await page.touchscreen.tap(...point);
    else await page.mouse.click(...point);
    await expect(page.locator('.plot-container .building')).toHaveCount(2);
    await visible(page,'#open-properties','#open-catalog');
    await press('#open-properties');
    await expect(page.locator('#object-x')).not.toHaveValue('3');
    await page.locator('#object-name').fill('Гостевой дом');
    await expect(page.locator('#object-name')).toHaveValue('Гостевой дом');
    await visible(page,'#save-properties');
    await press('#save-properties');
    await expect(page.locator('#quick-properties')).toBeHidden();
    await expect(page.locator('#selected-name')).toHaveText('Гостевой дом');
    await expect(page.locator('#autosave-status')).toHaveAttribute('data-state','saved');
    await page.reload();
    await expect(page.locator('.plot-container .building')).toHaveCount(2);
    await expect(page.locator('.building-name')).toHaveText(['Дом','Гостевой дом']);
    await press('.building:has(.building-name:text-is("Дом"))');
    await press('#open-properties');
    await expect(page.locator('#object-x')).toHaveValue('3');
});

test('Низкое окно, поворот и ввод координаты', async ({page, hasTouch}) => {
    const press = await start(page, hasTouch);
    const resize = (width,height)=>page.setViewportSize({width,height});
    for (const size of [[844,390],[390,844],[568,320],[390,844]]) {
        await resize(...size);
        await visible(page,'#fit-view','#plot','.selected-building','#open-properties','#history-controls');
        const house = await page.locator('.selected-building').boundingBox();
        const history = await page.locator('#history-controls').boundingBox();
        expect(house.y+house.height).toBeLessThan(history.y);
    }
    await press('#open-properties');
    const field = page.locator('#object-x');
    await field.fill('5.125');
    await resize(844,390);
    await expect(field).toBeFocused();
    await expect(field).toHaveValue('5.125');
    await visible(page,'#object-x');
    await press('#cancel-properties');
    await visible(page,'#plot','#history-controls','#fit-view');
    await expect(page.locator('#measurement-summary')).toContainText('Запад 3 м');
});

test('Перенос и прокрутка рядом с домом', async ({page, hasTouch, browserName}) => {
    test.skip(browserName !== 'chromium', 'Для движения пальца нужен Chromium Input.dispatchTouchEvent');
    const press = await start(page, hasTouch);
    const summary = page.locator('#measurement-summary');
    const before = await summary.textContent();
    const house = await page.locator('.selected-building').boundingBox();
    const x = house.x + house.width / 2, y = house.y + house.height / 2;
    const session = hasTouch && await page.context().newCDPSession(page);
    const history = page.locator('#history-status');
    const initialUndo = Number((await history.textContent()).match(/\d+/)[0]);
    const counts = (undo, redo) => expect(history).toContainText(
        `Действий для отмены: ${undo}; для повтора: ${redo}.`);
    async function swipe(x, y, dx, dy, end = 'touchEnd') {
        const send = (type, touchPoints) => session.send('Input.dispatchTouchEvent', {type, touchPoints});
        await send('touchStart', [{x,y}]);
        for (let i=1; i<=8; i++) {
            await send('touchMove', [{x:x+dx*i/8, y:y+dy*i/8}]);
        }
        await send(end, []);
    }
    if (hasTouch) await swipe(x,y,house.width,house.height);
    else {
        await page.mouse.move(x,y);
        await page.mouse.down();
        await page.mouse.move(x+house.width,y+house.height,{steps:8});
        await page.mouse.up();
    }
    await expect(page.locator('#interaction-status')).toHaveText('Перенос завершён.');
    await expect(summary).not.toHaveText(before);
    const moved = await summary.textContent();
    // Free dragging uses rendered coordinates rounded to fractions of a pixel.
    const full = page.locator('#measurement-values');
    const original = await full.textContent();
    const distances = original.replaceAll(',', '.').match(/-?\d+(?:\.\d+)?/g).map(Number);
    expect(distances).toHaveLength(4);
    [8,7,10,19].forEach((metres,i) => {
        expect(Math.abs(distances[i]-metres)).toBeLessThan(5/house.width);
    });
    await press('#undo-action');
    await expect(summary).toHaveText(before);
    await counts(initialUndo, 1);
    await press('#redo-action');
    await expect(summary).toHaveText(moved);
    await expect(full).toHaveText(original);
    await counts(initialUndo+1, 0);
    if (hasTouch) {
        const undo = await page.locator('#undo-action').boundingBox();
        await swipe(undo.x+undo.width/2,undo.y+undo.height/2,0,-2,'touchCancel');
        await counts(initialUndo+1, 0);
    }
    const scroll = () => page.evaluate(()=>window.scrollY);
    const initial = await scroll();
    if (hasTouch) await swipe(x,y+house.height,0,-80);
    else {
        await page.mouse.move(x,y+house.height);
        await page.mouse.wheel(0,80);
    }
    await expect.poll(scroll).toBeGreaterThan(initial);
    await expect(summary).toHaveText(moved);
    await expect(full).toHaveText(original);
    await counts(initialUndo+1, 0);
});

test('YM-024 полные значения доступны касанием и с клавиатуры', async ({page, hasTouch}) => {
    const press = await start(page, hasTouch);
    await press('#open-properties');
    const x = page.locator('#object-x');
    await x.fill('7.998649691');
    await press('#save-properties');
    await expect(page.locator('#measurement-summary')).toContainText('Запад ≈ 8 м');
    await expect(page.locator('.distance-label').first()).toHaveText('≈ 8 м');
    const toggle = page.locator('#measurement-details summary');
    if (hasTouch) await toggle.tap();
    else await toggle.press('Enter');
    const values = page.locator('#measurement-values');
    await expect(values).toBeVisible();
    await expect(values).toContainText('Запад 7,998649691 м');
    await press('#open-properties');
    await expect(x).toHaveValue('7.998649691');
    await press('#save-properties');
    await expect(values).toContainText('Запад 7,998649691 м');
});

test('YM-025 точное перемещение на экране 360 пикселей', async ({page, hasTouch}) => {
    await page.setViewportSize({width:360,height:740});
    const press = await start(page,hasTouch);
    await press('#open-properties');
    const preview = page.locator('#nudge-preview');
    const panel = page.locator('#nudge-panel');
    await panel.scrollIntoViewIfNeeded();
    await expect(page.locator('#nudge-step')).toHaveValue('0.1');
    expect(await page.locator('#quick-properties').evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
    for (const button of await panel.locator('button').all()) {
        const box = await button.boundingBox();
        expect(Math.min(box.width,box.height)).toBeGreaterThanOrEqual(44);
    }
    await press('#nudge-east');
    await press('#nudge-north');
    await expect(preview).toContainText('Запад 3,1 м · Восток 11,9 м · Север 3,9 м');
    await expect(page.locator('#measurement-summary')).toContainText('Запад 3 м');
    await press('#cancel-properties');
    await press('#open-properties');
    await expect(page.locator('#object-x')).toHaveValue('3');
    await page.locator('#nudge-step').selectOption('1');
    await press('#nudge-west');
    await press('#nudge-south');
    await press('#save-properties');
    const summary = page.locator('#measurement-summary');
    await expect(summary).toContainText('Запад 2 м · Восток 13 м · Север 5 м');
    await press('#undo-action');
    await expect(summary).toContainText('Запад 3 м · Восток 12 м · Север 4 м');
    await press('#redo-action');
    await expect(summary).toContainText('Запад 2 м · Восток 13 м · Север 5 м');
});
