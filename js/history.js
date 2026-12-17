(() => {
    function createHistory(limit = 100) {
        if (!Number.isSafeInteger(limit) || limit < 1) throw new RangeError('Неверный предел истории');
        let current = null;
        const past = [], future = [];
        // Immutable image strings are shared by snapshots and released with them.
        function snapshot(project) {
            const image = project.background?.dataUrl;
            const data = image ? {...project, background:{...project.background,dataUrl:null}} : project;
            return {json:JSON.stringify(data), image};
        }
        function restore(entry) {
            const project = JSON.parse(entry.json);
            if (entry.image) project.background.dataUrl = entry.image;
            return project;
        }
        return {
            reset(project) { current = snapshot(project); past.length = 0; future.length = 0; },
            record(project) {
                const next = snapshot(project);
                if (next.json === current?.json && next.image === current.image) return;
                if (current !== null) past.push(current);
                if (past.length > limit) past.shift();
                current = next; future.length = 0;
            },
            undo() {
                if (!past.length) return null;
                future.push(current); current = past.pop();
                return restore(current);
            },
            redo() {
                if (!future.length) return null;
                past.push(current); current = future.pop();
                return restore(current);
            },
            counts() { return { undo: past.length, redo: future.length }; }
        };
    }
    const api = { createHistory };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else Object.assign(globalThis.YardMap ||= {}, api);
})();
