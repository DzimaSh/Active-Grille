'use strict';

const { compare, openShareText } = require('./history');
const { label } = require('./labels');
const { translate } = require('./messages');
const { current, section } = require('./navigation');

const WHITE = '#F5F8FC', SILVER = '#B5C6D9', MUTED = '#93A7BD', LINE = '#314253';
const ORANGE = '#FF8950', AMBER = '#FFC36A', HOT = '#FF887F', BLUE = '#88D4FF', GREEN = '#83E1BF';
const LEFT = 64, RIGHT = 1536, WIDTH = RIGHT - LEFT;
const pad = n => ('0'+n).slice(-2);
const number = n => Number.isFinite(n) ? String(n) : '—';
const grouped = n => number(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
function clock(ts) {
    const d = new Date(ts);
    return [d.getHours(),d.getMinutes(),d.getSeconds()].map(pad).join(':');
}
function when(ts) {
    const d = new Date(ts);
    return pad(d.getDate())+'.'+pad(d.getMonth()+1)+'   '+clock(ts).slice(0,5);
}
function angle(value,lang) {
    if (!Number.isFinite(value)) return '—';
    return (lang === 'en' ? String(value) : String(value).replace('.',','))+'°';
}
function faultCount(n,lang,l) {
    let form = n === 1 ? 1 : 5;
    if (lang !== 'en' && (n%100 < 11 || n%100 > 14)) {
        if (n%10 === 1) form = 1;
        if (n%10 >= 2 && n%10 <= 4) form = 2;
    }
    return n+' '+l('fault'+form);
}
function text(cv,s,x,y,size,color,width,align,bold) {
    const opts = {literal:true, font:bold?'bold':'label', align:align || 'left'};
    while (size > 1 && cv.textWidth(s,size,opts) > width) size--;
    cv.text(s,x,y,size,color,opts);
}
function row(cv,y) { cv.fillRect(LEFT,y,WIDTH,2,LINE); }
function heading(cv,title,context,color) {
    const compact = cv.h === 310, line = compact ? 70 : 96;
    text(cv,title,LEFT,compact?53:68,compact?40:46,WHITE,830);
    if (context) text(cv,context,RIGHT,compact?50:63,32,color || SILVER,610,'right');
    row(cv,line);
    cv.fillRect(LEFT,line-2,82,5,ORANGE);
}
function footer(cv,s,color,width=WIDTH) {
    if (cv.h === 310) return;
    row(cv,416);
    text(cv,s,LEFT,474,33,color || SILVER,width);
}
function reason(problem,l) {
    const title = l(problem.reason);
    if (problem.reason === 'length') return title+' '+problem.received+'/'+problem.expected;
    if (problem.reason === 'negative') {
        if (['22','31','33','7F'].indexOf(problem.code)>=0) return problem.code+'  '+l('nrc'+problem.code);
        return title+' '+problem.code;
    }
    return title;
}

// Column boundaries shared by headings and values. Alignment never depends on
// the number of characters in the other cells.
function columns(cv, starts, headings, y, rightFrom) {
    function cells(values,baseline,size,colors) {
        values.forEach((value,i)=>{
            const right = i >= rightFrom;
            const end = i+1 === starts.length ? RIGHT : starts[i+1]-36;
            text(cv,value,right ? end : starts[i],baseline,size,colors[i] || WHITE,
                end-starts[i],right?'right':'left');
        });
    }
    cells(headings,y,31,headings.map(()=>SILVER));
    return cells;
}

// Only a direct limit signal confirms an end position. An observation
// covers this short read, never a saved trip, actuator target or step count.
function position(r,key,i,l) {
    if (!r) return ['—','',MUTED];
    const direct = r[key].state;
    if (direct === 'conflict') return [l('unknown'),l('conflict'),AMBER];
    const state = direct === 'unknown' ? r.observed && r.observed[i] : direct;
    if (state === 'mixed') return [l('mixed'),l('bothSeen'),AMBER];
    if (state !== 'open' && state !== 'closed') return [l('unknown'),l('notConfirmed'),MUTED];
    return [l(state),direct === 'unknown' ? l('estimated') : '',state === 'open' ? GREEN : BLUE];
}

function faultSummary(r,key,active,lang,l,tr) {
    const list = active.filter(f=>f.section===key);
    const count = faultCount(list.length,lang,l);
    if (r[key].issues.length) {
        return [tr(r[key].issues.join(' · ')),list.length ? count : '',HOT];
    }
    if (!r.faults) return [l('noMemory'),'',AMBER];
    if (!list.length) return [l('clear'),'',SILVER];
    if (list.length === 1) return [tr(list[0].label),count,HOT];
    return [count,'',HOT];
}

function status(cv,m,r,l,tr) {
    // Fault memory and history still retain all records. The dashboard
    // counts only current, deduplicated DTCs, including shared faults once.
    const active = r && r.faults ? r.faults.filter(f=>f.active) : [];
    const system = active.filter(f=>f.section==='system');
    const notices = [];
    if (m.stopUnknown) notices.push([l('stopUnknown'),HOT]);
    if (system.length) {
        const summary = r.issues.length ? tr(r.issues[0]) : l('system');
        const detail = system.length === 1 ? '   ·   '+tr(system[0].label) : '';
        notices.push([summary+'   ·   '+faultCount(system.length,m.lang,l)+detail,HOT]);
    } else if (r && r.issues.length) notices.push([tr(r.issues[0]),HOT]);
    ['upper','lower'].forEach((key,i)=>{
        const y = 98 + 159*i;
        if (i) row(cv,y);
        const [state,hint,color] = position(r,key,i,l);
        // Stack markers identify the two sections even when their readings
        // are identical. Keep both states on the same baseline as they change.
        cv.fillRect(LEFT,y+57,49,17,i ? LINE : WHITE);
        cv.fillRect(LEFT,y+83,49,17,i ? WHITE : LINE);
        text(cv,l(i?'bottom':'top'),LEFT+79,y+95,46,WHITE,275);
        text(cv,state,465,y+95,56,color,435,'left',true);
        if (hint) text(cv,hint,465,y+136,29,SILVER,435);
        if (!r) return;
        const [info,detail,tint] = faultSummary(r,key,active,m.lang,l,tr);
        text(cv,info,RIGHT,y+(detail ? 74 : 92),39,tint,603,'right');
        if (detail) text(cv,detail,RIGHT,y+122,31,SILVER,603,'right');
    });
    if (m.state === 'busy') {
        cv.fillRect(LEFT,415,Math.round(WIDTH*m.progress/m.total),4,ORANGE);
        return text(cv,l('checkingPosition'),LEFT,474,33,BLUE,WIDTH);
    }
    if (m.message && (!r || !r.issues.length)) notices.push([tr(m.message),AMBER]);
    if (r && !m.parked && !m.moving) notices.push([l('waiting')]);
    const line = notices[0] || (r ? [l('faultsAt')+'   '+clock((m.result || r).time)] :
        [l(m.auto || 'ready'),m.auto==='reading'?BLUE:AMBER]);
    if (!r || !r.faults || m.stopUnknown) return footer(cv,line[0],line[1]);
    row(cv,416);
    text(cv,line[0],LEFT,474,33,line[1] || SILVER,988);
    text(cv,l('activeFaults')+'   '+active.length,RIGHT,474,35,active.length ? HOT : SILVER,448,'right');
}

function phaseText(live,l) {
    if (['stopped','motorRunning','noRpm','ignitionOnly','noIgnition'].includes(live.phase)) return l('halted');
    if (live.phase === 'failed') return l('testFailed');
    if (live.phase === 'waiting') return l('waitingTest');
    return l(live.phase);
}
function testStatus(m) {
    if (!m.parked) return m.moving ? 'moving' : 'waiting';
    return m.startBlock || (m.startReady ? 'ignitionReady' : 'noIgnition');
}
function repeatBlock(m) {
    if (m.state === 'busy' || m.stopUnknown || (m.parked && m.startReady)) return null;
    return testStatus(m);
}
// A native ID7 list takes the place of the graphic while a test action
// needs focus. Update just the values that change during a run.
function testRows(m,buttons) {
    const l = key => label(m.lang,key);
    if (!buttons.length) return {};
    const rows = {};
    buttons.forEach(b=>{ rows[b.id] = b.text; });
    if (m.overlay === 'confirm') {
        rows.TEST_PHASE = l(m.selection)+'   ·   '+l('motion');
        rows.TEST_PARK = l(testStatus(m));
        rows.TEST_CLEAR = l('hands');
        return rows;
    }
    const live = m.live, r = live && live.record;
    if (live && live.phase==='stopUnknown') {
        rows.TEST_PHASE = l(live.kind);
        rows.TEST_VALUES = l('stopUnconfirmed');
        rows.TEST_RECENT = l('hands');
        return rows;
    }
    rows.TEST_PHASE = live ? l(live.kind)+'   ·   '+phaseText(live,l) : l('checkingPosition');
    rows.TEST_VALUES = live && live.problem ? reason(live.problem,l) : l('target')+'   —      '+l('angle')+'   —';
    rows.TEST_RECENT = l('hands');
    if (r) {
        rows.TEST_VALUES = l('target')+'  '+angle(r.target,m.lang)+'    '+l('angle')+'  '+angle(r.angle,m.lang)
            +'    '+clock(live.time);
        rows.TEST_RECENT = l('recent')+'  '+live.changes.map(entry=>
            clock(entry.time).slice(3)+' '+angle(entry.target,m.lang)).join('   ');
    }
    const block = repeatBlock(m);
    if (block) rows.TEST_RECENT = l(block);
    return rows;
}
function phaseFooter(cv,live,l) {
    const phase = phaseText(live,l);
    const extra = live.problem && live.phase !== 'stopUnknown' ? '   ·   '+reason(live.problem,l) : '';
    const color = live.phase === 'passed' ? GREEN : live.phase === 'stopped' ? SILVER :
        ['stopUnknown','failed'].indexOf(live.phase)>=0 ? HOT : AMBER;
    footer(cv,phase+extra,color,1080);
}
function testRun(cv,m,l) {
    const live = m.live, r = live.record;
    if (!r) {
        const color = live.phase === 'stopUnknown' ? HOT : m.state === 'busy' ? WHITE : AMBER;
        text(cv,phaseText(live,l),LEFT,246,52,color,WIDTH);
        if (live.problem) text(cv,reason(live.problem,l),LEFT,322,37,SILVER,WIDTH);
        footer(cv,l('hands'),null,1080);
        return;
    }
    const xs = [LEFT,584,1104];
    const currentValues = columns(cv,xs,[l('target'),l('angle'),l('time')],160,2);
    currentValues([angle(r.target,m.lang),angle(r.angle,m.lang),clock(live.time)],235,49,[BLUE,WHITE,SILVER]);
    row(cv,278);
    text(cv,l('recent'),LEFT,333,31,SILVER,WIDTH);
    live.changes.forEach((entry,i)=>{
        const x = xs[i];
        text(cv,clock(entry.time)+'    '+angle(entry.target,m.lang),
            x,387,34, i ? SILVER : WHITE,432);
    });
    if (['running','waiting','starting','checking'].indexOf(live.phase)>=0) footer(cv,l('hands'),null,1080);
    else phaseFooter(cv,live,l);
}

function summary(cv,m,l,tr) {
    if (m.live) return testRun(cv,m,l);
    if (!m.auto && m.state === 'error' && !m.result) {
        text(cv,l(m.failure?'dataError':'stopped'),LEFT,232,54,AMBER,WIDTH);
        const f = m.failure;
        const detail = f ? f.field+'   ·   '+(f.problem ? reason(f.problem,l) : f.index || 'DME') : l('retry');
        text(cv,detail,LEFT,308,38,SILVER,WIDTH);
        footer(cv,tr(m.message),AMBER);
        return;
    }
    status(cv,m,m.sample || m.result,l,tr);
}
function drives(cv,r,l,lang,snapshot) {
    const pair = (key,n) => [l(key),grouped(n)];
    const version = snapshot.version ? 'HW '+snapshot.version.hardware+'   SW '+snapshot.version.software : '—';
    const lin = r.lin === null ? '—' : l(!r.lin ? 'absentLin' : r.upper.state === 'unknown' ? 'noLimit' : r.upper.state);
    const pkks = r.command ? l(r.command === 'requestOpen' ? 'cmdOpen' : 'cmdClose') : '—';
    const rows = [
        [[l('angle'),angle(r.angle,lang)],[l('target'),angle(r.target,lang)]],
        [pair('steps',r.steps),pair('targetSteps',r.targetSteps)],
        [[l('upperLimit'),lin],[l('command'),pkks]],
        [pair('upperSignal',r.outputs[0]),pair('lowerSignal',r.outputs[1])],
    ];
    rows.forEach((cells,i)=>{
        const y = 151+79*i;
        if (i) row(cv,y-53);
        cells.forEach((cell,j)=>{
            const x = LEFT+764*j;
            text(cv,cell[0],x,y,32,SILVER,345);
            text(cv,cell[1],x+708,y,38,WHITE,345,'right');
        });
    });
    footer(cv,l('version')+'    '+version+'         KKSLKS   '+(snapshot.raw['59F9'] || '—'));
}
function counts(cv,r,l,lang) {
    const cells = columns(cv,[LEFT,398,756,1114],
        [l('zone'),l('opened'),l('closedCount'),l('share')],154,1);
    const changes = compare(r,r.baseline);
    changes.forEach((d,i)=>{
        if (i) row(cv,291);
        cells([l(i?'bottom':'top'),grouped(d.open),grouped(d.closed),openShareText(d,lang)],
            244+i*124,48,[WHITE,WHITE,WHITE,BLUE]);
    });
    const empty = changes.every(d=>d.open === 0 && d.closed === 0);
    footer(cv,l(!r.baseline ? 'first' : empty ? 'noSamples' : 'channelHint'));
}
function codes(cv,r,start,l,tr) {
    if (!r.faults || !r.faults.length) {
        text(cv,l(r.faults?'noCodes':'noMemory'),LEFT,255,51,WHITE,WIDTH);
        if (r.memoryIssue) text(cv,'19 02   ·   '+reason(r.memoryIssue,l),LEFT,324,35,AMBER,WIDTH);
    } else {
        r.faults.slice(start,start+5).forEach((f,i)=>{
            const compact = cv.h === 310;
            const y = compact ? 104+i*47 : 142+i*63;
            text(cv,f.code,LEFT,y,compact?32:35,f.active?HOT:WHITE,158,'left',true);
            text(cv,l(f.section),248,y,31,SILVER,294);
            text(cv,tr(f.label),568,y,32,WHITE,588);
            text(cv,tr(f.status),RIGHT,y,30,f.active?HOT:SILVER,350,'right');
            if (i<4) row(cv,y+(compact?10:19));
        });
    }
    if (!r.faults || !r.faults.length) return footer(cv,l('codesHint'));
    const active = r.faults.filter(f=>f.active).length;
    footer(cv,active === r.faults.length ? l('activeFaults')+'   '+active :
        l('totalCount')+'   '+r.faults.length+'      ·      '+l('activeCount')+'   '+active,null,946);
}
function raw(cv,r,l) {
    const keys = Object.keys(r.raw).filter(d=>d!=='F150').concat(Object.keys(r.missing)).sort();
    keys.forEach((d,i)=>{
        const x = LEFT+Math.floor(i/6)*376, y = 140+(i%6)*51;
        const problem = r.missing[d];
        text(cv,d,x,y,30,problem?AMBER:MUTED,93);
        text(cv,problem ? reason(problem,l) : r.raw[d],x+108,y,32,problem?AMBER:WHITE,236);
    });
    footer(cv,l('rawHint')+'    ·    '+l('replies')+'   '+r.count+' / '+r.max,r.count<r.max?AMBER:SILVER);
}
function journal(cv,m,start,l) {
    if (!m.rows.length) {
        text(cv,l('empty'),LEFT,223,46,WHITE,WIDTH);
        text(cv,l('logEmpty'),LEFT,291,34,SILVER,WIDTH);
        return;
    }
    const compact = cv.h === 310;
    const cells = columns(cv,[LEFT,365,605,808,1189],[l('date'),l('angle'),l('errors'),l('top'),l('bottom')],compact?103:142,1);
    m.rows.slice(start,start+4).forEach((entry,i)=>{
        const delta = compare(entry,m.rows[start+i+1]);
        const pair = c => c.open === null && c.closed === null ? '—' : number(c.open)+' / '+number(c.closed);
        row(cv,compact?112+i*48:160+i*64);
        cells([when(entry.time),angle(entry.angle,m.lang),number(entry.faults),pair(delta[0]),pair(delta[1])],
            compact?147+i*48:204+i*64,compact?31:36,[WHITE]);
    });
    footer(cv,l('logHint'),null,946);
}
function draw(cv,m) {
    const lang = m.lang || 'ru';
    const l = key => label(lang,key);
    const tr = value => translate(lang,value);
    const page = current(m), key = section(page), r = m.result;
    const titles = {errors:'faultTitle',older:'log'};
    let title = l(titles[key] || key), context = r ? when(r.time) : '', color = SILVER;
    if (key === 'test') context = '';
    if (key === 'confirm') {
        title = l(m.selection);
        context = l('test');
    }
    if (key === 'log' || key === 'older') context = m.rows.length>4 ? (key==='log'?'1 / 2':'2 / 2') : '';
    if (key === 'errors' && r.faults && r.faults.length>5) {
        context = (Number(page.slice(6))/5+1)+' / '+Math.ceil(r.faults.length/5);
    }
    if (key === 'counts' && r.baseline) context = when(r.baseline.time)+'   —   '+when(r.time);
    if (key === 'raw') context = 'DME8FF_R    ·    F150   '+r.index;
    const statusTime = sample => l(m.moving ? 'moving' : m.parked ? 'parked' : 'updated')+'   ·   '+clock(sample.time);
    if (key === 'drives') context = statusTime(m.sample || r);
    if (key === 'summary') {
        const sample = m.sample || r;
        if (m.live) {
            title = l('test')+'   ·   '+l(m.live.kind);
            context = m.state === 'busy' && m.live.record ? phaseText(m.live,l) : '';
            if (m.state === 'busy') color = BLUE;
            const block = repeatBlock(m);
            if (block) { context = l(block); color = AMBER; }
        } else {
            if (sample) {
                context = statusTime(sample);
                color = BLUE;
            }
        }
    }
    if (m.demo) context = l('demo') + (context?'    '+context:'');
    cv.clear('#070B10');
    cv.gradientRect(0,0,1600,cv.h || 520,[[0,'#131E2B'],[1,'#060B12']]);
    heading(cv,title,context,color);
    if (key==='summary') summary(cv,m,l,tr);
    if (key==='drives') drives(cv,m.sample || r,l,lang,r);
    if (key==='counts') counts(cv,r,l,lang);
    if (key==='errors') codes(cv,r,Number(page.slice(6)),l,tr);
    if (key==='raw') raw(cv,r,l);
    if (key==='log' || key==='older') journal(cv,m,key==='older'?4:0,l);
    if (key==='test') {
        text(cv,l('choose'),LEFT,232,54,WHITE,WIDTH);
        text(cv,l('chooseNote'),LEFT,308,38,SILVER,WIDTH);
        footer(cv,l('duration'));
    }
    if (key==='confirm') {
        text(cv,l('motion'),LEFT,190,45,AMBER,WIDTH);
        text(cv,l(testStatus(m)),LEFT,272,37,m.startReady ? GREEN : AMBER,WIDTH);
        text(cv,l('hands'),LEFT,339,37,WHITE,WIDTH);
        footer(cv,l('duration'),null,1080);
    }
    return cv;
}

// Draw the same footer controls in the screenshots and on a touch-capable
// renderer. The touch target is exactly the rectangle of its visual control.
const actionBox = {w:176,h:62,y:435,gap:16,right:RIGHT};
function drawActions(cv,items,activate,focused) {
    const {w,h,y,gap,right} = actionBox;
    items.forEach((item,i)=>{
        const enabled = item.action !== 'none';
        const x = right-w-(items.length-i-1)*(w+gap);
        if (enabled) {
            cv.gradientRect(x,y,w,h,[[0,'#263849'],[1,'#121F2C']]);
            cv.fillRect(x,y+h-3,w,3,'#557087');
            if (item.id === focused) cv.strokeRoundRect(x+4,y+4,w-8,h-8,2,3,WHITE);
            if (activate) cv.target(x,y,w,h,()=>activate(item.id),item.id+':'+item.action);
        } else cv.fillRect(x,y,w,h,'#111B26');
        text(cv,item.text,x+w/2,y+h/2+10,30,enabled?WHITE:MUTED,w-24,'center');
    });
    return cv;
}
module.exports = { draw, testRows, drawActions, actionBox };
