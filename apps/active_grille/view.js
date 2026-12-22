'use strict';
const { compare } = require('./history');
const { label, names, languages } = require('./labels');
const { translate } = require('./messages');
const { current, section } = require('./navigation');

const WHITE = '#F8FAFF', SILVER = '#C2CBD6', MUTED = '#9CA9BA', LINE = '#364150';
const RED = '#F13449', AMBER = '#FFC05D', HOT = '#FF7564';
const pad = n => ('0'+n).slice(-2);
const number = n => Number.isFinite(n) ? String(n) : '—';
function when(ts) {
    const d = new Date(ts);
    return pad(d.getDate())+'.'+pad(d.getMonth()+1)+'   '+pad(d.getHours())+':'+pad(d.getMinutes());
}
function degrees(value,lang) {
    if (!Number.isFinite(value)) return '—';
    const valueText = String(value);
    return (lang === 'en' ? valueText : valueText.replace('.',','))+'°';
}
function text(cv,s,x,y,size,color,width,align,bold) {
    const opts = {literal:true, font:bold?'bold':'label', align:align || 'left'};
    const w = cv.textWidth(s,size,opts);
    cv.text(s,x,y,w > width ? Math.floor(size*width/w) : size,color || WHITE,opts);
}
function row(cv,y) { cv.fillRect(48,y,1504,2,LINE); }
function heading(cv,title,context) {
    text(cv,title,48,57,40,WHITE,970);
    if (context) text(cv,context,1552,55,29,SILVER,510,'right');
    cv.fillRect(48,80,1504,2,'#909DAC');
    cv.fillRect(48,78,105,5,RED);
}
function footer(cv,s,alert) {
    text(cv,s,48,493,29,alert ? AMBER : SILVER,1504);
}
function status(cv,m,k,x,l,tr) {
    const r = m.result;
    const selected = !r || r.scope === 'both' || r.scope === k;
    const item = r && r[k];
    const faults = (r && r.faults || []).filter(f=>f.section===k);
    const fault = faults.find(f=>f.active) || faults[0];
    const warnings = item && item.issues;
    const alert = selected && ((warnings && warnings.length) || (fault && fault.active));
    const state = !r ? '—' : !selected ? l('skipped') : l(item.state);
    text(cv,l(k),x,139,33,SILVER,705);
    text(cv,state,x,207,50,!selected ? MUTED : (item && item.state==='conflict' ? AMBER : WHITE),710);
    if (r && selected) {
        let note = r.faults ? l('noFaults') : l('noMemory');
        if (fault) note = tr(fault.label)+' · '+tr(fault.status);
        if (warnings.length) note = tr(warnings.join(' · '));
        text(cv,note,x,256,28,alert ? HOT : (fault || !r.faults ? AMBER : MUTED),710);
    }
}
function summary(cv,m,l,tr) {
    const r = m.result;
    status(cv,m,'upper',48,l,tr);
    status(cv,m,'lower',850,l,tr);
    cv.fillRect(800,116,2,145,LINE);
    row(cv,293);
    const metrics = [
        [l('angle'),degrees(r && r.angle,m.lang)],
        [l('target'),degrees(r && r.target,m.lang)],
        [l('errors'),number(r && r.faults && r.faults.length)]
    ];
    metrics.forEach((p,i)=>{
        const x = [48,584,1120][i];
        text(cv,p[0],x,346,30,SILVER,432);
        text(cv,p[1],x,409,49,i===2 && Number(p[1]) ? AMBER : WHITE,432,'left',true);
    });
    row(cv,443);
    const busy = m.state === 'busy', failed = m.state === 'error';
    if (busy) cv.fillRect(48,442,1504*m.progress/m.total,4,RED);
    let note = l('ready')+' '+l('noTravel');
    if (failed) note = tr(m.message);
    if (busy) note = l('wait')+'   '+m.progress+' / '+m.total;
    if (r) {
        note = tr(m.message);
        if (r.count < r.max) note = l('replies')+' '+r.count+' / '+r.max+'    '+note;
    }
    if (m.languageFailed && !failed && !busy) {
        note = r ? note+'    '+l('failed') : l('failed');
    }
    footer(cv,note,failed || m.languageFailed || (r && (r.issues.length || !r.faults)));
}
function counts(cv,r,l) {
    const since = r.baseline ? l('since')+' '+when(r.baseline.time) : l('first');
    text(cv,since,48,145,34,WHITE,1504);
    const xs = [48,528,828,1190,1552];
    ['channel','opened','closedCount','allOpened','allClosed'].forEach((key,i)=>{
        text(cv,l(key),xs[i],217,28,SILVER,265,i?'right':'left');
    });
    const sum = xs => xs.every(x=>Number.isInteger(x) && x<0xFFFFFFFF) ? xs.reduce((a,b)=>a+b,0) : null;
    const delta = n => n===null ? '—' : '+'+n;
    compare(r,r.baseline).forEach((d,i)=>{
        const c = r.counters[i];
        row(cv,239+94*i);
        const cells = ['AKKS '+(i+1),delta(d.open),delta(d.closed),number(sum(c.open)),number(sum(c.closed))];
        cells.forEach((s,j)=>text(cv,s,xs[j],300+i*94,40,WHITE,258,j?'right':'left'));
    });
    footer(cv,l('channelHint'));
}
function codes(cv,r,start,l,tr) {
    if (!r.faults || !r.faults.length) {
        text(cv,l(r.faults?'noCodes':'noMemory'),48,223,43,WHITE,1504);
        text(cv,l('noProof'),48,291,32,SILVER,1504);
    } else {
        r.faults.slice(start,start+5).forEach((f,i)=>{
            const y = 138+i*69;
            text(cv,f.code,48,y,33,f.active?HOT:WHITE,183,'left',true);
            text(cv,l(f.section),248,y,29,SILVER,294);
            text(cv,tr(f.label),568,y,30,WHITE,609);
            text(cv,tr(f.status),1552,y,27,f.active?HOT:SILVER,355,'right');
            row(cv,y+22);
        });
    }
    footer(cv,l('codesHint'));
}
function raw(cv,r,l) {
    Object.keys(r.raw).sort().forEach((d,i)=>{
        const x = 48+Math.floor(i/6)*385, y = 143+(i%6)*55;
        text(cv,d,x,y,27,MUTED,105);
        text(cv,r.raw[d],x+114,y,29,WHITE,230);
    });
    row(cv,443);
    footer(cv,l('rawHint')+'    '+l('replies')+'   '+r.count+' / '+r.max,r.count<r.max);
}
function journal(cv,m,start,l) {
    if (!m.rows.length) {
        text(cv,l('empty'),48,223,43,WHITE,1504);
        text(cv,l('logEmpty'),48,291,31,SILVER,1504);
        return;
    }
    const xs = [48,560,843,1204,1552];
    [l('date'),l('angle'),l('errors'),'AKKS 1','AKKS 2'].forEach((s,i)=>{
        text(cv,s,xs[i],141,28,SILVER,264,i?'right':'left');
    });
    m.rows.slice(start,start+4).forEach((entry,i)=>{
        const delta = compare(entry,m.rows[start+i+1]);
        const pair = c => number(c.open)+' / '+number(c.closed);
        row(cv,163+i*72);
        const cells = [when(entry.time),degrees(entry.angle,m.lang),number(entry.faults),pair(delta[0]),pair(delta[1])];
        cells.forEach((s,j)=>text(cv,s,xs[j],211+i*72,33,WHITE,280,j?'right':'left'));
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
    if (key === 'raw') context = 'DME8FF_R   /   0F25A2';
    if (m.demo) context = l('demo') + (context?'    '+context:'');
    cv.clear('#05080C');
    cv.gradientRect(0,0,1600,520,[[0,'#131A23'],[0.65,'#090E15'],[1,'#04070B']]);
    heading(cv,l(titles[key] || key),context);
    if (key==='summary') summary(cv,m,l,tr);
    if (key==='counts') counts(cv,r,l);
    if (key==='errors') codes(cv,r,Number(page.slice(6)),l,tr);
    if (key==='raw') raw(cv,r,l);
    if (key==='log' || key==='older') journal(cv,m,key==='older'?4:0,l);
    if (key==='language' || key==='help') {
        (key==='language' ? names : [l('before'),l('after'),l('compare')]).forEach((line,i)=>{
            const y = 168+i*112;
            const active = key==='language' && languages[i]===lang;
            if (active) cv.fillRect(48,y-42,6,48,RED);
            text(cv,line,79,y,40,WHITE,1270);
            if (active) text(cv,l('current'),1552,y,29,SILVER,202,'right');
            if(i<2) row(cv,y+38);
        });
        if (key==='help') footer(cv,l('noTravel'));
    }
    return cv;
}
module.exports = { draw };
