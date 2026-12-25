const {test,expect}=require('@playwright/test');
const model=require('../js/model');
const {createLayoutCollection,serializeLayouts}=require('../js/variants');
const key='yardmap.project.v1';

test('YM-094 две записи, повторный вход, история и изоляция окна',async({page})=>{
    const saved=()=>page.evaluate(()=>sessionStorage.getItem('yardmap.separate.v1'));
    for(const name of ['Первая','Вторая']){
        await page.locator('.plot-container .building').first().focus();
        await page.fill('#object-name',name);
        await page.evaluate(k=>localStorage.setItem(k,localStorage.getItem(k)+' '),key);
        await page.reload();
    }
    const original=await saved();
    expect(JSON.parse(original).map(e=>e.object.values['object-name'])).toEqual(['Первая','Вторая']);
    await page.goto('/?again');
    expect(await saved()).toBe(original);
    const count=page.locator('#separate-count');
    await expect(count).toHaveText('2');
    const opened=page.waitForEvent('popup');
    await page.evaluate(()=>{window.open(location.href)});
    const popup=await opened;
    await popup.waitForLoadState();
    await expect(popup.locator('#separate-draft')).toBeHidden();
    await popup.reload();
    await expect(popup.locator('#separate-draft')).toBeHidden();
    await popup.close();
    await page.click('#discard-entry');
    await page.click('#confirm-separate');
    await expect(count).toHaveText('1');
    await page.goBack();
    await expect(count).toHaveText('1');
    await expect(page.locator('#separate-values')).toHaveValue(/Вторая/);
    await page.goForward();
    await page.click('#review-entry');
    await page.locator('#entry-fields input[value="object-name"]').check();
    await page.click('#apply-entry');
    await expect(page.locator('#entry-review')).toBeHidden();
    await page.reload();
    expect(await page.evaluate(()=>project.objects[0].name)).toBe('Вторая');
    expect(JSON.parse(await saved())).toEqual(JSON.parse(original).slice(1));
});

test('YM-094 возврат из памяти, недоступное хранилище и выгрузка',async({page})=>{
    await page.evaluate(()=>sessionStorage.setItem('yardmap.separate.v1',JSON.stringify([{name:'А'},{name:'Б'}])));
    await page.reload();
    const restore=()=>page.evaluate(()=>window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true})));
    await page.evaluate(()=>sessionStorage.setItem('yardmap.separate.v1',JSON.stringify([{name:'Б'}])));
    await restore();
    await expect(page.locator('#separate-count')).toHaveText('1',{timeout:1500});
    await page.evaluate(()=>{
        const read=Storage.prototype.getItem;
        Storage.prototype.getItem=function(k){
            if(this===sessionStorage) throw Error('blocked');
            return read.call(this,k);
        };
    });
    await restore();
    await expect(page.locator('#draft-storage-warning')).toBeVisible();
    const download=page.waitForEvent('download');
    await page.click('#download-separate');
    expect(JSON.parse(await require('node:fs/promises').readFile(await (await download).path(),'utf8'))).toEqual([{name:'Б'}]);
});

test.beforeEach(async({page})=>{
    const plan=model.createProject();
    model.setPlot(plan,20,35);
    model.placeObject(plan,model.addObject(plan,'shed',3,6).id,5,10);
    await page.goto('/');
    await page.evaluate(([k,v])=>localStorage.setItem(k,v),[key,serializeLayouts(createLayoutCollection(plan))]);
    await page.reload();
    await page.locator('.plot-container .building').first().focus();
});

test('YM-082 возврат до записи и отдельный ввод после перезагрузки',async({page,context})=>{
    const other=await context.newPage();
    await other.goto('/');
    await other.evaluate(k=>{
        const data=JSON.parse(localStorage.getItem(k));
        data.variants[0].project.name='Свежая версия';
        localStorage.setItem(k,JSON.stringify(data));
    },key);
    await other.waitForFunction(k=>localStorage.getItem(k).includes('Свежая версия'),key);
    await page.bringToFront();
    await expect(page.locator('#save-badge')).toHaveAttribute('data-state','conflict',{timeout:2000});
    await page.fill('#object-name','Новая мастерская');
    await page.click('#plot-settings summary');
    await page.fill('#plot-width','24.5');
    await page.reload();
    await expect(page.locator('#restore-draft')).toBeHidden();
    const output=page.locator('#separate-values');
    await expect(output).toHaveValue(/Новая мастерская/);
    await expect(output).toHaveValue(/24\.5/);
    const download=page.waitForEvent('download');
    await page.click('#download-separate');
    const file=await download;
    const [saved]=JSON.parse(await require('node:fs/promises').readFile(await file.path(),'utf8'));
    expect(saved.object.values['object-name']).toBe('Новая мастерская');
    expect(saved.size.values['plot-width']).toBe('24.5');
    expect(saved.workspace).toBeUndefined();
    expect(await page.evaluate(()=>[project.name,project.plot.width,objectPanelDirty])).toEqual(['Свежая версия',20,false]);
    const popup=page.waitForEvent('popup');
    await page.evaluate(()=>{window.open(location.href);});
    const copy=await popup;
    await copy.waitForLoadState();
    await copy.reload();
    await expect(copy.locator('#separate-draft')).toBeHidden();
    await page.reload();
    await expect(output).toHaveValue(/Новая мастерская/);
    await page.click('#discard-separate');
    await page.click('#confirm-separate');
    await expect(page.locator('#separate-draft')).toBeHidden();
    await page.reload();
    await expect(page.locator('#separate-draft')).toBeHidden();
});

