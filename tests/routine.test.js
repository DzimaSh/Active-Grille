'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {setImmediate:settle} = require('node:timers/promises');
const {controller} = require('../apps/active_grille/controller');
const {navigate,bar} = require('../apps/active_grille/navigation');
const {demoRead} = require('../apps/active_grille/diagnostics');
const {response} = require('../apps/active_grille/routine');
const home = require('../apps/active_grille/app.json').screens[0].buttonTexts;

function result(low, status, target = 10000, actual = 6200) {
    return [0x71,3,0xF1,low,status,target >> 8,target & 255,actual >> 8,actual & 255,
        0,150,0,92,0,0,0,0,0xD3];
}
test('result fields use the routine scale and a strict response envelope', () => {
    const reply = result(10,5);
    assert.deepEqual(response(Buffer.from(reply),'lower',3),{
        phase:'running',record:{targetSteps:10000,steps:6200,target:75.3,angle:46.2},
    });
    for (const bad of [null, [], reply.slice(1),reply.slice(0,-1), reply.concat(0),result(9,8),
        result(10,4), result(10,255), [...reply.slice(0,-1),256], [0x71,1,...reply.slice(2)]]) {
        assert(response(bad,'lower',3).problem);
    }
    assert(response([0x71,1,0xF1,9,0],'upper',1).problem);
    assert(response([0x71,1,0xF1,9],'upper',2).problem);
    assert(response([0x71,2,0xF1,9],'lower',2).problem);
    assert.equal(response([0x7F,0x31,0x22],'lower',1).problem.code,'22');
    const invalidAngle = result(9,5,0,0);
    invalidAngle[9] = 255;
    assert.equal(response(invalidAngle,'upper',3).record.target,null);
});

function fixture(t, options = {}) {
    t.mock.timers.enable({apis:['Date','setTimeout'], now:20000});
    const calls = [];
    let rpmReads = 0, polls = 0;
    const ctl = controller({dataDir:''}, permit => ({
        read(did) {
            assert(permit());
            if (did !== 0x4807) return demoRead(did);
            return [0x62,0x48,7,0,options.engineStarts && rpmReads++ > 0 ? 1 : 0];
        },
        routine(kind, op, sent) {
            assert.equal(permit(kind,op),true);
            assert.equal(permit(kind === 'upper'?'lower':'upper',op),false);
            assert.equal(permit(kind,op === 2 ? 1 : 2),false);
            const low = kind === 'upper' ? 9 : 10;
            calls.push([kind,op]);
            sent();
            if (op === 1 && options.start) return options.start();
            if (op === 2 && options.stop) return options.stop();
            if (op === 3) return options.poll ? options.poll(low,polls++) : result(low,5);
            return [0x71,op,0xF1,low];
        }
    }),()=>{});
    const parked = () => {
        ctl.onSpeed({speedVehicleCentreOfGravity:0});
        ctl.onCondition('VehicleCondition',7);
        ctl.onRpm({actualValueRPMEngineCrankshaft:0});
    };
    ctl.visibility(true);
    parked();
    const go = action => navigate(ctl,action,()=>{});
    const start = () => {
        go('test');
        go('upper');
        return go('start');
    };
    async function tick(ms=250) {
        t.mock.timers.tick(ms);
        await settle();
    }
    return {ctl,go,start,tick,parked,calls,m:ctl.model};
}

test('only ignition on with confirmed zero RPM can authorize a test, including direct calls',async t=>{
    const {ctl,go,calls,m,tick} = fixture(t);
    go('test');
    go('upper');
    async function blocked(reason) {
        assert.equal(m.startBlock,reason);
        go('start');
        await ctl.run('upper');
        assert.equal(m.overlay,'confirm');
        assert.deepEqual(calls,[]);
    }
    ctl.onCondition(null);
    await blocked('noIgnition');
    for (const value of [1,5,8,10,12]) {
        ctl.onCondition('VehicleCondition',value);
        await blocked('ignitionOnly');
    }
    ctl.onCondition('vehicleConditionNoCrc',7);
    await blocked('ignitionOnly');
    ctl.onCondition('VehicleCondition',undefined);
    assert(m.startReady);
    for (const value of [null,'0',-1,65535,Infinity,NaN]) {
        ctl.onRpm({actualValueRPMEngineCrankshaft:value});
        await blocked('noRpm');
    }
    ctl.onRpm({actualValueRPMEngineCrankshaft:1});
    await blocked('motorRunning');
    ctl.onRpm({actualValueRPMEngineCrankshaft:0});
    assert(m.startReady);
    await tick(4000);
    ctl.onSpeed({speedVehicleCentreOfGravity:0});
    await tick(2000);
    ctl.onCondition('vehicleConditionNoCrc',7);
    await blocked('noRpm');
    ctl.onRpm({actualValueRPMEngineCrankshaft:0});
    assert(m.startReady);
    assert.deepEqual(calls,[]);
});

