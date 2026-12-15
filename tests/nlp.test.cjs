const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const context = { window: {} };
vm.createContext(context);
vm.runInContext(
  fs.readFileSync(path.join(__dirname, '..', 'js', 'nlp.js'), 'utf8'),
  context
);

const nlp = context.window.TaskFlowNLP;
const now = new Date(2026, 11, 14, 12);

test('T2 is recognized as the next Monday date', () => {
  const parsed = nlp.parseVietnameseTaskInput('Họp T2', [], now);
  const suggestions = nlp.getDateSuggestions('Họp T2', now);

  assert.equal(parsed.title, 'Họp');
  assert.equal(parsed.date, '2026-12-21');
  assert.equal(parsed.recurrence, null);
  assert.ok(suggestions.some(item => item.matchText === 'T2'));
});

test('numeric repeat count and weekday create recurrence data', () => {
  const parsed = nlp.parseVietnameseTaskInput('Ôn bài lặp 3 lần T2', [], now);

  assert.equal(parsed.title, 'Ôn bài');
  assert.equal(parsed.date, '2026-12-21');
  assert.deepEqual(Array.from(parsed.recurrence.weekdays), [1]);
  assert.equal(parsed.recurrence.endMode, 'count');
  assert.equal(parsed.recurrence.totalCount, 3);
  assert.equal(parsed.error, null);
});

test('a recurrence retains both its count and end-date limits', () => {
  const parsed = nlp.parseVietnameseTaskInput(
    'Ôn bài lặp 3 lần T2 đến 30/12/2026',
    [],
    now
  );

  assert.equal(parsed.recurrence.totalCount, 3);
  assert.equal(parsed.recurrence.endDate, '2026-12-30');
});

test('repeat with an end date works without an explicit start date', () => {
  const parsed = nlp.parseVietnameseTaskInput('Ôn bài lặp T2 đến 30/12/2026', [], now);

  assert.equal(parsed.title, 'Ôn bài');
  assert.equal(parsed.date, '2026-12-21');
  assert.equal(parsed.recurrence.startDate, '2026-12-21');
  assert.equal(parsed.recurrence.endMode, 'date');
  assert.equal(parsed.recurrence.endDate, '2026-12-30');
  assert.equal(parsed.error, null);
});

test('an end date without a year rolls into the next calendar year when needed', () => {
  const parsed = nlp.parseVietnameseTaskInput('Ôn bài lặp T2 đến 03/01', [], now);

  assert.equal(parsed.recurrence.endDate, '2027-01-03');
  assert.equal(parsed.error, null);
});

test('an end-only date range starts today while an unmarked date remains a task date', () => {
  const range = nlp.parseVietnameseTaskInput('Dọn nhà đến 20/12/2026', [], now);
  const singleDate = nlp.parseVietnameseTaskInput('Dọn nhà 20/12/2026', [], now);

  assert.equal(range.date, '2026-12-14');
  assert.equal(range.endDate, '2026-12-20');
  assert.equal(singleDate.date, '2026-12-20');
  assert.equal(singleDate.endDate, null);
});

test('existing explicit date ranges remain unchanged', () => {
  const parsed = nlp.parseVietnameseTaskInput('Báo cáo 14/12 - 18/12', [], now);

  assert.equal(parsed.title, 'Báo cáo');
  assert.equal(parsed.date, '2026-12-14');
  assert.equal(parsed.endDate, '2026-12-18');
});

test('ordinary “lặp lại” task titles are not mistaken for recurrence commands', () => {
  const parsed = nlp.parseVietnameseTaskInput('Ôn bài lặp lại T2', [], now);

  assert.equal(parsed.title, 'Ôn bài lặp lại');
  assert.equal(parsed.date, '2026-12-21');
  assert.equal(parsed.recurrence, null);
  assert.equal(parsed.error, null);
});

test('weekly cadence phrases parse weekday and an end date in the following year', () => {
  const parsed = nlp.parseVietnameseTaskInput(
    'Họp nhóm mỗi tuần 1 lần vào thứ 4, kết thúc vào 11/3 năm sau',
    [],
    now
  );

  assert.equal(parsed.title, 'Họp nhóm');
  assert.equal(parsed.date, '2026-12-16');
  assert.equal(parsed.recurrence.frequency, 'week');
  assert.equal(parsed.recurrence.interval, 1);
  assert.deepEqual(Array.from(parsed.recurrence.weekdays), [3]);
  assert.equal(parsed.recurrence.endDate, '2027-03-11');
  assert.equal(parsed.error, null);
});

test('repeat interval phrases and separate count limits are parsed together', () => {
  const parsed = nlp.parseVietnameseTaskInput(
    'Tập thể dục mỗi lần cách nhau 3 ngày, lặp 4 lần',
    [],
    now
  );

  assert.equal(parsed.title, 'Tập thể dục');
  assert.equal(parsed.recurrence.frequency, 'day');
  assert.equal(parsed.recurrence.interval, 3);
  assert.equal(parsed.recurrence.totalCount, 4);
  assert.equal(parsed.error, null);
});

