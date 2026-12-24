const {test,expect}=require('@playwright/test');
const model=require('../js/model');
const {createLayoutCollection,serializeLayouts}=require('../js/variants');

async function upload(page,color='#cee'){
    const data=await page.evaluate(color=>{
        const c=document.createElement('canvas');
        c.width=200;c.height=350;
        const ctx=c.getContext('2d');
        ctx.fillStyle=color;ctx.fillRect(0,0,200,350);
        return c.toDataURL().split(',')[1];
    },color);
    await page.setInputFiles('#background-file',{name:'plan.png',mimeType:'image/png',buffer:Buffer.from(data,'base64')});
}
test.beforeEach(async({page})=>{
    const plan=model.createProject();
    model.setPlot(plan,20,35);
    await page.addInitScript(data=>{
        if(!localStorage.length)localStorage.setItem('yardmap.project.v1',data);
    },serializeLayouts(createLayoutCollection(plan)));
    await page.goto('/');
    await page.click('#background-panel summary');
    await upload(page);
    await expect(page.locator('#background-x')).toHaveValue('0');
    await page.fill('#background-x','4');
});

test('YM-088 применение подложки сохраняет текущий план',async({page})=>{
    await page.click('#plot-settings summary');
    await page.click('#new-project');
    await expect(page.locator('#draft-description')).toContainText('plan.png');
    await page.click('#draft-apply');
    await expect(page.locator('#new-project-confirmation')).toBeHidden();
    expect(await page.evaluate(()=>project.background.x)).toBe(4);
});

test('YM-069 закрепление, продолжение и отмена',async({page})=>{
    await page.click('#lock-background');
    await expect(page.locator('#draft-choice')).toBeVisible();
    await page.click('#draft-continue');
    await expect(page.locator('#background-x')).toHaveValue('4');
    await page.click('#lock-background');
    await page.click('#draft-apply');
    await expect(page.locator('#background-x')).toBeDisabled();
    expect(await page.evaluate(()=>project.background.x)).toBe(4);
    await page.keyboard.press('Control+z');
    await expect(page.locator('#background-x')).toBeEnabled();
    await expect(page.locator('#background-x')).toHaveValue('0');
    await page.fill('#background-x','4');
    await page.click('#lock-background');
    await page.click('#draft-discard');
    await expect(page.locator('#background-x')).toHaveValue('0');
    await expect(page.locator('#background-x')).toBeDisabled();
});

test('YM-069 восстановление без копии изображения и проверка до применения',async({page})=>{
    await page.fill('#background-y','-2');
    await page.fill('#background-opacity','0.3');
    await page.uncheck('#background-visible');
    await page.fill('#calibration-distance','');
    await page.reload();
    expect(await page.evaluate(()=>sessionStorage.getItem('yardmap.draft.v1'))).not.toContain('data:image');
    await page.click('#restore-draft');
    await expect(page.locator('#calibration-distance')).toBeFocused();
    await page.click('#lock-background');
    await page.click('#draft-apply');
    expect(await page.evaluate(()=>project.background)).toMatchObject({locked:false,x:0,visible:true});
    await page.fill('#calibration-distance','40');
    await page.click('#calibrate-background');
    expect(await page.evaluate(()=>project.background)).toMatchObject({x:4,y:-2,opacity:.3,visible:false,metresPerPixel:.2});
});

test('YM-069 замена одноимённого изображения',async({page})=>{
    await page.fill('#calibration-ax','30');
    await upload(page,'#cca');
    await expect(page.locator('#draft-choice')).toBeVisible();
    await page.click('#draft-apply');
    await expect(page.locator('#background-x')).toHaveValue('0');
    await expect(page.locator('#calibration-ax')).toHaveValue('0');
    await page.click('#undo-action');
    expect(await page.evaluate(()=>project.background.x)).toBe(4);
});

test('YM-069 копирование и смена варианта',async({page})=>{
    await expect(page.locator('#save-badge')).toHaveText('Есть правки');
    await page.fill('#calibration-distance','30');
    await page.click('#variants-panel summary');
    await page.click('#copy-variant');
    await page.click('#draft-apply');
    expect(await page.evaluate(()=>layouts.variants.map(v=>v.project.background.x))).toEqual([4,4]);
    await page.fill('#background-y','-2,');
    await page.selectOption('#variant-select',{index:0});
    await page.keyboard.press('Escape');
    await expect(page.locator('#background-y')).toHaveValue('-2,');
    await page.selectOption('#variant-select',{index:0});
    await page.click('#draft-discard');
    await expect(page.locator('#background-y')).toHaveValue('0');
    expect(await page.evaluate(()=>project.background.metresPerPixel)).toBe(.15);
});

test('YM-069 недоступное хранилище черновика',async({page})=>{
    await page.evaluate(()=>{
        const save=Storage.prototype.setItem;
        Storage.prototype.setItem=function(key,value){
            if(this===sessionStorage)throw new DOMException('Quota','QuotaExceededError');
            save.call(this,key,value);
        };
    });
    await page.reload();
    await expect(page.locator('#draft-recovery')).toBeHidden();
    expect(await page.evaluate(()=>project.background.x)).toBe(0);
});

test('YM-069 отказ при изменении изображения после записи черновика',async({page})=>{
    await page.reload();
    await expect(page.locator('#draft-recovery')).toBeVisible();
    await page.evaluate(()=>{
        const key='yardmap.project.v1',data=JSON.parse(localStorage.getItem(key));
        const image=data.variants[0].project.background;
        image.dataUrl=image.dataUrl.slice(0,-8)+'AAAAAAAA';
        localStorage.setItem(key,JSON.stringify(data));
    });
    await page.reload();
    await expect(page.locator('#draft-recovery')).toBeHidden();
    expect(await page.evaluate(()=>project.background.x)).toBe(0);
});
