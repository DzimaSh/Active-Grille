'use strict';

// In display order for the language selector. Diagnostic text is in messages.js.
const languages = ['ru', 'be', 'en'];
const names = ['Русский', 'Беларуская', 'English'];
const strings = {
    summary: ['Жалюзи радиатора', 'Жалюзі радыятара', 'Radiator shutters'],
    upper: ['Верхние жалюзи', 'Верхнія жалюзі', 'Upper shutters'],
    lower: ['Нижние жалюзи', 'Ніжнія жалюзі', 'Lower shutters'],
    system: ['Система', 'Сістэма', 'System'],
    open: ['Открыты', 'Адкрытыя', 'Open'],
    closed: ['Закрыты', 'Закрытыя', 'Closed'],
    unknown: ['Положение неизвестно', 'Становішча невядомае', 'Position unknown'],
    conflict: ['Показания расходятся', 'Паказанні не супадаюць', 'Conflicting readings'],
    skipped: ['Не выбраны', 'Не выбраны', 'Not selected'],
    ready: ['Выберите секцию на стоянке.', 'Выберыце секцыю на стаянцы.', 'Select a section while parked.'],
    wait: ['Чтение данных', 'Чытанне даных', 'Reading data'],
    stop: ['Стоп', 'Спыніць', 'Stop'],
    angle: ['Текущий угол', 'Бягучы вугал', 'Current angle'],
    target: ['Заданный угол', 'Зададзены вугал', 'Target angle'],
    errors: ['Ошибки', 'Памылкі', 'Faults'],
    faultTitle: ['Ошибки жалюзи', 'Памылкі жалюзі', 'Shutter faults'],
    noFaults: ['Кодов ошибок нет', 'Кодаў памылак няма', 'No fault codes'],
    noMemory: ['Ошибки недоступны', 'Памылкі недаступныя', 'Faults unavailable'],
    noTravel: ['Проверка не двигает жалюзи.', 'Праверка не рухае жалюзі.', 'This check does not move the shutters.'],
    noProof: ['По показаниям нельзя подтвердить полный ход жалюзи.', 'Паказанні не пацвярджаюць поўны ход жалюзі.', 'Readings cannot confirm full shutter travel.'],
    noCodes: ['Известных кодов по выбранным секциям нет.', 'Вядомых кодаў па выбраных секцыях няма.', 'No known codes for the selected shutters.'],
    codesHint: ['Показаны только коды жалюзи. Записи в памяти DME сохранены.', 'Паказаны толькі коды жалюзі. Запісы ў памяці DME захаваны.', 'Only shutter codes are shown. No faults have been cleared.'],
    count: ['Счётчики', 'Лічыльнікі', 'Counters'],
    channel: ['Канал DME', 'Канал DME', 'DME channel'],
    opened: ['Открытий', 'Адкрыццяў', 'Openings'],
    closedCount: ['Закрытий', 'Закрыццяў', 'Closings'],
    allOpened: ['Всего открытий', 'Усяго адкрыццяў', 'Total openings'],
    allClosed: ['Всего закрытий', 'Усяго закрыццяў', 'Total closings'],
    since: ['Изменения с', 'Змены з', 'Changes since'],
    first: ['Для сравнения повторите проверку обеих секций.', 'Для параўнання паўтарыце праверку абедзвюх секцый.', 'Check both sections again to compare readings.'],
    channelHint: ['Связь каналов 1 и 2 с секциями не подтверждена.', 'Сувязь каналаў 1 і 2 з секцыямі не пацверджана.', 'Channel numbers do not identify the upper and lower shutters.'],
    log: ['Журнал', 'Журнал', 'History'],
    earlier: ['Раньше', 'Раней', 'Older'],
    later: ['Позже', 'Пазней', 'Newer'],
    empty: ['Журнал пуст', 'Журнал пусты', 'No checks saved'],
    date: ['Дата и время', 'Дата і час', 'Date and time'],
    logHint: ['В каждом канале показаны открытия и закрытия с прошлого замера.', 'Для кожнага канала паказаны адкрыцці і закрыцці з папярэдняга замеру.', 'Each channel shows openings and closings since the previous check.'],
    logEmpty: ['Для записи выберите «Обе секции».', 'Для запісу выберыце «Абедзве секцыі».', 'Select Both to save a check.'],
    raw: ['Данные DME', 'Даныя DME', 'DME data'],
    rawHint: ['Идентификаторы и ответы блока в HEX.', 'Ідэнтыфікатары і адказы блока ў HEX.', 'Field IDs and DME replies in hexadecimal.'],
    replies: ['Получено', 'Атрымана', 'Received'],
    help: ['Справка', 'Даведка', 'Help'],
    guide: ['Как проверить жалюзи', 'Як праверыць жалюзі', 'How to check the shutters'],
    before: ['На стоянке выберите «Обе секции».', 'На стаянцы выберыце «Абедзве секцыі».', 'While parked, select Both.'],
    after: ['После поездки остановитесь и повторите проверку.', 'Пасля паездкі спыніцеся і паўтарыце праверку.', 'Park after your trip and repeat the check.'],
    compare: ['Откройте журнал и сравните показания.', 'Адкрыйце журнал і параўнайце паказанні.', 'Open History to compare readings.'],
    language: ['Язык', 'Мова', 'Language'],
    back: ['Назад', 'Назад', 'Back'],
    current: ['Выбран', 'Выбрана', 'Selected'],
    failed: ['Не удалось сохранить язык.', 'Не ўдалося захаваць мову.', 'Could not save your language.'],
    demo: ['Пример', 'Прыклад', 'Demo'],
    read: ['Только чтение', 'Толькі чытанне', 'Read only']
};
function label(lang, key) {
    return strings[key][Math.max(0, languages.indexOf(lang))];
}
module.exports = { label, languages, names };
