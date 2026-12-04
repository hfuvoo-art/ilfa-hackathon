// Сборка финансовой модели. Данные пациентов и ключи не используются.
// Запуск в Codex: primary-runtime Node; @oai/artifact-tool доступен через node_modules.
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { Workbook, SpreadsheetFile } from '@oai/artifact-tool';

const docsDir = process.argv[2];
const previewDir = process.argv[3];
assert(docsDir && path.isAbsolute(docsDir), 'Укажите абсолютный путь docs/');
assert(previewDir && path.isAbsolute(previewDir), 'Укажите временную папку предпросмотра');
await fs.mkdir(previewDir, { recursive: true });
const outputDir = path.join(docsDir, 'outputs', 'economics_step3');
await fs.mkdir(outputDir, { recursive: true });

const wb = Workbook.create();
const model = wb.worksheets.add('Экономика');
const input = wb.worksheets.add('Вводные');
const pilot = wb.worksheets.add('Пилот 90 дней');
const missing = 'н/д';
const colors = { navy: '#203750', pale: '#EEF3F8', input: '#FFF1CC', blue: '#0000FF', green: '#008000', red: '#9C2525' };
const money = '#,##0" ₽";(#,##0)" ₽";"—"';
const integer = '#,##0;(#,##0);"—"';
const decimal = '0.0;(0.0);"—"';
const percent = '0.0%;(0.0%);"—"';
const set = (s, cell, value) => { s.getRange(cell).values = [[value]]; };
const formula = (s, cell, value) => { s.getRange(cell).formulas = [[value]]; s.getRange(cell).format.font.color = value.includes("'Вводные'!") ? colors.green : '#111111'; };
const from = (address) => `'Вводные'!${address}`;
const numericLink = (address) => `=IF(ISNUMBER(${from(address)}),${from(address)},"${missing}")`;
const validRate = (address) => `IF(AND(ISNUMBER(${address}),${address}>=0,${address}<=1),${address},"${missing}")`;
const safe = (range, count, expression) => `=IF(COUNT(${range})=${count},${expression},"${missing}")`;
const section = (sheet, range, label) => {
  sheet.getRange(range).format.fill = colors.pale;
  sheet.getRange(range).format.font.bold = true;
  set(sheet, range.split(':')[0], label);
};
const header = (sheet, address, values) => {
  const r = sheet.getRange(address);
  r.values = [values];
  r.format = { fill: colors.navy, font: { name: 'Arial', size: 10, color: '#FFFFFF', bold: true }, horizontalAlignment: 'center', verticalAlignment: 'center', wrapText: true, rowHeight: 34 };
};

for (const [sheet, end] of [[model, 66], [input, 48], [pilot, 48]]) {
  sheet.showGridLines = false;
  sheet.getRange(`A1:G${end}`).format = { font: { name: 'Arial', size: 10, color: '#111111' }, rowHeight: 23, verticalAlignment: 'center' };
  sheet.getRange(`A1:A${end}`).format.columnWidth = 3;
  sheet.getRange(`B1:B${end}`).format.columnWidth = 48;
  sheet.getRange(`C1:G${end}`).format.columnWidth = 21;
  sheet.getRange(`C1:G${end}`).format.horizontalAlignment = 'right';
  sheet.getRange('B2').format.font = { name: 'Arial', size: 15, bold: true, color: colors.navy };
  sheet.getRange('B2:G2').format.rowHeight = 28;
  sheet.tabColor = sheet === model ? colors.navy : '#70869E';
}
input.getRange('F1:F48').format.columnWidth = 3;
input.getRange('G1:G48').format.columnWidth = 69;
input.getRange('G1:G48').format.horizontalAlignment = 'left';
input.freezePanes.freezeRows(12);
model.freezePanes.freezeRows(5);

