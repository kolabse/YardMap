(() => {
    const files = typeof module !== 'undefined' && module.exports ? require('./project-file.js') : globalThis.YardMap;
    const variants = typeof module !== 'undefined' && module.exports ? require('./variants.js') : globalThis.YardMap;
    const projectStorageKey = 'yardmap.project.v1';
    function createProjectStore(getStorage) {
        let baseline = null;
        function read(text) {
            const data = JSON.parse(text.replace(/^\uFEFF/,''));
            return data && Object.hasOwn(data,'workspaceVersion')
                ? variants.normalizeLayouts(data) : variants.createLayoutCollection(files.parseProject(text),false);
        }
        function write(storage, text) {
            storage.setItem(projectStorageKey,text);
            baseline = text;
            return { ok: true };
        }
        return {
            hasExternalChange() {
                try { return getStorage().getItem(projectStorageKey) !== baseline; }
                catch { return false; }
            },
            isCurrent() {
                try { return getStorage().getItem(projectStorageKey) === baseline; }
                catch { return false; }
            },
            load() {
                try {
                    baseline = getStorage().getItem(projectStorageKey);
                    if (baseline === null) return { state: 'empty' };
                    const layouts = read(baseline);
                    return { state: 'loaded', layouts, project: layouts.variants.find(item => item.id === layouts.activeId).project };
                } catch (error) { return { state: 'blocked', error: error.message }; }
            },
            save(layouts) {
                try { return this.saveSerialized(variants.serializeLayouts(layouts)); }
                catch (error) { return {ok:false,error:error.message}; }
            },
            saveSerialized(text) {
                try {
                    const storage = getStorage();
                    if (storage.getItem(projectStorageKey) !== baseline) return { ok:false, conflict:true };
                    return write(storage,text);
                } catch (error) { return { ok: false, error: error.message }; }
            },
            saveCopies(local) {
                const storage = getStorage();
                const current = storage.getItem(projectStorageKey);
                if (current === null) throw new Error('Сохранённая запись удалена. Скачайте JSON.');
                const latest = read(current);
                // Keep all locally edited variants if the user continued editing after a conflict.
                const original = new Map();
                if (baseline !== null) {
                    try {
                        for (const item of read(baseline).variants) original.set(item.id,JSON.stringify(item.project));
                    } catch { /* The original record could not be opened. Keep all local plans. */ }
                }
                for (const item of local.variants) {
                    if (item.id !== local.activeId && original.get(item.id) === JSON.stringify(item.project)) continue;
                    if (latest.variants.length >= variants.maxVariants) throw new Error('Достигнут лимит вариантов. Скачайте JSON.');
                    const project = variants.cloneProject(item.project);
                    project.name = variants.copyVariantName(project.name,latest.variants);
                    const id = 'variant-' + latest.nextVariantId++;
                    latest.variants.push(variants.newVariant(id,project));
                    if (item.id === local.activeId) latest.activeId = id;
                }
                const text = variants.serializeLayouts(latest);
                if (storage.getItem(projectStorageKey) !== current) throw new Error('Данные снова изменились. Повторите сохранение копии.');
                write(storage,text);
                return latest;
            }
        };
    }
    const api = { projectStorageKey, createProjectStore };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else Object.assign(globalThis.YardMap ||= {},api);
})();
