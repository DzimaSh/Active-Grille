'use strict';
const { pages } = require('./controller');
const { compare } = require('./history');

const WHITE = '#F3F8FF', ICE = '#78DAFF', ZINC = '#A5BED4', BLUE = '#309DFF';
const LINE = '#29425B', AMBER = '#FFC36C', RED = '#FF806B';
const names = {upper:'Верхние', lower:'Нижние', both:'Обе секции', system:'Система'};
const labels = {summary:'Обзор',counts:'Счётчики',errors:'Коды DME',log:'Журнал',older:'Журнал',raw:'Ответы DME'};
const pad = n => ('0'+n).slice(-2);
function when(ts) {
    const d = new Date(ts);
    return pad(d.getDate())+'.'+pad(d.getMonth()+1)+'  '+pad(d.getHours())+':'+pad(d.getMinutes());
}
const deg = n => Number.isFinite(n) ? String(n).replace('.',',')+'°' : '—';
const value = n => Number.isFinite(n) ? String(n) : '—';
function text(cv,s,x,y,size,c,max,align,bold) {
    const opts = {literal:true, font:bold?'bold':'label', align:align || 'left'};
    const w=cv.textWidth(s,size,opts);
    cv.text(s,x,y,w>max ? Math.floor(size*max/w) : size,c||WHITE,opts);
}

// A schematic, not an animation or a report of blade angle.
function fascia(cv,scope) {
    const hi = scope==='lower' ? '#3A566E' : ICE;
    const lo = scope==='upper' ? '#3A566E' : ICE;
    const mid=338;
    for(let side=-1;side<=1;side+=2) {
        const path = pts => pts.map(p => [mid+side*p[0],p[1]]);
        const stroke = (pts,t,col) => cv.polyline(path(pts),t,col);
        stroke([[0,117],[125,121],[216,144],[273,160],[291,177],[300,250],[294,338],[275,366],[198,375],[0,377]],3,'#496B89');
        stroke([[0,147],[98,149],[173,159],[242,172],[282,180]],3,'#426889');
        stroke([[103,121],[117,135],[112,148]],2,'#345271');
        cv.fill(path([[143,189],[275,176],[270,210],[245,227],[164,232]]),'#1C3954');
        stroke([[156,197],[172,217],[203,214],[213,202],[229,212],[255,208],[265,188]],5,WHITE);
        stroke([[158,195],[175,211],[197,209]],2,ICE);
        stroke([[274,240],[256,245],[199,258],[174,281],[206,339],[272,346],[282,288],[274,240]],3,'#355C7E');
        stroke([[270,249],[247,260],[208,268],[230,318],[254,318]],5,'#4C7697');
        const outline = [[6,177],[16,166],[105,168],[133,181],[140,198],[130,237],[113,252],[23,252],[11,240],[6,177]];
        cv.fill(path(outline),'#071421');
        stroke(outline,5,hi);
        for(let i=0;i<8;i++){
            const x=21+14*i;
            stroke([[x,179+(i===7?8:0)],[x+5-i,240-(i===7?5:0)]],5,hi);
        }
        stroke([[0,268],[140,269],[182,254]],2,LINE);
        stroke([[0,290],[132,290],[145,297],[167,344],[157,354],[0,354]],4,lo);
        for(let n=0;n<3;n++)stroke([[0,306+n*15],[134+n*6,306+n*15]],4,lo);
        stroke([[0,367],[164,366],[221,357]],2,'#3A6383');
    }
    text(cv,'Схема секций',mid,420,24,ZINC,520,'center');
}
function row(cv,y,key,r,selected) {
    const section = r && r[key];
    const faults = (r && r.faults || []).filter(f=>f.section===key);
    const warnings = section ? section.issues : [];
    const alert = warnings.length || faults.some(f=>f.active);
    const color = !selected ? '#66849F' : alert ? RED : ICE;
    const states = {open:'Открыты',closed:'Закрыты',unknown:'Позиция неизвестна',conflict:'Противоречие'};
    const title = key==='upper' ? 'Верхние жалюзи' : 'Нижние жалюзи';
    const state = !r ? '—' : !selected ? 'Пропущено' : states[section.state];
    text(cv,title,692,y,33,selected?WHITE:ZINC,410);
    text(cv,state,1554,y,35,section && section.state==='conflict' ? AMBER : color,405,'right');
    let note = 'Нажмите кнопку секции для чтения';
    if (r && !selected) note = 'Вне выбранной проверки';
    else if (r) {
        const desc = faults.length ? faults[0].code+' · '+faults[0].label+' · '+faults[0].status :
            r.faults===null ? 'Коды недоступны' : 'Известных кодов секции нет';
        note = warnings.length ? warnings.join(' · ') : desc;
    }
    text(cv,note,692,y+40,26,alert?AMBER:ZINC,859);
}
function summary(cv,m) {
    const r=m.result, scope = r ? r.scope : m.state==='busy'?m.scope:'both';
    fascia(cv,scope);
    row(cv,142,'upper',r,scope!=='lower');
    row(cv,268,'lower',r,scope!=='upper');
    cv.fillRect(692,207,860,2,LINE);
    cv.fillRect(692,334,860,2,LINE);
    const stats = [
        ['Угол DME', deg(r && r.angle)],
        ['Цель DME', deg(r && r.target)],
        ['Кодов', r && r.faults ? String(r.faults.length):'—'],
        ['Ответов', r ? r.count+' / '+r.max : '—']
    ];
    stats.forEach((v,i)=>{
        text(cv,v[0],692+i*224,375,24,ZINC,177);
        text(cv,v[1],692+i*224,421,36,i===2 && Number(v[1])? AMBER:WHITE,183,'left',true);
    });
}
function counts(cv,r) {
    text(cv, r.baseline?'Изменения с '+when(r.baseline.time):'Для сравнения нужна ещё одна проверка обеих секций',45,138,33,WHITE,1460);
    ['Канал DME','Открытий','Закрытий','Открытий всего','Закрытий всего'].forEach((s,i)=>text(cv,s,47+i*300,206,26,ZINC,270));
    compare(r,r.baseline).forEach((q,i)=>{
        const tup = r.counters[i];
        const sum = xs => xs.every(x=>Number.isInteger(x) && x<0xFFFFFFFF) ? xs.reduce((a,b)=>a+b,0):null;
        const change = n => n===null?'—':'+'+n;
        ['AKKS '+(i+1),change(q.open),change(q.closed),value(sum(tup.open)),value(sum(tup.closed))].forEach((s,j)=>{
            text(cv,s,47+j*300,281+i*83,38,j===1||j===2?ICE:WHITE,269,'left',true);
        });
        cv.fillRect(46,224+i*83,1507,2,LINE);
    });
    text(cv,'Сумма трёх диапазонов скорости. Прочерк означает неполные данные или сброс.',45,424,24,ZINC,1490);
}
function codes(cv,r,start) {
    if (!r.faults || !r.faults.length) {
        text(cv,r.faults?'Известных кодов по выборке нет':'Память ошибок недоступна',48,216,47,WHITE,1490);
        text(cv,'Отсутствие кодов не гарантирует, что ламели двигаются.',48,281,30,ZINC,1490);
        return;
    }
    r.faults.slice(start,start+5).forEach((f,i)=>{
        const y=135+i*67;
        text(cv,f.code,48,y,32,f.active?RED:ICE,193,'left',true);
        text(cv,names[f.section],254,y,28,WHITE,214);
        text(cv,f.label,479,y,28,WHITE,635);
        text(cv,f.status,1550,y,26,f.active?RED:ZINC,425,'right');
        cv.fillRect(48,y+21,1504,2,LINE);
    });
}
function raw(cv,r) {
    const ids=Object.keys(r.raw).sort();
    ids.forEach((d,i)=>{
        const x=44+Math.floor(i/6)*388,y=127+Math.floor(i%6)*55;
        text(cv,d,x,y,27,ZINC,116,'left',true);
        text(cv,r.raw[d],x+119,y,28,WHITE,238,'left',true);
    });
    if(r.count < r.max)text(cv,'Показаны только полученные значения, в HEX.',44,436,24,AMBER,1500);
}
function journal(cv,m,start) {
    if(!m.rows.length) {
        text(cv,'Нет сохранённых проверок',45,210,47,WHITE,1460);
        text(cv,'Выберите «Обе секции» перед поездкой, затем повторите на стоянке.',45,279,31,ZINC,1490);
        return;
    }
    ['Дата и время','Угол DME','Кодов','Канал 1  + / -','Канал 2  + / -'].forEach((s,i)=>text(cv,s,45+i*307,128,26,ZINC,292));
    m.rows.slice(start,start+4).forEach((entry,i)=>{
        const delta = compare(entry,m.rows[start+i+1]);
        const pair = c => value(c.open)+' / '+value(c.closed);
        cv.fillRect(45,150+i*71,1507,2,LINE);
        [when(entry.time),deg(entry.angle),value(entry.faults),pair(delta[0]),pair(delta[1])].forEach((s,j)=>{
            text(cv,s,45+j*307,196+i*71,32,j===0?WHITE:ICE,284);
        });
    });
}

