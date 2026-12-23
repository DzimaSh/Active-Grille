'use strict';

// Exact DME8FF_R grille DTCs only. Nearby codes can refer to the exhaust flap.
// In the two-channel entries, AKKS 1 is marked OKE and AKKS 2 is marked UKE.
const grille = new Map();
function group(section, label, codes) {
    for (const code of codes) grille.set(code, { section, label });
}

group('upper', 'Питание привода', [0x138201, 0x138202]);
group('upper', 'Отклонение положения', [0x138208, 0x138209, 0x138222, 0x13822B]);
group('upper', 'Блокировка', [0x138207, 0x21B043]);
group('upper', 'Обледенение', [0x21B044]);
group('upper', 'Превышен ход', [0x13820C]);
group('upper', 'Электроника привода', [0x13820D, 0x21B047]);
group('upper', 'Обрыв цепи привода', [0x13820F]);
group('upper', 'Замыкание привода на плюс', [0x138211]);
group('upper', 'Замыкание привода на массу', [0x138213]);
group('upper', 'Датчик положения', [0x138218]);
group('upper', 'Обрыв цепи датчика', [0x13821A]);
group('upper', 'Замыкание датчика на плюс', [0x13821C]);
group('upper', 'Замыкание датчика на массу', [0x13821E]);
group('upper', 'Недостоверное положение', [0x13822D]);
group('upper', 'Перегрев привода', [0x138301, 0x138302, 0x21B048]);
group('upper', 'Электрическая ошибка', [0x138401, 0x138402]);
group('upper', 'Не найден нижний упор', [0x138501, 0x138802]);
group('upper', 'Не найден верхний упор', [0x138601, 0x138803]);
group('upper', 'Верхний упор достигнут рано', [0x138701]);
group('upper', 'Аварийный режим', [0x21B049]);
group('upper', 'Высокое напряжение', [0x21B04E]);
group('upper', 'Низкое напряжение', [0x21B04F]);
group('upper', 'Датчик Холла', [0x21B050]);
group('upper', 'Направление вращения', [0x21B051]);
group('upper', 'Внутренняя связь', [0x21B055]);

group('lower', 'Отклонение положения', [0x138203, 0x138204, 0x138221, 0x13822A]);
group('lower', 'Блокировка', [0x138206, 0x21B042]);
group('lower', 'Блокировка при обучении', [0x13820A, 0x13820B]);
group('lower', 'Электроника привода', [0x13820E, 0x21B04A]);
group('lower', 'Обрыв цепи привода', [0x138210, 0x138904, 0x138B04]);
group('lower', 'Замыкание привода на плюс', [0x138212, 0x138901, 0x138B01]);
group('lower', 'Замыкание привода на массу', [0x138214, 0x138902, 0x138B02]);
group('lower', 'Сбой защиты', [0x138215]);
group('lower', 'Сработала защита', [0x138216]);
group('lower', 'Нет связи по LIN', [0x138217, 0x32B400, 0xCD9204]);
group('lower', 'Датчик положения', [0x138219]);
group('lower', 'Обрыв цепи датчика', [0x13821B]);
group('lower', 'Замыкание датчика на плюс', [0x13821D]);
group('lower', 'Замыкание датчика на массу', [0x13821F]);
group('lower', 'Обледенение', [0x138223]);
group('lower', 'Не найден нижний упор', [0x138224]);
group('lower', 'Не найден верхний упор', [0x138225]);
group('lower', 'Сбой связи с приводом', [0x13822C, 0x21B045]);
group('lower', 'Недостоверное положение', [0x13822E]);
group('lower', 'Превышен ход', [0x21B046]);
group('lower', 'Перегрев привода', [0x21B04B]);
group('lower', 'Датчик Холла', [0x21B04C]);
group('lower', 'Аварийный режим', [0x21B04D]);
group('lower', 'Высокое напряжение', [0x21B052]);
group('lower', 'Низкое напряжение', [0x21B053]);
group('lower', 'Направление вращения', [0x21B054]);
group('lower', 'Внутренняя связь', [0x21B056]);
group('lower', 'Нет обновлений по LIN', [0x32B700]);
group('lower', 'Нет данных диагностики LIN', [0x32B800]);

