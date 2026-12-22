'use strict';
const fs = require('fs');
const { Canvas } = require('../kit/runtime/canvas');
const cv = new Canvas(140,140);
cv.clear();
cv.card(3,3,134,134,30,[[0,'#313A46'],[0.55,'#121922'],[1,'#050608']]);
cv.strokeRoundRect(4,4,132,132,30,2,'#5E6570');
[18,73].forEach(x => {
    cv.roundRect(x,36,49,44,12,'#EFF3F7');
    cv.roundRect(x+3,39,43,38,10,'#06090D');
    for(let n=0;n<4;n++)cv.line(x+10+n*9,45,x+12+9*n,71,4,'#B9C1CB');
});
cv.roundRect(29,91,82,6,3,'#FF4550');
cv.roundRect(36,102,68,5,2,'#D91D37');
fs.writeFileSync('apps/active_grille/icon.png',cv.png(9));