function draw(cv,m) {
    cv.clear('#07111F');
    cv.gradientRect(0,0,1600,520,[[0,'#0C2139'],[0.52,'#081728'],[1,'#07111F']]);
    const list=pages(m), page=list[m.page]||'summary';
    const title=page.indexOf('errors')===0?'errors':page;
    const r=m.result;
    const sub = r ? names[r.scope]+'   /   '+when(r.time) : 'BMW X3   /   G01 LCI';
    cv.fillRect(42,27,6,30,BLUE);
    text(cv,labels[title],66,54,33,WHITE,271);
    text(cv,sub,358,53,25,ZINC,450);
    text(cv, m.demo?'ДЕМО':'ТОЛЬКО ЧТЕНИЕ',1375,52,24,m.demo?AMBER:ICE,420,'right');
    text(cv,(m.page+1)+' / '+list.length,1554,53,26,WHITE,144,'right',true);
    cv.fillRect(42,77,1512,2,LINE);
    if(page==='summary') summary(cv,m);
    else if(page==='counts') counts(cv,r);
    else if(page==='raw') raw(cv,r);
    else if(title==='errors') codes(cv,r,Number(page.slice(6)));
    else journal(cv,m,page==='older'?4:0);
    cv.fillRect(42,453,1512,2,LINE);
    if(m.state==='busy')cv.fillRect(42,451,1512*m.progress/m.total,5,ICE);
    let msg = m.message;
    if(page==='counts') msg='Счётчики не доказывают полный ход. Каналы 1 и 2 показаны без привязки к секциям.';
    if(page==='log'||page==='older')msg='Открытия / закрытия с прошлого замера. Последние 8 проверок обеих секций.';
    if(page==='raw') msg='Профиль DME8FF_R   /   0F25A2   ·   Идентификатор и ответ блока';
    if(title==='errors') msg='Показаны только известные коды жалюзи. Записи в памяти DME не изменяются.';
    const color = m.state==='error' ? AMBER : ZINC;
    cv.circle(52,487,6,m.state==='error'?AMBER:ICE);
    text(cv,msg,76,496,26,color,1460);
    return cv;
}
module.exports = { draw };