set(input, 'B2', 'Ильфа. Исходные показатели и допущения');
set(input, 'B3', 'Выбранный сценарий');
formula(input, 'C3', '=C24');
input.getRange('C3').format.font.color = colors.green;
const facts = [
  [5, 'Пациентов в архиве', 1918, integer, 'etl/STATUS.md, шаг 4, main 76ff7c1'],
  [6, 'Визитов в архиве', 8652, integer, 'etl/DATA_QUALITY.md, проверка 25.11.2026'],
  [7, 'Выручка за период архива', 129217716.86, money, 'etl/DATA_QUALITY.md; 01.10.2025–30.09.2026 по AGENTS.md'],
  [8, 'Дата исторического отчёта', (Date.UTC(2026, 8, 30) - Date.UTC(1899, 11, 30)) / 86400000, 'yyyy-mm-dd', 'etl/STATUS.md, дата по умолчанию для текущего архива'],
];
for (const [r, label, value, fmt, source] of facts) {
  set(input, `B${r}`, label); set(input, `C${r}`, value); set(input, `G${r}`, source);
  input.getRange(`C${r}`).setNumberFormat(fmt);
}
set(input, 'B10', 'Группы не пересекаются: 1 — подтверждено');
set(input, 'C10', 0);
set(input, 'G10', 'Вика подтверждает дедупликацию; 0 означает «ещё не проверено»');
header(input, 'B12:E12', ['Рычаг возврата', 'Пациентов', 'Доступны для контакта', 'Чек оплаченного возврата, ₽']);
const levers = [
  ['Пропал после первого визита', '570 до фильтров; чек 6 842,54 ₽ исторический'],
  ['Возможное продолжение лечения', '13 имплантация и 50 ортодонтия: поводы могут пересекаться'],
  ['Плановые контроли', '277 гигиена и 1 имплант: поводы могут пересекаться'],
  ['После гигиены — консультация', '136 с поводом; размер группы после фильтров неизвестен'],
];
levers.forEach(([label, reference], i) => {
  set(input, `B${13 + i}`, label);
  set(input, `G${13 + i}`, reference);
});
input.getRange('C13:C16').setNumberFormat(integer);
input.getRange('D13:D16').setNumberFormat(percent);
input.getRange('E13:E16').setNumberFormat(money);
section(input, 'B18:E18', 'Общие допущения');
for (const [r, label, value, source] of [
  [19, 'Горизонт, месяцев', 12, 'План docs/AGENTS.md; при смене горизонта переоценить конверсии'],
  [20, 'Сценарий: 1 / 2 / 3', 2, '1 — пессимистичный, 2 — базовый, 3 — оптимистичный'],
  [22, 'Возврат без контакта за тот же горизонт', null, 'Неизвестно: контрольная группа / отдельное допущение'],
  [23, 'Маржинальность дополнительной выручки', null, 'Неизвестно: оценка клиники после прямых затрат на услуги'],
]) { set(input, `B${r}`, label); set(input, `C${r}`, value); set(input, `G${r}`, source); }
set(input, 'B21', 'Конверсия выбранного сценария');
formula(input, 'C21', `=IF(AND(ISNUMBER(C20),C20>=1,C20<=3,C20=INT(C20)),CHOOSE(C20,${validRate('C43')},${validRate('C44')},${validRate('C45')}),"${missing}")`);
set(input, 'B24', 'Название выбранного сценария');
formula(input, 'C24', '=IF(AND(ISNUMBER(C20),C20>=1,C20<=3,C20=INT(C20)),CHOOSE(C20,"Пессимистичный","Базовый","Оптимистичный"),"н/д")');
input.getRange('C21:C23').setNumberFormat(percent);
set(input, 'G21', 'Вероятность оплаченного визита среди доступных для контакта пациентов');
section(input, 'B27:E27', 'Затраты: заполнить или явно поставить 0');
const costRows = [
  [29, 'Разработка и внедрение, разово, ₽', money],
  [30, 'Инфраструктура, ₽ / месяц', money],
  [31, 'Сопровождение, ₽ / месяц', money],
  [32, 'LLM-запросы / месяц', integer],
  [33, 'Цена одного LLM-запроса, ₽', '0.0000'],
  [34, 'Доля пациентов с сообщениями', percent],
  [35, 'Сообщений на одного получателя', decimal],
  [36, 'Цена сообщения, ₽', '0.00'],
  [37, 'Минут обработки одного пациента', decimal],
  [38, 'Стоимость часа администратора, ₽', money],
];
for (const [r, label, fmt] of costRows) {
  set(input, `B${r}`, label); set(input, `G${r}`, 'Неизвестно; заполнить оценкой клиники / согласованным допущением');
  input.getRange(`C${r}`).setNumberFormat(fmt);
}
section(input, 'B41:E41', 'Сценарии: допущения из плана, не рыночные факты');
for (const [r, label, value] of [[43, 'Пессимистичный', 0.04], [44, 'Базовый', 0.09], [45, 'Оптимистичный', 0.15]]) {
  set(input, `B${r}`, label); set(input, `C${r}`, value);
  set(input, `G${r}`, 'docs/AGENTS.md: выбрано внутри диапазона 3–5% / 8–10% / 15%');
}
input.getRange('C43:C45').setNumberFormat(percent);
set(input, 'B47', 'Жёлтый — ввод. Розовый — нет данных. См. источники ориентиров в ECONOMICS.md.');
input.getRange('B47').format.font.italic = true;
const editable = ['C10', 'C13:E16', 'C19:C20', 'C22:C23', 'C29:C38', 'C43:C45'];
for (const address of editable) {
  input.getRange(address).format.fill = colors.input;
  input.getRange(address).format.font.color = colors.blue;
}
input.getRange('C5:C8').format.font.color = colors.blue;
const validate = (address, type, lo, hi, sheet = input) => {
  sheet.dataValidations.add({ range: address, rule: { type, operator: 'between', formula1: lo, formula2: hi } });
};
validate('C10', 'whole', 0, 1);
validate('C13:C16', 'whole', 0, 1918);
for (const r of ['D13:D16', 'C22:C23', 'C34', 'C43:C45']) validate(r, 'decimal', 0, 1);
validate('E13:E16', 'decimal', 0, 1000000000);
validate('C19', 'whole', 1, 120);
validate('C20', 'whole', 1, 3);
for (const r of ['C29:C33', 'C35:C38']) validate(r, 'decimal', 0, 1000000000);
for (const address of ['C13:E16', 'C22:C23', 'C29:C38']) {
  input.getRange(address).conditionalFormats.addCustom(`ISBLANK(${address.split(':')[0]})`, { fill: '#FFE0DA', font: { color: colors.red } });
}

