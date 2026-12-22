const {test,expect}=require('@playwright/test');

async function colors(locator){
    return locator.evaluate(el=>{
        const style=getComputedStyle(el);
        const luminance=rgb=>rgb.match(/\d+/g).slice(0,3).reduce((sum,value,i)=>{
            const n=value/255;
            return sum+[.2126,.7152,.0722][i]*(n<=.04045?n/12.92:((n+.055)/1.055)**2.4);
        },0);
        const fg=luminance(style.color),bg=luminance(style.backgroundColor);
        return {fg:style.color,bg:style.backgroundColor,opacity:style.opacity,
            contrast:(Math.max(fg,bg)+.05)/(Math.min(fg,bg)+.05)};
    });
}

test('YM-035 контраст действий, фокус, нажатие и ошибка ввода',async({page,hasTouch})=>{
    await page.goto('/');
    const main=page.locator('#open-size'),secondary=page.locator('#open-json');
    const disabled=page.locator('#zoom-in');
    await expect(disabled).toBeDisabled();
    const resting=await colors(main);
    for (const button of [main,secondary,disabled]) {
        const state=await colors(button);
        expect(state.opacity).toBe('1');
        expect(state.contrast).toBeGreaterThanOrEqual(4.5);
    }
    expect(resting.bg).not.toBe((await colors(secondary)).bg);
    if(!hasTouch){
        await page.keyboard.press('Tab');
        await expect(main).toBeFocused();
        await page.keyboard.press('Tab');
        await expect(secondary).toBeFocused();
        await page.keyboard.press('Shift+Tab');
        await expect(main).toBeFocused();
        await expect(main).toHaveCSS('outline-style','solid');
        expect(await main.evaluate(el=>parseFloat(getComputedStyle(el).outlineWidth))).toBeGreaterThanOrEqual(2);
        await main.hover();
        const hover=await colors(main);
        expect(hover.bg).not.toBe(resting.bg);
        expect(hover.contrast).toBeGreaterThanOrEqual(4.5);
        await page.mouse.down();
        const pressed=await colors(main);
        expect(pressed.bg).not.toBe(hover.bg);
        expect(pressed.contrast).toBeGreaterThanOrEqual(4.5);
        await page.mouse.up();
    } else await main.tap();
    const width=page.locator('#plot-width');
    await width.fill('0');
    await page.locator('#create-plot').click();
    await expect(width).toHaveAttribute('aria-invalid','true');
    await expect(page.locator('#plot-width-error')).toBeVisible();
    expect((await colors(width)).contrast).toBeGreaterThanOrEqual(4.5);
    const destructive=await colors(page.locator('#confirm-delete-variant'));
    expect(destructive.bg).not.toBe(resting.bg);
    expect(destructive.contrast).toBeGreaterThanOrEqual(4.5);
    await width.fill('20');
    await page.locator('#create-plot').click();
    await page.locator('#pan-mode').click();
    await expect(page.locator('#pan-mode')).toHaveAttribute('aria-pressed','true');
    const active=await colors(page.locator('#pan-mode'));
    expect(active.bg).not.toBe((await colors(page.locator('#fit-view'))).bg);
    expect(active.contrast).toBeGreaterThanOrEqual(4.5);
});

test('YM-059 полное название доступно только при обрезке',async({page,hasTouch})=>{
    const title='Участок на берегу озера у старой мельницы';
    const plan=require('../js/model').createProject();
    plan.name=title;
    await page.addInitScript(plan=>localStorage.setItem('yardmap.project.v1',JSON.stringify(plan)),plan);
    await page.setViewportSize({width:320,height:640});
    await page.goto('/');
    const button=page.getByRole('button',{name:'Показать полное название плана «'+title+'»'});
    const full=page.locator('#full-plan-name');
    await expect(button).toBeVisible();
    if(hasTouch) await button.tap();
    else {
        await page.keyboard.press('Tab');
        await expect(button).toBeFocused();
        await expect(button).toHaveCSS('outline-style','solid');
        await page.keyboard.press('Enter');
    }
    await expect(full).toBeVisible();
    await expect(full).toHaveText(title);
    await page.keyboard.press('Escape');
    await expect(full).toBeHidden();
    if(!hasTouch) {
        await expect(button).toBeFocused();
        await page.keyboard.press('Tab');
        await expect(page.locator('#open-legend')).toBeFocused();
        await page.keyboard.press('Tab');
        await expect(page.locator('#open-size')).toBeFocused();
        await page.keyboard.press('Shift+Tab');
        await expect(page.locator('#open-legend')).toBeFocused();
        await page.keyboard.press('Shift+Tab');
        await expect(button).toBeFocused();
    }
    await page.setViewportSize({width:1280,height:720});
    await expect(button).toBeHidden();
    await expect(page.locator('#workspace-name')).toHaveText(title);
    await page.setViewportSize({width:320,height:640});
    await expect(button).toBeVisible();
});
