// Run from browser with node audit94.js. Uses isolated, disposable browser contexts.
const { chromium, webkit } = require('playwright'),
    fs = require('fs');
const m = require('../js/model'),
    v = require('../js/variants'),
    out = 'test-results-audit94-extra/';
fs.mkdirSync(out, { recursive: true });
const key = 'yardmap.project.v1',
    url = 'https://yardmap.mikefedd.ru/';
async function scenario(b, engine, run) {
    const ctx = await b.newContext({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });
    const plan = m.createProject();
    m.setPlot(plan, 20, 35);
    for (const x of [3, 5]) m.placeObject(plan, m.addObject(plan, 'shed', 1, 1).id, x, 7);
    await ctx.addInitScript(
        ([k, d]) => {
            if (window === top && !localStorage.getItem(k)) localStorage.setItem(k, d);
        },
        [key, v.serializeLayouts(v.createLayoutCollection(plan))],
    );
    const p = await ctx.newPage(),
        result = { engine, version: b.version(), errors: [] };
    p.on('pageerror', (err) => result.errors.push(err.message));
    const shot = async (n) => {
        if (engine === 'edge') await p.screenshot({ path: out + n + '.png' });
    };
    const click = (id) => p.click('#' + id),
        txt = (id) => p.locator('#' + id).textContent();
    const view = async (id) => p.locator('#' + id).evaluate((e) => e.scrollIntoView({ block: 'center' }));
    const stat = () =>
        p.evaluate(
            (k) => ({
                badge: document.querySelector('#save-badge').textContent,
                name: project.name,
                stored: JSON.parse(localStorage.getItem(k)).variants.map((v) => v.project.name),
                objects: project.objects.length,
                focus: document.activeElement.id,
            }),
            key,
        );
    try {
        await run({ p, ctx, result, shot, click, txt, view, stat, engine });
    } finally {
        await ctx.close();
    }
}
async function variants({ p, ctx, result, shot, click, txt, view, stat, engine }) {
    await p.goto(url);
    await shot('phone');
    await click('file-panel summary');
    await p.fill('#project-name', '   ');
    await p.locator('#project-name').blur();
    await click('export-project');
    await view('project-name');
    result.blank = { ...(await stat()), msg: await txt('project-file-status') };
    await shot('blank');
    await p.fill('#project-name', 'Летний план');
    await p.locator('#project-name').blur();
    await click('variants-panel summary');
    await click('copy-variant');
    await p.locator('#file-panel').evaluate((e) => (e.open = true));
    await p.fill('#project-name', 'Летний план');
    await p.locator('#project-name').blur();
    await p.waitForFunction(
        (k) => JSON.parse(localStorage.getItem(k)).variants[1]?.project.name === 'Летний план',
        key,
    );
    await click('delete-variant');
    result.duplicate = {
        options: await p.locator('#variant-select option').allTextContents(),
        message: await txt('variant-delete-summary'),
    };
    await view('variant-delete-summary');
    await shot('delete');
    await click('cancel-delete-variant');
    await click('compare-variants');
    result.compare = await p.locator('#compare-a option').allTextContents();
    await shot('compare');
    await p.keyboard.press('Escape');
    const other = await ctx.newPage();
    await other.goto(url);
    await other.click('#file-panel summary');
    await other.fill('#project-name', 'Соседняя вкладка');
    await other.locator('#project-name').blur();
    await p.waitForFunction((k) => localStorage.getItem(k).includes('Соседняя вкладка'), key);
    await p.bringToFront();
    result.otherSaved = await stat();
    await p.locator('.plot-container .building').last().focus();
    await p.fill('#object-name', 'Новая мастерская');
    await view('object-name');
    result.beforeReload = await stat();
    await shot('conflict');
    await p.reload();
    result.afterReload = {
        ...(await stat()),
        recovery: await p.isVisible('#draft-recovery'),
        draft: await p.evaluate(() => sessionStorage.getItem('yardmap.draft.v1') !== null),
    };
    await other.close();
    await click('export-panel summary');
    for (const val of ['1e308', '300.123456789', '300']) {
        await p.fill('#export-scale', val);
        await click('preview-plan');
        await p
            .waitForFunction(
                () =>
                    document.querySelector('#export-error').textContent ||
                    document.querySelector('#export-scale-error').textContent ||
                    document.querySelector('#export-preview').naturalWidth > 0,
                {},
                { timeout: 12000 },
            )
            .catch(() => {});
        result[val] = await p.evaluate(() => {
            const s = YardMap.buildPlanSvg(project, exportOptions()).svg;
            return {
                status: document.querySelector('#export-status').textContent,
                error: document.querySelector('#export-error').textContent,
                invalid: /Infinity|NaN/.test(s),
                svg: s.match(/Масштаб 1:[^·]+/)[0],
                bar: s.match(/Масштабная линейка: [^<]+/)[0],
            };
        });
        if (val === '1e308') {
            await view('export-preview');
            await shot('scale');
        }
    }
    await p.setViewportSize({ width: 1280, height: 720 });
    await p.reload();
    await p.evaluate(() => window.scrollTo(0, 0));
    await shot('desktop');
    fs.writeFileSync(out + engine + '.json', JSON.stringify(result, null, 2) + '\n');
    console.log(engine, JSON.stringify(result));
}
async function reload({ p, ctx, result, shot, click, txt, view, stat, engine }) {
    await p.goto(url);
    await p.locator('.plot-container .building').last().focus();
    await p.fill('#object-name', 'Новая мастерская');
    await p.reload();
    result.control = await p.isVisible('#draft-recovery');
    if (result.control) {
        await click('restore-draft');
        result.restored = await p.inputValue('#object-name');
        await click('draft-reset');
    }
    await click('variants-panel summary');
    await click('copy-variant');
    await click('delete-variant');
    const old = await txt('variant-delete-summary');
    await click('file-panel summary');
    await p.fill('#project-name', 'Важная версия');
    await p.locator('#project-name').blur();
    await p.waitForFunction((k) => localStorage.getItem(k).includes('Важная версия'), key);
    result.pending = {
        old,
        now: await txt('variant-delete-summary'),
        visible: await p.isVisible('#confirm-delete-variant'),
        ...(await stat()),
    };
    if (result.pending.visible) {
        await view('variant-delete-summary');
        await shot('stale');
        await click('confirm-delete-variant');
        await p.waitForTimeout(500);
        result.deleted = await stat();
    }
    await p.locator('#file-panel').evaluate((e) => (e.open = true));
    await p.fill('#project-name', '');
    await p.locator('#project-name').blur();
    await p.locator('#plot-settings').evaluate((e) => (e.open = true));
    await p.fill('#plot-width', '24');
    await click('create-plot');
    result.emptyAfterEdit = await p.evaluate(
        (k) => ({
            width: project.plot.width,
            stored: JSON.parse(localStorage.getItem(k)).variants[0].project.plot.width,
            badge: document.querySelector('#save-badge').textContent,
            invalid: document.querySelector('#project-name').getAttribute('aria-invalid'),
        }),
        key,
    );
    await p.reload();
    result.reloadWidth = await p.inputValue('#plot-width');
    await p.setViewportSize({ width: 480, height: 320 });
    await p.locator('summary').filter({ hasText: 'Линии пользовательских' }).click();
    for (const [id, value] of Object.entries({
        name: 'Проезд',
        x1: '0',
        y1: '0',
        x2: '20',
        y2: '0',
        minimum: '2',
    }))
        await p.fill('#constraint-' + id, value);
    await p.getByRole('button', { name: 'Добавить линию', exact: true }).click();
    await click('export-panel summary');
    const pending = p.waitForEvent('download');
    await click('export-svg');
    const svg = fs.readFileSync(await (await pending).path(), 'utf8');
    result.print = await p.evaluate((svg) => {
        const doc = document.importNode(
            new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement,
            true,
        );
        document.body.append(doc);
        const texts = [...doc.querySelectorAll('text')],
            errors = [];
        for (const [i, t] of texts.entries()) {
            const r = t.getBoundingClientRect();
            for (const prev of texts.slice(0, i)) {
                const s = prev.getBoundingClientRect();
                if (
                    Math.min(r.right, s.right) > Math.max(r.left, s.left) &&
                    Math.min(r.bottom, s.bottom) > Math.max(r.top, s.top)
                )
                    errors.push([prev.textContent, t.textContent]);
            }
        }
        const labels = texts.map((t) => t.textContent);
        doc.remove();
        return { errors, labels };
    }, svg);
    if (engine === 'edge') fs.writeFileSync(out + 'boundary.svg', svg);
    fs.writeFileSync(out + engine + '-more.json', JSON.stringify(result, null, 2) + '\n');
    console.log(engine, JSON.stringify(result));
}
async function touch({ p, ctx, result, shot, click, txt, view, stat, engine }) {
    await p.goto(url);
    for (const [width, height] of [
        [320, 640],
        [360, 740],
        [390, 844],
        [480, 320],
    ]) {
        await p.setViewportSize({ width, height });
        await p.reload();
        const buildings = p.locator('.plot-container .building');
        const a = await buildings.first().boundingBox(),
            b = await buildings.last().boundingBox();
        const x = Math.round(a.x + a.width / 2),
            y = Math.round(a.y + a.height / 2);
        const taps = [];
        for (const dx of [0, 8, 12, Math.round(b.x - a.x)]) {
            await p.touchscreen.tap(x + dx, y);
            await p.waitForTimeout(300);
            taps.push({
                dx,
                chosen: (await p.isVisible('#open-properties')) ? await txt('selected-number') : null,
                picker: await p.isVisible('#overlap-picker'),
            });
            if (await p.isVisible('#overlap-picker')) await p.keyboard.press('Escape');
            await p.touchscreen.tap(x + 65, y + 45);
        }
        result[width] = { width: a.width, height: a.height, gap: b.x - a.x - a.width, taps };
    }
    await p.setViewportSize({ width: 360, height: 740 });
    await p.reload();
    await click('file-panel summary');
    const replacement = m.createProject();
    m.setPlot(replacement, 30, 40);
    replacement.name = 'Загруженный план';
    await p.setInputFiles('#import-project', {
        name: 'new.json',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(replacement)),
    });
    await p.waitForSelector('#confirm-import');
    await p.locator('.plot-container .building').last().focus();
    await p.fill('#object-name', 'Новая мастерская');
    await click('apply-object-properties');
    await p.waitForFunction((k) => localStorage.getItem(k).includes('Новая мастерская'), key);
    result.pendingImport = {
        visible: await p.isVisible('#confirm-import'),
        before: await txt('import-summary'),
    };
    if (result.pendingImport.visible) {
        await view('import-summary');
        await shot('import');
        await click('confirm-import');
        await p.waitForTimeout(500);
        result.pendingImport.after = await stat();
        result.pendingImport.undo = await p.isEnabled('#undo-action');
    }
    await p.reload();
    await click('variants-panel summary');
    await click('copy-variant');
    await p.locator('#variant-select').selectOption({ index: 0 });
    await click('copy-variant');
    result.autoCopies = await p.locator('#variant-select option').allTextContents();
    await view('variant-select');
    await shot('copies');
    fs.writeFileSync(out + engine + '-tap.json', JSON.stringify(result, null, 2) + '\n');
    console.log(engine, JSON.stringify(result));
}
(async () => {
    for (const engine of ['edge', 'webkit']) {
        const b =
            engine === 'edge'
                ? await chromium.launch({
                      channel: 'msedge',
                      args: ['--host-resolver-rules=MAP yardmap.mikefedd.ru 217.198.171.20'],
                  })
                : await webkit.launch();
        try {
            for (const run of [variants, reload, touch]) await scenario(b, engine, run);
        } finally {
            await b.close();
        }
    }
})().catch((e) => {
    console.error(e);
    process.exitCode = 1;
});
