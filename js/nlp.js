/**
 * Bộ tiện ích xử lý thời gian địa phương, bảo mật HTML,
 * nhận diện từ khóa cần chú ý ("dl", "deadline"), nhận diện tag
 * và phân tích ngôn ngữ tự nhiên tiếng Việt (Smart NLP Parsing).
 */
(function (global) {
  'use strict';

  function genId(prefix = 't') {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function toISODate(d) {
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  function addDays(dateObj, days) {
    const copy = new Date(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate());
    copy.setDate(copy.getDate() + days);
    return copy;
  }

  function addMonths(dateObj, months) {
    const targetMonth = dateObj.getMonth() + months;
    const target = new Date(dateObj.getFullYear(), targetMonth, 1);
    const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
    target.setDate(Math.min(dateObj.getDate(), lastDay));
    return target;
  }

  function formatDisplayDate(isoStr) {
    if (!isoStr) return '';
    const todayStr = toISODate(new Date());
    const tomorrowStr = toISODate(addDays(new Date(), 1));
    const afterTomorrowStr = toISODate(addDays(new Date(), 2));
    const yesterdayStr = toISODate(addDays(new Date(), -1));

    if (isoStr === todayStr) return 'Hôm nay';
    if (isoStr === tomorrowStr) return 'Ngày mai';
    if (isoStr === afterTomorrowStr) return 'Ngày mốt';
    if (isoStr === yesterdayStr) return 'Hôm qua';

    const [y, m, d] = isoStr.split('-');
    const currentYear = String(new Date().getFullYear());
    return y === currentYear ? `${d}/${m}` : `${d}/${m}/${y}`;
  }

  function formatDisplayTime(value) {
    const match = String(value || '').match(/^([01]\d|2[0-3]):([0-5]\d)$/);
    if (!match) return '';
    const date = new Date(2026, 0, 1, Number(match[1]), Number(match[2]));
    return new Intl.DateTimeFormat(undefined, {
      hour: 'numeric',
      minute: '2-digit'
    }).format(date);
  }

  function isTaskOverdue(task) {
    if (task.completed || !task.date) return false;
    const now = new Date();
    const todayStr = toISODate(now);
    const deadlineDate = task.endDate || task.date;
    if (deadlineDate < todayStr) return true;
    if (deadlineDate === todayStr && task.time) {
      const nowTime = `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
      return task.time < nowTime;
    }
    return false;
  }

  function dateFromISO(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
    const [year, month, day] = value.split('-').map(Number);
    const date = new Date(year, month - 1, day);
    return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
      ? date
      : null;
  }

  function isRecurrenceDate(isoDate, recurrence) {
    const date = dateFromISO(isoDate);
    const start = recurrence && dateFromISO(recurrence.startDate);
    if (!date || !start) return false;
    const dayOffset = Math.round((date - start) / 86400000);
    if (dayOffset < 0) return false;

    const interval = Math.max(1, Number(recurrence.interval) || 1);
    const frequency = recurrence.frequency || 'week';
    const weekdays = Array.isArray(recurrence.weekdays) ? recurrence.weekdays : [];
    if (frequency === 'day' && dayOffset % interval !== 0) return false;
    if (frequency === 'week' && Math.floor(dayOffset / 7) % interval !== 0) return false;
    if (frequency === 'month') {
      const monthOffset =
        (date.getFullYear() - start.getFullYear()) * 12 +
        date.getMonth() - start.getMonth();
      if (monthOffset % interval !== 0) return false;
    }

    if (weekdays.length) {
      if (!weekdays.includes(date.getDay())) return false;
    } else if (frequency === 'week') {
      if (date.getDay() !== start.getDay()) return false;
    } else if (frequency === 'month') {
      const lastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
      if (date.getDate() !== Math.min(start.getDate(), lastDay)) return false;
    }

    return true;
  }

  function getOccurrenceDate(startDate, recurrence, occurrenceIndex) {
    if (!startDate || !recurrence || occurrenceIndex < 1) return null;
    const date = dateFromISO(startDate);
    if (!date) return null;
    let occurrence = 0;
    for (let offset = 0; offset < 36500; offset += 1) {
      const candidate = toISODate(date);
      if (isRecurrenceDate(candidate, recurrence)) {
        occurrence += 1;
        if (occurrence === occurrenceIndex) return candidate;
      }
      date.setDate(date.getDate() + 1);
    }
    return null;
  }

  function taskOccursOnDate(task, isoDate) {
    if (!task.date || !isoDate) return false;
    return task.date <= isoDate && (task.endDate || task.date) >= isoDate;
  }

  function taskHasScheduledOccurrence(task, isoDate) {
    const recurrence = task.recurrence;
    if (!recurrence) return taskOccursOnDate(task, isoDate);
    if (!task.date || !isoDate || isoDate < task.date) return false;
    if (task.completed && isoDate === task.date) return true;
    if (Array.isArray(recurrence.excludedDates) && recurrence.excludedDates.includes(isoDate)) {
      return false;
    }
    const completedProjection = task.completed &&
      recurrence.completedFromDate &&
      isoDate >= recurrence.completedFromDate;
    if (task.completed && !completedProjection) return false;
    if (!isRecurrenceDate(isoDate, recurrence)) return false;
    if (recurrence.endDate && isoDate > recurrence.endDate) return false;

    let occurrenceIndex = Number(recurrence.occurrenceIndex) || 1;
    const totalCount = Number(recurrence.totalCount);
    const hasTotalCount = Number.isFinite(totalCount) && totalCount > 0;
    if (hasTotalCount && occurrenceIndex > totalCount) return false;
    if (isoDate === task.date) return true;

    const date = dateFromISO(task.date);
    const target = dateFromISO(isoDate);
    if (!date || !target) return false;
    date.setDate(date.getDate() + 1);
    while (date <= target) {
      const candidate = toISODate(date);
      if (isRecurrenceDate(candidate, recurrence)) {
        occurrenceIndex += 1;
        if (candidate === isoDate) {
          return !hasTotalCount || occurrenceIndex <= totalCount;
        }
      }
      date.setDate(date.getDate() + 1);
    }
    return false;
  }

  function getLocalTimezoneLabel() {
    const offsetMin = -new Date().getTimezoneOffset();
    const sign = offsetMin >= 0 ? '+' : '-';
    const absHours = Math.floor(Math.abs(offsetMin) / 60);
    const absMins = Math.abs(offsetMin) % 60;
    return absMins === 0
      ? `GMT${sign}${absHours}`
      : `GMT${sign}${absHours}:${pad2(absMins)}`;
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function detectAttentionKeyword(text) {
    return /(?:^|[\s#])(dl|deadline)(?=$|[\s.,;!?])/i.test(String(text || ''));
  }

  function detectMatchedTagIds(text, tags) {
    const lowerText = String(text || '').toLowerCase();
    const matched = [];

    (tags || []).forEach(tag => {
      const terms = [tag.name.toLowerCase(), ...(tag.keywords || [])].filter(Boolean);
      const hit = terms.some(term => lowerText.includes(term));
      if (hit) matched.push(tag.id);
    });

    return matched;
  }

  function parseVietnameseRelativePhrase(workingStr, now) {
    const phraseRegex =
      /(?:^|\s)(?:vào\s+)?(sáng\s+nay|trưa\s+nay|chiều\s+nay|tối\s+nay|đêm\s+nay|hôm\s+nay|sáng\s+mai|trưa\s+mai|chiều\s+mai|tối\s+mai|đêm\s+mai|ngày\s+mai|hôm\s+sau|ngày\s+mốt)(?=\s|$|[.,;!?])/i;

    const match = workingStr.match(phraseRegex);
    if (!match) return null;

    const normalized = match[1].toLowerCase().replace(/\s+/g, ' ').trim();
    let date = null;
    let impliedTime = null;

    if (normalized.endsWith('nay')) {
      date = toISODate(now);
      if (normalized === 'sáng nay') impliedTime = '08:00';
      else if (normalized === 'trưa nay') impliedTime = '12:00';
      else if (normalized === 'chiều nay') impliedTime = '14:00';
      else if (normalized === 'tối nay') impliedTime = '20:00';
      else if (normalized === 'đêm nay') impliedTime = '22:00';
    } else if (normalized.endsWith('mai')) {
      date = toISODate(addDays(now, 1));
      if (normalized === 'sáng mai') impliedTime = '08:00';
      else if (normalized === 'trưa mai') impliedTime = '12:00';
      else if (normalized === 'chiều mai') impliedTime = '14:00';
      else if (normalized === 'tối mai') impliedTime = '20:00';
      else if (normalized === 'đêm mai') impliedTime = '22:00';
    } else if (normalized === 'hôm sau' || normalized === 'ngày mốt') {
      date = toISODate(addDays(now, 2));
    }

    return {
      fullMatch: match[0],
      date,
      impliedTime
    };
  }

  function parseDateParts(dayValue, monthValue, yearValue, fallbackYear) {
    const day = parseInt(dayValue, 10);
    const month = parseInt(monthValue, 10);
    let year = yearValue ? parseInt(yearValue, 10) : fallbackYear;
    if (year < 100) year += 2000;
    const date = new Date(year, month - 1, day);
    if (
      date.getFullYear() !== year ||
      date.getMonth() !== month - 1 ||
      date.getDate() !== day
    ) return null;
    return date;
  }

  function parseVietnameseDateRange(workingStr, now) {
    const rangeRegex =
      /(?:^|\s)(?:ngày\s+)?(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?\s*(?:đến|tới|–|—|\s+-\s+)\s*(?:ngày\s+)?(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?(?=\s|$|[.,;!?])/i;
    const match = workingStr.match(rangeRegex);
    if (!match) return null;

    const startDate = parseDateParts(match[1], match[2], match[3], now.getFullYear());
    if (!startDate) return { fullMatch: match[0], invalid: true };
    let endYear = match[6] ? parseInt(match[6], 10) : startDate.getFullYear();
    if (match[6] && endYear < 100) endYear += 2000;
    if (!match[6] && parseInt(match[5], 10) < parseInt(match[2], 10)) {
      endYear += 1;
    }

    const endDate = parseDateParts(match[4], match[5], String(endYear), now.getFullYear());
    if (!endDate || endDate < startDate) return { fullMatch: match[0], invalid: true };
    const startISO = toISODate(startDate);
    const endISO = toISODate(endDate);
    return {
      fullMatch: match[0],
      date: startISO,
      endDate: endISO > startISO ? endISO : null
    };
  }

  function getVietnameseWeekday(phrase) {
    const normalized = String(phrase || '').toLocaleLowerCase('vi').replace(/\s+/g, ' ').trim();
    if (/^(chủ nhật|cn)$/.test(normalized)) return 0;
    const shortMatch = normalized.match(/^t\s*([2-7])$/);
    if (shortMatch) return Number(shortMatch[1]) - 1;
    const match = normalized.match(/^thứ\s*(hai|ba|tư|bốn|năm|sáu|bảy|[2-7])$/);
    if (!match) return null;
    const values = { hai: 1, ba: 2, tư: 3, bốn: 3, năm: 4, sáu: 5, bảy: 6 };
    const token = match[1];
    return /^\d$/.test(token) ? Number(token) - 1 : values[token];
  }

  function getVietnameseWeekdayName(day) {
    return ['chủ nhật', 'thứ hai', 'thứ ba', 'thứ tư', 'thứ năm', 'thứ sáu', 'thứ bảy'][day];
  }

  function dateInWeek(now, weekday, weekOffset) {
    const monday = addDays(now, -((now.getDay() + 6) % 7));
    return addDays(monday, weekOffset * 7 + (weekday === 0 ? 6 : weekday - 1));
  }

  function parseVietnameseWeekdayPhrase(workingStr, now) {
    const match = workingStr.match(
      /(?:^|\s)(?:vào\s+)?(thứ\s*(?:hai|ba|tư|bốn|năm|sáu|bảy|[2-7])|t\s*[2-7]|chủ\s+nhật|cn)(?:\s+(?:(\d+)\s+)?tuần\s+(này|sau|tới|nữa))?(?=\s|$|[.,;!?])/i
    );
    if (!match) return null;

    const weekday = getVietnameseWeekday(match[1]);
    if (weekday === null) return null;
    const weekModifier = match[3] ? match[3].toLowerCase() : null;
    const requestedWeeks = match[2] ? parseInt(match[2], 10) : 1;
    if (!Number.isSafeInteger(requestedWeeks) || requestedWeeks > 520) return null;
    let weekOffset = Math.max(1, requestedWeeks);
    if (weekModifier === 'này') weekOffset = 0;
    else if (!match[2] && weekModifier) weekOffset = 1;

    let date;
    if (weekModifier) {
      date = dateInWeek(now, weekday, weekOffset);
    } else {
      const daysAhead = (weekday - now.getDay() + 7) % 7 || 7;
      date = addDays(now, daysAhead);
    }

    return { fullMatch: match[0], date: toISODate(date), impliedTime: null };
  }

  function findVietnameseWeekdayPhrases(workingStr, now) {
    const regex =
      /(?:^|\s)(?:vào\s+)?(thứ\s*(?:hai|ba|tư|bốn|năm|sáu|bảy|[2-7])|t\s*[2-7]|chủ\s+nhật|cn)(?:\s+(?:(\d+)\s+)?tuần\s+(này|sau|tới|nữa))?(?=\s|$|[.,;!?])/gi;
    return Array.from(workingStr.matchAll(regex))
      .map(match => parseVietnameseWeekdayPhrase(match[0], now))
      .filter(Boolean);
  }

  function parseVietnameseWeekOffsetPhrase(workingStr, now) {
    const match = workingStr.match(
      /(?:^|\s)(?:(\d+)\s+)?(ngày|tuần|tháng)\s+(sau|tới|nữa|tiếp(?:\s+theo)?)(?=\s|$|[.,;!?])/i
    );
    if (!match) return null;
    const amount = parseInt(match[1] || '1', 10);
    if (!Number.isSafeInteger(amount) || amount > 1200) return null;
    const unit = match[2].toLowerCase();
    const date = unit === 'ngày'
      ? addDays(now, amount)
      : unit === 'tuần'
        ? addDays(now, amount * 7)
        : addMonths(now, amount);
    return {
      fullMatch: match[0],
      date: toISODate(date),
      impliedTime: null
    };
  }

  function extractRecurrence(working) {
    const consecutive = working.match(
      /(?:^|\s)(?:lặp|lap)\s+(\d+)\s+ngày\s+tiếp(?:\s+theo)?(?=\s|$|[.,;!?])/i
    );
    if (consecutive) {
      return {
        requested: true,
        frequency: 'day',
        interval: 1,
        count: Number(consecutive[1]),
        fullMatch: consecutive[0]
      };
    }

    const patterns = [
      /(?:^|\s)(?:(?:lặp|lap)\s+)?mỗi\s+lần\s+cách\s+nhau\s+(\d+)\s+(ngày|tuần|tháng)(?=\s|$|[.,;!?])/i,
      /(?:^|\s)(?:(?:lặp|lap)\s+)?mỗi\s+(?:(\d+)\s+)?(ngày|tuần|tháng)(?:\s+(?:tiếp(?:\s+theo)?|sau))?(?:\s+(?:1|một)\s+lần)?(?=\s|$|[.,;!?])/i,
      /(?:^|\s)(?:(?:lặp|lap)\s+)?(?:(\d+)\s+)?(ngày|tuần|tháng)\s+(?:mỗi\s+)?(?:1|một)\s+lần(?=\s|$|[.,;!?])/i,
      /(?:^|\s)(?:1|một)\s+lần\s+mỗi\s+(?:(\d+)\s+)?(ngày|tuần|tháng)(?=\s|$|[.,;!?])/i,
      /(?:^|\s)(?:lặp|lap)\s+(\d+)\s+(ngày|tuần|tháng)(?:\s+(?:tiếp(?:\s+theo)?|sau))?(?=\s|$|[.,;!?])/i
    ];
    for (const pattern of patterns) {
      const match = working.match(pattern);
      if (!match) continue;
      const unit = match[2].toLowerCase();
      const interval = Number(match[1] || 1);
      if (!Number.isSafeInteger(interval) || interval < 1 || interval > 1200) {
        return { requested: true, invalidInterval: true, fullMatch: match[0] };
      }
      return {
        requested: true,
        frequency: unit === 'ngày' ? 'day' : unit === 'tuần' ? 'week' : 'month',
        interval,
        count: null,
        fullMatch: match[0]
      };
    }

    return null;
  }

  function getDateSuggestions(rawText, now = new Date()) {
    const text = String(rawText || '').trim();
    if (!text) return [];

    const weekdayMatch = text.match(
      /(?:^|\s)(thứ\s*(?:hai|ba|tư|năm|sáu|bảy|[2-7])|t\s*[2-7]|chủ\s+nhật|cn)$/i
    );
    if (weekdayMatch) {
      const weekday = getVietnameseWeekday(weekdayMatch[1]);
      if (weekday === null) return [];
      const weekdayName = getVietnameseWeekdayName(weekday);
      return [0, 1, 2].map(weekOffset => {
        const suffix = weekOffset === 0
          ? 'tuần này'
          : weekOffset === 1
            ? 'tuần sau'
            : `${weekOffset} tuần sau`;
        const phrase = `${weekdayName} ${suffix}`;
        const date = toISODate(dateInWeek(now, weekday, weekOffset));
        return { phrase, date, label: `${phrase} · ${formatDisplayDate(date)}`, matchText: weekdayMatch[1] };
      }).filter(suggestion => suggestion.date >= toISODate(now));
    }

    if (/(?:^|\s)thứ$/i.test(text)) {
      const results = [];
      for (let offset = 1; offset <= 7; offset += 1) {
        const date = addDays(now, offset);
        const weekOffset = Math.floor((offset + (now.getDay() + 6) % 7) / 7);
        const suffix = weekOffset < 1 ? 'tuần này' : weekOffset === 1 ? 'tuần sau' : `${weekOffset} tuần sau`;
        const weekdayName = getVietnameseWeekdayName(date.getDay());
        const phrase = `${weekdayName} ${suffix}`;
        results.push({
          phrase,
          date: toISODate(date),
          label: `${phrase} · ${formatDisplayDate(toISODate(date))}`,
          matchText: 'thứ'
        });
      }
      return results;
    }

    const weekMatch = text.match(/(?:^|\s)(?:(\d+)\s+)?tuần\s+(sau|tới|nữa)$/i);
    if (!weekMatch) return [];
    const requestedWeeks = parseInt(weekMatch[1] || '1', 10);
    if (!Number.isSafeInteger(requestedWeeks) || requestedWeeks > 520) return [];
    const weekOffset = Math.max(1, requestedWeeks);
    return [1, 3, 5].map(weekday => {
      const weekdayName = getVietnameseWeekdayName(weekday);
      const suffix = weekOffset === 1 ? 'tuần sau' : `${weekOffset} tuần sau`;
      const phrase = `${weekdayName} ${suffix}`;
      const date = toISODate(dateInWeek(now, weekday, weekOffset));
      return { phrase, date, label: `${phrase} · ${formatDisplayDate(date)}`, matchText: weekMatch[0].trim() };
    });
  }

  function parseVietnameseTaskInput(rawText, existingTags = [], now = new Date()) {
    let working = ' ' + rawText.trim() + ' ';
    let extractedTime = null;
    let extractedDate = null;
    let extractedEndDate = null;
    let recurrenceEndDate = null;
    let recurrenceWeekdays = [];
    let recurrenceCount = null;
    let recurrenceFrequency = 'week';
    let recurrenceInterval = 1;
    let multipleDates = [];
    let recurrenceRequested = false;
    let parseError = null;
    const needsAttention = detectAttentionKeyword(rawText);
    const matchedTagIds = detectMatchedTagIds(rawText, existingTags);

    const recurrenceRule = extractRecurrence(working);
    if (recurrenceRule) {
      recurrenceRequested = true;
      recurrenceFrequency = recurrenceRule.frequency || 'week';
      recurrenceInterval = recurrenceRule.interval || 1;
      recurrenceCount = recurrenceRule.count;
      if (recurrenceRule.invalidInterval) {
        parseError = 'Khoảng lặp phải là số nguyên từ 1 đến 1200.';
      }
      if (recurrenceCount !== null && (!Number.isSafeInteger(recurrenceCount) || recurrenceCount < 1)) {
        parseError = 'Số lần lặp phải là số nguyên từ 1 trở lên.';
      }
      working = working.replace(recurrenceRule.fullMatch, ' ');
    }

    const repeatMatch = working.match(
      /(?:^|\s)(?:lặp|lap)(?!\s+lại\b)(?:\s+(\d+))?(?:\s*(?:lần|lan))?(?=\s|$|[.,;!?])/i
    );
    const hasRecurrenceEndDatePhrase =
      /(?:^|\s)(?:đến|tới|kết\s+thúc(?:\s+vào)?)\s+(?:ngày\s+)?\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?(?:\s+năm\s+sau)?(?=\s|$|[.,;!?])/i.test(working);
    if (repeatMatch && (repeatMatch[1] || hasRecurrenceEndDatePhrase)) {
      recurrenceRequested = true;
      if (repeatMatch[1]) {
        const explicitCount = Number(repeatMatch[1]);
        if (!Number.isSafeInteger(explicitCount) || explicitCount < 1) {
          parseError = 'Số lần lặp phải là số nguyên từ 1 trở lên.';
        } else {
          recurrenceCount = explicitCount;
        }
      }
      working = working.replace(repeatMatch[0], ' ');
    }

    // 1. Giờ cụ thể: 11h, 11h30, 11:30, 11 giờ 30, 11h tối, 2h chiều, 7h sáng...
    const timeRegex =
      /(?:^|\s)(?:lúc\s+)?(\d{1,2})\s*(?:h|giờ|:)\s*(\d{1,2})?\s*(?:p|phút)?\s*(sáng|trưa|chiều|tối|đêm)?(?=\s|$|[.,;!?])/i;
    const timeMatch = working.match(timeRegex);

    if (timeMatch) {
      let hour = parseInt(timeMatch[1], 10);
      const minute = timeMatch[2] ? parseInt(timeMatch[2], 10) : 0;
      const period = timeMatch[3] ? timeMatch[3].toLowerCase() : null;

      if (hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59) {
        if (period) {
          if ((period === 'chiều' || period === 'tối') && hour >= 1 && hour <= 11) {
            hour += 12;
          } else if (period === 'đêm') {
            if (hour >= 6 && hour <= 11) hour += 12;
            else if (hour === 12) hour = 0;
          } else if (period === 'trưa' && hour >= 1 && hour <= 3) {
            hour += 12;
          } else if (period === 'sáng' && hour === 12) {
            hour = 0;
          }
        }
        extractedTime = `${pad2(hour)}:${pad2(minute)}`;
        working = working.replace(timeMatch[0], ' ');
      }
    }

    // 2. Khoảng ngày, ngày trong tuần và cụm tương đối tiếng Việt
    const dateRange = parseVietnameseDateRange(working, now);
    if (dateRange) {
      if (!dateRange.invalid) {
        extractedDate = dateRange.date;
        if (recurrenceRequested) {
          recurrenceEndDate = dateRange.endDate;
        } else {
          extractedEndDate = dateRange.endDate;
        }
      }
      working = working.replace(dateRange.fullMatch, ' ');
    }

    const endDateMatch = working.match(
      /(?:^|\s)(?:đến|tới|kết\s+thúc(?:\s+vào)?)\s+(?:ngày\s+)?(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?(?:\s+(năm\s+sau))?(?=\s|$|[.,;!?])/i
    );
    if (endDateMatch) {
      const endYear = endDateMatch[3]
        ? endDateMatch[3]
        : endDateMatch[4]
          ? String(now.getFullYear() + 1)
          : null;
      let endDate = parseDateParts(
        endDateMatch[1],
        endDateMatch[2],
        endYear,
        now.getFullYear()
      );
      if (endDate) {
        let isoDate = toISODate(endDate);
        const referenceDate = extractedDate || toISODate(now);
        if (!endDateMatch[3] && !endDateMatch[4] && isoDate < referenceDate) {
          const firstFutureYear = endDate.getFullYear() + 1;
          let nextValidDate = null;
          for (let year = firstFutureYear; year <= firstFutureYear + 8; year += 1) {
            nextValidDate = parseDateParts(
              endDateMatch[1],
              endDateMatch[2],
              String(year),
              now.getFullYear()
            );
            if (nextValidDate) break;
          }
          if (nextValidDate) {
            endDate = nextValidDate;
            isoDate = toISODate(endDate);
          }
        }
        if (recurrenceRequested) recurrenceEndDate = isoDate;
        else extractedEndDate = isoDate;
      } else {
        parseError = 'Ngày kết thúc không hợp lệ.';
      }
      working = working.replace(endDateMatch[0], ' ');
    }

    const weekdayPhrases = findVietnameseWeekdayPhrases(working, now);
    if (weekdayPhrases.length > 1 || (recurrenceRequested && weekdayPhrases.length)) {
      const selectedWeekdays = Array.from(new Set(weekdayPhrases
        .map(phrase => {
          const token = phrase.fullMatch.match(
            /(?:thứ\s*(?:hai|ba|tư|bốn|năm|sáu|bảy|[2-7])|t\s*[2-7]|chủ\s+nhật|cn)/i
          );
          return token ? getVietnameseWeekday(token[0]) : null;
        })
        .filter(day => day !== null)));
      const dates = Array.from(new Set(weekdayPhrases.map(phrase => phrase.date))).sort();
      if (recurrenceRequested) recurrenceWeekdays = selectedWeekdays;
      else if (selectedWeekdays.length > 1) multipleDates = dates;
      if (!extractedDate && dates.length) extractedDate = dates[0];
      weekdayPhrases.forEach(phrase => {
        working = working.replace(phrase.fullMatch, ' ');
      });
    }

    const relPhrase = extractedDate
      ? null
      : parseVietnameseWeekdayPhrase(working, now) ||
        parseVietnameseRelativePhrase(working, now) ||
        parseVietnameseWeekOffsetPhrase(working, now);
    if (relPhrase) {
      extractedDate = relPhrase.date;
      if (!extractedTime && relPhrase.impliedTime) {
        extractedTime = relPhrase.impliedTime;
      }
      working = working.replace(relPhrase.fullMatch, ' ');
    }

    // 3. Ngày định dạng dd/mm/yyyy, dd/mm/yy hoặc dd/mm
    if (!extractedDate) {
      const dateRegex =
        /(?:^|\s)(?:ngày\s+)?(\d{1,2})[\/\-](\d{1,2})(?:[\/\-](\d{2,4}))?(?=\s|$|[.,;!?])/i;
      const dateMatch = working.match(dateRegex);
      if (dateMatch) {
        const parsedDate = parseDateParts(dateMatch[1], dateMatch[2], dateMatch[3], now.getFullYear());
        if (parsedDate) {
          extractedDate = toISODate(parsedDate);
          working = working.replace(dateMatch[0], ' ');
        }
      }
    }

    if (!recurrenceRequested && extractedEndDate && !extractedDate) {
      extractedDate = toISODate(now);
      if (extractedEndDate < extractedDate) {
        parseError = 'Ngày kết thúc phải bằng hoặc sau hôm nay.';
      }
    }
    if (
      !recurrenceRequested &&
      extractedEndDate &&
      extractedDate &&
      extractedEndDate < extractedDate
    ) {
      parseError = 'Ngày kết thúc phải bằng hoặc sau ngày bắt đầu.';
    }

    if (extractedTime && !extractedDate) {
      extractedDate = toISODate(now);
    }

    let recurrence = null;
    if (recurrenceRequested) {
      const startDate = extractedDate || toISODate(now);
      const startDateObject = parseDateParts(
        startDate.slice(8, 10),
        startDate.slice(5, 7),
        startDate.slice(0, 4),
        now.getFullYear()
      );
      const weekdays = recurrenceWeekdays.length
        ? recurrenceWeekdays
        : recurrenceFrequency === 'week'
          ? [startDateObject.getDay()]
          : [];
      const endMode = recurrenceEndDate ? 'date' : 'count';
      if (recurrenceCount === null && !recurrenceEndDate) {
        parseError = parseError || 'Ghi số lần lặp hoặc thêm “đến dd/mm”.';
      }
      if (!recurrenceCount && recurrenceCount !== null) {
        parseError = parseError || 'Số lần lặp phải từ 1 trở lên.';
      }
      let firstOccurrence = null;
      for (let offset = 0; offset < 36500; offset += 1) {
        const candidate = addDays(startDateObject, offset);
        const dayOffset = offset;
        const monthOffset =
          (candidate.getFullYear() - startDateObject.getFullYear()) * 12 +
          candidate.getMonth() - startDateObject.getMonth();
        const activePeriod = recurrenceFrequency === 'day'
          ? dayOffset % recurrenceInterval === 0
          : recurrenceFrequency === 'week'
            ? Math.floor(dayOffset / 7) % recurrenceInterval === 0
            : monthOffset % recurrenceInterval === 0;
        let matchesConstraint;
        if (weekdays.length) {
          matchesConstraint = weekdays.includes(candidate.getDay());
        } else if (recurrenceFrequency === 'week') {
          matchesConstraint = candidate.getDay() === startDateObject.getDay();
        } else if (recurrenceFrequency === 'month') {
          const lastDay = new Date(candidate.getFullYear(), candidate.getMonth() + 1, 0).getDate();
          matchesConstraint = candidate.getDate() === Math.min(startDateObject.getDate(), lastDay);
        } else {
          matchesConstraint = true;
        }
        if (activePeriod && matchesConstraint) {
          firstOccurrence = toISODate(candidate);
          break;
        }
      }
      if (!firstOccurrence) {
        parseError = parseError || 'Không thể xác định ngày lặp đầu tiên.';
        firstOccurrence = startDate;
      }
      if (recurrenceEndDate && recurrenceEndDate < firstOccurrence) {
        parseError = parseError || 'Ngày kết thúc lặp lại phải bằng hoặc sau lần lặp đầu tiên.';
      }
      extractedDate = firstOccurrence;
      recurrence = {
        frequency: recurrenceFrequency,
        interval: recurrenceInterval,
        weekdays,
        startDate,
        endMode,
        totalCount: recurrenceCount,
        endDate: recurrenceEndDate
      };
      extractedEndDate = null;
    }

    const cleanTitle = working
      .replace(/[,;](?=\s|$)/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/\s+\b(?:và|hoặc)\s*$/i, '')
      .trim();

    return {
      title: cleanTitle || rawText.trim(),
      date: extractedDate,
      dates: multipleDates.length > 1 ? multipleDates : null,
      endDate: extractedEndDate,
      time: extractedTime,
      recurrence,
      error: parseError,
      needsAttention,
      matchedTagIds
    };
  }

  global.TaskFlowNLP = {
    genId,
    pad2,
    toISODate,
    addDays,
    formatDisplayDate,
    formatDisplayTime,
    isTaskOverdue,
    dateFromISO,
    isRecurrenceDate,
    getOccurrenceDate,
    taskOccursOnDate,
    taskHasScheduledOccurrence,
    getLocalTimezoneLabel,
    escapeHtml,
    detectAttentionKeyword,
    detectMatchedTagIds,
    parseVietnameseTaskInput,
    getDateSuggestions
  };
})(window);
