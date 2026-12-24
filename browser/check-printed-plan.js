const {expect}=require('@playwright/test');
const {readFile}=require('node:fs/promises');

module.exports=async function checkPrintedPlan(page,{paper,orientation,scale='fit'},outputFile){
    const output=await page.evaluate(async({paper,orientation,scale})=>{
        document.getElementById('export-paper').value=paper;
        document.getElementById('export-orientation').value=orientation;
        document.getElementById('export-scale').value=scale==='fit'?'':scale;
        const result=await previewPlan();
        const preview=document.getElementById('export-preview');
        await preview.decode();
        const pixels=async src=>new Uint8Array(await (await fetch(src)).arrayBuffer());
        const original=await pixels(preview.src);
        let printed;
        const observer=new MutationObserver(()=>{
            const frame=document.querySelector('iframe.print-frame');
            if(!frame)return;
            observer.disconnect();
            frame.contentWindow.print=()=>{
                printed=pixels(frame.contentDocument.querySelector('img').src).finally(()=>
                    frame.contentWindow.dispatchEvent(new Event('afterprint')));
            };
        });
        observer.observe(document.body,{childList:true});
        await printPlan();
        const actual=await printed;
        return {same:actual.length===original.length && actual.every((v,i)=>original[i]===v),
            size:[preview.naturalWidth,preview.naturalHeight],mm:[result.widthMm,result.heightMm]};
    },{paper,orientation,scale});
    expect(output.same).toBe(true);
    expect(output.size).toEqual(output.mm.map(mm=>Math.round(mm*150/25.4)));
    if(paper==='A4' && orientation==='landscape'){
        await page.locator('#export-panel').evaluate(panel=>panel.open=true);
        const pending=page.waitForEvent('download');
        await page.click('#export-png');
        const file=await pending;
        const png=await readFile(await file.path());
        const preview=await page.locator('#export-preview').evaluate(async img=>{
            const bytes=new Uint8Array(await (await fetch(img.src)).arrayBuffer());
            return Array.from(bytes);
        });
        expect(png.equals(Buffer.from(preview))).toBe(true);
        if(outputFile)
            await file.saveAs(outputFile);
    }
};
