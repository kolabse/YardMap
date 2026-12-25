const {test,expect}=require('@playwright/test');
const fs=require('node:fs/promises');
const {performance}=require('node:perf_hooks');
const {parseLayouts}=require('../js/variants');

test.use({trace:'retain-on-failure'});

test('YM-098 резервная копия двух вариантов и повторный импорт',async({page,browser,baseURL},info)=>{
    test.skip(info.project.name!=='webkit','Серия измерений WebKit');
    const timings={run:info.repeatEachIndex+1,version:browser.version()};
    let stage='setup';
    async function measure(name,action){
        stage=name;
        const start=performance.now();
        try { return await action(); }
        finally { timings[name]=Math.round(performance.now()-start); }
    }
    try {
        await page.goto('/');
        for(const selector of ['#open-size','#create-plot','#variants-panel summary','#copy-variant','#file-panel summary'])
            await page.click(selector);
        await page.fill('#project-name','Летний план');
        await page.locator('#project-name').blur();
        const button=page.locator('#export-layouts');
        await measure('visible',()=>expect(button).toBeVisible());
        const source=await page.evaluate(()=>layouts);
        expect(source.variants).toHaveLength(2);
        expect(source.activeId).toBe(source.variants[1].id);
        expect(source.variants[1].project.name).toBe('Летний план');

        // Subscribe before clicking. WebKit may emit download before click resolves.
        const start=performance.now();
        const [file]=await Promise.all([
            page.waitForEvent('download').then(file=>{
                timings.event=Math.round(performance.now()-start);
                return file;
            }),
            measure('click',()=>button.click())
        ]);
        const path=await measure('file',()=>file.path());
        timings.ready=Math.round(performance.now()-start);
        stage='verify';
        expect(file.suggestedFilename()).toBe('yardmap-backup.json');
        expect(parseLayouts(await fs.readFile(path,'utf8'))).toEqual(source);
        expect(await page.evaluate(()=>layouts)).toEqual(source);

        stage='restore';
        const target=await browser.newPage({viewport:page.viewportSize(),isMobile:true,hasTouch:true});
        target.setDefaultTimeout(info.project.use.actionTimeout);
        try {
            await target.goto(baseURL);
            await target.click('#file-panel summary');
            await target.setInputFiles('#import-layouts',path);
            await target.click('#confirm-restore');
            await expect(target.locator('#project-file-status')).toContainText('Добавлено');
            await target.reload();
            const restored=await target.evaluate(()=>layouts);
            expect(restored.variants.map(v=>v.project)).toEqual(source.variants.map(v=>v.project));
            expect(restored.activeId).toBe(restored.variants[1].id);
            expect(await target.evaluate(()=>project.name)).toBe('Летний план');
        } finally { await target.close(); }
        stage='complete';
    } finally {
        console.log('YM098',JSON.stringify({...timings,stage}));
    }
});