test('daily and monthly recurrence cadence is supported', () => {
  const daily = nlp.parseVietnameseTaskInput('Uống thuốc mỗi ngày, lặp 5 lần', [], now);
  const monthly = nlp.parseVietnameseTaskInput('Thanh toán mỗi 2 tháng, lặp 3 lần', [], now);

  assert.equal(daily.recurrence.frequency, 'day');
  assert.equal(daily.recurrence.interval, 1);
  assert.equal(monthly.recurrence.frequency, 'month');
  assert.equal(monthly.recurrence.interval, 2);
});

test('relative day and month phrases without recurrence remain one-off dates', () => {
  const day = nlp.parseVietnameseTaskInput('Gửi báo cáo 3 ngày tiếp theo', [], now);
  const month = nlp.parseVietnameseTaskInput('Kiểm tra 2 tháng sau', [], now);

  assert.equal(day.date, '2026-12-17');
  assert.equal(day.recurrence, null);
  assert.equal(month.date, '2027-02-14');
  assert.equal(month.recurrence, null);
});

test('multiple weekdays without a recurrence produce separate selected dates', () => {
  const parsed = nlp.parseVietnameseTaskInput('Lịch học vào thứ 2 và thứ 4', [], now);

  assert.equal(parsed.title, 'Lịch học');
  assert.equal(parsed.date, '2026-12-16');
  assert.deepEqual(Array.from(parsed.dates), ['2026-12-16', '2026-12-21']);
  assert.equal(parsed.recurrence, null);
});

test('multiple weekdays with a cadence become weekday constraints on one series', () => {
  const parsed = nlp.parseVietnameseTaskInput(
    'Lịch học mỗi tuần vào thứ 2 và thứ 4, lặp 4 lần',
    [],
    now
  );

  assert.equal(parsed.title, 'Lịch học');
  assert.deepEqual(Array.from(parsed.recurrence.weekdays), [1, 3]);
  assert.equal(parsed.recurrence.frequency, 'week');
  assert.equal(parsed.recurrence.totalCount, 4);
});

test('calendar recurrence dates respect weekday, interval, and count limits', () => {
  const weeklyTask = {
    date: '2026-12-14',
    completed: false,
    recurrence: {
      frequency: 'week',
      interval: 1,
      weekdays: [1, 3],
      startDate: '2026-12-14',
      totalCount: 4,
      occurrenceIndex: 1
    }
  };
  assert.equal(nlp.taskHasScheduledOccurrence(weeklyTask, '2026-12-14'), true);
  assert.equal(nlp.taskHasScheduledOccurrence(weeklyTask, '2026-12-16'), true);
  assert.equal(nlp.taskHasScheduledOccurrence(weeklyTask, '2026-12-23'), true);
  assert.equal(nlp.taskHasScheduledOccurrence(weeklyTask, '2026-12-28'), false);

  const dailyTask = {
    date: '2026-12-14',
    completed: false,
    recurrence: {
      frequency: 'day',
      interval: 3,
      weekdays: [],
      startDate: '2026-12-14',
      totalCount: 3,
      occurrenceIndex: 1
    }
  };
  assert.equal(nlp.taskHasScheduledOccurrence(dailyTask, '2026-12-17'), true);
  assert.equal(nlp.taskHasScheduledOccurrence(dailyTask, '2026-12-18'), false);
  assert.equal(nlp.taskHasScheduledOccurrence(dailyTask, '2026-12-23'), false);

  const monthlyTask = {
    date: '2027-01-31',
    completed: false,
    recurrence: {
      frequency: 'month',
      interval: 1,
      weekdays: [],
      startDate: '2027-01-31',
      totalCount: 3,
      occurrenceIndex: 1
    }
  };
  assert.equal(nlp.taskHasScheduledOccurrence(monthlyTask, '2027-02-28'), true);
  assert.equal(nlp.taskHasScheduledOccurrence(monthlyTask, '2027-03-31'), true);
  assert.equal(nlp.taskHasScheduledOccurrence(monthlyTask, '2027-04-30'), false);

  weeklyTask.completed = true;
  assert.equal(nlp.taskHasScheduledOccurrence(weeklyTask, '2026-12-16'), false);
});

test('completed recurrence projections honor completion ranges and excluded dates', () => {
  const task = {
    date: '2026-12-14',
    completed: true,
    recurrence: {
      frequency: 'day',
      interval: 1,
      weekdays: [],
      startDate: '2026-12-14',
      endDate: '2026-12-16',
      completedFromDate: '2026-12-14',
      excludedDates: ['2026-12-15']
    }
  };

  assert.equal(nlp.taskHasScheduledOccurrence(task, '2026-12-14'), true);
  assert.equal(nlp.taskHasScheduledOccurrence(task, '2026-12-15'), false);
  assert.equal(nlp.taskHasScheduledOccurrence(task, '2026-12-16'), true);
  assert.equal(nlp.taskHasScheduledOccurrence(task, '2026-12-17'), false);
});