set(model, 'B2', 'Ильфа. Экономика возврата пациентов');
set(model, 'B3', 'Выбранный сценарий');
set(model, 'B4', 'Годовой шаблон. Готовый сценарий по двум поводам — на листе «Пилот 90 дней».');
formula(model, 'C3', "='Вводные'!C24");
model.getRange('C3').format.font.color = colors.green;
set(model, 'E3', 'Горизонт, месяцев'); formula(model, 'F3', "='Вводные'!C19");
header(model, 'B5:C5', ['Показатель', 'Выбранный сценарий']);
const summary = [
  [7, 'Оплаченные визиты после контактов', 41, decimal],
  [8, 'Ожидаемые возвраты без контактов', 42, decimal],
  [9, 'Дополнительные оплаченные визиты', 43, decimal],
  [10, 'Дополнительная выручка', 44, money],
  [11, 'Дополнительный маржинальный доход', 46, money],
  [12, 'Операционные затраты', 55, money],
  [13, 'Разработка и внедрение', 56, money],
  [14, 'Эффект после всех затрат', 58, money],
  [15, 'ROI за выбранный горизонт', 59, percent],
  [16, 'Упрощённая окупаемость, месяцев', 61, decimal],
  [17, 'Допвыручка / выручка архива', 62, percent],
];
for (const [r, label, source, fmt] of summary) {
  set(model, `B${r}`, label); formula(model, `C${r}`, `=C${source}`); model.getRange(`C${r}`).setNumberFormat(fmt);
}
section(model, 'B20:E20', 'Сравнение трёх сценариев');
header(model, 'B21:E21', ['Показатель', 'Пессимистичный', 'Базовый', 'Оптимистичный']);
['Конверсия в оплаченный визит', 'Оплаченные визиты после контактов', 'Дополнительная выручка', 'Эффект после всех затрат', 'ROI', 'Окупаемость, месяцев'].forEach((label, i) => set(model, `B${22 + i}`, label));
section(model, 'B30:G30', 'Общий расчёт базы контактов и чеков');
header(model, 'B31:G31', ['Рычаг', 'Уникальных пациентов', 'Доступны для контакта', 'Охват, пациентов', 'Чек возврата, ₽', 'Потенциал выручки, ₽']);
levers.forEach(([label], i) => {
  const r = i + 32, s = i + 13;
  const n = from(`C${s}`), share = from(`D${s}`), check = from(`E${s}`);
  set(model, `B${r}`, label);
  formula(model, `C${r}`, `=IF(AND(ISNUMBER(${n}),${n}>=0,${n}=INT(${n})),${n},"н/д")`);
  formula(model, `D${r}`, `=IF(AND(ISNUMBER(C${r}),C${r}=0),0,${validRate(share)})`);
  formula(model, `E${r}`, safe(`C${r}:D${r}`, 2, `C${r}*D${r}`));
  formula(model, `F${r}`, `=IF(AND(ISNUMBER(E${r}),E${r}=0),0,IF(AND(ISNUMBER(${check}),${check}>0),${check},"н/д"))`);
  formula(model, `G${r}`, safe(`E${r}:F${r}`, 2, `E${r}*F${r}`));
});
set(model, 'B36', 'Итого после проверки пересечений');
formula(model, 'C36', `=IF(AND(COUNT(C32:C35)=4,${from('C10')}=1,SUM(C32:C35)<=${from('C5')}),SUM(C32:C35),"н/д")`);
for (const col of ['E', 'G']) formula(model, `${col}36`, `=IF(AND(ISNUMBER(C36),COUNT(${col}32:${col}35)=4),SUM(${col}32:${col}35),"н/д")`);
for (const [r, label] of [[38, 'Конверсия выбранного сценария'], [39, 'Естественный возврат без контакта'], [40, 'Разница конверсий'], [41, 'Оплаченные визиты после контактов'], [42, 'Возвраты без контактов'], [43, 'Дополнительные визиты'], [44, 'Дополнительная выручка'], [45, 'Маржинальность'], [46, 'Дополнительный маржинальный доход']]) set(model, `B${r}`, label);
formula(model, 'C38', numericLink('C21'));
formula(model, 'C39', `=${validRate(from('C22'))}`);
formula(model, 'C40', safe('C38:C39', 2, 'C38-C39'));
formula(model, 'C41', '=IF(AND(ISNUMBER(E36),ISNUMBER(C38)),E36*C38,"н/д")');
formula(model, 'C42', '=IF(AND(ISNUMBER(E36),ISNUMBER(C39)),E36*C39,"н/д")');
formula(model, 'C43', safe('C41:C42', 2, 'C41-C42'));
formula(model, 'C44', '=IF(AND(ISNUMBER(G36),ISNUMBER(C40)),G36*C40,"н/д")');
formula(model, 'C45', `=${validRate(from('C23'))}`);
formula(model, 'C46', safe('C44:C45', 2, 'C44*C45'));
section(model, 'B49:C49', 'Затраты и итог');
const costs = [
  [50, 'Инфраструктура за горизонт', ['C30', 'C19'], `${from('C30')}*${from('C19')}`],
  [51, 'Сопровождение за горизонт', ['C31', 'C19'], `${from('C31')}*${from('C19')}`],
  [52, 'LLM за горизонт', ['C32', 'C33', 'C19'], `${from('C32')}*${from('C33')}*${from('C19')}`],
  [53, 'Сообщения: один проход по базе', ['C34', 'C35', 'C36'], `E36*${from('C34')}*${from('C35')}*${from('C36')}`],
  [54, 'Время администратора: один проход', ['C37', 'C38'], `E36*${from('C37')}/60*${from('C38')}`],
];
for (const [r, label, refs, expression] of costs) {
  set(model, `B${r}`, label);
  const args = refs.map(from).join(',');
  const more = r >= 53 ? ',ISNUMBER(E36)' : '';
  formula(model, `C${r}`, `=IF(AND(COUNT(${args})=${refs.length},${refs.map(x => `${from(x)}>=0`).join(',')},${from('C19')}>0${more}),${expression},"н/д")`);
}
for (const [r, label] of [[55, 'Операционные затраты, всего'], [56, 'Разработка и внедрение'], [57, 'Все затраты за горизонт'], [58, 'Эффект после всех затрат'], [59, 'ROI'], [60, 'Среднемесячный эффект до разовых затрат'], [61, 'Упрощённая окупаемость, месяцев'], [62, 'Допвыручка / выручка архива']]) set(model, `B${r}`, label);
formula(model, 'C55', safe('C50:C54', 5, 'SUM(C50:C54)'));
formula(model, 'C56', `=IF(AND(ISNUMBER(${from('C29')}),${from('C29')}>=0),${from('C29')},"н/д")`);
formula(model, 'C57', safe('C55:C56', 2, 'SUM(C55:C56)'));
formula(model, 'C58', '=IF(AND(ISNUMBER(C46),ISNUMBER(C57)),C46-C57,"н/д")');
formula(model, 'C59', '=IF(COUNT(C57:C58)=2,IF(C57>0,C58/C57,"н/п"),"н/д")');
formula(model, 'C60', `=IF(AND(ISNUMBER(C46),ISNUMBER(C55),ISNUMBER(${from('C19')}),${from('C19')}>0),(C46-C55)/${from('C19')},"н/д")`);
const payback = (monthly) => `IF(C56=0,"н/п",IF(${monthly}<=0,"нет",IF(C56/${monthly}>${from('C19')},">"&${from('C19')}&" мес.",C56/${monthly})))`;
formula(model, 'C61', `=IF(AND(ISNUMBER(C56),ISNUMBER(C60)),${payback('C60')},"н/д")`);
formula(model, 'C62', `=IF(AND(ISNUMBER(C44),ISNUMBER(${from('C7')}),${from('C7')}>0),C44/${from('C7')},"н/д")`);

