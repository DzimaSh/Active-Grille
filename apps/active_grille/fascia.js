'use strict';

// Front elevation. Accent marks the selected intake, never an inferred blade angle.
// Built from the same primitives for both the RHMI software canvas and the renderer.
function fascia(cv, x, y, scale, scope) {
    const upper = scope !== 'lower', lower = scope !== 'upper';
    const black = '#030609', edge = '#526175', light = '#B8C6D7', orange = '#FF8950';
    for (const side of [-1, 1]) {
        const points = pts => pts.map(p => [x + side*p[0]*scale, y + p[1]*scale]);
        const path = (pts,w,c) => cv.polyline(points(pts),w*scale,c);
        const plate = (pts,c) => cv.quad(points(pts),c);
        // Bonnet, shoulder, bumper and running lights.
        path([[0,-62],[97,-61],[152,-55],[210,-44],[228,-32],[236,0],[232,52],[222,64],[160,69],[0,71]],3,edge);
        path([[30,-66],[57,-73],[115,-80],[162,-79],[188,-70],[215,-49]],2,edge);
        path([[38,-55],[100,-53],[165,-46],[210,-39]],2,light);
        plate([[124,-31],[222,-29],[209,1],[147,5]],black);
        path([[127,-29],[177,-33],[219,-29],[208,0],[144,5],[127,-15]],3,edge);
        path([[138,-19],[151,-5],[167,-6],[174,-16]],5,'#DEEEFF');
        path([[179,-20],[189,-9],[201,-10],[210,-22]],5,'#DEEEFF');
        path([[130,9],[185,13],[219,8]],2,edge);
        plate([[133,29],[214,19],[208,53],[166,55]],black);
        path([[133,29],[214,19],[208,53],[166,55]],3,edge);
        path([[160,33],[199,29],[195,43],[172,44]],2,edge);
        // Upper split grille with inset metal ribs.
        const rim = [[5,-29],[12,-39],[106,-37],[119,-28],[111,5],[99,14],[18,14],[7,4],[5,-29]];
        plate([[8,-35],[115,-33],[104,12],[12,12]],black);
        path(rim,6,upper ? '#713C2C' : edge);
        path(rim,3,upper ? orange : light);
        for (let i=0; i<8; i++) {
            const a = 19 + 12*i;
            path([[a,-29],[a+2-i,6]],4,upper ? '#AE5835' : '#354253');
            path([[a,-29],[a+2-i,6]],1.5,upper ? '#FFAA67' : '#8794A5');
        }
        // Lower intake, continuous across the centreline.
        plate([[0,30],[103,30],[130,58],[0,58]], black);
        const lip = [[0,30],[103,30],[131,58],[0,58]];
        path(lip,6,lower ? '#713C2C' : edge);
        path(lip,3,lower ? orange : light);
        for (let i=0; i<2; i++) path([[0,40+i*8],[101+8*i,40+i*8]],3,lower ? '#E77D46' : edge);
    }
}
module.exports = { fascia };