test('YM-089 две записи, выгрузка, отмена, удаление одной и очистка',async({page,context},info)=>{
    const other=await context.newPage();
    await other.goto('/');
    for(const name of ['Первая','Вторая']){
        await other.evaluate(([k,name])=>{
            const data=JSON.parse(localStorage.getItem(k));
            data.variants[0].project.name=name;
            localStorage.setItem(k,JSON.stringify(data));
        },[key,name]);
        await page.bringToFront();
        await expect(page.locator('#save-badge')).toHaveAttribute('data-state','conflict');
        await page.locator('.plot-container .building').first().focus();
        await page.fill('#object-name',name);
        await page.reload();
    }
    const count=page.locator('#separate-count'), picker=page.locator('#separate-select');
    await expect(count).toHaveText('2',{timeout:1500});
    const download=page.waitForEvent('download');
    await page.click('#download-separate');
    const data=JSON.parse(await require('node:fs/promises').readFile(await (await download).path(),'utf8'));
    expect(data.map(row=>row.object.values['object-name'])).toEqual(['Первая','Вторая']);
    await page.click('#discard-separate');
    await expect(page.locator('#separate-confirm')).toContainText('2');
    await page.keyboard.press('Escape');
    await expect(count).toHaveText('2');
    await picker.selectOption({index:0});
    await expect(page.locator('#separate-values')).toHaveValue(/Первая/);
    if(process.env.SHOTS89 && info.project.name==='touch')
        await page.locator('#separate-draft').screenshot({path:'../docs/reports/ym089/entries.png'});
    await page.click('#discard-entry');
    await page.click('#confirm-separate');
    await expect(picker).toBeFocused();
    await page.reload();
    await expect(count).toHaveText('1');
    await expect(page.locator('#separate-values')).toHaveValue(/Вторая/);
    await page.click('#discard-separate');
    await page.click('#confirm-separate');
    await expect(page.locator('#separate-draft')).toBeHidden();
    expect(await page.evaluate(()=>document.activeElement===viewAnchor())).toBe(true);
    await page.reload();
    await expect(page.locator('#separate-draft')).toBeHidden();
});

test('YM-089 отказ sessionStorage сохраняет записи',async({page})=>{
    await page.evaluate(()=>sessionStorage.setItem('yardmap.separate.v1',JSON.stringify([{name:'А'},{name:'Б'}])));
    await page.reload();
    await page.evaluate(()=>{
        Storage.prototype.setItem=Storage.prototype.removeItem=()=>{throw new Error('blocked')};
    });
    for(const action of ['discard-entry','discard-separate']){
        await page.click('#'+action);
        await page.click('#confirm-separate');
        await expect(page.locator('#separate-count')).toHaveText('2');
        await expect(page.locator('#separate-error')).toBeVisible();
    }
    await page.reload();
    await expect(page.locator('#separate-count')).toHaveText('2');
});

test('YM-082 предупреждение до перезагрузки при нехватке места',async({page})=>{
    await page.evaluate(()=>{
        const set=Storage.prototype.setItem;
        Storage.prototype.setItem=function(k,v){
            if(this===sessionStorage)throw new DOMException('Quota','QuotaExceededError');
            return set.call(this,k,v);
        };
    });
    await page.fill('#object-name','Новая мастерская');
    await expect(page.locator('#draft-storage-warning')).toBeVisible({timeout:2000});
    await expect(page.locator('#object-name')).toHaveValue('Новая мастерская');
});

for(const remove of [false,true]){
    test('YM-082 '+(remove?'удаление':'смена')+' исходного варианта',async({page,context})=>{
        await page.fill('#object-name','Новая мастерская');
        const other=await context.newPage();
        await other.goto('/');
        const latest=await other.evaluate(([k,remove])=>{
            const data=JSON.parse(localStorage.getItem(k));
            const copy=structuredClone(data.variants[0]);
            copy.id=data.activeId='variant-'+data.nextVariantId++;
            copy.project.name='Следующая версия';
            data.variants=remove?[copy]:[...data.variants,copy];
            localStorage.setItem(k,JSON.stringify(data));
            return localStorage.getItem(k);
        },[key,remove]);
        await page.reload();
        await expect(page.locator('#separate-values')).toHaveValue(/Новая мастерская/);
        await expect(page.locator('#restore-draft')).toBeHidden();
        expect(await page.evaluate(k=>localStorage.getItem(k),key)).toBe(latest);
    });
}
