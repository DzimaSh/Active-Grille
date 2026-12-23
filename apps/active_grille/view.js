'use strict';
const { compare, openShare } = require('./history');
const { label, names, languages } = require('./labels');
const { translate } = require('./messages');
const { current, details, section } = require('./navigation');
const { fascia } = require('./fascia');

const WHITE = '#F9FBFF', SILVER = '#C5D2E0', MUTED = '#9FADBF', LINE = '#394756';
const ORANGE = '#FF8950', AMBER = '#FFC36A', HOT = '#FF8172', BLUE = '#90D8FF';
const pad = n => ('0'+n).slice(-2);
const number = n => Number.isFinite(n) ? String(n) : '—';
const grouped = n => number(n).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
function when(ts) {
    const d = new Date(ts);
    return pad(d.getDate())+'.'+pad(d.getMonth()+1)+'   '+pad(d.getHours())+':'+pad(d.getMinutes());
}
function unit(value,lang,suffix) {
    if (!Number.isFinite(value)) return '—';
    return (lang === 'en' ? String(value) : String(value).replace('.',','))+suffix;
}
function steps(n,lang,l) {
    let form = n === 1 ? 1 : 5;
    if (lang !== 'en' && (n%100 < 11 || n%100 > 14)) {
        if (n%10 === 1) form = 1;
        if (n%10 >= 2 && n%10 <= 4) form = 2;
    }
    return grouped(n)+' '+l('step'+form);
}
function text(cv,s,x,y,size,color,width,align,bold) {
    const opts = {literal:true, font:bold?'bold':'label', align:align || 'left'};
    const w = cv.textWidth(s,size,opts);
    if (w > width) size = Math.floor(size*width/w);
    while (size > 1 && cv.textWidth(s,size,opts) > width) size--;
    cv.text(s,x,y,size,color,opts);
}
function row(cv,y) { cv.fillRect(44,y,1512,2,LINE); }
function heading(cv,title,context) {
    cv.fillRect(44,23,7,39,ORANGE);
    text(cv,title,71,58,43,WHITE,830);
    if (context) text(cv,context,1556,55,32,SILVER,640,'right');
    row(cv,83);
}
function footer(cv,s,alert) {
    row(cv,436);
    text(cv,s,44,489,31,alert ? AMBER : SILVER,1512);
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

function status(cv,m,k,x,l,tr) {
    const r = m.result, top = k === 'upper', item = r[k];
    const width = r.scope === 'both' ? 485 : 790;
    const id = top ? '4AD2' : '4AD3';
    const output = r.outputs[top ? 0 : 1];
    let title = l(k), value = null, note = '', color = WHITE, noteColor = SILVER;
    if (top && item.state !== 'unknown') {
        value = l(item.state);
        color = item.state === 'conflict' ? AMBER : WHITE;
        note = r.steps === null ? 'AKKS-LIN' : steps(r.steps,m.lang,l);
    } else if (top && r.steps !== null) {
        value = steps(r.steps,m.lang,l);
        if (r.scope === 'upper') note = r.lin === null ? 'DME  ·  4ACD' : l(r.lin ? 'noLimit' : 'absentLin');
        else note = r.targetSteps === null ? l('steps') : l('goal')+'   '+grouped(r.targetSteps);
    } else if (!top && r.command) {
        value = l(r.command);
        note = 'PKKS';
    } else if (output !== null) {
        value = l('output')+'   '+grouped(output);
        note = 'DME  ·  '+(top ? '6413' : '6414');
    } else {
        if (r.missing[id]) note = id+'   '+reason(r.missing[id],l);
        else note = top ? l(r.lin ? 'noLimit' : 'absentLin') : l('absentPkks');
        color = MUTED;
    }
    const faults = (r.faults || []).filter(f=>f.section===k);
    const fault = faults.find(f=>f.active) || faults[0];
    // With no live value, use a clearly labelled channel statistic, never a position.
    if (value === null && r.baseline && !fault && !item.issues.length) {
        const channel = top ? 0 : 1;
        const share = openShare(compare(r,r.baseline)[channel]);
        if (share !== null) {
            title = 'AKKS '+(channel+1)+'  ·  '+l('period');
            value = unit(share,m.lang,'%');
            color = BLUE;
            note = l('openSamples');
        }
    }
    if (fault) {
        note = fault.code+'   '+tr(fault.label);
        noteColor = fault.active ? HOT : AMBER;
    }
    if (item.issues.length) {
        note = tr(item.issues.join(' · '));
        noteColor = HOT;
    }
    text(cv,title,x,140,35,SILVER,width);
    text(cv,value || l('noData'),x,209,55,color,width);
    if (note && cv.textWidth(note,27,{literal:true}) > width) {
        const separator = note.indexOf(' · ') >= 0 ? ' · ' : '   ';
        const parts = note.split(separator);
        if (parts.length === 1) {
            const space = note.lastIndexOf(' ',Math.ceil(note.length/2));
            if (space > 0) parts.splice(0,1,note.slice(0,space),note.slice(space+1));
        }
        text(cv,parts.shift(),x,244,27,noteColor,width);
        text(cv,parts.join(separator),x,275,27,noteColor,width);
    } else if (note) text(cv,note,x,262,31,noteColor,width);
}

function summary(cv,m,l,tr) {
    const r = m.result, busy = m.state === 'busy', failed = m.state === 'error';
    if (!r) {
        fascia(cv,1152,256,1.56,busy ? m.scope : 'both');
        const failure = failed && m.failure;
        const title = failure ? 'dataError' : failed ? 'stopped' : busy ? 'wait' : 'ready';
        text(cv,l(title),44,223,60,failed ? AMBER : WHITE,718);
        if (busy) {
            text(cv,m.progress+' / '+m.total,44,302,47,WHITE,690);
            cv.fillRect(44,345,655,8,LINE);
            cv.fillRect(44,345,655*m.progress/m.total,8,ORANGE);
        } else if (failure) {
            const detail = failure.problem ? reason(failure.problem,l) : failure.index || 'DME';
            text(cv,failure.field+'   ·   '+detail,44,300,38,SILVER,700);
        } else {
            text(cv,l(failed ? 'retry' : 'parked'),44,300,34,SILVER,700);
        }
        footer(cv,failed || busy ? tr(m.message) : l(m.languageFailed?'failed':'readOnly'),failed || m.languageFailed);
        return;
    }
    if (r.scope === 'both') {
        fascia(cv,800,193,1,r.scope);
        status(cv,m,'upper',44,l,tr);
        status(cv,m,'lower',1071,l,tr);
    } else {
        fascia(cv,1190,193,1.18,r.scope);
        status(cv,m,r.scope,44,l,tr);
    }
    row(cv,292);
    const metrics = [];
    if (r.scope === 'both') {
        metrics.push([l('angle'),unit(r.angle,m.lang,'°')], [l('target'),unit(r.target,m.lang,'°')]);
    } else if (r.scope === 'upper') {
        metrics.push([l('targetSteps'),grouped(r.targetSteps)]);
        if (r.steps !== null || r.upper.state !== 'unknown') metrics.push([l('output'),grouped(r.outputs[0])]);
    } else if (r.command) {
        metrics.push([l('output'),grouped(r.outputs[1])]);
    }
    metrics.push([l('errors'),number(r.faults && r.faults.length),!r.faults || r.faults.length],
        [l('replies'),r.count+' / '+r.max,r.count < r.max]);
    const width = 1540/metrics.length;
    metrics.forEach((p,i)=>{
        const x = 44+i*width;
        if (i) cv.fillRect(x-30,317,2,91,LINE);
        text(cv,p[0],x,343,32,SILVER,width-46);
        text(cv,p[1],x,406,53,p[2] ? AMBER : WHITE,width-46,'left',true);
    });
    const notices = [];
    if (m.message) notices.push(tr(m.message));
    if (m.languageFailed) notices.push(l('failed'));
    const missed = Object.keys(r.missing).sort();
    if (!notices.length && missed.length) {
        const first = missed[0];
        const summary = missed.length === 1 ? first+'   '+reason(r.missing[first],l) :
            l('missing')+'   '+(missed.length <= 5 ? missed.join(', ') : missed.length);
        notices.push(summary+'    ·    '+l('rawHelp'));
    }
    if (notices.length) footer(cv,notices.join('   ·   '),true);
    else footer(cv,l(!r.faults.length ? 'noFaults' : 'codesHint'),r.faults.length > 0);
}

function drives(cv,r,l) {
    const pair = (key,n) => [l(key),grouped(n)];
    const version = r.version ? 'HW '+r.version.hardware+'   SW '+r.version.software : '—';
    const rows = [];
    if (r.scope !== 'lower') {
        rows.push([pair('steps',r.steps),pair('targetSteps',r.targetSteps)]);
        const status = r.lin === null ? '—' : l(!r.lin ? 'absentLin' : r.upper.state === 'unknown' ? 'noLimit' : r.upper.state);
        rows.push([[l('version'),version],[l('upper'),status]]);
        const code = r.scope === 'both' ? ['KKSLKS  ·  59F9',r.raw['59F9'] || '—'] :
            ['AKKS  ·  4AD1',r.raw['4AD1'] || '—'];
        rows.push([code,[l('output')+'  ·  1',grouped(r.outputs[0])]]);
    }
    if (r.scope !== 'upper') {
        const request = r.command ? l(r.command === 'requestOpen' ? 'cmdOpen' : 'cmdClose') :
            r.pkks === false ? l('absentPkks') : '—';
        rows.push([[l('command'),request],[l('output')+'  ·  2',grouped(r.outputs[1])]]);
    }
    rows.forEach((cells,i)=>{
        const y = Math.round(85+(i+0.5)*350/rows.length);
        if (i) row(cv,Math.round(85+i*350/rows.length));
        cells.forEach((cell,j)=>{
            const x = 44+788*j;
            text(cv,cell[0],x,y+12,32,SILVER,345);
            text(cv,cell[1],x+724,y+13,39,WHITE,367,'right');
        });
    });
    footer(cv,l('driveHint'));
}
function counts(cv,r,l,lang) {
    const since = r.baseline ? l('since')+' '+when(r.baseline.time) : l('first');
    text(cv,since,44,143,34,WHITE,1512);
    const xs = [44,451,693,982,1261,1556];
    const widths = [180,214,220,265,260,271];
    ['channel','opened','closedCount','share','allOpened','allClosed'].forEach((key,i)=>{
        text(cv,l(key),xs[i],207,31,SILVER,widths[i],i?'right':'left');
    });
    const sum = xs => xs.every(x=>Number.isInteger(x) && x<0xFFFFFFFF) ? xs.reduce((a,b)=>a+b,0) : null;
    const delta = n => n===null ? '—' : '+'+grouped(n);
    compare(r,r.baseline).forEach((d,i)=>{
        const c = r.counters[i], share = openShare(d), y = 286+i*104;
        row(cv,y-59);
        const cells = ['AKKS '+(i+1),delta(d.open),delta(d.closed),unit(share,lang,'%'),grouped(sum(c.open)),grouped(sum(c.closed))];
        cells.forEach((s,j)=>text(cv,s,xs[j],y,41,j===3 ? BLUE : WHITE,widths[j],j?'right':'left'));
        if (share !== null) {
            cv.fillRect(754,y+16,228,6,LINE);
            cv.fillRect(754,y+16,228*share/100,6,BLUE);
        }
    });
    footer(cv,l('channelHint'));
}
function codes(cv,r,start,l,tr) {
    if (!r.faults || !r.faults.length) {
        text(cv,l(r.faults?'noCodes':'noMemory'),44,255,51,WHITE,1512);
        if (r.memoryIssue) text(cv,'19 02   ·   '+reason(r.memoryIssue,l),44,324,35,AMBER,1512);
    } else {
        r.faults.slice(start,start+5).forEach((f,i)=>{
            const y = 132+i*70;
            text(cv,f.code,44,y,35,f.active?HOT:WHITE,183,'left',true);
            text(cv,l(f.section),248,y,31,SILVER,294);
            text(cv,tr(f.label),568,y,32,WHITE,614);
            text(cv,tr(f.status),1556,y,30,f.active?HOT:SILVER,355,'right');
            if (i<4) row(cv,y+22);
        });
    }
    footer(cv,l('codesHint'));
}
function raw(cv,r,l) {
    const keys = Object.keys(r.raw).filter(d=>d!=='F150').concat(Object.keys(r.missing)).sort();
    const columns = Math.ceil(keys.length/6);
    const lines = Math.ceil(keys.length/columns);
    keys.forEach((d,i)=>{
        const x = 44+Math.floor(i/lines)*(1544/columns);
        const y = Math.round(97+(i%lines+0.5)*348/lines);
        const problem = r.missing[d], dense = columns === 4;
        text(cv,d,x,y,dense?31:38,problem?AMBER:MUTED,105);
        text(cv,problem ? reason(problem,l) : r.raw[d],x+(dense?114:210),y,
            dense?34:41,problem?AMBER:WHITE,dense?246:500);
    });
    footer(cv,l('rawHint')+'    ·    '+l('replies')+'   '+r.count+' / '+r.max,r.count<r.max);
}
function journal(cv,m,start,l) {
    if (!m.rows.length) {
        text(cv,l('empty'),44,223,46,WHITE,1512);
        text(cv,l('logEmpty'),44,291,34,SILVER,1512);
        return;
    }
    const xs = [44,536,784,1166,1556], widths = [265,185,208,358,366];
    [l('date'),l('angle'),l('errors'),'AKKS 1','AKKS 2'].forEach((s,i)=>{
        text(cv,s,xs[i],139,30,SILVER,widths[i],i?'right':'left');
    });
    m.rows.slice(start,start+4).forEach((entry,i)=>{
        const delta = compare(entry,m.rows[start+i+1]);
        const pair = c => number(c.open)+' / '+number(c.closed);
        row(cv,156+i*70);
        const cells = [when(entry.time),unit(entry.angle,m.lang,'°'),number(entry.faults),pair(delta[0]),pair(delta[1])];
        cells.forEach((s,j)=>text(cv,s,xs[j],203+i*70,36,WHITE,widths[j],j?'right':'left'));
    });
    footer(cv,l('logHint'));
}
function draw(cv,m) {
    const lang = m.lang || 'ru';
    const l = key => label(lang,key);
    const tr = value => translate(lang,value);
    const page = current(m), key = section(page), r = m.result;
    const titles = {errors:'faultTitle',counts:'count',older:'log',help:'guide'};
    let context = r ? when(r.time) : l('read');
    if (key === 'language') context = '';
    if (key === 'log' || key === 'older') context = m.rows.length>4 ? (key==='log'?'1 / 2':'2 / 2') : '';
    if (key === 'errors' && r.faults && r.faults.length>5) {
        context = (Number(page.slice(6))/5+1)+' / '+Math.ceil(r.faults.length/5);
    }
    if (key==='raw') context = 'DME8FF_R    ·    F150   '+r.index;
    if (m.demo) context = l('demo') + (context?'    '+context:'');
    cv.clear('#070B10');
    cv.gradientRect(0,0,1600,520,[[0,'#1B2634'],[0.55,'#0C131C'],[1,'#04070B']]);
    heading(cv,l(titles[key] || key),context);
    if (r && ['drives','counts','errors','raw'].indexOf(key)>=0) {
        const list = details(m), index = list.indexOf(page);
        const slot = 1512/list.length;
        cv.fillRect(44+slot*index,81,slot-6,5,ORANGE);
    }
    if (key==='summary') summary(cv,m,l,tr);
    if (key==='drives') drives(cv,r,l);
    if (key==='counts') counts(cv,r,l,lang);
    if (key==='errors') codes(cv,r,Number(page.slice(6)),l,tr);
    if (key==='raw') raw(cv,r,l);
    if (key==='log' || key==='older') journal(cv,m,key==='older'?4:0,l);
    if (key==='language' || key==='help') {
        (key==='language' ? names : [l('before'),l('after'),l('compare')]).forEach((line,i)=>{
            const y = 168+i*112;
            const active = key==='language' && languages[i]===lang;
            if (active) cv.fillRect(44,y-42,6,48,ORANGE);
            text(cv,line,79,y,40,WHITE,1270);
            if (active) text(cv,l('current'),1556,y,31,BLUE,202,'right');
            if (i<2) row(cv,y+33);
        });
        if (key==='help') footer(cv,l('readOnly'));
    }
    return cv;
}
module.exports = { draw };