for (const [col, inputRow] of [['C', 43], ['D', 44], ['E', 45]]) {
  formula(model, `${col}22`, `=${validRate(from(`C${inputRow}`))}`);
  formula(model, `${col}23`, `=IF(AND(ISNUMBER(E36),ISNUMBER(${col}22)),E36*${col}22,"н/д")`);
  formula(model, `${col}24`, `=IF(AND(ISNUMBER(G36),ISNUMBER(${col}22),ISNUMBER($C$39)),G36*(${col}22-$C$39),"н/д")`);
  formula(model, `${col}25`, `=IF(AND(ISNUMBER(${col}24),ISNUMBER($C$45),ISNUMBER($C$57)),${col}24*$C$45-$C$57,"н/д")`);
  formula(model, `${col}26`, `=IF(AND(ISNUMBER(${col}25),ISNUMBER($C$57)),IF($C$57>0,${col}25/$C$57,"н/п"),"н/д")`);
  const monthly = `((${col}25+$C$56)/${from('C19')})`;
  formula(model, `${col}27`, `=IF(AND(ISNUMBER(${col}25),ISNUMBER($C$56)),${payback(monthly)},"н/д")`);
  model.getRange(`${col}22`).setNumberFormat(percent);
  model.getRange(`${col}23`).setNumberFormat(decimal);
  model.getRange(`${col}24:${col}25`).setNumberFormat(money);
  model.getRange(`${col}26`).setNumberFormat(percent);
  model.getRange(`${col}27`).setNumberFormat(decimal);
}
model.getRange('C32:C36').setNumberFormat(integer);
model.getRange('D32:D35').setNumberFormat(percent);
model.getRange('E32:E36').setNumberFormat(decimal);
model.getRange('F32:G36').setNumberFormat(money);
model.getRange('C38:C40').setNumberFormat(percent);
model.getRange('C41:C43').setNumberFormat(decimal);
model.getRange('C44:C46').setNumberFormat(money);
model.getRange('C45').setNumberFormat(percent);
model.getRange('C50:C60').setNumberFormat(money);
model.getRange('C59').setNumberFormat(percent);
model.getRange('C61').setNumberFormat(decimal);
model.getRange('C62').setNumberFormat(percent);
for (const address of ['B14:C14', 'B25:E25', 'B36:G36', 'B55:C59']) {
  model.getRange(address).format.font.bold = true;
  model.getRange(address).format.borders = { top: { style: 'thin', color: '#A5B0BC' } };
}
for (const address of ['B15:C15', 'B17:C17', 'B22:E22', 'B26:E26', 'B38:C40', 'B45:C45', 'B59:C59', 'B62:C62']) model.getRange(address).format.font.italic = true;
for (const address of ['C7:C17', 'C22:E27', 'C32:G36', 'C38:C46', 'C50:C62']) {
  model.getRange(address).conditionalFormats.add('containsText', { text: missing, format: { font: { color: colors.red }, fill: '#FFF0EB' } });
}
for (const address of ['C14', 'C25:E26', 'C58:C59']) model.getRange(address).conditionalFormats.add('cellIs', { operator: 'lessThan', formula: 0, format: { font: { color: colors.red } } });
set(model, 'B64', 'Один проход по уникальной базе. Повторные кампании и пожизненный LTV не прибавляются.');
set(model, 'B65', 'Окупаемость предполагает равномерный эффект; за горизонтом прогноз не продлевается.');
model.getRange('B64:B65').format.font.italic = true;
model.getRange('C7:C17').format.font.color = '#111111';
model.getRange('C22:E27').format.font.color = '#111111';

