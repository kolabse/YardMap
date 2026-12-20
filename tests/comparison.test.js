const test = require('node:test');
const assert = require('node:assert/strict');
const model = require('../js/model.js');
const api = {...require('../js/geometry.js'), ...require('../js/placement.js')};
const {compareSummary} = require('../js/variants.js');

test('YM-028 comparison matches the individual plans without modifying either', () => {
    const first = model.createProject();
    model.setPlot(first,20,35);
    const house = model.addObject(first,'house',5,6);
    model.placeObject(first,house.id,3,4);
    model.addObject(first,'house',5,6);
    const second = model.createProject();
    model.setPlot(second,10,20);
    for (const type of ['path','house']) {
        const object = model.addObject(second,type,4,5);
        model.placeObject(second,object.id,1,1);
    }
    const before = JSON.stringify([first,second]);
    const [a,b] = [first,second].map(plan=>compareSummary(plan));
    assert.deepEqual([a.placed,a.waiting,a.plot,a.covered],[1,1,700,30]);
    assert.deepEqual([b.placed,b.waiting,b.plot,b.covered],[2,0,200,20]);
    assert.equal(b.categories.routes,20);
    assert.equal(b.categories.buildings,20);
    for (const [plan,result] of [[first,a],[second,b]]) {
        const checks=api.analyzePlacement(plan).checks;
        assert.ok(checks.length>0);
        assert.deepEqual(result.categories,api.areaSummary(plan).categories);
        for(const status of ['pass','violation','insufficient_data','source_pending','not_applicable']) {
            assert.equal(result.statuses[status],checks.filter(c=>c.status===status).length);
        }
        assert.equal(Object.values(result.statuses).reduce((a,b)=>a+b,0),checks.length);
    }
    assert.equal(JSON.stringify([first,second]),before);
});

test('YM-028 missing plot differs from a polygon with no coverage', () => {
    const plan = model.createProject();
    assert.equal(compareSummary(plan).plot,null);
    model.setPolygon(plan,[[0,0],[10,0],[8,6],[2,6]].map(([x,y],i)=>({id:'vertex-'+(i+1),x,y})));
    const summary = compareSummary(plan);
    assert.equal(summary.plot,48);
    assert.equal(summary.covered,0);
    assert.equal(summary.percent,0);
});
