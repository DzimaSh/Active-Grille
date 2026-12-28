'use strict';

// Cross-section of the pair of upper intakes. The left housing is mirrored
// about the centre. Unknown states have no painted slats.
const rim = [[0, 0], [4, -10], [12, -14], [35, -16], [171, -16], [202, -12],
    [219, -5], [227, 6], [229, 19], [216, 79], [211, 91], [202, 99], [191, 103],
    [48, 113], [27, 112], [15, 105], [10, 94]];

function housing(cv, side, row, color) {
    function outline(scale, dy) {
        return rim.map(p => [317 + side * (122 + scale * (p[0] - 114)), 155 + (p[1] - 46) * scale + 46 + dy]);
    }
    cv.fill(outline(1.09, 6), '#05090e');
    cv.fill(outline(1.04, 0), '#53667b');
    cv.fill(outline(1.02, 0), '#b9cada');
    cv.fill(outline(1, 2), '#1f3142');
    cv.fill(outline(.96, 3), '#050b13');
    cv.polyline(outline(1.015, 0).slice(1, 7), 2, '#edf6ff');
    if (!['open', 'closed'].includes(row.state)) return;
    const wide = row.state === 'closed';
    for (let i = 0; i < 10; i++) {
        const x = 317 + side * (33 + i * 19.8);
        const y = 151 + Math.max(0, i - 7) * 3;
        const h = 106 - 1.4 * i - Math.max(0, i - 7) * 5;
        const w = wide ? 18 : 6;
        cv.card(x - w / 2, y, w, h, 2, [[0, color], [.48, wide ? '#385675' : '#2c7793'], [1, '#11253b']]);
        cv.fillRect(x - w / 2, y + 3, 1.7, h - 6, color);
    }
}

function grille(cv, upper, lower, topColor, bottomColor) {
    housing(cv, -1, upper, topColor);
    housing(cv, 1, upper, topColor);
    const frame = [[121, 320], [513, 320], [522, 323], [534, 340], [562, 402],
        [561, 410], [553, 414], [81, 414], [73, 410], [72, 402], [100, 340], [112, 323]];
    cv.fill(frame, '#0a121b');
    cv.polyline(frame.concat([frame[0]]), 5, '#657d96');
    cv.line(120, 319, 514, 319, 2, '#c7d7e9');
    if (['open', 'closed'].includes(lower.state)) {
        const h = lower.state === 'closed' ? 16 : 5;
        for (let j = 0; j < 4; j++) {
            const x = 117 - j * 9;
            cv.card(x, 337 + j * 18 - h / 2, 634 - 2 * x, h, 2,
                [[0, bottomColor], [.45, '#365373'], [1, '#17293e']]);
        }
        for (let i = -2; i <= 2; i++) cv.fillRect(314 + 82 * i, 325, 6, 84, '#0c1826');
    }
    for (const pair of [[upper, 199, 558, topColor], [lower, 365, 539, bottomColor]]) {
        const [row, y, x, color] = pair;
        if (row.state === 'unknown' || row.state === 'conflict' || row.state === 'mixed') {
            const mark = row.state === 'conflict' ? '!' : '?';
            const centers = y === 199 ? [195, 439] : [317];
            centers.forEach(cx => cv.text(mark, cx, y + 16, 48, color, { align: 'center' }));
        }
        cv.line(x, y, 657, y, 2, color);
        cv.circle(x, y, 10, '#0b1521');
        cv.circle(x, y, 6, color);
        cv.circle(657, y, 3, color);
    }
}

module.exports = { grille };