group('system', 'Отклонение положения', [0x138205]);
group('system', 'Электрическая ошибка', [0x138220, 0x138229]);
group('system', 'Перегрев', [0x138226]);
group('system', 'Питание', [0x138227, 0x21B02E]);
group('system', 'Неверный вариант системы', [0x138228]);
group('system', 'Электроника привода', [0x21B02A]);
group('system', 'Обрыв цепи привода', [0x21B02B]);
group('system', 'Замыкание привода на плюс', [0x21B02C]);
group('system', 'Замыкание привода на массу', [0x21B02D]);
group('system', 'Сработала защита', [0x21B02F]);
group('system', 'Сбой защиты', [0x21B030]);
group('system', 'Нет сигнала температуры', [0x21B032]);
group('system', 'Недостоверная температура', [0x21B033, 0x21B034]);
group('system', 'Перегрев электроники', [0x21B035]);
group('system', 'Низкая температура схемы', [0x21B036]);
group('system', 'Перегрев мотора привода', [0x21B038]);
group('system', 'Нагрев мотора привода', [0x21B03A]);
group('system', 'Недостоверное напряжение', [0x21B03B]);
group('system', 'Высокое напряжение', [0x21B03C]);
group('system', 'Датчик положения', [0x21B03D]);
group('system', 'Обрыв цепи датчика', [0x21B03E]);
group('system', 'Замыкание датчика на плюс', [0x21B03F]);
group('system', 'Замыкание датчика на массу', [0x21B040]);
group('system', 'Низкое напряжение', [0x21B041]);
group('system', 'Общая ошибка жалюзи', [0x21B057]);
group('system', 'Сбой связи', [0xCD8D10]);
group('system', 'Нет связи по LIN', [0xCD8D24, 0xCD9203]);
group('system', 'Нет обновлений по LIN', [0xCD9013]);
group('system', 'Нет данных диагностики LIN', [0xCD9014]);

function statusText(flags) {
    if (flags & 0x01) return 'активна';
    if (flags & 0x02) return 'была в этом цикле';
    if (flags & 0x08) return 'сохранена';
    if (flags & 0x04) return 'ожидает подтверждения';
    return 'была после сброса';
}

function isByte(value) {
    return Number.isInteger(value) && value >= 0 && value <= 255;
}

// Accept a complete 59 02 response: availability mask, then 3-byte DTC + status.
// Keep only evidence of failure. Bits 4 and 6 are readiness and bit 7 requests
// an indicator. Only bit 0 (testFailed) establishes an active fault.
function decode(uds) {
    if ((!Array.isArray(uds) && !(uds instanceof Uint8Array)) ||
        uds.length < 3 || (uds.length - 3) % 4 !== 0 ||
        uds[0] !== 0x59 || uds[1] !== 0x02 || !isByte(uds[2])) return null;

    const mask = uds[2] & 0x2F;
    const selected = new Map();
    for (let i = 3; i < uds.length; i += 4) {
        if (!isByte(uds[i]) || !isByte(uds[i + 1]) ||
            !isByte(uds[i + 2]) || !isByte(uds[i + 3])) return null;
        const id = (uds[i] << 16) | (uds[i + 1] << 8) | uds[i + 2];
        const flags = uds[i + 3] & mask;
        if (flags && grille.has(id)) selected.set(id, (selected.get(id) || 0) | flags);
    }

    const result = [];
    for (const [id, flags] of selected) {
        const { section, label } = grille.get(id);
        result.push({
            code: id.toString(16).toUpperCase(),
            section,
            active: Boolean(flags & 0x01),
            label,
            status: statusText(flags),
        });
    }
    // Keep ECU order within each group, including on older JS runtimes.
    return result.filter(f => f.active).concat(result.filter(f => !f.active));
}

module.exports = { decode };
