const { defineConfig } = require('@playwright/test');
const live = process.env.YARDMAP_LIVE === '1';
const origin = 'http://127.0.0.1:8791';
const args = [];
if (live && process.env.YARDMAP_IP) {
    if (!require('node:net').isIPv4(process.env.YARDMAP_IP)) throw Error('Expected IPv4');
    args.push('--host-resolver-rules=MAP yardmap.mikefedd.ru ' + process.env.YARDMAP_IP);
}
const chromium = { browserName: 'chromium', launchOptions: {args},
    ...(process.env.YARDMAP_CHANNEL && {channel: process.env.YARDMAP_CHANNEL}) };
const phone = { viewport: {width:390,height:844}, hasTouch:true, isMobile:true };
module.exports = defineConfig({
    testMatch: '**/*.spec.js',
    workers: 1,
    timeout: 60000,
    expect: {timeout: 10000},
    reporter: 'list',
    use: {baseURL: live ? 'https://yardmap.mikefedd.ru' : origin, actionTimeout: 7000},
    webServer: live ? undefined : {
        command: 'python -m http.server 8791 --bind 127.0.0.1 --directory ..',
        url: origin, stderr:'ignore'
    },
    projects: [
        {name:'desktop', use:{...chromium,viewport:{width:1280,height:720}}},
        {name:'touch', use:{...chromium,...phone}},
        {name:'webkit', use:{browserName:'webkit',...phone}}
    ]
});