for (const reason of ['noIgnition','ignitionOnly','noRpm','motorRunning']) {
    test('a running test requests Stop on '+reason, async t=>{
        const {ctl,calls,m,start,tick} = fixture(t);
        const job = start();
        await settle();
        if (reason==='ignitionOnly') ctl.onCondition('VehicleCondition',10);
        else if (reason==='motorRunning') ctl.onRpm({actualValueRPMEngineCrankshaft:10});
        else {
            await tick(4000);
            ctl.onSpeed({speedVehicleCentreOfGravity:0});
            if (reason==='noIgnition') ctl.onRpm({actualValueRPMEngineCrankshaft:0});
            else ctl.onCondition('VehicleCondition',7);
            await tick(2000);
        }
        await job;
        assert.equal(m.live.phase,reason);
        assert.equal(m.startReady,false);
        assert.deepEqual(calls.filter(c=>c[1]!==3),[['upper',1],['upper',2]]);
    });
}

test('live snapshots follow DME, remember three changed commands, and only FS 8 means success', async t => {
    const {m,go,start,tick,calls} = fixture(t,{poll:(lo,i)=>result(lo,[3,5,5,5,5,5,8][i],
        [0,20,20,90,25,60,60][i],i)});
    const job = start();
    go('start');
    go('lower');
    await settle();
    await tick();
    assert.equal(m.live.phase,'waiting');
    assert.equal(m.live.record,null);
    for (let i=1; i<=5; i++) {
        await tick();
        assert.equal(m.live.phase,'running');
        assert.equal(m.live.record.steps,i);
    }
    await tick();
    await job;
    assert.deepEqual(m.live.changes.map(c=>c.targetSteps),[60,25,90]);
    assert.deepEqual(m.rows,[]);
    assert.equal(m.live.phase,'passed');
    assert.deepEqual(calls.map(c=>c[1]),[1,3,3,3,3,3,3,3]);
    go('summary');
    assert.equal(m.live,null);
});

test('refusal is not a successful start, and a lost start ACK requires cleanup',async t=>{
    let denied = true;
    const {start,m,calls} = fixture(t,{start:()=>denied?[0x7F,0x31,0x31]:null});
    await start();
    assert.equal(m.live.phase,'startError');
    assert.equal(m.live.problem.code,'31');
    assert.deepEqual(calls,[['upper',1]]);
    denied = false;
    await start();
    assert.equal(m.live.phase,'startError');
    assert.deepEqual(calls.slice(1),[['upper',1],['upper',2]]);
});

test('failure, no result and bad status never turn into a pass', async t=>{
    let status;
    const {start,m,tick,calls} = fixture(t,{poll:lo=>result(lo,status)});
    for (const [fs,phase] of [[0,'notStarted'],[1,'conditions'],[2,'parameters'],[6,'noResult'],
        [7,'aborted'],[9,'failed'],[255,'resultError']]) {
        status=fs;
        const job=start();
        await settle();
        await tick();
        await job;
        assert.equal(m.live.phase,phase);
    }
    assert.equal(calls.filter(c=>c[1]===2).length,1);
});

for (const [reason,interrupt] of [
    ['cancel',f=>f.go('stop')],
    ['back',f=>f.go('stopAndBack')],
    ['panic',f=>f.ctl.panic(true)],
    ['exit',f=>f.ctl.visibility(false)],
    ['shutdown',f=>f.ctl.shutdown()],
    ['expired speed',f=>f.tick(6000)],
    ['positive speed',f=>f.ctl.onSpeed({speedVehicleCentreOfGravity:1})],
    ['invalid speed',f=>f.ctl.onSpeed({speedVehicleCentreOfGravity:'0'})],
    ['RPM increase',f=>f.tick()],
    ['timeout',async f=>{for(let i=0;i<6;i++) {await f.tick(5000); f.parked();}}],
]) {
    test('only the matching stop is attempted after '+reason, async t=>{
        const f=fixture(t,{engineStarts:reason==='RPM increase'});
        const pending=f.start();
        await settle();
        const live=f.m.live;
        await interrupt(f);
        await pending;
        assert.deepEqual(f.calls.filter(c=>c[1]!==3),[['upper',1],['upper',2]]);
        assert.deepEqual(f.calls.at(-1),['upper',2]);
        if (reason==='exit' || reason==='back') assert.equal(f.m.live,null);
        assert.equal(live.phase, reason==='timeout' ? 'timedOut' : reason==='RPM increase' ?
            'engineOn' : reason.endsWith('speed') ? 'speedLost' : 'stopped');
    });
}

test('a late poll after cancel cannot publish measurements or restart a test after a missing stop ACK', async t=>{
    let release;
    const {m,tick,go,start,calls}=fixture(t,{poll:()=>new Promise(resolve=>{release=resolve;}),stop:()=>null});
    const pending=start();
    await settle();
    await tick();
    go('stop');
    release(result(9,5));
    await pending;
    assert.equal(m.live.record,null);
    assert.equal(m.live.phase,'stopUnknown');
    assert.equal(bar(m,home)[2].action,'none');
    go('summary');
    await start();
    assert.deepEqual(calls,[['upper',1],['upper',3],['upper',2]]);
});