// Пилот использует два повода очереди после дедупликации и 90-дневный горизонт.
pilot.getRange('G1:G48').format.columnWidth = 58;
pilot.getRange('G1:G48').format.horizontalAlignment = 'left';
set(pilot, 'B2', 'Ильфа. Сценарий пилота на 90 дней');
set(pilot, 'B3', 'Срез очереди 30.09.2026. Жёлтые ячейки — допущения.');
header(pilot, 'B5:F5', ['Повод', 'Кандидатов', 'Исторический чек, ₽', 'Охвачено, чел.', 'Чек × охват, ₽']);
const pilotSegments = [
  ['Гигиена', 277, 7799.08],
  ['После первого визита', 494, 17968.95],
];
pilot.getRange('B6:D7').values = pilotSegments;
for (const row of [6, 7]) {
  formula(pilot, `E${row}`, `=IF(COUNT(C${row},$C$11)=2,C${row}*$C$11,"н/д")`);
  formula(pilot, `F${row}`, `=IF(COUNT(D${row},E${row})=2,D${row}*E${row},"н/д")`);
}
set(pilot, 'G6', 'PR #18 · строки гигиены, 897 платных визитов');
set(pilot, 'G7', 'PR #18 · полный чек второго визита, 87 визитов');
set(pilot, 'G8', '76 совпадений отнесены к гигиене.');
section(pilot, 'B8:F8', 'Итого');
for (const col of ['C', 'E', 'F']) formula(pilot, `${col}8`, safe(`${col}6:${col}7`, 2, `SUM(${col}6:${col}7)`));
pilot.getRange('D6:D7').setNumberFormat('#,##0.00" ₽"');
pilot.getRange('E6:E8').setNumberFormat(decimal);
pilot.getRange('F6:F8').setNumberFormat(money);

