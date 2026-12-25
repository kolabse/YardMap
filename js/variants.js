(() => {
    const files = typeof module !== 'undefined' && module.exports ? require('./project-file.js') : globalThis.YardMap;
    const maxVariants = 50;
    function copyVariantName(name,variants) {
        const used = new Set(variants.map(item=>item.project.name.trim()));
        const base = name.trim().replace(/ \(копия(?: \d+)?\)$/u,'');
        for (let n=1; ;n++) {
            const suffix = n===1 ? ' (копия)' : ` (копия ${n})`;
            // Avoid splitting surrogate pairs.
            const prefix = base.slice(0,200-suffix.length).replace(/[\uD800-\uDBFF]$/,'').trimEnd();
            const candidate = prefix+suffix;
            if (!used.has(candidate)) return candidate;
        }
    }
    function cloneProject(project) { return files.parseProject(files.serializeProject(project)); }
    function newProjectId(){
        return Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
    }
    function newVariant(id,project) {
        return {id,project,projectId:newProjectId()};
    }
    function createLayoutCollection(project,marked=true) {
        const id='variant-1';
        return { workspaceVersion: 1, activeId:id, nextVariantId: 2, variants: [marked?newVariant(id,project):{id,project}] };
    }
    function normalizeLayouts(data) {
        if (!data || data.workspaceVersion !== 1) throw new Error('Неподдерживаемая версия списка вариантов.');
        if (!Array.isArray(data.variants) || !data.variants.length || data.variants.length > maxVariants) throw new Error('В списке должно быть от 1 до 50 вариантов.');
        const ids = new Set(); let largest = 0;
        const variants = data.variants.map(item => {
            const match = typeof item?.id === 'string' && /^variant-([1-9]\d*)$/.exec(item.id);
            if (!match || ids.has(item.id) || !Number.isSafeInteger(Number(match[1]))) throw new Error('Неверный или повторяющийся ID варианта.');
            ids.add(item.id); largest = Math.max(largest,Number(match[1]));
            const result={id:item.id,project:cloneProject(item.project)};
            if(typeof item.projectId==='string' && /^\d{1,10}(-\d{1,10}){3}$/.test(item.projectId)) result.projectId=item.projectId;
            return result;
        });
        if (!ids.has(data.activeId)) throw new Error('Активный вариант не найден.');
        if (!Number.isSafeInteger(data.nextVariantId) || data.nextVariantId <= largest || data.nextVariantId >= Number.MAX_SAFE_INTEGER) throw new Error('Неверный счётчик вариантов.');
        return { workspaceVersion: 1, activeId: data.activeId, nextVariantId: data.nextVariantId, variants };
    }
    function serializeLayouts(layouts) { return JSON.stringify(normalizeLayouts(layouts)); }
    function parseLayouts(text) { return normalizeLayouts(JSON.parse(text.replace(/^\uFEFF/,''))); }
    function compareSummary(plan) {
        const node = typeof module !== 'undefined' && module.exports;
        const geometry = node ? require('./geometry.js') : globalThis.YardMap;
        const placement = node ? require('./placement.js') : globalThis.YardMap;
        const {plot,covered,percent,categories} = geometry.areaSummary(plan);
        const statuses = {violation:0, insufficient_data:0, source_pending:0, pass:0, not_applicable:0};
        for (const check of placement.analyzePlacement(plan).checks) statuses[check.status]++;
        const placed = plan.objects.filter(item=>item.status==='placed').length;
        return {placed, waiting:plan.objects.length-placed, plot:plan.plot ? plot : null,
            covered, percent, categories, statuses};
    }
    // Null destination = fresh browser.
    function appendLayouts(destination, backup, selected) {
        const items = backup.variants.filter(item=>selected.has(item.id));
        if (!items.length) throw new Error('Выберите хотя бы один вариант.');
        const variants = destination ? [...destination.variants] : [];
        if (variants.length + items.length > maxVariants) throw new Error('Превышен лимит в 50 вариантов.');
        let nextVariantId = destination?.nextVariantId ?? 1;
        const sourceIds = new Set(backup.variants.map(item=>item.id));
        let activeId = destination?.activeId;
        for (const item of items) {
            while (sourceIds.has('variant-'+nextVariantId)) nextVariantId++;
            if (nextVariantId >= Number.MAX_SAFE_INTEGER-1) throw new Error('Исчерпаны номера вариантов.');
            const id = 'variant-'+nextVariantId++;
            variants.push(newVariant(id,cloneProject(item.project)));
            if (!destination && item.id===backup.activeId) activeId=id;
        }
        return {workspaceVersion:1,activeId:activeId ?? variants[0].id,nextVariantId,variants};
    }
    function formatDifference(a,b,unit) {
        if (a == null || b == null) return '—';
        const delta = b-a;
        const magnitude = Math.abs(delta).toFixed(unit==='шт.' ? 0 : 2);
        const sign = Number(magnitude)===0 ? '' : delta>0 ? '+' : '−';
        return sign + magnitude.replace('.',',') + ' ' + unit;
    }
    const api = { newProjectId, newVariant, normalizeLayouts, cloneProject, copyVariantName, createLayoutCollection, serializeLayouts, parseLayouts, maxVariants, compareSummary, appendLayouts, formatDifference };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else Object.assign(globalThis.YardMap ||= {},api);
})();
