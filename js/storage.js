/**
 * Quản lý state tasks & tags, lưu trữ localStorage và chuẩn hóa dữ liệu.
 */
(function (global) {
  'use strict';

  const STORAGE_KEY = 'taskflow_personal_tasks_v2';
  const TAGS_KEY = 'taskflow_personal_tags_v1';
  const state = {
    tasks: [],
    tags: [],
    activeTab: 'tasks',
    filter: 'all',
    sort: 'status',
    calMode: 'week',
    calAnchorDate: new Date(),
    quickSelectedTagIds: []
  };

  function normalizeTagItem(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const name = String(raw.name || '').trim();
    if (!name) return null;

    const color =
      typeof raw.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.color.trim())
        ? raw.color.trim()
        : '#83C6F7';

    const keywords = Array.isArray(raw.keywords)
      ? raw.keywords.map(k => String(k || '').trim().toLowerCase()).filter(Boolean)
      : typeof raw.keywords === 'string'
        ? raw.keywords.split(',').map(k => k.trim().toLowerCase()).filter(Boolean)
        : [];

    return {
      id:
        typeof raw.id === 'string' && raw.id.trim()
          ? raw.id.trim()
          : 'tag_' + Math.random().toString(36).slice(2, 9),
      name,
      color,
      keywords
    };
  }

  function isValidISODate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const [year, month, day] = value.split('-').map(Number);
    const date = new Date(year, month - 1, day);
    return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
  }

  function normalizeRecurrence(raw, taskId, taskDate) {
    if (!raw || typeof raw !== 'object' || !isValidISODate(taskDate)) return null;

    const startDate = isValidISODate(raw.startDate) ? raw.startDate : null;
    const frequency = ['day', 'week', 'month'].includes(raw.frequency) ? raw.frequency : 'week';
    const interval = Number.isSafeInteger(Number(raw.interval)) && Number(raw.interval) >= 1
      ? Number(raw.interval)
      : 1;
    const weekdays = Array.isArray(raw.weekdays)
      ? Array.from(new Set(raw.weekdays.map(Number).filter(day => Number.isInteger(day) && day >= 0 && day <= 6)))
      : [];
    const endMode = raw.endMode === 'date' ? 'date' : raw.endMode === 'count' ? 'count' : null;
    const totalCount = Number(raw.totalCount);
    const endDate = isValidISODate(raw.endDate) ? raw.endDate : null;
    const occurrenceIndex = Number(raw.occurrenceIndex);

    if (frequency === 'week' && !weekdays.length && startDate) {
      const [year, month, day] = startDate.split('-').map(Number);
      weekdays.push(new Date(year, month - 1, day).getDay());
    }

    if (
      !startDate ||
      !endMode ||
      interval > 1200 ||
      (endMode === 'count' && (!Number.isInteger(totalCount) || totalCount < 1)) ||
      (endMode === 'date' && (!endDate || endDate < startDate)) ||
      (endDate && endDate < startDate) ||
      !Number.isInteger(occurrenceIndex) ||
      occurrenceIndex < 1
    ) {
      return null;
    }

    return {
      seriesId:
        typeof raw.seriesId === 'string' && raw.seriesId.trim()
          ? raw.seriesId.trim()
          : `series_${taskId}`,
      frequency,
      interval,
      weekdays,
      startDate,
      endMode,
      totalCount: Number.isInteger(totalCount) && totalCount >= 1 ? totalCount : null,
      endDate,
      occurrenceIndex
    };
  }

  function normalizeTaskItem(raw) {
    if (!raw || typeof raw !== 'object') return null;

    const title = String(raw.title || '').trim();
    if (!title) return null;

    const date =
      typeof raw.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.date.trim())
        ? raw.date.trim()
        : null;
    const endDate =
      date && isValidISODate(raw.endDate) && raw.endDate > date
        ? raw.endDate
        : null;

    const time =
      typeof raw.time === 'string' && /^\d{2}:\d{2}$/.test(raw.time.trim())
        ? raw.time.trim()
        : null;

    const createdAt =
      typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt)
        ? raw.createdAt
        : Date.now();

    const tagIds = Array.isArray(raw.tagIds)
      ? raw.tagIds.map(id => String(id).trim()).filter(Boolean)
      : [];

    const hasAttentionKeyword = /(?:^|[\s#])(dl|deadline)(?=$|[\s.,;!?])/i.test(title);

    const id =
        typeof raw.id === 'string' && raw.id.trim()
          ? raw.id.trim()
          : 't_' + Math.random().toString(36).slice(2, 10);

    return {
      id,
      title,
      date,
      endDate,
      time,
      tagIds,
      needsAttention: Boolean(raw.needsAttention) || hasAttentionKeyword,
      completed: Boolean(raw.completed),
      createdAt,
      recurrence: normalizeRecurrence(raw.recurrence, id, date)
    };
  }

  function loadStorage() {
    try {
      const rawTags = localStorage.getItem(TAGS_KEY);
      if (rawTags) {
        const parsedTags = JSON.parse(rawTags);
        state.tags = Array.isArray(parsedTags)
          ? parsedTags.map(normalizeTagItem).filter(Boolean)
          : [];
      } else {
        state.tags = [];
      }
    } catch (e) {
      console.error('Lỗi đọc tags localStorage:', e);
      state.tags = [];
    }

    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        state.tasks = Array.isArray(parsed)
          ? parsed.map(normalizeTaskItem).filter(Boolean)
          : [];
      } else {
        state.tasks = [];
      }
    } catch (e) {
      console.error('Lỗi đọc tasks localStorage:', e);
      state.tasks = [];
    }

  }

  function saveTasks() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state.tasks));
    } catch (e) {
      console.error('Lỗi lưu tasks localStorage:', e);
    }
  }

  function saveTags() {
    try {
      localStorage.setItem(TAGS_KEY, JSON.stringify(state.tags));
    } catch (e) {
      console.error('Lỗi lưu tags localStorage:', e);
    }
  }

  global.TaskFlowStorage = {
    state,
    normalizeTagItem,
    normalizeTaskItem,
    loadStorage,
    saveTasks,
    saveTags
  };
})(window);