section(pilot, 'B10:C10', 'Допущения пилота');
const pilotInputs = [
  [11, 'Доступны для контакта', .8, percent, 'Гипотеза; телефонов в архиве нет'],
  [12, 'Платный возврат без кампании', .1, percent, 'Гипотеза; измерим на контрольной группе'],
  [13, 'Платный возврат с кампанией', .15, percent, 'Базовая гипотеза; измерим в пилоте'],
  [14, 'Маржинальность дополнительной выручки', .4, percent, 'Сценарная оценка, уточнить у клиники'],
  [15, 'Период сопровождения, месяцев', 3, integer, 'Оценка расходов для окна в 90 дней'],
  [18, 'Настройка и обучение, часов', 50, integer, 'Плановая трудоёмкость'],
  [19, 'Стоимость часа команды, ₽', 2000, money, 'Оценка ставки настройки и сопровождения'],
  [20, 'Инфраструктура, ₽ / месяц', 2000, money, 'Оценка технических расходов'],
  [21, 'Сопровождение, часов / месяц', 5, decimal, 'Плановая трудоёмкость'],
  [22, 'Минут на пациента', 5, decimal, 'Один проход по доступной базе'],
  [23, 'Час администратора, ₽', 450, money, 'Оценка полной стоимости часа'],
  [24, 'Другие затраты за период, ₽', 0, money, 'Локальные шаблоны, действующий канал связи'],
];
section(pilot, 'B17:C17', 'Ресурсы и ставки');
for (const [row, label, value, format, source] of pilotInputs) {
  set(pilot, `B${row}`, label);
  set(pilot, `C${row}`, value);
  set(pilot, `G${row}`, source);
  const cell = pilot.getRange(`C${row}`);
  cell.setNumberFormat(format);
  cell.format.fill = colors.input;
  cell.format.font.color = colors.blue;
}
validate('C11:C14', 'decimal', 0, 1, pilot);
validate('C15', 'whole', 1, 120, pilot);
validate('C18:C24', 'decimal', 0, 1000000000, pilot);

