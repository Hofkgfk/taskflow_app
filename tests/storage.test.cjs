const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const context = { window: {} };
vm.createContext(context);
vm.runInContext(
  fs.readFileSync(path.join(__dirname, '..', 'js', 'storage.js'), 'utf8'),
  context
);

const storage = context.window.TaskFlowStorage;

test('legacy weekly recurrence data keeps its previous weekly behavior', () => {
  const task = storage.normalizeTaskItem({
    id: 'legacy',
    title: 'Ôn bài',
    date: '2026-12-14',
    recurrence: {
      seriesId: 'legacy-series',
      weekdays: [1],
      startDate: '2026-12-14',
      endMode: 'count',
      totalCount: 3,
      occurrenceIndex: 1
    }
  });

  assert.equal(task.recurrence.frequency, 'week');
  assert.equal(task.recurrence.interval, 1);
  assert.deepEqual(Array.from(task.recurrence.weekdays), [1]);
});

test('daily and monthly recurrence intervals normalize without weekday constraints', () => {
  const daily = storage.normalizeTaskItem({
    id: 'daily',
    title: 'Uống thuốc',
    date: '2026-12-14',
    recurrence: {
      seriesId: 'daily-series',
      frequency: 'day',
      interval: 3,
      weekdays: [],
      startDate: '2026-12-14',
      endMode: 'count',
      totalCount: 4,
      occurrenceIndex: 1
    }
  });
  const monthly = storage.normalizeTaskItem({
    id: 'monthly',
    title: 'Thanh toán',
    date: '2026-12-14',
    recurrence: {
      seriesId: 'monthly-series',
      frequency: 'month',
      interval: 2,
      weekdays: [],
      startDate: '2026-12-14',
      endMode: 'date',
      totalCount: 5,
      endDate: '2027-12-14',
      occurrenceIndex: 1
    }
  });

  assert.equal(daily.recurrence.frequency, 'day');
  assert.equal(daily.recurrence.interval, 3);
  assert.deepEqual(Array.from(daily.recurrence.weekdays), []);
  assert.equal(monthly.recurrence.frequency, 'month');
  assert.equal(monthly.recurrence.interval, 2);
  assert.equal(monthly.recurrence.totalCount, 5);
  assert.equal(monthly.recurrence.endDate, '2027-12-14');
});
