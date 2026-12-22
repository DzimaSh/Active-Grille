'use strict';
const fs = require('fs');
const { Canvas } = require('../kit/runtime/canvas');
const cv = new Canvas(140,140);
cv.clear();
cv.card(3,3,134,134,30,[[0,'#193A5A'],[0.55,'#0B1C32'],[1,'#091423']]);
cv.strokeRoundRect(4,4,132,132,30,2,'#345773');
[18,73].forEach((x,i) => {
    cv.roundRect(x,36,49,44,12,'#DFEEF9');
    cv.roundRect(x+3,39,43,38,10,'#0B1F34');
    for(let n=0;n<4;n++)cv.line(x+10+n*9,45,x+12+9*n,71,4,n===1-i?'#75E9FF':'#40ABF7');
});
cv.roundRect(29,91,82,6,3,'#40ABF7');
cv.roundRect(36,102,68,5,2,'#75E9FF');
fs.writeFileSync('apps/active_grille/icon.png',cv.png(9));
