'use strict';

// Keep the controller's original strings as keys. Each pair is [Belarusian, English].
const messages = {
    'Не удалось прочитать индекс DME.': ['Не ўдалося прачытаць індэкс DME.', 'Could not read the DME index.'],
    'DME занят. Повторите проверку позже.': ['DME заняты. Паўтарыце праверку пазней.', 'DME busy. Try again later.'],
    'Выберите секцию на стоянке. Приложение не двигает жалюзи.': [
        'Прыпаркуйцеся і выберыце секцыю. Праграма не рухае жалюзі.',
        'Park and select a section. The app does not move the shutters.',
    ],
    'Чтение остановлено. Требуется стоянка и достоверная скорость.': [
        'Чытанне спынена. Прыпаркуйцеся і дачакайцеся сігналу 0 км/г.',
        'Reading stopped. Park and wait for a valid zero speed reading.',
    ],
    'Чтение остановлено при выходе с экрана.': [
        'Чытанне спынена пры выхадзе з экрана.',
        'Reading stopped when you left this screen.',
    ],
    'Чтение прервано общей остановкой.': [
        'Чытанне спынена разам з усімі праграмамі.',
        'Reading stopped when all apps were stopped.',
    ],
    'Включена общая остановка приложений.': [
        'Усе праграмы прыпынены.',
        'All apps are paused.',
    ],
    'Нужна стоянка и сигнал 0 км/ч. Подождите и повторите на парковке.': [
        'Прыпаркуйцеся, дачакайцеся сігналу 0 км/г і паспрабуйце зноў.',
        'Park, wait for a speed reading of 0 km/h and try again.',
    ],
    'Идёт чтение блока двигателя. Для отмены нажмите «Стоп».': [
        'Чытаем даныя з блока рухавіка. Для адмены націсніце «Спыніць».',
        'Reading the engine control unit. Press Stop to cancel.',
    ],
    'Истекло время проверки. Данные не сохранены.': [
        'Час праверкі скончыўся. Даныя не захаваны.',
        'The check timed out. No data was saved.',
    ],
    'Этот вариант DME не поддерживается. Опрос остановлен.': [
        'Гэты варыянт DME не падтрымліваецца. Чытанне спынена.',
        'This DME version is not supported. Reading stopped.',
    ],
    'Нет ответа DME. Проверьте зажигание и доступность диагностики.': [
        'DME не адказвае. Праверце запальванне і доступ да дыягностыкі.',
        'No DME response. Check the ignition and diagnostic access.',
    ],
    'Профиль совпал, но данные жалюзи и ошибки недоступны.': [
        'Профіль падыходзіць, але даныя жалюзі і коды памылак недаступныя.',
        'Profile matched, but shutter readings and fault codes are unavailable.',
    ],
    'Память ошибок недоступна': ['Памяць памылак недаступная', 'Fault memory unavailable'],
    'Не удалось записать историю на диск': ['Не ўдалося захаваць гісторыю на дыску', 'Could not save history to disk'],
    'Нет свежей скорости 0 км/ч. Чтение прервано.': [
        'Няма свежага сігналу 0 км/г. Чытанне спынена.',
        'No recent speed reading of 0 km/h. Reading stopped.',
    ],
    'Не удалось прочитать DME. Закройте другие диагностические приложения.': [
        'Не ўдалося прачытаць DME. Закрыйце іншыя праграмы дыягностыкі.',
        'Could not read the DME. Close other diagnostic apps.',
    ],
    'Чтение остановлено. Результаты не сохранены.': [
        'Чытанне спынена. Вынікі не захаваны.',
        'Reading stopped. Results were not saved.',
    ],

    // Live readings and fault descriptions.
    'Питание привода вне нормы': ['Сілкаванне прывада па-за нормай', 'Actuator voltage out of range'],
    'Ошибка системы жалюзи': ['Памылка сістэмы жалюзі', 'Shutter system fault'],
    'Электрическая ошибка PKKS': ['Электрычная няспраўнасць PKKS', 'PKKS electrical fault'],
    'Блокировка PKKS': ['Блакаванне PKKS', 'PKKS blocked'],
    'Питание привода': ['Сілкаванне прывада', 'Actuator power supply'],
    'Отклонение положения': ['Адхіленне становішча', 'Position mismatch'],
    'Блокировка': ['Блакаванне', 'Blocked'],
    'Обледенение': ['Абмярзанне', 'Icing'],
    'Превышен ход': ['Завялікі ход', 'Excess travel'],
    'Электроника привода': ['Электроніка прывада', 'Actuator electronics'],
    'Обрыв цепи привода': ['Абрыў ланцуга прывада', 'Actuator circuit open'],
    'Замыкание привода на плюс': ['Замыканне прывада на плюс', 'Actuator short to positive'],
    'Замыкание привода на массу': ['Замыканне прывада на масу', 'Actuator short to ground'],
    'Датчик положения': ['Датчык становішча', 'Position sensor'],
    'Обрыв цепи датчика': ['Абрыў ланцуга датчыка', 'Sensor circuit open'],
    'Замыкание датчика на плюс': ['Замыканне датчыка на плюс', 'Sensor short to positive'],
    'Замыкание датчика на массу': ['Замыканне датчыка на масу', 'Sensor short to ground'],
    'Недостоверное положение': ['Ненадзейны сігнал становішча', 'Implausible position'],
    'Перегрев привода': ['Перагрэў прывада', 'Actuator overheating'],
    'Электрическая ошибка': ['Электрычная няспраўнасць', 'Electrical fault'],
    'Не найден нижний упор': ['Ніжні ўпор не выяўлены', 'Lower stop not detected'],
    'Не найден верхний упор': ['Верхні ўпор не выяўлены', 'Upper stop not detected'],
    'Верхний упор достигнут рано': ['Зарана дасягнуты верхні ўпор', 'Upper stop reached early'],
    'Аварийный режим': ['Аварыйны рэжым', 'Emergency mode'],
    'Высокое напряжение': ['Высокае напружанне', 'High voltage'],
    'Низкое напряжение': ['Нізкае напружанне', 'Low voltage'],
    'Датчик Холла': ['Датчык Хола', 'Hall sensor'],
    'Направление вращения': ['Кірунак кручэння', 'Rotation direction'],
    'Внутренняя связь': ['Унутраная сувязь', 'Internal communication'],
    'Блокировка при обучении': ['Блакаванне пры адаптацыі', 'Blocked during calibration'],
    'Сбой защиты': ['Збой абароны', 'Fail-safe fault'],
    'Сработала защита': ['Спрацавала абарона', 'Fail-safe triggered'],
    'Нет связи по LIN': ['Няма сувязі па LIN', 'No LIN communication'],
    'Сбой связи с приводом': ['Збой сувязі з прывадам', 'Actuator communication fault'],
    'Нет обновлений по LIN': ['Даныя LIN не абнаўляюцца', 'No LIN updates'],
    'Нет данных диагностики LIN': ['Няма даных дыягностыкі LIN', 'No LIN diagnostic data'],
    'Перегрев': ['Перагрэў', 'Overheating'],
    'Питание': ['Сілкаванне', 'Power supply'],
    'Неверный вариант системы': ['Няправільны варыянт сістэмы', 'Wrong system variant'],
    'Нет сигнала температуры': ['Няма сігналу тэмпературы', 'No temperature signal'],
    'Недостоверная температура': ['Ненадзейны сігнал тэмпературы', 'Implausible temperature'],
    'Перегрев электроники': ['Перагрэў электронікі', 'Electronics overheating'],
    'Низкая температура схемы': ['Нізкая тэмпература схемы', 'Circuit temperature low'],
    'Перегрев мотора привода': ['Перагрэў матора прывада', 'Actuator motor overheating'],
    'Нагрев мотора привода': ['Нагрэў матора прывада', 'Motor temperature warning'],
    'Недостоверное напряжение': ['Ненадзейны сігнал напружання', 'Implausible voltage'],
    'Общая ошибка жалюзи': ['Агульная памылка жалюзі', 'General shutter fault'],
    'Сбой связи': ['Збой сувязі', 'Communication fault'],

    'активна': ['актыўная', 'active'],
    'была в этом цикле': ['была ў гэтым цыкле', 'seen this cycle'],
    'сохранена': ['захавана', 'stored'],
    'ожидает подтверждения': ['чакае пацвярджэння', 'pending'],
    'была после сброса': ['была пасля скіду', 'seen since last clear'],
};

function translate(lang, phrase) {
    if ((lang !== 'be' && lang !== 'en') || typeof phrase !== 'string') return phrase;
    const column = lang === 'be' ? 0 : 1;
    return phrase.split(' · ').map(part =>
        Object.prototype.hasOwnProperty.call(messages, part) ? messages[part][column] : part
    ).join(' · ');
}

module.exports = { translate };
