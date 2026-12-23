'use strict';
const { scan, MAX_READS, rejection, comparePositions } = require('./diagnostics');
const { decode } = require('./faults');
const { history } = require('./history');
const { session, routineId } = require('./routine');

const LIMIT = 30000; // one scan or one explicitly requested drive test
const FULL_INTERVAL = 30000, POLL_DELAY = 250, RETRY_DELAY = 5000, FRESH = 6000;
function pages(model) {
    const pages = ['summary'];
    if (model.result) {
        pages.push('drives','counts');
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
    const model = { page:0, state:'idle', parked:false, moving:false, message:'', live:null, result:null, rows:book.list(), progress:0,
        startBlock:'noIgnition', get startReady() { return this.startBlock === null; } };
    let stopped = false, visible = false, closed = false, automatic = false;
    let speed = null, speedTime = 0, speedTimer, nextTimer, staleTimer;
    const conditions = new Map();
    let rpm, powerTimer;
    let task = null, saved = false, unsupported = false, denied = {};
    let previous = null, baseline;
    function freshSpeed() {
        const age = Date.now() - speedTime;
        return speed !== null && age >= 0 && age < FRESH;
    }
    function stationary() { return speed === 0 && freshSpeed(); }
    // Both VehicleCondition copies can be present. Accept a single valid
    // copy, but never let a newer "7" mask a conflicting state on the other.
    // Stopped (including auto stop/start) is not sufficient on its own.
    function powerIssue(now = Date.now()) {
        const fresh = sample => sample && now >= sample.time && now - sample.time < FRESH;
        const states = Array.from(conditions.values()).filter(fresh);
        if (!states.length) return 'noIgnition';
        if (fresh(rpm) && rpm.value !== 0) return 'motorRunning';
        if (states.some(s=>s.value !== 7)) return 'ignitionOnly';
        if (!fresh(rpm)) return 'noRpm';
        return null;
    }
    function guardPower() {
        clearTimeout(powerTimer);
        const now = Date.now(), reason = stopped ? 'paused' : powerIssue(now);
        if (reason && task && task.test) interrupt('',reason);
        if (reason !== model.startBlock) {
            model.startBlock = reason;
            if (model.overlay === 'confirm' || model.live) changed();
        }
        if (closed || stopped || !visible || (!automatic && !(task && task.test))) return;
        const expires = Array.from(conditions.values()).concat(rpm)
            .filter(s=>s && s.time <= now && s.time + FRESH > now)
            .map(s=>s.time + FRESH);
        if (expires.length) powerTimer = setTimeout(guardPower,Math.min(...expires)-now);
    }
    // A delayed sample may arrive before the expiry timer gets CPU time.
    // A running test must still stop if the previous permission expired.
    function checkPreviousPower() {
        if (!task || !task.test || task.cancelled) return;
        const reason = powerIssue();
        if (reason) interrupt('',reason);
    }
    function onCondition(field,value) {
        if (closed) return;
        checkPreviousPower();
        if (!field) conditions.clear();
        else if (Number.isInteger(value) && value >= 1 && value <= 12) conditions.set(field,{value,time:Date.now()});
        else conditions.delete(field);
        guardPower();
    }
    function onRpm(v) {
        if (closed) return;
        checkPreviousPower();
        const value = v && typeof v === 'object' && !Array.isArray(v) ? v.actualValueRPMEngineCrankshaft : null;
        rpm = Number.isFinite(value) && value >= 0 && value < 65535 ? {value,time:Date.now()} : null;
        guardPower();
    }
    function allowed(job) {
        // Only passive automatic reads are independent of vehicle speed.
        // The routine checks this again inside the native dispatch queue.
        if (!job || job !== task || job.cancelled || job.draining || !visible || stopped || closed) return false;
        if (job.test) checkPreviousPower();
        return !job.cancelled && (job.auto || stationary()) && Date.now() < job.until;
    }
    const permit = (kind,op) => kind === undefined ? !!allowed(task) :
        !!(task && task.test && task.test.allows(kind,op));
    const link = transport(permit);

    // Keep the user's view stable if an updated fault count moves its page.
    function setResult(result) {
        const page = pages(model)[model.page] || 'summary';
        model.result = result;
        const list = pages(model);
        const index = list.indexOf(page);
        model.page = index !== -1 ? index :
            result && page.indexOf('errors') === 0 ? list.indexOf('errors0') : 0;
    }
    function invalidate(phase) {
        clearTimeout(staleTimer);
        previous = null;
        if (!model.result && !model.sample && model.auto === phase) return;
        model.sample = null;
        model.message = '';
        setResult(null);
        model.auto = phase;
        changed();
    }
    function interrupt(msg,reason) {
        if (!task || task.cancelled) return;
        task.cancelled = true;
        if (task.test) task.test.cancel(reason || 'stopped');
        else if (!task.auto) {
            model.state = 'error';
            model.message = msg;
            changed();
        }
    }
    function guardSpeed() {
        clearTimeout(speedTimer);
        const fresh = freshSpeed();
        model.parked = fresh && speed === 0;
        model.moving = fresh && speed > 0;
        if ((automatic || (task && task.test)) && !closed && fresh) {
            speedTimer = setTimeout(() => onSpeed(null), FRESH - (Date.now()-speedTime));
        }
    }
    function onSpeed(v) {
        const value = v && typeof v === 'object' && !Array.isArray(v) ? v.speedVehicleCentreOfGravity : null;
        const expired = speed === 0 && !stationary();
        const wasParked = model.parked, wasMoving = model.moving;
        speed = Number.isFinite(value) && value >= 0 && value < 65535 ? value : null;
        speedTime = Date.now();
        guardSpeed();
        if (expired || speed !== 0) {
            disarm();
            if (task && !task.auto) interrupt('Чтение остановлено. Требуется стоянка и достоверная скорость.', 'speedLost');
        }
        sync();
        if (expired || wasParked !== model.parked || wasMoving !== model.moving) changed();
    }
    function visibility(show, shown = show) {
        visible = show;
        if (!show) {
            interrupt('Чтение остановлено при выходе с экрана.');
            disarm();
            if (!shown) {
                saved = unsupported = false;
                baseline = undefined;
                if (task && task.test) task.dismiss = true;
                else model.live = null;
                model.page = 0;
                model.overlay = null;
                denied = {};
            }
        }
        guardSpeed();
        guardPower();
        sync();
        changed();
    }
    function panic(on) {
        stopped = on;
        if (on) {
            interrupt('Чтение прервано общей остановкой.');
            disarm();
        }
        guardPower();
        sync();
    }
    function shutdown() {
        closed = true;
        clearTimeout(speedTimer);
        clearTimeout(powerTimer);
        panic(true);
        return task && task.test && task.promise;
    }
    function disarm() {
        if (model.overlay === 'confirm' || model.overlay === 'test') {
            model.overlay = null;
            model.selection = null;
        }
    }
    function pauseReason() {
        if (closed || stopped || !visible) return 'paused';
        if (model.stopUnknown) return 'stopUnknown';
        if (unsupported) return 'profileError';
        if (model.overlay === 'test' || model.overlay === 'confirm' || (task && task.test)) return 'paused';
        return null;
    }
    // One timer after completion, never a setInterval. A late reply cannot
    // restart polling when the application is hidden or a test was selected.
    function sync() {
        if (!automatic) return;
        const phase = pauseReason();
        if (phase) {
            clearTimeout(nextTimer);
            nextTimer = null;
            if (task && task.auto) interrupt();
            return invalidate(phase);
        }
        if (task || nextTimer) return;
        if (!model.sample) invalidate('reading');
        const age = model.result ? Date.now()-model.result.time : Infinity;
        begin(age < 0 || age >= FULL_INTERVAL ? 'both' : 'monitor',true);
    }
    function start() {
        automatic = true;
        guardSpeed();
        guardPower();
        sync();
    }
    function fail(job,msg,detail) {
        if (job.auto) {
            job.delay = RETRY_DELAY;
            invalidate(unsupported ? 'profileError' : 'offline');
            if (detail && detail.problem && detail.problem.code === '21') {
                model.message = 'Блок двигателя занят. Повторяем подключение.';
            }
            return;
        }
        model.failure = detail || null;
        model.page = 0;
        model.state = 'error';
        model.message = msg;
        model.result = null;
        changed();
    }

    async function read(job,mode) {
        const full = mode === 'both';
        const expected = job.auto && model.result ? model.result.index : null;
        let field = 'F150';
        try {
            const result = await scan(async did => {
                if (!allowed(job)) throw new Error('cancelled');
                field = did.toString(16).toUpperCase();
                if (job.auto && !full && denied[did]) return denied[did];
                const reply = await link.read(did);
                if (!allowed(job)) throw new Error('cancelled');
                if (job.auto && did !== 0xF150 && rejection(reply,0x22).reason === 'negative') denied[did] = reply;
                if (!job.auto) { model.progress++; changed(); }
                return reply;
            }, () => !allowed(job), mode, expected);
            if (!allowed(job)) throw new Error('cancelled');
            if (!result.supported || (expected && expected !== result.index)) {
                const problem = result.missing.F150;
                if (job.auto && result.raw.F150) unsupported = true;
                const message = result.raw.F150 ? 'Этот вариант DME не поддерживается. Опрос остановлен.' :
                    problem.reason === 'noReply' ? 'Нет ответа DME. Проверьте зажигание и доступность диагностики.' :
                    'Не удалось прочитать индекс DME.';
                return fail(job,message,{field,index:result.raw.F150,problem});
            }
            if (full) {
                field = '19 02';
                const memory = await link.readFaults();
                if (!allowed(job)) throw new Error('cancelled');
                const records = decode(memory);
                if (!job.auto) model.total = ++model.progress;
                result.scope = mode;
                result.time = Date.now();
                result.faults = records;
                if (records === null) result.memoryIssue = rejection(memory,0x19);
                const warnings = job.auto ? [] : result.issues.slice();
                if (records === null && !job.auto) warnings.push('Память ошибок недоступна');
                if (result.count) {
                    // The saved row belongs to this opening. Keep comparing
                    // against the previous opening, if one exists.
                    if (!job.auto || !saved) baseline = book.previous(result.index);
                    result.baseline = baseline || book.previous(result.index);
                    if (!job.auto || !saved) {
                        if (!book.save(result)) warnings.push('Не удалось записать историю на диск');
                        else if (job.auto) saved = true;
                        model.rows = book.list();
                    }
                }
                setResult(result);
                model.message = warnings.join(' · ');
                if (!result.count && !records) {
                    model.message = 'Профиль совпал, но данные жалюзи и ошибки недоступны.';
                    if (!job.auto) model.state = 'error';
                    else return fail(job,model.message);
                    return;
                }
            } else {
                if (!result.count || !model.result) return fail(job);
                result.time = Date.now();
                result.faults = model.result.faults;
            }
            model.state = 'done';
            if (job.auto) {
                result.observed = comparePositions(result,previous);
                previous = {index:result.index,supported:true,time:job.started,counters:result.counters};
                model.sample = result;
                model.auto = 'online';
                clearTimeout(staleTimer);
                staleTimer = setTimeout(() => invalidate('offline'), FRESH);
            }
            changed();
        } catch (e) {
            if (job.cancelled) return;
            if (!job.auto && !stationary()) return fail(job,'Нет свежей скорости 0 км/ч. Чтение прервано.');
            if (Date.now() >= job.until) return fail(job,'Истекло время проверки. Данные не сохранены.');
            if (e && e.message === 'busy') {
                return fail(job,'DME занят. Повторите проверку позже.', {field,problem:{reason:'negative',code:'21'}});
            }
            fail(job,'Не удалось прочитать DME. Закройте другие диагностические приложения.',{field});
        }
    }

    async function execute(job,scope,drain) {
        const timer = setTimeout(() => {
            if (job !== task) return;
            interrupt('Истекло время проверки. Данные не сохранены.','timedOut');
            if (job.auto) fail(job,'Истекло время проверки. Данные не сохранены.');
        },LIMIT);
        try {
            if (!job.test) return await read(job,scope);
            // Wait for the last passive request to drain before checking
            // conditions for a test. Neither job may send during this gap.
            if (drain) await drain;
            job.draining = false;
            await job.test.run();
            model.stopUnknown = model.stopUnknown || model.live.phase === 'stopUnknown';
            if (job.dismiss) model.live = null;
            model.message = '';
            model.state = 'done';
        } finally {
            clearTimeout(timer);
            if (task === job) {
                task = null;
                // A rejected RPM check invalidates the earlier zero sample.
                if (job.test && job.test.live.phase === 'engineOn') onRpm(null);
                if (!automatic) {
                    clearTimeout(speedTimer);
                    clearTimeout(powerTimer);
                }
                if (job.auto && !job.cancelled && !pauseReason()) {
                    nextTimer = setTimeout(() => { nextTimer = null; sync(); },job.delay);
                }
                sync();
                if (!job.auto) changed();
            }
        }
    }
    function begin(scope,auto,drain) {
        const started = Date.now();
        const job = {auto,started,until:started+LIMIT,delay:POLL_DELAY,draining:!!drain};
        task = job;
        if (!auto) {
            model.state = 'busy';
            model.failure = null;
            model.page = model.progress = 0;
            model.total = MAX_READS + 1;
            model.live = null;
            if (scope === 'both') model.result = null;
            else {
                model.selection = scope;
                job.test = session(scope,link,() => !!allowed(job),changed);
                model.live = job.test.live;
                guardSpeed();
                guardPower();
            }
            changed();
        } else if (scope === 'both') denied = {};
        job.promise = execute(job,scope,drain);
        return job.promise;
    }
    function run(scope) {
        if (!visible || closed || (task && !task.auto)) return;
        if (scope === 'both') {
            if (automatic) return;
        } else {
            const selected = model.overlay === 'confirm' || (model.live && model.live.kind === scope);
            if (!routineId(scope) || !selected || model.selection !== scope || model.stopUnknown) return;
            guardPower();
            if (!model.startReady || stopped) return;
        }
        // A delayed press can reach us after speed has expired, before the
        // timer has redrawn the button. Resume only passive monitoring.
        if ((automatic || scope !== 'both') && !stationary()) return onSpeed(null);
        disarm();
        model.live = null;
        if (stopped) return fail({},'Включена общая остановка приложений.');
        if (!stationary()) return fail({},'Нужна стоянка и сигнал 0 км/ч. Подождите и повторите на парковке.');
        if (task) interrupt();
        return begin(scope,false,task && task.promise);
    }
    function next(returnHome) {
        if (task) {
            if (task.test && returnHome) task.dismiss = true;
            interrupt('Чтение остановлено. Результаты не сохранены.');
            return;
        }
        model.page = (model.page + 1) % pages(model).length;
        changed();
    }
    return {start, sync, run, next, model, panic, visibility, onSpeed, onCondition, onRpm, shutdown};
}

module.exports = { controller, pages };