section(pilot, 'B27:C27', 'Сценарный результат за 90 дней');
const pilotResults = [
  [28, 'Дополнительные оплаченные визиты', ['E8', 'C12', 'C13'], 'E8*(C13-C12)', decimal],
  [29, 'Дополнительная выручка', ['F8', 'C12', 'C13'], 'F8*(C13-C12)', money],
  [30, 'Дополнительный маржинальный доход', ['C29', 'C14'], 'C29*C14', money],
  [31, 'Настройка и обучение', ['C18', 'C19'], 'C18*C19', money],
  [32, 'Инфраструктура и сопровождение', ['C15', 'C19', 'C20', 'C21'], 'C15*(C20+C21*C19)', money],
  [33, 'Работа администратора', ['E8', 'C22', 'C23'], 'E8*C22/60*C23', money],
  [34, 'Другие затраты', ['C24'], 'C24', money],
  [35, 'Общие затраты', ['C31', 'C32', 'C33', 'C34'], 'SUM(C31:C34)', money],
  [36, 'Эффект после затрат', ['C30', 'C35'], 'C30-C35', money],
  [37, 'ROI', ['C35', 'C36'], 'IF(C35>0,C36/C35,"н/п")', percent],
  [38, 'Прирост возврата для безубыточности', ['C35', 'F8', 'C14'], 'IF(F8*C14>0,C35/(F8*C14),"н/п")', percent],
  [39, 'Окупаемость, месяцев', ['C15', 'C30', 'C31', 'C35', 'C36'], 'IF(C31=0,"н/п",IF(C30<=C35-C31,"нет",IF(C36<0,">"&C15,C31*C15/(C30-C35+C31))))', decimal],
];
for (const [row, label, refs, expression, format] of pilotResults) {
  set(pilot, `B${row}`, label);
  formula(pilot, `C${row}`, safe(refs.join(','), refs.length, expression));
  pilot.getRange(`C${row}`).setNumberFormat(format);
}
section(pilot, 'B36:C36', 'Эффект после затрат');
set(pilot, 'G28', 'Один платный визит на дополнительный возврат');
set(pilot, 'G38', 'Разница долей в п. п. при тех же охвате, чеке и расходах');
set(pilot, 'G39', 'При равномерном эффекте и расходах по месяцам');
header(pilot, 'B41:F41', ['Сценарий', 'Платный возврат', 'Доп. выручка, ₽', 'Эффект после затрат, ₽', 'ROI']);
pilot.getRange('B42:B44').values = [['Без прироста'], ['Базовый'], ['С высоким возвратом']];
formula(pilot, 'C42', safe('C12', 1, 'C12'));
formula(pilot, 'C43', safe('C13', 1, 'C13'));
set(pilot, 'C44', .2);
pilot.getRange('C44').format.fill = colors.input;
pilot.getRange('C44').format.font.color = colors.blue;
validate('C44', 'decimal', 0, 1, pilot);
pilot.getRange('C42:C44').setNumberFormat(percent);
pilot.getRange('D42:E44').setNumberFormat(money);
pilot.getRange('F42:F44').setNumberFormat(percent);
for (const row of [42, 43, 44]) {
  formula(pilot, 'D' + row, safe('F8,C12,C' + row, 3, 'F8*(C' + row + '-C12)'));
  formula(pilot, 'E' + row, safe('D' + row + ',C14,C35', 3, 'D' + row + '*C14-C35'));
  formula(pilot, 'F' + row, safe('E' + row + ',C35', 2, 'IF(C35>0,E' + row + '/C35,"н/п")'));
}
set(pilot, 'B46', 'Источник исторических данных и ограничения расчёта описаны в ECONOMICS.md.');
set(pilot, 'B47', 'Приглашение не указывает цену. Чек второго визита применяется только к платному возврату.');

