const config = require('./playwright.config');
const run = process.env.YARDMAP_RUN || 'single';
if (!/^[a-z0-9_-]+$/i.test(run)) throw Error('Invalid YARDMAP_RUN');
module.exports = {
    ...config,
    outputDir: 'test-results-timing/' + run,
    use: {...config.use, trace:'retain-on-failure'},
    projects: config.projects.filter(p=>p.name!=='touch').map(p=>({
        ...p,
        grep: p.name==='desktop' ? /YM-033 / : /YM-034 .*карточек 2$/,
        use: {...p.use, ...(p.name==='desktop' && {channel:'msedge'})}
    }))
};
