const {test,expect}=require('@playwright/test');
const fs=require('node:fs/promises');
const {createProject,setPlot,addObject,placeObject}=require('../js/model');
const {createLayoutCollection,serializeLayouts}=require('../js/variants');
const path='/docs/rules/placement-rules.md';
const source=()=>process.env.YARDMAP_LIVE
    ? require('node:child_process').execFileSync('git',['show','HEAD:'+path.slice(1)],{encoding:'utf8'})
    : fs.readFile('..'+path,'utf8');

test.beforeEach(async({page})=>{
    const plan=createProject();
    setPlot(plan,20,35);
    placeObject(plan,addObject(plan,'shed',3,6).id,5,10);
    await page.addInitScript(v=>localStorage.setItem('yardmap.project.v1',v),serializeLayouts(createLayoutCollection(plan)));
    await page.goto('/');
});

test('YM-097 чтение, поиск, исходник и возврат к форме',async({page},info)=>{
    const md=await source();
    expect(await page.evaluate(()=>performance.getEntriesByType('resource').filter(r=>/registry\.js|placement-rules\.md/.test(r.name)))).toEqual([]);
    await page.locator('.plot-container .building').first().focus();
    await page.fill('#object-width','3,');
    const state=()=>page.evaluate(()=>JSON.stringify([project,history.counts(),localStorage,document.querySelector('#object-width').value]));
    const before=await state();
    const open=page.locator('#open-registry');
    await open.click({timeout:3000});
    const doc=page.locator('#registry-content');
    await expect(doc.locator('h3')).toHaveCount(md.match(/^## /gm).length);
    await expect(doc.locator('article')).toHaveCount(md.match(/^\| /gm).length-2*md.match(/^\| ---/gm).length);
    expect(await doc.locator('a').evaluateAll(nodes=>nodes.map(a=>a.getAttribute('href'))))
        .toEqual([...md.matchAll(/\]\((https:[^)]+)\)/g)].map(m=>m[1]));
    expect(await doc.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
    const search=page.locator('#registry-search');
    await search.fill('B03 /');
    await expect(doc.locator('article:visible')).toHaveCount(1);
    await expect(doc).toContainText('B03');
    if(process.env.SHOTS97) await page.screenshot({path:'../docs/reports/ym097/'+info.project.name+'.png'});
    await search.fill('несуществующее слово');
    await expect(page.locator('#registry-status')).toContainText('Ничего');
    await search.fill('');
    await expect(doc.locator('h3:visible')).toHaveCount(md.match(/^## /gm).length);
    const file=page.waitForEvent('download');
    await page.click('#registry-download');
    expect(await fs.readFile(await (await file).path(),'utf8')).toBe(md);
    await page.keyboard.press('Escape');
    await expect(open).toBeFocused();
    expect(await state()).toBe(before);
});

for(const [width,height] of [[568,320],[360,740]]){
    test('YM-102 поиск по заголовку и переходы '+width,async({page})=>{
        await page.setViewportSize({width,height});
        await page.locator('.plot-container .building').first().focus();
        await page.fill('#object-width','3,');
        const state=()=>page.evaluate(()=>JSON.stringify([project,history.counts(),localStorage,document.querySelector('#object-width').value]));
        const before=await state();
        const open=page.locator('#open-registry'),doc=page.locator('#registry-content');
        const search=page.locator('#registry-search'),status=page.locator('#registry-status');
        await open.click();
        await expect(search).toBeEnabled();
        await search.fill('B03');
        if(height===320) expect((await doc.boundingBox()).height).toBeGreaterThanOrEqual(160);
        await expect(status).toContainText('1 из 3');
        await expect(doc.locator('article:visible')).toHaveCount(1);
        await search.press('Enter');
        await expect(status).toContainText('2 из 3');
        await expect(doc.locator('[aria-current] mark')).toBeInViewport({ratio:0.99});
        await expect(search).toBeFocused();
        expect(await doc.evaluate(el=>el.scrollTop)).toBeGreaterThan(0);
        await search.press('Tab');
        await expect(page.locator('#registry-next')).toBeFocused();
        await page.keyboard.press('Enter');
        await expect(status).toContainText('3 из 3');
        await expect(doc.locator('[aria-current] mark')).toBeInViewport({ratio:0.99});
        await expect(page.locator('#registry-next')).toBeFocused();
        await page.click('#registry-next');
        await expect(status).toContainText('1 из 3');
        await search.fill('S53');
        await expect(status).toContainText('1 из 22');
        await search.fill(await page.locator('#registry-title').innerText());
        await expect(doc.locator('p:visible').first()).toContainText('ПланДач');
        expect(await doc.evaluate(el=>el.scrollTop)).toBe(0);
        await expect(page.locator('#registry-next')).toBeHidden();
        expect(await page.locator('#registry').evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
        await search.press('Escape');
        await expect(open).toBeFocused();
        expect(await state()).toBe(before);
    });
}

test('YM-107 видимый фрагмент внутри длинного списка и карточек',async({page})=>{
    await page.setViewportSize({width:568,height:320});
    const list=Array.from({length:12},(_,i)=>(i+1)+'. Пояснение к правилу').join('\n');
    await page.route(path,async route=>route.fulfill({body:await source()+
        '\n\n## Пример\n\n'+list+'\n13. [Ссылка B03](https://example.org) и <b>текст</b>\n'}));
    await page.click('#open-registry');
    const doc=page.locator('#registry-content'),search=page.locator('#registry-search');
    const next=page.locator('#registry-next'),status=page.locator('#registry-status');
    const visible=async text=>{
        const mark=doc.locator('[aria-current] mark').first();
        await expect(mark).toHaveText(text,{ignoreCase:true,timeout:2500});
        await expect(mark).toBeInViewport({ratio:0.99});
    };
    await search.fill('b03');
    await search.press('Enter');
    await search.press('Enter');
    await next.click();
    await expect(status).toHaveText('4 из 4');
    const link=doc.locator('ol a');
    await expect(link).toBeInViewport({ratio:0.99});
    await visible('B03');
    await expect(link).toHaveAttribute('href','https://example.org');
    await expect(doc.locator('ol li')).toHaveCount(13);
    await next.click();
    await expect(status).toHaveText('1 из 4');
    await visible('B03');
    await search.fill('S53');
    await expect(status).toHaveText('1 из 22');
    await visible('S53');
    await search.fill('Ссылка   B03 и');
    await visible('Ссылка B03');
    await search.fill('<b>');
    await visible('<b>');
    await expect(doc.locator('ol b')).toHaveCount(0);
    await search.fill('');
    await expect(doc.locator('mark,[aria-current]')).toHaveCount(0);
    await expect(link).toHaveText('Ссылка B03');
    expect(await doc.evaluate(el=>el.scrollTop)).toBe(0);
});

test('YM-108 часть заголовка открывает начало, сохраняя приоритет текста',async({page})=>{
    await page.setViewportSize({width:568,height:320});
    await page.click('#open-registry');
    const doc=page.locator('#registry-content'),search=page.locator('#registry-search');
    const status=page.locator('#registry-status'),next=page.locator('#registry-next');
    await expect(search).toBeEnabled();
    const blocks=doc.locator('section:visible > :visible');
    const total=await blocks.count();
    await search.fill('источники');
    await expect(status).toHaveText('1 из 3');
    await search.press('Enter');
    await expect(status).toHaveText('2 из 3');
    for(const text of ['  ИСТОЧНИКИ   и применимость  ','применимость правил',await page.locator('#registry-title').innerText()]){
        await search.fill(text);
        await expect(status).toHaveText('Начало документа',{timeout:2500});
        await expect(next).toBeHidden();
        await expect(blocks).toHaveCount(total);
        await expect(doc.locator('p').first()).toBeInViewport();
        expect(await doc.evaluate(el=>el.scrollTop)).toBe(0);
        await expect(search).toBeFocused();
    }
    await search.fill('B03 /');
    await expect(status).toHaveText('1 из 1');
    await expect(next).toBeHidden();
    await search.fill('нет такого заголовка');
    await expect(status).toHaveText('Ничего не найдено');
    await expect(blocks).toHaveCount(0);
    await search.fill('   ');
    await expect(status).toBeEmpty();
    await expect(blocks).toHaveCount(total);
});

test('YM-109 закрытие реестра и возврат к карте после поворота',async({page,hasTouch})=>{
    await page.setViewportSize({width:360,height:740});
    const press=button=>hasTouch?button.tap():button.click();
    const open=page.locator('#open-registry'),dialog=page.locator('#registry');
    const close=dialog.getByRole('button',{name:'Закрыть реестр',exact:true});
    const back=page.locator('#rules-info').getByRole('button',{name:'Вернуться к карте',exact:true});
    await press(page.locator('#zoom-in'));
    await page.locator('.plot-container .building').first().focus();
    await page.fill('#object-width','3,');
    const state=()=>page.evaluate(()=>({
        selectedId,zoom:viewState.zoom,draft:document.querySelector('#object-width').value,
        project,history:history.counts(),saved:localStorage.getItem('yardmap.project.v1')
    }));
    const before=await state();
    expect(before.selectedId).toBeTruthy();
    expect(before.zoom).toBeGreaterThan(1);
    expect(before.draft).toBe('3,');
    for(const landscape of [false,true]){
        await press(open);
        await expect(close).toBeVisible({timeout:3000});
        await expect(page.locator('#registry-search')).toBeEnabled();
        if(landscape){
            await page.setViewportSize({width:568,height:320});
            await page.locator('#registry-search').press('Escape');
        }else await press(close);
        await expect(open).toBeFocused();
        await expect(open).toBeInViewport();
        await expect(back).toBeInViewport({ratio:0.99});
        expect((await back.boundingBox()).height).toBeGreaterThanOrEqual(44);
        await press(back);
        const anchor=page.locator(landscape?'#open-zoom':'#fit-view');
        await expect(anchor).toBeFocused();
        await expect(anchor).toBeInViewport();
        await expect(page.locator('.plot-container')).toBeInViewport();
        expect(await state()).toEqual(before);
    }
});

for(const blocked of ['/js/registry.js',path]){
    test('YM-103 повтор без закрытия '+blocked,async({page})=>{
        await page.setViewportSize({width:360,height:740});
        const calls=[];
        await page.route(/\/(registry\.js|placement-rules\.md)$/,route=>{
            const url=new URL(route.request().url()).pathname;
            calls.push(url);
            return url===blocked && calls.filter(u=>u===blocked).length===1
                ? route.fulfill({status:503}) : route.continue();
        });
        const open=page.locator('#open-registry'), dialog=page.locator('#registry');
        const retry=dialog.getByRole('button',{name:'Повторить загрузку'});
        await open.click();
        await expect(page.locator('#registry-status')).toContainText('Не удалось');
        await expect(retry).toBeVisible({timeout:2500});
        await expect(dialog.getByRole('button',{name:'Закрыть реестр',exact:true})).toBeVisible();
        await expect(page.locator('#registry-download')).toHaveAttribute('href',path.slice(1));
        expect(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
        await retry.focus();
        await retry.press('Enter');
        await expect(page.locator('#registry-search')).toBeEnabled();
        await expect(page.locator('#close-registry')).toBeFocused();
        await expect(retry).toBeHidden();
        await expect(dialog).toBeVisible();
        await page.fill('#registry-search','B03');
        await page.click('#registry-next');
        await expect(page.locator('#registry-status')).toHaveText('2 из 3');
        await page.click('#close-registry');
        await expect(open).toBeFocused();
        await open.click();
        await expect(page.locator('#registry-next')).toHaveCount(1);
        expect(calls).toEqual(['/js/registry.js',blocked,path]);
    });
}

test('YM-105 действующие пояснения отделены от истории',async({page})=>{
    await page.click('#open-registry');
    const doc=page.locator('#registry-content');
    await expect(doc.locator('p').first()).toContainText('ПланДач',{timeout:3000});
    const sections=doc.locator('section');
    await expect(sections.last().locator('h3')).toHaveText('История разработки');
    const current=(await sections.allTextContents()).slice(0,-1).join(' ');
    expect(current).not.toMatch(/YM-\d+|получат свойства|пока использует предварительные/);
    await page.fill('#registry-search','B03 /');
    const card=doc.locator('article:visible');
    await expect(card).toContainText('от ствола');
    await expect(card).toContainText('категорию взрослого растения');
    await expect(card).toContainText('Недостаточно данных');
    await expect(card).toContainText('S53 6.7, verified');
    await expect(card).not.toContainText('Посадки появятся');
    await page.fill('#registry-search','B03');
    await page.click('#registry-next');
    await expect(doc.locator('[aria-current]')).toContainText('ствола');
    await page.click('#registry-next');
    await expect(doc.locator('[aria-current]')).toContainText('многоугольника');
    await page.fill('#registry-search','YM-013');
    await expect(doc.locator('h3:visible')).toHaveText('История разработки');
});

test('YM-097 ошибка чтения и повторное открытие',async({page})=>{
    await page.route('**'+path,r=>r.fulfill({status:503}),{times:1});
    await page.click('#open-registry',{timeout:3000});
    await expect(page.locator('#registry-status')).toContainText('Не удалось');
    await expect(page.locator('#registry-download')).toBeVisible();
    await page.click('#close-registry');
    await page.click('#open-registry');
    await expect(page.locator('#registry-content')).toContainText('S53');
});
