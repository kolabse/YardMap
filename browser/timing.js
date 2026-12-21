const {test} = require('@playwright/test');

// Keep the original action and timeouts. Observe the actual event in the page
// instead of warming up the control with an extra trial click.
async function observe(page, id) {
    if (!test.info().config.configFile.endsWith('timing.config.js')) return;
    await page.addInitScript(id=>{
        const times = window.ymTiming = {target:id};
        for (const event of ['pointerdown','click']) {
            document.addEventListener(event,e=>{
                if (e.target.closest('#'+id)) times[event]=performance.now();
            },true);
        }
        if (id==='open-properties') {
            new MutationObserver((_,observer)=>{
                if (!document.querySelector('#quick-properties[open]')) return;
                times.done=performance.now();
                observer.disconnect();
            }).observe(document,{subtree:true,attributes:true,attributeFilter:['open']});
        }
    },id);
}

async function measure(page, action) {
    if (!test.info().config.configFile.endsWith('timing.config.js')) return action();
    const start=await page.evaluate(()=>performance.now());
    try {
        await action();
    } finally {
        const data=await page.evaluate(start=>{
            const {pointerdown,click,done,svgReady,imageReady,frameReady,after,cleaned}=window.ymTiming;
            const elapsed=(a,b)=>a==null || b==null ? null : Math.round(b-a);
            return {load:Math.round(performance.getEntriesByType('navigation')[0].loadEventEnd),
                ready:elapsed(start,pointerdown), input:elapsed(pointerdown,click),
                handler:elapsed(click,done), total:elapsed(start,done),
                ...(window.ymTiming.target==='print-plan' ? {
                    svg:elapsed(click,svgReady), raster:elapsed(svgReady,imageReady),
                    frame:elapsed(imageReady,frameReady), toPrint:elapsed(frameReady,done),
                    intercept:elapsed(done,after), cleanup:elapsed(after,cleaned),
                    throughCleanup:elapsed(start,cleaned), observed:elapsed(start,performance.now())
                } : {})};
        },start).catch(()=>null);
        console.log('YM043',JSON.stringify({run:process.env.YARDMAP_RUN,
            project:test.info().project.name,repeat:test.info().repeatEachIndex+1,
            version:page.context().browser().version(),...data}));
    }
}
module.exports={observe,measure};