// Проверка допущений и границ в этой же модели; тестовые числа перед экспортом удаляются.
const value = (sheet, address) => sheet.getRange(address).values[0][0];
const approx = (actual, expected) => assert(typeof actual === 'number' && Math.abs(actual - expected) < 0.000001, `${actual} != ${expected}`);
assert.equal(value(model, 'C10'), missing);
const touched = ['C10', 'C13:E16', 'C22:C23', 'C29:C38', 'C20', 'C43'];
const original = touched.map(address => [address, input.getRange(address).values]);
set(input, 'C10', 1);
input.getRange('C13:E16').values = [[100, .8, 5000], [40, .75, 40000], [60, .5, 6000], [30, 1, 10000]];
input.getRange('C22:C23').values = [[.02], [.4]];
input.getRange('C29:C38').values = [[10000], [100], [200], [100], [.05], [.5], [1], [5], [5], [300]];
approx(value(model, 'E36'), 170);
approx(value(model, 'G36'), 2080000);
approx(value(model, 'C55'), 8335);
approx(value(model, 'C14'), 39905);
approx(value(model, 'C15'), 39905 / 18335);
for (const [col, revenue, net] of [['C', 41600, -1695], ['D', 145600, 39905], ['E', 270400, 89825]]) {
  approx(value(model, `${col}24`), revenue); approx(value(model, `${col}25`), net);
}
approx(value(model, 'C16'), 10000 / ((58240 - 8335) / 12));
approx(value(model, 'C26'), -1695 / 18335);
approx(value(model, 'E27'), 10000 / ((108160 - 8335) / 12));
assert.equal(value(model, 'C27'), '>12 мес.');
set(input, 'C20', 3); approx(value(model, 'C10'), 270400);
set(input, 'C20', 2); set(input, 'E13', 6000); approx(value(model, 'C10'), 151200);
set(input, 'E13', 5000); set(input, 'C43', null);
approx(value(model, 'C10'), 145600); assert.equal(value(model, 'C24'), missing);
set(input, 'C20', 1); assert.equal(value(model, 'C10'), missing); set(input, 'C20', 2);
set(input, 'C10', 0); assert.equal(value(model, 'C10'), missing); set(input, 'C10', 1);
set(input, 'C22', .1); approx(value(model, 'C10'), -20800); set(input, 'C22', .02);
set(input, 'C23', 0); approx(value(model, 'C14'), -18335);
set(input, 'C23', null); assert.equal(value(model, 'C14'), missing);
set(input, 'C13', 2000); assert.equal(value(model, 'C10'), missing);
input.getRange('C13:E13').values = [[0, null, null]];
approx(value(model, 'C10'), 117600);
set(input, 'C23', .4); input.getRange('C29:C38').values = Array.from({ length: 10 }, () => [0]);
assert.equal(value(model, 'C15'), 'н/п'); assert.equal(value(model, 'C16'), 'н/п');
for (const [address, matrix] of original) input.getRange(address).values = matrix;
assert.equal(value(model, 'C10'), missing);

approx(value(pilot, 'C8'), 771);
approx(value(pilot, 'C28'), 30.84);
approx(value(pilot, 'C29'), 441480.2584);
approx(value(pilot, 'C35'), 159130);
approx(value(pilot, 'C36'), 17462.10336);
approx(value(pilot, 'C37'), 17462.10336 / 159130);
approx(value(pilot, 'C38'), 159130 / 3531842.0672);
approx(value(pilot, 'C39'), 100000 * 3 / (176592.10336 - 59130));
approx(value(pilot, 'E42'), -159130);
approx(value(pilot, 'E43'), 17462.10336);
approx(value(pilot, 'E44'), 194054.20672);
set(pilot, 'C13', .2);
approx(value(pilot, 'C36'), 194054.20672);
approx(value(pilot, 'C39'), 100000 * 3 / (353184.20672 - 59130));
set(pilot, 'C13', .15);
set(pilot, 'C14', .3); approx(value(pilot, 'C36'), -26685.92248);
set(pilot, 'C14', null); assert.equal(value(pilot, 'C36'), missing);
set(pilot, 'C14', .4);

wb.recalculate();
const summaryCheck = await wb.inspect({ kind: 'table', range: 'Экономика!B7:C17', include: 'values,formulas', tableMaxRows: 11, tableMaxCols: 2, maxChars: 2400 });
console.log(summaryCheck.ndjson);
const errors = await wb.inspect({ kind: 'match', searchTerm: '#REF!|#DIV/0!|#VALUE!|#NAME\\?|#N/A|#NUM!|#NULL!|#SPILL!|#CALC!', options: { useRegex: true, maxResults: 20 }, summary: 'Проверка формул' });
console.log(errors.ndjson);
for (const [sheetName, range, name] of [['Экономика', 'B2:G27', 'summary'], ['Экономика', 'B30:G62', 'calculation'], ['Вводные', 'B2:G47', 'inputs'], ['Пилот 90 дней', 'B2:G47', 'pilot']]) {
  if (process.argv[4] === '--inputs-only' && name !== 'inputs') continue;
  const preview = await wb.render({ sheetName, range, scale: 1.3, format: 'png' });
  await fs.writeFile(path.join(previewDir, `${name}.png`), new Uint8Array(await preview.arrayBuffer()));
}
const xlsx = await SpreadsheetFile.exportXlsx(wb);
const staged = path.join(outputDir, 'economics.xlsx');
await xlsx.save(staged);
await fs.copyFile(staged, path.join(docsDir, 'economics.xlsx'));
await fs.rm(outputDir, { recursive: true });
try { await fs.rmdir(path.dirname(outputDir)); } catch { /* В папке могут быть другие результаты. */ }
console.log('Проверены сценарии, отсутствие вводных, нулевые значения, пересечения групп, отрицательный дополнительный эффект и смета пилота. В сохранённой книге остались только опубликованные агрегаты и обозначенные допущения.');
