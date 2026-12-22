'use strict';
const { scan } = require('./diagnostics');
const { decode } = require('./faults');
const { history } = require('./history');

const LIMIT = 30000;
const BUTTONS = ['BTN_TOP','BTN_BOTTOM','BTN_BOTH'];
const SCOPES = ['upper','lower','both'];
const idle = 'Выберите секцию на стоянке. Приложение не двигает жалюзи.';
function pages(model) {
    const pages = ['summary'];
    if (model.result && model.result.scope === 'both') pages.push('counts');
    if (model.result) {
        const f = model.result.faults;
        for (let i=0; i < Math.max(1, f ? f.length : 0); i+=5) pages.push('errors'+i);
        pages.push('raw');
    }
    pages.push('log');
    if (model.rows.length > 4) pages.push('older');
    return pages;
}

function controller(ctx, transport, changed) {
    const book = history(ctx.dataDir);
    const model = { page:0, state:'idle', message:idle, result:null, rows:book.list(), progress:0 };
    let stopped = false, running = false, until = 0, cancelled = false, visible = false;
    let speed = null, speedTime = 0;
    function stationary() {
        const age = Date.now() - speedTime;
        return speed === 0 && age >= 0 && age < 6000;
    }
    const permit = () => running && visible && stationary() && !stopped && !cancelled && Date.now() < until;
    const link = transport(permit);
    function cancel(msg) {
        if (!running || cancelled) return;
        cancelled = true;
        model.state = 'error';
        model.message = msg;
        changed();
    }
    function onSpeed(v) {
        const value = v && typeof v === 'object' && !Array.isArray(v) ? v.speedVehicleCentreOfGravity : null;
        speed = Number.isFinite(value) && value >= 0 && value < 65535 ? value : null;
        speedTime = Date.now();
        if (speed !== 0) cancel('Чтение остановлено. Требуется стоянка и достоверная скорость.');
    }
    function visibility(show) {
        visible = show;
        if (!show) cancel('Чтение остановлено при выходе с экрана.');
        changed();
    }
    function panic(on) {
        stopped = on;
        if (on) cancel('Чтение прервано общей остановкой.');
    }
    function fail(msg) {
        model.page = 0;
        model.state = 'error';
        model.message = msg;
        model.result = null;
        changed();
    }
    async function run(scope) {
        if (running || !visible || SCOPES.indexOf(scope)<0) return;
        if (stopped) return fail('Включена общая остановка приложений.');
        if (!stationary()) return fail('Нужна стоянка и сигнал 0 км/ч. Подождите и повторите на парковке.');
        cancelled = false;
        running = true;
        model.state = 'busy';
        model.page = 0;
        model.progress = 0;
        model.result = null;
        model.scope = scope;
        model.total = scope === 'both' ? 23 : 4;
        model.message = 'Идёт чтение блока двигателя. Для отмены нажмите «Стоп».';
        until = Date.now() + LIMIT;
        const timer = setTimeout(() => cancel('Истекло время проверки. Данные не сохранены.'), LIMIT);
        changed();
        try {
            const result = await scan(async did => {
                if (!permit()) throw new Error('cancelled');
                const row = scope==='upper' ? 0x4AD2 : 0x4AD3;
                if (scope!=='both' && did!==0xF150 && did!==0x4AD0 && did!==row) return null;
                const reply = await link.read(did);
                model.progress++;
                changed();
                return reply;
            }, () => !permit());
            if (!result.supported) {
                return fail(result.raw.F150 ? 'Этот вариант DME не поддерживается. Опрос остановлен.' :
                    'Нет ответа DME. Проверьте зажигание и доступность диагностики.');
            }
            if (!permit()) throw new Error('cancelled');
            const records = decode(await link.readFaults());
            if (!permit()) throw new Error('cancelled');
            result.scope = scope;
            result.time = Date.now();
            result.faults = records && records.filter(x => scope==='both' || x.section===scope || x.section==='system');
            if (scope === 'lower') result.upper = {state:'unknown', issues:[]};
            if (scope === 'upper') result.lower = {state:'unknown', issues:[]};
            result.max = scope === 'both' ? 21 : 2;
            if (!result.count && !records) return fail('Профиль совпал, но данные жалюзи и ошибки недоступны.');
            model.state = 'done';
            model.result = result;
            const warnings = result.issues.slice();
            if (result.faults === null) warnings.push('Память ошибок недоступна');
            if (scope==='both' && result.count) {
                result.baseline = model.rows[0] || null;
                const saved = book.save(result);
                model.rows = book.list();
                if (!saved) warnings.push('Не удалось записать историю на диск');
            }
            model.message = warnings.length ? warnings.join(' · ') :
                'Показания DME на момент проверки. По ним нельзя подтвердить ход всех ламелей.';
        } catch (e) {
            if (!cancelled) fail(!stationary() ? 'Нет свежей скорости 0 км/ч. Чтение прервано.' :
                'Не удалось прочитать DME. Закройте другие диагностические приложения.');
        } finally {
            clearTimeout(timer);
            running = false;
            changed();
        }
    }
    function next() {
        if (running) { cancel('Чтение остановлено. Результаты не сохранены.'); return; }
        model.page = (model.page + 1) % pages(model).length;
        changed();
    }
    return {run, next, model, panic, visibility, onSpeed};
}

module.exports = { controller, pages, BUTTONS, SCOPES };
