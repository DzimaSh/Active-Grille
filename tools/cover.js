'use strict';
// A schematic grille for the repository header, independent of any body style.
const fs = require('node:fs');
const { Canvas } = require('../kit/runtime/canvas');
const cv = new Canvas(1600,430);
cv.gradientRect(0,0,1600,430,[[0,'#0E141C'],[0.62,'#030508'],[1,'#010204']]);
cv.text('BMW',84,123,33,'#E7EFFB',{font:'label',literal:true,spacing:4});
cv.fillRect(196,97,2,27,'#667281');
cv.text('iDrive 7',225,123,33,'#BBC5D1',{font:'label',literal:true,spacing:2});
cv.text('Active Grille',77,265,118,'#F9FAFC',{font:'bold',literal:true});
cv.fillRect(85,322,625,2,'#47505B');
cv.fillRect(85,320,105,6,'#EE3245');

const chrome = [[0,'#687483'],[0.03,'#FFFFFF'],[0.12,'#929AA5'],[0.38,'#3A4350'],
    [0.61,'#69727C'],[0.88,'#DFE4E9'],[1,'#4C555F']];
function shade(stops,t) {
    const index = Math.max(1,stops.findIndex(s=>s[0]>=t));
    const [a,c] = stops[index-1], [b,d] = stops[index];
    const value = (v,i)=>parseInt(v.slice(i,i+2),16);
    return [1,3,5].map(i=>Math.round(value(c,i)+(value(d,i)-value(c,i))*(t-a)/(b-a))).concat(255);
}
function profile(t) {
    // Smooth corners and a small taper near the base.
    return Math.pow(Math.max(0,1-Math.pow(Math.abs(2*t-1),3.7)),1/4.4);
}
for (const side of [-1,1]) {
    const pos = (a,b) => side>0 ? 1166+a : 1166-b;
    const rect = (a,b,y,color) => cv.fillRect(pos(a,b),y,b-a,1,color);
    for(let i=0;i<230;i++) {
        const t=i/229, y=99+i, half=profile(t)*(174-19*t), mid=182-11*t;
        rect(mid-half,mid+half,y,shade(chrome,t));
        if (i<13 || i>=217) continue;
        const inner=profile((i-13)/203)*(160-19*t);
        rect(mid-inner,mid+inner,y,'#030406');
        for(let n=0;n<9;n++) {
            const x=mid+(n-4)*(34-4*t);
            const slat = (a,b,color) => {
                const start=Math.max(mid-inner,x+a), end=Math.min(mid+inner,x+b);
                if (end>start) rect(start,end,y,color);
            };
            const face=shade([[0,'#131B25'],[0.17,'#5C6979'],[0.54,'#2E3844'],[1,'#10151D']],t);
            slat(-8,8,'#111720');
            slat(-7,2,face);
            slat(2,3,face.map(v=>Math.min(255,Math.round(v*1.65))));
        }
    }
}
fs.writeFileSync('docs/cover.png',cv.png(9));
