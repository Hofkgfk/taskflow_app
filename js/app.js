/**
 * Bộ điều phối chính:
 * - Đồng hồ thời gian thực
 * - Tab Task hiện có (nhận diện "dl"/"deadline" -> Cần chú ý, nhận diện Tag, Quick Add có trình đơn thả xuống Ngày/Giờ/Tag & tạo tag tại chỗ)
 * - Tab Lịch trình
 * - Tab Quản lý Tag (thêm/sửa/xóa tag, đếm số task, popup chi tiết task trong tag)
 */
(function (global) {
  'use strict';

  const {
    state,
    loadStorage,
    saveTasks,
    saveTags
  } = global.TaskFlowStorage;

  const {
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
    escapeHtml,
    detectAttentionKeyword,
    parseVietnameseTaskInput,
    getDateSuggestions
  } = global.TaskFlowNLP;

  const {
    renderCalendar,
    positionPopup,
    clearPopupPosition,
    closeOpenPopups
  } = global.TaskFlowCalendar;

  let activeTagPopupId = null;
  const THEME_STORAGE_KEY = 'taskflow_theme_v1';
  const COMPLETION_SOUND_STORAGE_KEY = 'taskflow_completion_sound_v1';
  const desktopApi = global.taskflowDesktop;
  const completionSoundToggle = document.getElementById('completionSoundToggle');
  const taskSearchInput = document.getElementById('taskSearchInput');
  const taskSearchTag = document.getElementById('taskSearchTag');
  const taskSearchDate = document.getElementById('taskSearchDate');
  const taskSearchClear = document.getElementById('taskSearchClear');
  const taskSearchTagPicker = document.getElementById('taskSearchTagPicker');
  const taskSearchTagLabel = document.getElementById('taskSearchTagLabel');
  const taskSearchTagOptions = document.getElementById('taskSearchTagOptions');
  let taskSearchDatePicker = null;
  const modalDatePickers = {};
  const colorPickerColors = [
    '#83C6F7', '#3182CE', '#5AA9E6', '#7C3AED', '#C084FC', '#EC4899',
    '#F43F5E', '#F97316', '#FACC15', '#22C55E', '#2DD4BF', '#64748B'
  ];
  const systemTimeFormatter = new Intl.DateTimeFormat(undefined, {
    hour: 'numeric',
    minute: '2-digit'
  });
  const systemTimeOptions = systemTimeFormatter.resolvedOptions();
  const systemUses12HourTime = ['h11', 'h12'].includes(systemTimeOptions.hourCycle) ||
    systemTimeOptions.hour12 === true;

  function normalizeTimeMarker(value) {
    return String(value || '').toLocaleLowerCase().replace(/[\s.]/g, '');
  }

  function getSystemDayPeriod(hour) {
    const date = new Date(2026, 0, 1, hour, 0);
    return systemTimeFormatter.formatToParts(date)
      .find(part => part.type === 'dayPeriod')?.value || '';
  }

  function parseSystemTimeInput(value) {
    const match = String(value || '').trim().match(/^(\d{1,2}):(\d{2})\s*(.*)$/);
    if (!match) return null;
    let hour = Number(match[1]);
    const minute = Number(match[2]);
    if (minute > 59 || hour > 23) return null;
    if (match[3]) {
      if (hour < 1 || hour > 12) return null;
      const marker = normalizeTimeMarker(match[3]);
      const amMarker = normalizeTimeMarker(getSystemDayPeriod(9));
      const pmMarker = normalizeTimeMarker(getSystemDayPeriod(21));
      if (marker === 'am' || marker === amMarker) hour %= 12;
      else if (marker === 'pm' || marker === pmMarker) hour = (hour % 12) + 12;
      else return null;
    }
    return `${pad2(hour)}:${pad2(minute)}`;
  }

  function refreshColorPicker(inputId) {
    const valueInput = document.getElementById(inputId);
    if (!valueInput) return;
    const wrapper = valueInput.closest('[data-color-picker]');
    if (!wrapper) return;
    const value = /^#[0-9a-fA-F]{6}$/.test(valueInput.value) ? valueInput.value : '#83C6F7';
    const swatch = wrapper.querySelector('.color-picker-swatch');
    const label = wrapper.querySelector('.color-picker-label');
    const hexInput = wrapper.querySelector('.color-picker-hex');
    if (swatch) swatch.style.backgroundColor = value;
    if (label) label.textContent = value.toUpperCase();
    if (hexInput) {
      hexInput.value = value.toUpperCase();
      hexInput.dataset.invalid = 'false';
      hexInput.dataset.dirty = 'false';
    }
    wrapper.querySelectorAll('.color-swatch-option').forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.colorValue.toUpperCase() === value.toUpperCase()));
    });
  }

  function initializeColorPickers() {
    document.querySelectorAll('[data-color-picker]').forEach(wrapper => {
      const palette = wrapper.querySelector('.color-picker-swatches');
      palette.innerHTML = colorPickerColors.map(color => `
        <button type="button" class="color-swatch-option" style="--swatch-color:${color}"
                data-color-value="${color}" aria-label="Màu ${color}" aria-pressed="false"></button>
      `).join('');
      refreshColorPicker(wrapper.querySelector('input[type="hidden"]').id);
    });
  }

  function isColorPickerValid(inputId) {
    const input = document.getElementById(inputId);
    const hexInput = input && input.closest('[data-color-picker]').querySelector('.color-picker-hex');
    return !hexInput || hexInput.dataset.dirty !== 'true';
  }

  function closeColorPickers(except) {
    document.querySelectorAll('[data-color-picker].open').forEach(wrapper => {
      if (wrapper !== except) {
        wrapper.classList.remove('open');
        clearPopupPosition(wrapper.querySelector('.color-picker-popup'));
      }
    });
  }

  initializeColorPickers();

  function showToast(message, iconClass = 'bi-check-circle-fill') {
    const container = document.getElementById('toastContainer');
    const el = document.createElement('div');
    el.className = 'toast';
    el.innerHTML = `<i class="bi ${iconClass}"></i><span>${escapeHtml(message)}</span>`;
    container.appendChild(el);
    setTimeout(() => dismissToast(el), 3000);
  }

  function dismissToast(el) {
    if (!el.isConnected) return;
    el.style.opacity = '0';
    el.style.transform = 'translateY(6px)';
    el.style.transition = 'all 0.2s ease';
    setTimeout(() => el.remove(), 220);
  }

  function showUndoToast(message, undo) {
    const container = document.getElementById('toastContainer');
    const el = document.createElement('div');
    const icon = document.createElement('i');
    const text = document.createElement('span');
    const button = document.createElement('button');
    let timeoutId;
    let active = true;

    el.className = 'toast';
    icon.className = 'bi bi-trash3-fill';
    text.textContent = message;
    button.className = 'toast-action';
    button.type = 'button';
    button.textContent = 'Hoàn tác';
    el.append(icon, text, button);
    container.appendChild(el);

    button.addEventListener('click', () => {
      if (!active) return;
      active = false;
      clearTimeout(timeoutId);
      dismissToast(el);
      undo();
    }, { once: true });

    timeoutId = setTimeout(() => {
      active = false;
      dismissToast(el);
    }, 5000);
  }

  function deleteTaskWithUndo(taskId) {
    const index = state.tasks.findIndex(task => task.id === taskId);
    if (index < 0) return;
    if (isTaskSoundEnabled()) playTaskSound('delete');
    const previousTaskId = index > 0 ? state.tasks[index - 1].id : null;
    const nextTaskId = index + 1 < state.tasks.length ? state.tasks[index + 1].id : null;
    const [task] = state.tasks.splice(index, 1);
    saveTasks();
    refreshAllViews();
    showUndoToast('Đã xóa công việc', () => {
      if (state.tasks.some(item => item.id === task.id)) return;
      const nextIndex = nextTaskId
        ? state.tasks.findIndex(item => item.id === nextTaskId)
        : -1;
      const previousIndex = previousTaskId
        ? state.tasks.findIndex(item => item.id === previousTaskId)
        : -1;
      const restoreIndex = nextIndex >= 0
        ? nextIndex
        : previousIndex >= 0
          ? previousIndex + 1
          : Math.min(index, state.tasks.length);
      state.tasks.splice(restoreIndex, 0, task);
      saveTasks();
      refreshAllViews();
      showToast('Đã khôi phục công việc');
    });
  }

  function deleteTasksWithUndo(taskIds) {
    const ids = new Set(taskIds);
    const removed = state.tasks
      .map((task, index) => ({ task, index }))
      .filter(({ task }) => ids.has(task.id));
    if (!removed.length) return;

    if (isTaskSoundEnabled()) playTaskSound('delete');
    state.tasks = state.tasks.filter(task => !ids.has(task.id));
    selectedTaskIds.clear();
    saveTasks();
    refreshAllViews();

    const deletedMessage = removed.length === 1
      ? 'Đã xóa công việc'
      : `Đã xóa ${removed.length} công việc`;
    showUndoToast(deletedMessage, () => {
      const existingIds = new Set(state.tasks.map(task => task.id));
      removed.forEach(({ task, index }) => {
        if (existingIds.has(task.id)) return;
        state.tasks.splice(Math.min(index, state.tasks.length), 0, task);
        existingIds.add(task.id);
      });
      saveTasks();
      refreshAllViews();
      showToast(`Đã khôi phục ${removed.length} công việc`);
    });
  }

  function isTaskSoundEnabled() {
    try {
      return localStorage.getItem(COMPLETION_SOUND_STORAGE_KEY) === 'true';
    } catch (error) {
      console.error('Lỗi đọc cài đặt âm thanh:', error);
      return false;
    }
  }

  function playTaskSound(action) {
    const AudioContext = global.AudioContext || global.webkitAudioContext;
    if (!AudioContext) {
      console.error('Trình duyệt này không hỗ trợ phát âm thanh.');
      return;
    }

    try {
      const context = new AudioContext();
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      const now = context.currentTime;
      const tone = action === 'delete'
        ? [440, 330]
        : action === 'create'
          ? [523, 659]
          : [660, 880];

      oscillator.type = 'sine';
      oscillator.frequency.setValueAtTime(tone[0], now);
      oscillator.frequency.setValueAtTime(tone[1], now + 0.08);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(0.24, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.2);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start(now);
      oscillator.stop(now + 0.21);
      oscillator.addEventListener('ended', () => {
        context.close().catch(error => console.error('Lỗi đóng bộ phát âm thanh:', error));
      }, { once: true });
    } catch (error) {
      console.error('Lỗi phát âm thanh thao tác task:', error);
    }
  }

  function setTaskCompleted(task, completed) {
    const wasCompleted = task.completed;
    task.completed = completed;
    if (!wasCompleted && completed && isTaskSoundEnabled()) {
      playTaskSound('complete');
    }
  }

  function getNextOccurrenceDate(task, recurrence) {
    const date = dateFromISO(task.date || recurrence.startDate);
    for (let offset = 1; offset <= 36500; offset += 1) {
      const candidate = new Date(date);
      candidate.setDate(candidate.getDate() + offset);
      const candidateISO = toISODate(candidate);
      if (!isRecurrenceDate(candidateISO, recurrence)) continue;
      if (recurrence.endDate && candidateISO > recurrence.endDate) return null;
      return candidateISO;
    }
    return null;
  }

  function getOccurrenceIndexForDate(recurrence, targetDate) {
    let occurrenceDate = getOccurrenceDate(recurrence.startDate, recurrence, 1);
    for (let index = 1; index <= 36500 && occurrenceDate; index += 1) {
      if (!occurrenceDate || occurrenceDate > targetDate) return null;
      if (occurrenceDate === targetDate) return index;
      occurrenceDate = getNextOccurrenceDate(
        { date: occurrenceDate },
        { ...recurrence, endDate: null }
      );
    }
    return null;
  }

  function createNextOccurrence(task, wasCompleted) {
    const recurrence = task.recurrence;
    if (wasCompleted || !task.completed || !recurrence) return;

    const nextIndex = recurrence.occurrenceIndex + 1;
    if (recurrence.totalCount && nextIndex > recurrence.totalCount) return;
    if (state.tasks.some(item =>
      item.recurrence &&
      item.recurrence.seriesId === recurrence.seriesId &&
      item.recurrence.occurrenceIndex === nextIndex
    )) return;

    const nextDate = getNextOccurrenceDate(task, recurrence);
    if (!nextDate) return;

    state.tasks.unshift({
      ...task,
      id: genId('t'),
      date: nextDate,
      completed: false,
      createdAt: Date.now(),
      recurrence: { ...recurrence, occurrenceIndex: nextIndex }
    });
  }

  function normalizeSearchText(value) {
    return String(value || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[đĐ]/g, 'd')
      .toLocaleLowerCase('vi');
  }

  function syncSearchTagOptions() {
    const selectedTagId = taskSearchTag.value;
    taskSearchTagOptions.replaceChildren();
    const options = [{ id: '', name: 'Tất cả tag' }, ...state.tags];
    let selectedName = 'Tất cả tag';
    state.tags.forEach(tag => {
      if (tag.id === selectedTagId) selectedName = tag.name;
    });
    taskSearchTag.value = state.tags.some(tag => tag.id === selectedTagId) ? selectedTagId : '';
    if (taskSearchTag.value) {
      selectedName = state.tags.find(tag => tag.id === taskSearchTag.value).name;
    }
    taskSearchTagLabel.textContent = selectedName;
    options.forEach(tag => {
      const option = document.createElement('button');
      option.type = 'button';
      option.className = 'custom-select-option';
      option.dataset.tagFilter = tag.id;
      option.textContent = tag.name;
      option.setAttribute('role', 'option');
      option.setAttribute('aria-selected', String(tag.id === taskSearchTag.value));
      taskSearchTagOptions.appendChild(option);
    });
  }

  function clearTaskSearchFilters() {
    taskSearchInput.value = '';
    taskSearchTag.value = '';
    taskSearchDate.value = '';
    if (taskSearchDatePicker) taskSearchDatePicker.refresh();
    taskSearchClear.disabled = true;
  }

  function applyTheme(theme, persist = false) {
    const isDark = theme === 'dark';
    const button = document.getElementById('themeToggle');
    const icon = button.querySelector('i');
    const label = isDark ? 'Bật chế độ sáng' : 'Bật chế độ tối';

    document.body.dataset.theme = isDark ? 'dark' : 'light';
    button.setAttribute('aria-label', label);
    button.setAttribute('aria-pressed', String(isDark));
    button.title = label;
    icon.className = isDark ? 'bi bi-sun' : 'bi bi-moon-stars';

    if (persist) {
      try {
        localStorage.setItem(THEME_STORAGE_KEY, isDark ? 'dark' : 'light');
      } catch (error) {
        console.error('Lỗi lưu giao diện:', error);
      }
    }
  }

  function loadTheme() {
    let theme = 'light';
    try {
      theme = localStorage.getItem(THEME_STORAGE_KEY) === 'dark' ? 'dark' : 'light';
    } catch (error) {
      console.error('Lỗi đọc giao diện:', error);
    }
    applyTheme(theme);
  }

  const settingsToggle = document.getElementById('settingsToggle');
  const settingsBackdrop = document.getElementById('settingsModalBackdrop');
  const startupToggle = document.getElementById('startupToggle');
  const startupSettingHelp = document.getElementById('startupSettingHelp');

  completionSoundToggle.checked = isTaskSoundEnabled();
  startupToggle.disabled = !desktopApi;
  startupSettingHelp.textContent = desktopApi
    ? 'Tùy chọn này mặc định đang tắt.'
    : 'Tự khởi động chỉ dùng được trong ứng dụng Windows đã cài đặt.';

  completionSoundToggle.addEventListener('change', () => {
    try {
      localStorage.setItem(COMPLETION_SOUND_STORAGE_KEY, String(completionSoundToggle.checked));
      showToast(completionSoundToggle.checked
        ? 'Đã bật âm thanh thao tác task.'
        : 'Đã tắt âm thanh thao tác task.');
    } catch (error) {
      completionSoundToggle.checked = !completionSoundToggle.checked;
      showToast('Không lưu được cài đặt âm thanh.', 'bi-exclamation-triangle-fill');
      console.error('Lỗi lưu cài đặt âm thanh:', error);
    }
  });

  async function openSettings() {
    settingsBackdrop.classList.add('open');
    settingsBackdrop.setAttribute('aria-hidden', 'false');
    if (!desktopApi) {
      startupToggle.disabled = true;
      startupSettingHelp.textContent =
        'Tự khởi động chỉ dùng được trong ứng dụng Windows đã cài đặt.';
      return;
    }

    try {
      const startupState = await desktopApi.getStartupState();
      startupToggle.checked = startupState.enabled;
      startupToggle.disabled = !startupState.available;
      startupSettingHelp.classList.toggle('error', !startupState.available);
      startupSettingHelp.textContent = startupState.available
        ? 'Tùy chọn này mặc định đang tắt.'
        : 'Tự khởi động chỉ khả dụng sau khi cài bản Windows.';
    } catch (error) {
      startupToggle.disabled = true;
      startupSettingHelp.classList.add('error');
      startupSettingHelp.textContent = `Không đọc được cài đặt: ${error.message}`;
      console.error('Lỗi đọc cài đặt tự khởi động:', error);
    }
  }

  function closeSettings() {
    settingsBackdrop.classList.remove('open');
    settingsBackdrop.setAttribute('aria-hidden', 'true');
  }

  settingsToggle.addEventListener('click', openSettings);
  document.getElementById('settingsModalCloseBtn').addEventListener('click', closeSettings);
  settingsBackdrop.addEventListener('click', event => {
    if (event.target === settingsBackdrop) closeSettings();
  });

  startupToggle.addEventListener('change', async () => {
    const requestedState = startupToggle.checked;
    startupToggle.disabled = true;
    try {
      const result = await desktopApi.setStartupEnabled(requestedState);
      startupToggle.checked = result.enabled;
      showToast(
        result.enabled ? 'Đã bật tự khởi động cùng Windows.' : 'Đã tắt tự khởi động.',
        result.enabled ? 'bi-check-circle-fill' : 'bi-slash-circle'
      );
    } catch (error) {
      startupToggle.checked = !requestedState;
      showToast(`Không đổi được cài đặt khởi động: ${error.message}`, 'bi-exclamation-triangle-fill');
      console.error('Lỗi cập nhật tự khởi động:', error);
    } finally {
      startupToggle.disabled = false;
    }
  });

  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && settingsBackdrop.classList.contains('open')) {
      closeSettings();
    }
  });

  // --- Đồng hồ & Badge ---
  function updateClockAndSummary() {
    const now = new Date();
    const daysVN = ['Chủ Nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
    document.getElementById('liveClockTime').textContent =
      `${pad2(now.getHours())}:${pad2(now.getMinutes())}:${pad2(now.getSeconds())}`;
    document.getElementById('liveClockDate').textContent =
      `${daysVN[now.getDay()]}, ${pad2(now.getDate())}/${pad2(now.getMonth() + 1)}/${now.getFullYear()}`;

    const todayStr = toISODate(now);
    const todayPendingCount = state.tasks.filter(t => !t.completed && taskOccursOnDate(t, todayStr)).length;
    const allPendingCount = state.tasks.filter(t => !t.completed).length;

    document.getElementById('todayCountText').textContent = `Hôm nay: ${todayPendingCount} việc`;
    document.getElementById('navTaskBadge').textContent = allPendingCount;
    document.getElementById('navTagBadge').textContent = state.tags.length;
  }

  // --- Tag helpers ---
  function getTagById(id) {
    return state.tags.find(t => t.id === id) || null;
  }

  function getTasksForTag(tagId) {
    return state.tasks.filter(t => Array.isArray(t.tagIds) && t.tagIds.includes(tagId));
  }

  // --- Tab 1: Task hiện có ---
  function getFilteredAndSortedTasks() {
    const todayStr = toISODate(new Date());
    const query = normalizeSearchText(taskSearchInput.value.trim());
    const selectedTagId = taskSearchTag.value;
    const selectedDate = taskSearchDate.value;
    let list = state.tasks.filter(task => {
      const matchesStatus = state.filter === 'attention'
        ? Boolean(task.needsAttention) && !task.completed
        : state.filter === 'today'
          ? taskOccursOnDate(task, todayStr)
          : state.filter === 'pending'
            ? !task.completed
            : state.filter === 'completed'
              ? task.completed
              : true;
      if (!matchesStatus) return false;
      if (selectedTagId && !(task.tagIds || []).includes(selectedTagId)) return false;
      if (selectedDate && !taskOccursOnDate(task, selectedDate)) return false;
      if (!query) return true;

      const tagNames = (task.tagIds || [])
        .map(getTagById)
        .filter(Boolean)
        .map(tag => tag.name);
      return normalizeSearchText([task.title, ...tagNames].join(' ')).includes(query);
    });

    const compareDeadline = (a, b) => {
      const aHas = Boolean(a.date);
      const bHas = Boolean(b.date);
      if (aHas && !bHas) return -1;
      if (!aHas && bHas) return 1;
      if (!aHas && !bHas) return b.createdAt - a.createdAt;
      if (a.date !== b.date) return a.date.localeCompare(b.date);
      if (a.time && !b.time) return -1;
      if (!a.time && b.time) return 1;
      if (a.time && b.time && a.time !== b.time) return a.time.localeCompare(b.time);
      return b.createdAt - a.createdAt;
    };

    list.sort((a, b) => {
      switch (state.sort) {
        case 'attention': {
          const aAtt = a.needsAttention && !a.completed ? 1 : 0;
          const bAtt = b.needsAttention && !b.completed ? 1 : 0;
          if (aAtt !== bAtt) return bAtt - aAtt;
          return compareDeadline(a, b);
        }
        case 'newest':
          return b.createdAt - a.createdAt;
        case 'oldest':
          return a.createdAt - b.createdAt;
        case 'alpha':
          return a.title.localeCompare(b.title, 'vi', { sensitivity: 'base' });
        case 'deadline':
          return compareDeadline(a, b);
        case 'status':
        default:
          if (a.completed !== b.completed) return a.completed ? 1 : -1;
          return compareDeadline(a, b);
      }
    });

    return list;
  }

  const selectedTaskIds = new Set();
  let taskSelectionMode = false;

  function updateTaskBulkToolbar(tasks) {
    const toolbar = document.getElementById('taskBulkToolbar');
    const selectedCount = tasks.filter(task => selectedTaskIds.has(task.id)).length;
    const selectedTasks = tasks.filter(task => selectedTaskIds.has(task.id));

    toolbar.hidden = tasks.length === 0;
    document.getElementById('taskSelectionModeBtn').textContent = 'Chọn';
    document.getElementById('taskSelectionModeBtn').classList.toggle('active', taskSelectionMode);
    document.getElementById('selectedTaskCount').textContent = `${selectedCount} đã chọn`;
    document.getElementById('selectedTaskCount').hidden = !taskSelectionMode;
    document.getElementById('bulkCompleteTasks').disabled =
      !taskSelectionMode || selectedCount === 0 || selectedTasks.every(task => task.completed);
    document.getElementById('bulkDeleteTasks').disabled =
      !taskSelectionMode || selectedCount === 0;
  }

  function renderTaskList() {
    const todayStr = toISODate(new Date());
    syncSearchTagOptions();
    taskSearchClear.disabled =
      !taskSearchInput.value && !taskSearchTag.value && !taskSearchDate.value;
    document.getElementById('countAll').textContent = state.tasks.length;
    document.getElementById('countAttention').textContent = state.tasks.filter(t => t.needsAttention && !t.completed).length;
    document.getElementById('countToday').textContent = state.tasks.filter(t => taskOccursOnDate(t, todayStr)).length;
    document.getElementById('countPending').textContent = state.tasks.filter(t => !t.completed).length;
    document.getElementById('countDone').textContent = state.tasks.filter(t => t.completed).length;

    const container = document.getElementById('taskListContainer');
    const tasks = getFilteredAndSortedTasks();
    const visibleIds = new Set(tasks.map(task => task.id));
    selectedTaskIds.forEach(id => {
      if (!visibleIds.has(id)) selectedTaskIds.delete(id);
    });
    updateTaskBulkToolbar(tasks);

    if (tasks.length === 0) {
      const hasSearch = Boolean(taskSearchInput.value || taskSearchTag.value || taskSearchDate.value);
      container.innerHTML = `
        <div class="empty-state">
          <div class="empty-state-icon"><i class="bi bi-leaf"></i></div>
          <div style="font-weight: 600; color: var(--text-main); margin-bottom: 4px;">${hasSearch ? 'Không tìm thấy công việc phù hợp' : 'Chưa có công việc nào ở mục này'}</div>
          <div style="font-size: 13.5px;">${hasSearch ? 'Thử đổi từ khóa hoặc xóa bớt bộ lọc.' : 'Nhập công việc ở thanh phía trên và nhấn Enter để tạo nhanh!'}</div>
        </div>
      `;
      return;
    }

    container.innerHTML = tasks
      .map(task => {
        const overdue = isTaskOverdue(task);
        let badgeClass = 'none';
        let badgeText = 'Chưa đặt lịch';

        if (task.date) {
          const dateLabel = formatDisplayDate(task.date);
          const endDateLabel = task.endDate && task.endDate > task.date
            ? ` – ${formatDisplayDate(task.endDate)}`
            : '';
          badgeText = task.time
            ? `${formatDisplayTime(task.time)} • ${dateLabel}${endDateLabel}`
            : `${dateLabel}${endDateLabel}`;
          if (overdue) badgeClass = 'overdue';
          else if (taskOccursOnDate(task, todayStr)) badgeClass = 'today';
          else badgeClass = 'upcoming';
        }

        const attentionHtml =
          task.needsAttention && !task.completed
            ? `<span class="attention-badge"><i class="bi bi-exclamation-triangle-fill"></i> Cần chú ý (DL)</span>`
            : '';
        const recurrenceHtml = task.recurrence
          ? `<span class="recurrence-badge" title="Công việc lặp lại"><i class="bi bi-arrow-repeat"></i> Lặp lại</span>`
          : '';

        const tagChipsHtml = (task.tagIds || [])
          .map(tid => getTagById(tid))
          .filter(Boolean)
          .map(
            tag => `
              <span class="tag-chip" data-open-tag-id="${tag.id}" title="Xem các task cùng tag">
                <span class="tag-dot" style="background:${escapeHtml(tag.color)}"></span>
                ${escapeHtml(tag.name)}
              </span>
            `
          )
          .join('');

        return `
          <div class="task-item ${task.completed ? 'completed' : ''} ${task.needsAttention && !task.completed ? 'needs-attention' : ''} ${selectedTaskIds.has(task.id) ? 'is-selected' : ''}" data-id="${task.id}">
            <button type="button" class="task-checkbox" data-action="toggle" aria-label="Đánh dấu hoàn thành">
              <i class="bi bi-check2"></i>
            </button>
            <div class="task-body">
              <div class="task-title-wrap">
                <div class="task-title" data-action="edit" title="Bấm để chỉnh sửa">${escapeHtml(task.title)}</div>
              </div>
              <div class="task-meta">
                ${attentionHtml}
                ${recurrenceHtml}
                ${tagChipsHtml}
                <span class="deadline-badge ${badgeClass}" data-action="edit" title="Bấm để đổi ngày/giờ">
                  <i class="bi bi-clock"></i>
                  ${escapeHtml(badgeText)}
                </span>
                <div class="task-actions">
                  <button type="button" class="action-btn" data-action="edit" title="Chỉnh sửa">
                    <i class="bi bi-pencil"></i>
                  </button>
                  <button type="button" class="action-btn delete" data-action="delete" title="Xóa công việc">
                    <i class="bi bi-trash3"></i>
                  </button>
                </div>
              </div>
            </div>
          </div>
        `;
      })
      .join('');
  }

  // --- Tab 3: Quản lý Tag ---
  function renderTagManager() {
    const grid = document.getElementById('tagGridContainer');
    if (state.tags.length === 0) {
      grid.innerHTML = `
        <div class="empty-state" style="grid-column: 1 / -1;">
          <div class="empty-state-icon"><i class="bi bi-tags"></i></div>
          <div style="font-weight: 600; color: var(--text-main); margin-bottom: 4px;">Chưa có tag nào</div>
          <div style="font-size: 13.5px;">Tạo tag mới ở khung phía trên để phân loại công việc và tự nhận diện khi gõ task.</div>
        </div>
      `;
      return;
    }

    grid.innerHTML = state.tags
      .map(tag => {
        const linked = getTasksForTag(tag.id);
        const pendingCount = linked.filter(t => !t.completed).length;
        const kwText =
          tag.keywords && tag.keywords.length > 0
            ? `Từ khóa: ${tag.keywords.join(', ')}`
            : 'Tự nhận diện theo tên tag';

        return `
          <div class="tag-card" data-tag-card-id="${tag.id}">
            <div class="tag-card-top">
              <div class="tag-card-name-wrap">
                <span class="tag-swatch" style="background:${escapeHtml(tag.color)}"></span>
                <div class="tag-card-name">${escapeHtml(tag.name)}</div>
              </div>
              <div class="tag-card-actions">
                <button type="button" class="action-btn" data-tag-edit="${tag.id}" title="Chỉnh sửa tag">
                  <i class="bi bi-pencil"></i>
                </button>
                <button type="button" class="action-btn delete" data-tag-delete="${tag.id}" title="Xóa tag">
                  <i class="bi bi-trash3"></i>
                </button>
              </div>
            </div>
            <div class="tag-keywords-text">${escapeHtml(kwText)}</div>
            <div class="tag-card-footer">
              <span class="tag-count-pill">${linked.length} task (${pendingCount} chưa xong)</span>
              <span class="tag-open-hint">Xem task <i class="bi bi-arrow-right-short"></i></span>
            </div>
          </div>
        `;
      })
      .join('');
  }

  function openTagTasksPopup(tagId) {
    const tag = getTagById(tagId);
    if (!tag) return;
    activeTagPopupId = tagId;

    const backdrop = document.getElementById('tagTasksModalBackdrop');
    const listEl = document.getElementById('tagTasksListContainer');
    const linked = getTasksForTag(tagId);

    document.getElementById('tagTasksSwatch').style.background = tag.color;
    document.getElementById('tagTasksModalTitle').textContent = `Tag: ${tag.name}`;
    document.getElementById('tagTasksCountBadge').textContent = `${linked.length} task`;

    if (linked.length === 0) {
      listEl.innerHTML = `<div class="empty-state">Chưa có công việc nào gắn tag "${escapeHtml(tag.name)}".</div>`;
    } else {
      listEl.innerHTML = linked
        .map(t => {
          const schedule = t.date
            ? `${formatDisplayDate(t.date)}${t.endDate && t.endDate > t.date ? ' – ' + formatDisplayDate(t.endDate) : ''}${t.time ? ' • ' + formatDisplayTime(t.time) : ''}`
            : 'Chưa đặt lịch';
          return `
            <div class="tag-popup-item ${t.completed ? 'done' : ''}">
              <div class="tag-popup-left">
                <button type="button" class="task-checkbox" data-popup-toggle="${t.id}" aria-label="Hoàn thành">
                  <i class="bi bi-check2"></i>
                </button>
                <div>
                  <div class="tag-popup-title">${escapeHtml(t.title)}</div>
                  <div class="tag-popup-sub">${escapeHtml(schedule)}</div>
                </div>
              </div>
              <button type="button" class="action-btn" data-popup-edit="${t.id}" title="Sửa task">
                <i class="bi bi-pencil"></i>
              </button>
            </div>
          `;
        })
        .join('');
    }

    backdrop.classList.add('open');
    backdrop.setAttribute('aria-hidden', 'false');
  }

  function closeTagTasksPopup() {
    activeTagPopupId = null;
    const backdrop = document.getElementById('tagTasksModalBackdrop');
    backdrop.classList.remove('open');
    backdrop.setAttribute('aria-hidden', 'true');
  }

  // --- Quick Add, Dropdowns & Live Preview ---
  const quickInput = document.getElementById('quickAddInput');
  const nlpPreview = document.getElementById('nlpPreview');
  const quickDateSuggestions = document.getElementById('quickDateSuggestions');
  const quickDateInput = document.getElementById('quickDateInput');
  let quickSelectedTime = '';
  let quickDatePicker = null;

  function closeAllQuickPopovers() {
    document.querySelectorAll('.quick-popover').forEach(p => {
      p.classList.remove('open');
      clearPopupPosition(p);
    });
    if (quickDatePicker) quickDatePicker.close();
  }

  function getEffectiveQuickTagIds(parsedMatchedIds) {
    return Array.from(new Set([...state.quickSelectedTagIds, ...(parsedMatchedIds || [])]));
  }

  function updateQuickTagButtonLabel(effectiveIds) {
    const btn = document.getElementById('quickTagBtn');
    const label = document.getElementById('quickTagLabel');
    const activeIds = effectiveIds || state.quickSelectedTagIds;

    if (activeIds.length === 0) {
      label.textContent = 'Tag';
      btn.classList.remove('has-selection');
    } else if (activeIds.length === 1) {
      const t = getTagById(activeIds[0]);
      label.textContent = t ? t.name : '1 tag';
      btn.classList.add('has-selection');
    } else {
      label.textContent = `${activeIds.length} tag`;
      btn.classList.add('has-selection');
    }
  }

  function renderQuickDateSuggestions(rawText) {
    const suggestions = getDateSuggestions(rawText);
    quickDateSuggestions.hidden = suggestions.length === 0;
    quickDateSuggestions.innerHTML = suggestions
      .map((suggestion, index) => `
        <button type="button" class="quick-date-suggestion" data-date-suggestion="${index}">
          <i class="bi bi-calendar3" aria-hidden="true"></i>
          <span>${escapeHtml(suggestion.label)}</span>
        </button>
      `)
      .join('');
  }

  function renderQuickTagPopover() {
    const listEl = document.getElementById('quickTagList');
    if (state.tags.length === 0) {
      listEl.innerHTML = `<div style="font-size:12px; color:var(--text-secondary); padding:6px;">Chưa có tag nào. Nhập tên bên dưới để tạo tag mới.</div>`;
      return;
    }

    listEl.innerHTML = state.tags
      .map(tag => {
        const selected = state.quickSelectedTagIds.includes(tag.id);
        return `
          <button type="button" class="quick-tag-option ${selected ? 'selected' : ''}" data-quick-pick-tag="${tag.id}">
            <span class="tag-dot" style="background:${escapeHtml(tag.color)}"></span>
            <span style="flex:1">${escapeHtml(tag.name)}</span>
            ${selected ? '<i class="bi bi-check2"></i>' : ''}
          </button>
        `;
      })
      .join('');

    listEl.querySelectorAll('[data-quick-pick-tag]').forEach(el => {
      el.addEventListener('click', () => {
        const id = el.dataset.quickPickTag;
        if (state.quickSelectedTagIds.includes(id)) {
          state.quickSelectedTagIds = state.quickSelectedTagIds.filter(x => x !== id);
        } else {
          state.quickSelectedTagIds.push(id);
        }
        renderQuickTagPopover();
        updateLivePreview();
      });
    });
  }

  function renderQuickTimeWheel() {
    const wheel = document.getElementById('quickTimeWheel');
    const slots = [];
    for (let h = 0; h < 24; h++) {
      slots.push(`${pad2(h)}:00`);
      slots.push(`${pad2(h)}:30`);
    }

    wheel.innerHTML = slots
      .map(
        slot =>
          `<button type="button" class="time-slot-option ${quickSelectedTime === slot ? 'active' : ''}" data-pick-time="${slot}">${formatDisplayTime(slot)}</button>`
      )
      .join('');

    wheel.querySelectorAll('[data-pick-time]').forEach(btn => {
      btn.addEventListener('click', () => {
        quickSelectedTime = btn.dataset.pickTime;
        renderQuickTimeWheel();
        updateLivePreview();
        closeAllQuickPopovers();
      });
    });
  }

  function handleQuickInlineTagCreate() {
    const nameInput = document.getElementById('quickInlineTagName');
    const colorInput = document.getElementById('quickInlineTagColor');
    const name = nameInput.value.trim();
    if (!name) return;
    if (!isColorPickerValid('quickInlineTagColor')) {
      showToast('Nhập mã màu hợp lệ dạng #RRGGBB.', 'bi-exclamation-triangle-fill');
      return;
    }

    const existing = state.tags.find(t => t.name.toLowerCase() === name.toLowerCase());
    if (existing) {
      if (!state.quickSelectedTagIds.includes(existing.id)) {
        state.quickSelectedTagIds.push(existing.id);
      }
      nameInput.value = '';
      renderQuickTagPopover();
      updateLivePreview();
      showToast(`Đã chọn tag "${existing.name}"`);
      return;
    }

    const newTag = {
      id: genId('tag'),
      name,
      color: colorInput.value || '#83C6F7',
      keywords: []
    };

    state.tags.push(newTag);
    state.quickSelectedTagIds.push(newTag.id);
    saveTags();
    nameInput.value = '';
    renderQuickTagPopover();
    syncSearchTagOptions();
    updateClockAndSummary();
    renderTagManager();
    updateLivePreview();
    showToast(`Đã tạo và gắn tag "${name}"`);
  }

  function updateLivePreview() {
    const val = quickInput.value.trim();
    const manualDate = quickDateInput.value || null;
    const manualTime = quickSelectedTime || null;

    if (!val && !manualDate && !manualTime && state.quickSelectedTagIds.length === 0) {
      updateQuickTagButtonLabel([]);
      nlpPreview.innerHTML = '';
      renderQuickDateSuggestions('');
      return;
    }

    const parsed = parseVietnameseTaskInput(val, state.tags);
    const recurrence = parsed.recurrence;
    const recurrenceStartDate = manualDate || (recurrence && recurrence.startDate);
    const recurrenceDate = recurrence
      ? getOccurrenceDate(recurrenceStartDate, {
          ...recurrence,
          startDate: recurrenceStartDate
        }, 1)
      : null;
    const finalDate = recurrenceDate || manualDate || parsed.date || (manualTime ? toISODate(new Date()) : null);
    const finalEndDate = recurrence
      ? recurrence.endDate
      : manualDate
        ? null
        : parsed.endDate;
    const finalTime = manualTime || parsed.time;
    const finalTagIds = getEffectiveQuickTagIds(parsed.matchedTagIds);

    updateQuickTagButtonLabel(finalTagIds);
    renderQuickDateSuggestions(val);

    const chips = [];
    if (parsed.title) {
      chips.push(`<span class="preview-chip title"><i class="bi bi-text-left"></i> ${escapeHtml(parsed.title)}</span>`);
    }
    if (parsed.needsAttention) {
      chips.push(`<span class="preview-chip attention"><i class="bi bi-exclamation-circle-fill"></i> Diện cần chú ý (DL)</span>`);
    }
    if (parsed.error) {
      chips.push(`<span class="preview-chip attention"><i class="bi bi-exclamation-triangle-fill"></i> ${escapeHtml(parsed.error)}</span>`);
    }
    if (recurrence) {
      const weekdayLabels = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
      const days = recurrence.weekdays.map(day => weekdayLabels[day]).join(', ');
      const frequencyLabel = {
        day: 'ngày',
        week: 'tuần',
        month: 'tháng'
      }[recurrence.frequency || 'week'];
      const cadence = `Mỗi ${recurrence.interval || 1} ${frequencyLabel}`;
      const limit = recurrence.endMode === 'count'
        ? `Lặp ${recurrence.totalCount} lần`
        : recurrence.endDate
          ? `Đến ${formatDisplayDate(recurrence.endDate)}`
          : '';
      chips.push(`<span class="preview-chip date"><i class="bi bi-arrow-repeat"></i> ${escapeHtml([cadence, days, limit].filter(Boolean).join(' · '))}</span>`);
    }
    finalTagIds.forEach(tid => {
      const tag = getTagById(tid);
      if (tag) {
        chips.push(`<span class="preview-chip tag"><i class="bi bi-tag-fill"></i> Tag: ${escapeHtml(tag.name)}</span>`);
      }
    });
    if (finalTime) {
      chips.push(`<span class="preview-chip time"><i class="bi bi-alarm"></i> ${formatDisplayTime(finalTime)}</span>`);
    }
    if (finalDate) {
      const dateLabel = !recurrence && !manualDate && parsed.dates && parsed.dates.length > 1
        ? parsed.dates.map(formatDisplayDate).join(', ')
        : finalEndDate && finalEndDate > finalDate
          ? `${formatDisplayDate(finalDate)} – ${formatDisplayDate(finalEndDate)}`
          : formatDisplayDate(finalDate);
      chips.push(`<span class="preview-chip date"><i class="bi bi-calendar3"></i> ${dateLabel}</span>`);
    }

    nlpPreview.innerHTML = chips.join('');
  }

  function handleQuickAddSubmit() {
    const raw = quickInput.value.trim();
    const manualDate = quickDateInput.value || null;
    const manualTime = quickSelectedTime || null;
    const parsed = parseVietnameseTaskInput(raw, state.tags);
    if (parsed.error) {
      showToast(parsed.error, 'bi-exclamation-triangle-fill');
      return;
    }

    const title = parsed.title || (manualDate || manualTime ? 'Công việc mới' : '');
    if (!title) return;

    const recurrenceSeriesId = parsed.recurrence ? genId('series') : null;
    const recurrence = parsed.recurrence
      ? {
          ...parsed.recurrence,
          seriesId: recurrenceSeriesId,
          seriesRootId: recurrenceSeriesId,
          startDate: manualDate || parsed.recurrence.startDate,
          occurrenceIndex: 1
        }
      : null;
    const finalDate = recurrence
      ? getOccurrenceDate(recurrence.startDate, recurrence, 1)
      : manualDate || parsed.date || (manualTime ? toISODate(new Date()) : null);
    if (
      recurrence &&
      recurrence.endMode === 'date' &&
      recurrence.endDate < finalDate
    ) {
      showToast('Ngày kết thúc lặp lại phải bằng hoặc sau lần lặp đầu tiên.', 'bi-exclamation-triangle-fill');
      return;
    }
    const finalTime = manualTime || parsed.time;
    const finalTagIds = getEffectiveQuickTagIds(parsed.matchedTagIds);
    const taskDates = !recurrence && !manualDate && parsed.dates && parsed.dates.length > 1
      ? parsed.dates
      : [finalDate];

    const createdAt = Date.now();
    const newTasks = taskDates.map(date => ({
      id: genId('t'),
      title,
      date,
      endDate: recurrence || manualDate || taskDates.length > 1 ? null : parsed.endDate,
      time: finalTime,
      tagIds: finalTagIds,
      needsAttention: parsed.needsAttention,
      completed: false,
      createdAt,
      recurrence
    }));
    state.tasks.unshift(...newTasks);

    saveTasks();
    if (isTaskSoundEnabled()) playTaskSound('create');
    if (taskDates.length > 1) {
      showToast(`Đã tạo ${taskDates.length} công việc cho các ngày đã chọn.`);
    }
    quickInput.value = '';
    quickDateInput.value = '';
    if (quickDatePicker) quickDatePicker.refresh();
    quickSelectedTime = '';
    state.quickSelectedTagIds = [];
    closeAllQuickPopovers();
    updateLivePreview();
    setTaskFilter('all');
    clearTaskSearchFilters();
    refreshAllViews();

  }

  // --- Modal chỉnh sửa Task ---
  const modalBackdrop = document.getElementById('taskModalBackdrop');
  let modalSelectedTagIds = [];
  let modalEditingRecurrenceTask = null;
  let modalRecurrenceStartWasManuallyChanged = false;
  let modalTemporaryOccurrenceId = null;

  const modalTaskDate = document.getElementById('modalTaskDate');
  const modalTaskEndDate = document.getElementById('modalTaskEndDate');
  const modalTaskTime = document.getElementById('modalTaskTime');
  const modalTaskTimePicker = document.getElementById('modalTaskTimePicker');
  const modalTaskTimeTrigger = document.getElementById('modalTaskTimeTrigger');
  const modalTaskTimeLabel = document.getElementById('modalTaskTimeLabel');
  const modalTaskTimeInput = document.getElementById('modalTaskTimeInput');
  const modalTaskTimePopup = document.getElementById('modalTaskTimePopup');
  const modalTaskHourWheel = document.getElementById('modalTaskHourWheel');
  const modalTaskMinuteWheel = document.getElementById('modalTaskMinuteWheel');
  const modalTaskTimePeriod = document.getElementById('modalTaskTimePeriod');
  let modalTimeHour = null;
  let modalTimeMinute = null;
  let modalTimePeriodValue = 'am';
  const modalTaskEndDateGroup = document.getElementById('modalTaskEndDateGroup');
  const modalRecurringEnabled = document.getElementById('modalRecurringEnabled');
  const modalRecurrenceOptions = document.getElementById('modalRecurrenceOptions');
  const modalRecurrenceStartDate = document.getElementById('modalRecurrenceStartDate');
  const modalRecurrenceCount = document.getElementById('modalRecurrenceCount');
  const modalRecurrenceInterval = document.getElementById('modalRecurrenceInterval');
  const modalRecurrenceUnit = document.getElementById('modalRecurrenceUnit');
  const modalRecurrenceEndDate = document.getElementById('modalRecurrenceEndDate');
  const modalRecurrenceCountGroup = document.getElementById('modalRecurrenceCountGroup');
  const modalRecurrenceEndDateGroup = document.getElementById('modalRecurrenceEndDateGroup');
  const modalEditScopeWrap = document.getElementById('modalEditScopeWrap');

  function refreshModalDatePickers() {
    Object.values(modalDatePickers).forEach(picker => picker.refresh());
  }

  function getModalTimeCanonicalValue() {
    if (modalTimeHour === null || modalTimeMinute === null) return '';
    const hour = systemUses12HourTime
      ? (modalTimeHour % 12) + (modalTimePeriodValue === 'pm' ? 12 : 0)
      : modalTimeHour;
    return `${pad2(hour)}:${pad2(modalTimeMinute)}`;
  }

  function setModalTimePendingFromCanonical(value) {
    const [hour, minute] = value.split(':').map(Number);
    if (systemUses12HourTime) {
      modalTimePeriodValue = hour >= 12 ? 'pm' : 'am';
      modalTimeHour = hour % 12 || 12;
    } else {
      modalTimeHour = hour;
    }
    modalTimeMinute = minute;
  }

  function updateModalTimeWheelSelection() {
    modalTaskHourWheel.querySelectorAll('[data-time-hour]').forEach(option => {
      const selected = Number(option.dataset.timeHour) === modalTimeHour;
      option.classList.toggle('active', selected);
      option.setAttribute('aria-selected', String(selected));
    });
    modalTaskMinuteWheel.querySelectorAll('[data-time-minute]').forEach(option => {
      const selected = Number(option.dataset.timeMinute) === modalTimeMinute;
      option.classList.toggle('active', selected);
      option.setAttribute('aria-selected', String(selected));
    });
    modalTaskTimePeriod.querySelectorAll('[data-time-period]').forEach(option => {
      const selected = option.dataset.timePeriod === modalTimePeriodValue;
      option.classList.toggle('active', selected);
      option.setAttribute('aria-pressed', String(selected));
      option.textContent = getSystemDayPeriod(option.dataset.timePeriod === 'am' ? 9 : 21) ||
        option.dataset.timePeriod.toUpperCase();
    });
  }

  function centerModalTimeOption(list, selector, value) {
    const option = list.querySelector(`${selector.slice(0, -1)}="${value}"]`);
    if (option) list.scrollTop = option.offsetTop - (list.clientHeight - option.offsetHeight) / 2;
  }

  function renderModalTimeWheel() {
    const hourCount = systemUses12HourTime ? 12 : 24;
    const firstHour = systemUses12HourTime ? 1 : 0;
    modalTaskHourWheel.innerHTML = Array.from({ length: hourCount }, (_, index) => {
      const hour = firstHour + index;
      return `<button type="button" role="option" class="time-wheel-option" data-time-hour="${hour}" aria-selected="false">${pad2(hour)}</button>`;
    }).join('');
    modalTaskMinuteWheel.innerHTML = Array.from({ length: 60 }, (_, minute) =>
      `<button type="button" role="option" class="time-wheel-option" data-time-minute="${minute}" aria-selected="false">${pad2(minute)}</button>`
    ).join('');
    modalTaskTimePeriod.hidden = !systemUses12HourTime;
    updateModalTimeWheelSelection();

    const now = new Date();
    const initialHour = modalTimeHour === null
      ? (systemUses12HourTime ? (now.getHours() % 12 || 12) : now.getHours())
      : modalTimeHour;
    const initialMinute = modalTimeMinute === null ? now.getMinutes() : modalTimeMinute;
    requestAnimationFrame(() => {
      centerModalTimeOption(modalTaskHourWheel, '[data-time-hour]', initialHour);
      centerModalTimeOption(modalTaskMinuteWheel, '[data-time-minute]', initialMinute);
    });
  }

  function updateModalTimeInputFromPending() {
    const canonical = getModalTimeCanonicalValue();
    if (canonical) {
      modalTaskTimeInput.value = formatDisplayTime(canonical);
    } else {
      const hour = modalTimeHour === null ? '--' : pad2(modalTimeHour);
      const minute = modalTimeMinute === null ? '--' : pad2(modalTimeMinute);
      const period = systemUses12HourTime && modalTimeHour !== null
        ? ` ${getSystemDayPeriod(modalTimePeriodValue === 'am' ? 9 : 21)}`
        : '';
      modalTaskTimeInput.value = `${hour}:${minute}${period}`;
    }
    modalTaskTimeInput.dataset.dirty = 'false';
    modalTaskTimeInput.dataset.invalid = 'false';
    updateModalTimeWheelSelection();
  }

  function syncModalTimePicker() {
    modalTaskTimeLabel.textContent = modalTaskTime.value
      ? formatDisplayTime(modalTaskTime.value)
      : 'Chọn giờ';
    if (modalTaskTime.value) {
      setModalTimePendingFromCanonical(modalTaskTime.value);
    } else {
      modalTimeHour = null;
      modalTimeMinute = null;
      modalTimePeriodValue = new Date().getHours() >= 12 ? 'pm' : 'am';
    }
    modalTaskTimeInput.value = modalTaskTime.value ? formatDisplayTime(modalTaskTime.value) : '';
    modalTaskTimeInput.dataset.dirty = 'false';
    modalTaskTimeInput.dataset.invalid = 'false';
    renderModalTimeWheel();
  }

  function setModalTime(value) {
    modalTaskTime.value = value;
    modalTaskTime.dispatchEvent(new Event('change', { bubbles: true }));
    syncModalTimePicker();
    modalTaskTimePicker.classList.remove('open');
    modalTaskTimeTrigger.setAttribute('aria-expanded', 'false');
    clearPopupPosition(modalTaskTimePopup);
  }

  function applyModalTimeInput() {
    const parsedTime = modalTaskTimeInput.dataset.dirty === 'true'
      ? parseSystemTimeInput(modalTaskTimeInput.value.trim())
      : getModalTimeCanonicalValue();
    if (!parsedTime) {
      modalTaskTimeInput.dataset.invalid = 'true';
      showToast(
        systemUses12HourTime
          ? 'Chọn đủ giờ và phút, hoặc nhập giờ như 9:30 AM.'
          : 'Chọn đủ giờ và phút, hoặc nhập giờ theo định dạng HH:MM.',
        'bi-exclamation-triangle-fill'
      );
      modalTaskTimeInput.focus();
      return;
    }
    setModalTime(parsedTime);
  }

  function updateRecurrenceControls() {
    const enabled = modalRecurringEnabled.checked;
    const endMode = document.querySelector('input[name="recurrenceEndMode"]:checked').value;
    const frequency = document.querySelector('input[name="recurrenceFrequency"]:checked').value;
    modalRecurrenceOptions.hidden = !enabled;
    modalTaskEndDateGroup.hidden = enabled;
    modalRecurrenceCountGroup.hidden = !enabled || endMode !== 'count';
    modalRecurrenceEndDateGroup.hidden = !enabled || endMode !== 'date';
    modalRecurrenceStartDate.required = enabled;
    modalRecurrenceCount.required = enabled && endMode === 'count';
    modalRecurrenceEndDate.required = enabled && endMode === 'date';
    modalRecurrenceUnit.textContent = { day: 'ngày', week: 'tuần', month: 'tháng' }[frequency];
  }

  function getRecurrenceFamilyId(recurrence) {
    return recurrence && (recurrence.seriesRootId || recurrence.seriesId);
  }

  function getRecurrenceFamilyTasks(task) {
    const familyId = getRecurrenceFamilyId(task && task.recurrence);
    if (!familyId) return [];
    const family = new Set(state.tasks.filter(item =>
      item.recurrence && getRecurrenceFamilyId(item.recurrence) === familyId
    ));

    let expanded = true;
    while (expanded) {
      expanded = false;
      state.tasks.forEach(candidate => {
        if (!candidate.recurrence || family.has(candidate)) return;
        const candidateRootId = candidate.recurrence.seriesRootId;
        if (candidateRootId && candidateRootId !== familyId) return;

        const joinsFamily = Array.from(family).some(member => {
          const segments = [
            { earlier: member, later: candidate },
            { earlier: candidate, later: member }
          ];
          return segments.some(({ earlier, later }) => {
            const earlierRecurrence = earlier.recurrence;
            const laterRecurrence = later.recurrence;
            if (
              !earlierRecurrence.endDate ||
              earlierRecurrence.endDate >= later.date ||
              laterRecurrence.startDate !== later.date
            ) {
              return false;
            }
            return getNextOccurrenceDate(earlier, {
              ...earlierRecurrence,
              endDate: null
            }) === later.date;
          });
        });

        if (joinsFamily) {
          family.add(candidate);
          expanded = true;
        }
      });
    }

    return Array.from(family);
  }

  function setRecurrenceForm(task) {
    const recurrence = task && task.recurrence;
    const familyTasks = recurrence ? getRecurrenceFamilyTasks(task) : [];
    const familyStartDate = familyTasks
      .map(item => item.recurrence.startDate || item.date)
      .filter(Boolean)
      .sort()[0];
    const familyEndDate = familyTasks
      .map(item => item.recurrence.endDate)
      .filter(Boolean)
      .sort()
      .pop();
    modalEditingRecurrenceTask = recurrence ? task : null;
    modalRecurrenceStartWasManuallyChanged = false;
    modalRecurringEnabled.checked = Boolean(recurrence);

    const selectedDate = recurrence
      ? familyStartDate || recurrence.startDate
      : modalTaskDate.value || toISODate(new Date());
    modalRecurrenceStartDate.value = selectedDate;
    const selectedWeekdays = recurrence ? recurrence.weekdays : [];
    document.querySelectorAll('[name="recurrenceWeekday"]').forEach(input => {
      input.checked = selectedWeekdays.includes(Number(input.value));
    });

    const frequency = recurrence ? recurrence.frequency || 'week' : 'week';
    document.querySelectorAll('[name="recurrenceFrequency"]').forEach(input => {
      input.checked = input.value === frequency;
    });
    modalRecurrenceInterval.value = recurrence ? recurrence.interval || 1 : 1;

    const endMode = recurrence ? recurrence.endMode : 'count';
    document.querySelectorAll('[name="recurrenceEndMode"]').forEach(input => {
      input.checked = input.value === endMode;
    });
    modalRecurrenceCount.value = recurrence && recurrence.totalCount
      ? recurrence.totalCount
      : 5;
    const defaultEndDate = toISODate(addDays(dateFromISO(selectedDate), 30));
    modalRecurrenceEndDate.value = familyEndDate || (recurrence && recurrence.endDate) || defaultEndDate;
    refreshModalDatePickers();

    modalEditScopeWrap.hidden = !recurrence;
    document.querySelector('[name="recurrenceEditScope"][value="all"]').checked = true;
    updateRecurrenceControls();
  }

  function readModalRecurrence(startDate) {
    if (!modalRecurringEnabled.checked) return { recurrence: null };
    let weekdays = Array.from(document.querySelectorAll('[name="recurrenceWeekday"]:checked'))
      .map(input => Number(input.value));
    const frequency = document.querySelector('input[name="recurrenceFrequency"]:checked').value;
    const interval = Number(modalRecurrenceInterval.value);
    if (!Number.isSafeInteger(interval) || interval < 1 || interval > 1200) {
      return { error: 'Khoảng lặp phải là số nguyên từ 1 đến 1200.' };
    }
    if (frequency === 'week' && !weekdays.length) {
      weekdays = [dateFromISO(startDate).getDay()];
    }

    const endMode = document.querySelector('input[name="recurrenceEndMode"]:checked').value;
    const recurrenceBase = {
      frequency,
      interval,
      weekdays,
      startDate
    };
    const firstOccurrenceDate = getOccurrenceDate(startDate, recurrenceBase, 1);
    if (!firstOccurrenceDate) {
      return { error: 'Không thể xác định ngày lặp đầu tiên.' };
    }
    const seriesId = genId('series');
    const recurrence = {
      seriesId,
      seriesRootId: seriesId,
      frequency,
      interval,
      weekdays,
      startDate,
      endMode,
      totalCount: null,
      endDate: null,
      occurrenceIndex: 1
    };

    if (endMode === 'count') {
      const totalCount = Number(modalRecurrenceCount.value);
      if (!Number.isSafeInteger(totalCount) || totalCount < 1) {
        return { error: 'Tổng số lần lặp phải là số nguyên từ 1 trở lên.' };
      }
      recurrence.totalCount = totalCount;
    } else {
      const endDate = modalRecurrenceEndDate.value;
      if (!endDate || endDate < firstOccurrenceDate) {
        return { error: 'Ngày kết thúc phải bằng hoặc sau lần lặp đầu tiên.' };
      }
      recurrence.endDate = endDate;
      const existingRecurrence = modalEditingRecurrenceTask &&
        modalEditingRecurrenceTask.recurrence;
      const existingCount = existingRecurrence && existingRecurrence.endDate
        ? existingRecurrence.totalCount
        : null;
      recurrence.totalCount = existingCount || null;
    }

    return { recurrence };
  }

  function updateTaskFields(task, fields) {
    task.title = fields.title;
    task.time = fields.time;
    task.tagIds = [...fields.tagIds];
    task.needsAttention = fields.needsAttention;
    task.endDate = fields.endDate;
  }

  function applyTaskEdit(task, fields, recurrence, scope, completed) {
    if (!task.recurrence) {
      updateTaskFields(task, fields);
      task.date = recurrence
        ? getOccurrenceDate(recurrence.startDate, recurrence, 1)
        : fields.date;
      if (recurrence) task.endDate = null;
      task.recurrence = recurrence
        ? { ...recurrence, occurrenceIndex: 1 }
        : null;
      return;
    }

    const currentRecurrence = task.recurrence;
    const seriesRootId = getRecurrenceFamilyId(currentRecurrence);
    const seriesTasks = getRecurrenceFamilyTasks(task)
      .sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    const originalDate = task.date;

    if (scope === 'only') {
      const excludedOccurrenceDates = [originalDate, fields.date].filter(Boolean);
      seriesTasks.forEach(item => {
        if (item === task || !item.recurrence) return;
        const excludedDates = new Set(item.recurrence.excludedDates || []);
        excludedOccurrenceDates.forEach(date => excludedDates.add(date));
        item.recurrence.excludedDates = [...excludedDates];
      });

      const hasFutureOccurrence = seriesTasks.some(item =>
        item !== task && (item.date || '') > (originalDate || '')
      );
      const occurrenceIndex = Number(currentRecurrence.occurrenceIndex) || 1;
      const nextIndex = occurrenceIndex + 1;
      const nextDate = getNextOccurrenceDate(task, currentRecurrence);
      const hasProjectedFuture = nextDate && seriesTasks.some(item =>
        item !== task &&
        item.recurrence &&
        taskHasScheduledOccurrence(item, nextDate)
      );
      if (!hasFutureOccurrence && !hasProjectedFuture) {
        const futureWasCompleted = Boolean(
          currentRecurrence.completedFromDate &&
          nextDate &&
          nextDate >= currentRecurrence.completedFromDate
        );
        if (
          nextDate &&
          (!currentRecurrence.totalCount || nextIndex <= currentRecurrence.totalCount)
        ) {
          state.tasks.unshift({
            ...task,
            id: genId('t'),
            date: nextDate,
            completed: futureWasCompleted,
            createdAt: Date.now(),
            recurrence: {
              ...currentRecurrence,
              seriesId: currentRecurrence.seriesId || seriesRootId,
              seriesRootId,
              occurrenceIndex: nextIndex
            }
          });
        }
      }

      updateTaskFields(task, fields);
      task.date = fields.date;
      task.recurrence = null;
      return;
    }

    const targets = scope === 'future'
      ? seriesTasks.filter(item => (item.date || '') >= (originalDate || ''))
      : seriesTasks;
    if (!targets.includes(task)) targets.push(task);
    targets.sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    const redundantLaterTaskIds = scope === 'all' && !completed
      ? new Set(seriesTasks
        .filter(item => item !== task && (item.date || '') > (originalDate || ''))
        .map(item => item.id))
      : null;

    if (scope === 'future') {
      const previousTasks = seriesTasks.filter(item => (item.date || '') < (originalDate || ''));
      previousTasks.forEach(item => {
        if (item.recurrence.endMode === 'count') {
          item.recurrence.totalCount = Math.min(
            Number(item.recurrence.totalCount) || previousTasks.length,
            previousTasks.length
          );
        } else {
          const cutoffDate = toISODate(addDays(dateFromISO(task.date), -1));
          if (!item.recurrence.endDate || cutoffDate < item.recurrence.endDate) {
            item.recurrence.endDate = cutoffDate;
          }
        }
      });
    }

    if (!recurrence) {
      targets.forEach(item => {
        updateTaskFields(item, fields);
        item.recurrence = null;
        if (item !== task) item.completed = completed;
      });
      task.date = fields.date;
      return;
    }

    const seriesId = currentRecurrence.seriesId || seriesRootId;
    targets.forEach((item, index) => {
      const segmentIndex = index + 1;
      updateTaskFields(item, fields);
      item.endDate = null;
      item.recurrence = {
        ...recurrence,
        seriesId,
        seriesRootId,
        excludedDates: scope === 'all'
          ? []
          : (item.recurrence.excludedDates || []).filter(date => date < (originalDate || '')),
        completedFromDate: completed ? (scope === 'future' ? originalDate : recurrence.startDate) : null,
        occurrenceIndex: scope === 'future'
          ? currentRecurrence.occurrenceIndex + index
          : segmentIndex
      };
      item.date = getOccurrenceDate(recurrence.startDate, recurrence, segmentIndex) || item.date;
      if (item !== task) item.completed = completed;
    });

    if (redundantLaterTaskIds) {
      state.tasks = state.tasks.filter(item => !redundantLaterTaskIds.has(item.id));
    }
  }

  function renderModalTagSelector() {
    const box = document.getElementById('modalTagSelector');
    if (state.tags.length === 0) {
      box.innerHTML = `<span style="font-size:12.5px; color:var(--text-secondary);">Chưa có tag nào. Bạn có thể tạo tag ở mục Quản lý Tag.</span>`;
      return;
    }
    box.innerHTML = state.tags
      .map(tag => {
        const active = modalSelectedTagIds.includes(tag.id);
        return `
          <button type="button" class="tag-select-chip ${active ? 'active' : ''}" data-modal-tag-id="${tag.id}">
            <span class="tag-dot" style="background:${escapeHtml(tag.color)}"></span>
            ${escapeHtml(tag.name)}
          </button>
        `;
      })
      .join('');

    box.querySelectorAll('[data-modal-tag-id]').forEach(btn => {
      btn.addEventListener('click', () => {
        const tid = btn.dataset.modalTagId;
        if (modalSelectedTagIds.includes(tid)) {
          modalSelectedTagIds = modalSelectedTagIds.filter(x => x !== tid);
        } else {
          modalSelectedTagIds.push(tid);
        }
        renderModalTagSelector();
      });
    });
  }

  function handleModalInlineTagCreate() {
    const nameInput = document.getElementById('modalInlineTagName');
    const colorInput = document.getElementById('modalInlineTagColor');
    const name = nameInput.value.trim();
    if (!name) return;
    if (!isColorPickerValid('modalInlineTagColor')) {
      showToast('Nhập mã màu hợp lệ dạng #RRGGBB.', 'bi-exclamation-triangle-fill');
      return;
    }

    const existing = state.tags.find(tag => tag.name.toLocaleLowerCase('vi') === name.toLocaleLowerCase('vi'));
    if (existing) {
      if (!modalSelectedTagIds.includes(existing.id)) {
        modalSelectedTagIds.push(existing.id);
      }
      nameInput.value = '';
      renderModalTagSelector();
      showToast(`Đã chọn tag "${existing.name}"`);
      return;
    }

    const tag = {
      id: genId('tag'),
      name,
      color: colorInput.value || '#83C6F7',
      keywords: []
    };
    state.tags.push(tag);
    modalSelectedTagIds.push(tag.id);
    saveTags();
    nameInput.value = '';
    renderModalTagSelector();
    syncSearchTagOptions();
    updateClockAndSummary();
    renderTagManager();
    showToast(`Đã tạo và gắn tag "${name}"`);
  }

  function openTaskModal(taskId, occurrenceDate) {
    let task = state.tasks.find(t => t.id === taskId);
    if (!task) return;

    if (
      task.recurrence &&
      occurrenceDate &&
      occurrenceDate !== task.date &&
      taskHasScheduledOccurrence(task, occurrenceDate)
    ) {
      const familyId = getRecurrenceFamilyId(task.recurrence);
      const existingOccurrence = state.tasks.find(item =>
        item.recurrence &&
        getRecurrenceFamilyId(item.recurrence) === familyId &&
        item.date === occurrenceDate
      );
      if (existingOccurrence) {
        task = existingOccurrence;
      } else {
        const occurrenceIndex = getOccurrenceIndexForDate(task.recurrence, occurrenceDate);
        if (!occurrenceIndex) return;
        task = {
          ...task,
          id: genId('t'),
          date: occurrenceDate,
          completed: false,
          createdAt: Date.now(),
          recurrence: {
            ...task.recurrence,
            seriesRootId: familyId,
            occurrenceIndex
          }
        };
        state.tasks.push(task);
        modalTemporaryOccurrenceId = task.id;
      }
    }

    modalSelectedTagIds = Array.isArray(task.tagIds) ? [...task.tagIds] : [];
    document.getElementById('modalInlineTagName').value = '';
    document.getElementById('modalTitle').textContent = 'Chỉnh sửa công việc';
    document.getElementById('modalTaskId').value = task.id;
    document.getElementById('modalTaskTitle').value = task.title;
    document.getElementById('modalTaskDate').value = task.date || '';
    modalTaskEndDate.value = task.endDate || '';
    document.getElementById('modalTaskTime').value = task.time || '';
    refreshModalDatePickers();
    syncModalTimePicker();
    document.getElementById('modalTaskAttention').checked = Boolean(task.needsAttention);
    document.getElementById('modalTaskCompleted').checked = Boolean(task.completed);
    document.getElementById('modalDeleteBtn').style.display = 'inline-flex';
    setRecurrenceForm(task);
    renderModalTagSelector();

    modalBackdrop.classList.add('open');
    modalBackdrop.setAttribute('aria-hidden', 'false');
    setTimeout(() => document.getElementById('modalTaskTitle').focus(), 40);
  }

  function openCreateModalFromSlot(dateStr, timeStr) {
    modalSelectedTagIds = [];
    document.getElementById('modalInlineTagName').value = '';
    document.getElementById('modalTitle').textContent = 'Thêm công việc vào lịch';
    document.getElementById('modalTaskId').value = '';
    document.getElementById('modalTaskTitle').value = '';
    document.getElementById('modalTaskDate').value = dateStr || '';
    modalTaskEndDate.value = '';
    document.getElementById('modalTaskTime').value = timeStr || '';
    refreshModalDatePickers();
    syncModalTimePicker();
    document.getElementById('modalTaskAttention').checked = false;
    document.getElementById('modalTaskCompleted').checked = false;
    document.getElementById('modalDeleteBtn').style.display = 'none';
    setRecurrenceForm(null);
    renderModalTagSelector();

    modalBackdrop.classList.add('open');
    modalBackdrop.setAttribute('aria-hidden', 'false');
    setTimeout(() => document.getElementById('modalTaskTitle').focus(), 40);
  }

  function closeTaskModal() {
    const removedTemporaryOccurrence = modalTemporaryOccurrenceId;
    if (removedTemporaryOccurrence) {
      state.tasks = state.tasks.filter(task => task.id !== removedTemporaryOccurrence);
      modalTemporaryOccurrenceId = null;
    }
    modalBackdrop.classList.remove('open');
    modalBackdrop.setAttribute('aria-hidden', 'true');
    Object.values(modalDatePickers).forEach(picker => picker.close());
    modalTaskTimePicker.classList.remove('open');
    modalTaskTimeTrigger.setAttribute('aria-expanded', 'false');
    clearPopupPosition(modalTaskTimePopup);
    if (removedTemporaryOccurrence) refreshAllViews();
  }

  // --- Modal sửa Tag ---
  const editTagBackdrop = document.getElementById('editTagModalBackdrop');

  function openEditTagModal(tagId) {
    const tag = getTagById(tagId);
    if (!tag) return;
    document.getElementById('editTagId').value = tag.id;
    document.getElementById('editTagName').value = tag.name;
    document.getElementById('editTagKeywords').value = (tag.keywords || []).join(', ');
    document.getElementById('editTagColor').value = tag.color;
    refreshColorPicker('editTagColor');

    editTagBackdrop.classList.add('open');
    editTagBackdrop.setAttribute('aria-hidden', 'false');
  }

  function closeEditTagModal() {
    editTagBackdrop.classList.remove('open');
    editTagBackdrop.setAttribute('aria-hidden', 'true');
    closeColorPickers();
  }

  function refreshAllViews() {
    updateClockAndSummary();
    renderTaskList();
    renderTagManager();
    if (state.activeTab === 'calendar') {
      renderCalendar({
        onOpenCreateModal: openCreateModalFromSlot,
        onOpenEditModal: openTaskModal
      });
    }
    if (activeTagPopupId) {
      openTagTasksPopup(activeTagPopupId);
    }
  }

  function setTaskFilter(filter) {
    state.filter = filter;
    document.querySelectorAll('.filter-pill').forEach(pill => {
      pill.classList.toggle('active', pill.dataset.filter === filter);
    });
  }

  // --- Event Listeners ---
  taskSearchInput.addEventListener('input', renderTaskList);
  taskSearchTagPicker.querySelector('.custom-select-trigger').addEventListener('click', event => {
    event.stopPropagation();
    const opening = !taskSearchTagPicker.classList.contains('open');
    if (opening) closeOpenPopups(taskSearchTagOptions);
    taskSearchTagPicker.classList.toggle('open', opening);
    taskSearchTagPicker.querySelector('.custom-select-trigger')
      .setAttribute('aria-expanded', String(opening));
    if (opening) {
      positionPopup(
        taskSearchTagPicker.querySelector('.custom-select-trigger'),
        taskSearchTagOptions
      );
    } else {
      clearPopupPosition(taskSearchTagOptions);
    }
  });
  taskSearchTagOptions.addEventListener('click', event => {
    const option = event.target.closest('[data-tag-filter]');
    if (!option) return;
    taskSearchTag.value = option.dataset.tagFilter;
    taskSearchTagPicker.classList.remove('open');
    taskSearchTagPicker.querySelector('.custom-select-trigger').setAttribute('aria-expanded', 'false');
    clearPopupPosition(taskSearchTagOptions);
    renderTaskList();
  });
  document.addEventListener('click', event => {
    if (!taskSearchTagPicker.contains(event.target)) {
      taskSearchTagPicker.classList.remove('open');
      taskSearchTagPicker.querySelector('.custom-select-trigger').setAttribute('aria-expanded', 'false');
      clearPopupPosition(taskSearchTagOptions);
    }
  });
  taskSearchTagPicker.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      taskSearchTagPicker.classList.remove('open');
      taskSearchTagPicker.querySelector('.custom-select-trigger').setAttribute('aria-expanded', 'false');
      clearPopupPosition(taskSearchTagOptions);
    }
  });

  document.addEventListener('click', event => {
    const trigger = event.target.closest('.color-picker-trigger');
    const swatch = event.target.closest('.color-swatch-option');
    const wrapper = event.target.closest('[data-color-picker]');
    if (trigger && wrapper) {
      event.preventDefault();
      const opening = !wrapper.classList.contains('open');
      if (opening) closeOpenPopups(wrapper.querySelector('.color-picker-popup'));
      closeColorPickers(wrapper);
      wrapper.classList.toggle('open', opening);
      if (opening) positionPopup(trigger, wrapper.querySelector('.color-picker-popup'));
      else clearPopupPosition(wrapper.querySelector('.color-picker-popup'));
      return;
    }
    if (swatch && wrapper) {
      const input = wrapper.querySelector('input[type="hidden"]');
      input.value = swatch.dataset.colorValue;
      refreshColorPicker(input.id);
      wrapper.classList.remove('open');
      clearPopupPosition(wrapper.querySelector('.color-picker-popup'));
      return;
    }
    if (!wrapper) closeColorPickers();
    else closeColorPickers(wrapper);
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      modalTaskTimePicker.classList.remove('open');
      modalTaskTimeTrigger.setAttribute('aria-expanded', 'false');
      clearPopupPosition(modalTaskTimePopup);
    }
  });
  document.addEventListener('input', event => {
    const hexInput = event.target.closest('.color-picker-hex');
    if (!hexInput) return;
    const wrapper = hexInput.closest('[data-color-picker]');
    const valueInput = wrapper.querySelector('input[type="hidden"]');
    const valid = /^#[0-9a-fA-F]{6}$/.test(hexInput.value.trim());
    hexInput.dataset.invalid = String(!valid);
    hexInput.dataset.dirty = String(!valid);
    if (valid) {
      valueInput.value = hexInput.value.trim().toUpperCase();
      refreshColorPicker(valueInput.id);
    }
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') closeColorPickers();
    if (event.key === 'Enter' && event.target.matches('.color-picker-hex')) {
      event.preventDefault();
      const wrapper = event.target.closest('[data-color-picker]');
      if (event.target.dataset.dirty !== 'true') {
        wrapper.classList.remove('open');
        clearPopupPosition(wrapper.querySelector('.color-picker-popup'));
      }
    }
  });

  modalTaskTimePicker.querySelector('.time-picker-trigger').addEventListener('click', event => {
    event.stopPropagation();
    const opening = !modalTaskTimePicker.classList.contains('open');
    if (opening) closeOpenPopups(modalTaskTimePopup);
    document.querySelectorAll('.time-picker-field.open').forEach(field => {
      field.classList.remove('open');
      field.querySelector('.time-picker-trigger').setAttribute('aria-expanded', 'false');
      clearPopupPosition(field.querySelector('.time-picker-popup'));
    });
    modalTaskTimePicker.classList.toggle('open', opening);
    modalTaskTimeTrigger.setAttribute('aria-expanded', String(opening));
    if (opening) {
      syncModalTimePicker();
      positionPopup(modalTaskTimeTrigger, modalTaskTimePopup);
    } else {
      clearPopupPosition(modalTaskTimePopup);
    }
  });
  modalTaskHourWheel.addEventListener('click', event => {
    const option = event.target.closest('[data-time-hour]');
    if (!option) return;
    modalTimeHour = Number(option.dataset.timeHour);
    modalTaskTimeInput.value = '';
    updateModalTimeInputFromPending();
  });
  modalTaskMinuteWheel.addEventListener('click', event => {
    const option = event.target.closest('[data-time-minute]');
    if (!option) return;
    modalTimeMinute = Number(option.dataset.timeMinute);
    modalTaskTimeInput.value = '';
    updateModalTimeInputFromPending();
  });
  modalTaskTimePeriod.addEventListener('click', event => {
    const option = event.target.closest('[data-time-period]');
    if (!option) return;
    modalTimePeriodValue = option.dataset.timePeriod;
    updateModalTimeInputFromPending();
  });
  modalTaskTimePopup.addEventListener('click', event => {
    if (event.target.closest('#modalTaskTimeClear')) {
      setModalTime('');
    } else if (event.target.closest('#modalTaskTimeApply')) {
      applyModalTimeInput();
    }
  });
  modalTaskTimeInput.addEventListener('input', () => {
    modalTaskTimeInput.dataset.dirty = 'true';
    modalTaskTimeInput.dataset.invalid = 'false';
    const parsedTime = parseSystemTimeInput(modalTaskTimeInput.value);
    if (parsedTime) {
      setModalTimePendingFromCanonical(parsedTime);
      updateModalTimeWheelSelection();
    }
  });
  modalTaskTimeInput.addEventListener('keydown', event => {
    if (event.key === 'Enter') {
      event.preventDefault();
      applyModalTimeInput();
    }
  });
  document.addEventListener('click', event => {
    if (!modalTaskTimePicker.contains(event.target)) {
      modalTaskTimePicker.classList.remove('open');
      modalTaskTimeTrigger.setAttribute('aria-expanded', 'false');
      clearPopupPosition(modalTaskTimePopup);
    }
  });

  taskSearchClear.addEventListener('click', () => {
    clearTaskSearchFilters();
    renderTaskList();
    taskSearchInput.focus();
  });

  modalRecurringEnabled.addEventListener('change', updateRecurrenceControls);
  document.querySelectorAll('[name="recurrenceEndMode"]').forEach(input => {
    input.addEventListener('change', updateRecurrenceControls);
  });
  document.querySelectorAll('[name="recurrenceFrequency"]').forEach(input => {
    input.addEventListener('change', updateRecurrenceControls);
  });
  modalRecurrenceStartDate.addEventListener('input', () => {
    modalRecurrenceStartWasManuallyChanged = true;
  });
  document.querySelectorAll('[name="recurrenceEditScope"]').forEach(input => {
    input.addEventListener('change', () => {
      if (!modalEditingRecurrenceTask || modalRecurrenceStartWasManuallyChanged) return;
      const familyStartDate = getRecurrenceFamilyTasks(modalEditingRecurrenceTask)
        .map(item => item.recurrence.startDate || item.date)
        .filter(Boolean)
        .sort()[0];
      modalRecurrenceStartDate.value = input.value === 'all'
        ? familyStartDate || modalEditingRecurrenceTask.recurrence.startDate
        : modalEditingRecurrenceTask.date || '';
      refreshModalDatePickers();
    });
  });

  quickInput.addEventListener('input', updateLivePreview);
  quickDateSuggestions.addEventListener('click', event => {
    const button = event.target.closest('[data-date-suggestion]');
    if (!button) return;
    const suggestions = getDateSuggestions(quickInput.value);
    const suggestion = suggestions[Number(button.dataset.dateSuggestion)];
    if (!suggestion) return;

    const raw = quickInput.value;
    const matchIndex = raw.toLocaleLowerCase('vi')
      .lastIndexOf(suggestion.matchText.toLocaleLowerCase('vi'));
    if (matchIndex < 0) return;
    const prefix = raw.slice(0, matchIndex).trimEnd();
    quickInput.value = [prefix, suggestion.phrase].filter(Boolean).join(' ');
    quickDateInput.value = '';
    if (quickDatePicker) quickDatePicker.refresh();
    updateLivePreview();
    quickInput.focus();
  });
  quickInput.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleQuickAddSubmit();
    }
  });
  document.getElementById('quickAddBtn').addEventListener('click', handleQuickAddSubmit);

  document.getElementById('quickTagBtn').addEventListener('click', e => {
    e.stopPropagation();
    const pop = document.getElementById('quickTagPopover');
    const wasOpen = pop.classList.contains('open');
    closeAllQuickPopovers();
    if (!wasOpen) {
      closeOpenPopups(pop);
      renderQuickTagPopover();
      pop.classList.add('open');
      positionPopup(document.getElementById('quickTagBtn'), pop);
    }
  });

  document.getElementById('quickDateBtn').addEventListener('click', e => {
    e.stopPropagation();
    const pop = document.getElementById('quickDateDropdown');
    const wasOpen = pop.classList.contains('open');
    closeAllQuickPopovers();
    if (!wasOpen) {
      closeOpenPopups(pop);
      pop.classList.add('open');
      positionPopup(document.getElementById('quickDateBtn'), pop);
    }
  });

  document.getElementById('quickTimeBtn').addEventListener('click', e => {
    e.stopPropagation();
    const pop = document.getElementById('quickTimeDropdown');
    const wasOpen = pop.classList.contains('open');
    closeAllQuickPopovers();
    if (!wasOpen) {
      closeOpenPopups(pop);
      renderQuickTimeWheel();
      pop.classList.add('open');
      positionPopup(document.getElementById('quickTimeBtn'), pop);
    }
  });

  document.querySelectorAll('[data-quick-day]').forEach(btn => {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.quickDay;
      if (mode === 'today') quickDateInput.value = toISODate(new Date());
      else if (mode === 'tomorrow') quickDateInput.value = toISODate(addDays(new Date(), 1));
      else if (mode === 'after_tomorrow') quickDateInput.value = toISODate(addDays(new Date(), 2));
      else if (mode === 'clear') quickDateInput.value = '';
      quickDatePicker.refresh();
      updateLivePreview();
      closeAllQuickPopovers();
    });
  });

  document.querySelectorAll('[data-quick-time]').forEach(btn => {
    btn.addEventListener('click', () => {
      const val = btn.dataset.quickTime;
      quickSelectedTime = val === 'clear' ? '' : val;
      renderQuickTimeWheel();
      updateLivePreview();
      closeAllQuickPopovers();
    });
  });

  document.getElementById('quickInlineTagAddBtn').addEventListener('click', handleQuickInlineTagCreate);
  document.getElementById('quickInlineTagName').addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleQuickInlineTagCreate();
    }
  });

  document.addEventListener('click', e => {
    if (!e.target.closest('.quick-popover-anchor')) {
      closeAllQuickPopovers();
    }
  });

  // Tab Navigation
  document.querySelectorAll('.nav-tab').forEach(btn => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.tab;
      state.activeTab = target;

      document.querySelectorAll('.nav-tab').forEach(b => {
        const active = b.dataset.tab === target;
        b.classList.toggle('active', active);
        b.setAttribute('aria-selected', active ? 'true' : 'false');
      });

      document.getElementById('viewTasks').classList.toggle('active', target === 'tasks');
      document.getElementById('viewCalendar').classList.toggle('active', target === 'calendar');
      document.getElementById('viewTags').classList.toggle('active', target === 'tags');

      if (target === 'calendar') {
        renderCalendar({
          onOpenCreateModal: openCreateModalFromSlot,
          onOpenEditModal: openTaskModal
        });
      } else if (target === 'tags') {
        renderTagManager();
      }
    });
  });

  // Filter & Sort
  document.querySelectorAll('.filter-pill').forEach(pill => {
    pill.addEventListener('click', () => {
      setTaskFilter(pill.dataset.filter);
      renderTaskList();
    });
  });

  const sortDropdown = document.getElementById('sortDropdown');
  const sortToggle = document.getElementById('sortSelect');

  function closeSortDropdown() {
    sortDropdown.classList.remove('open');
    sortToggle.setAttribute('aria-expanded', 'false');
    clearPopupPosition(sortDropdown.querySelector('.sort-options'));
  }

  sortToggle.addEventListener('click', () => {
    const isOpen = sortDropdown.classList.toggle('open');
    sortToggle.setAttribute('aria-expanded', String(isOpen));
    if (isOpen) {
      closeOpenPopups(sortDropdown.querySelector('.sort-options'));
      positionPopup(sortToggle, sortDropdown.querySelector('.sort-options'));
      const selected = sortDropdown.querySelector('[aria-selected="true"]');
      if (selected) selected.focus();
    }
  });

  sortDropdown.querySelectorAll('[data-sort-value]').forEach(option => {
    option.addEventListener('click', () => {
      state.sort = option.dataset.sortValue;
      document.getElementById('sortCurrentLabel').textContent = option.textContent;
      sortDropdown.querySelectorAll('[data-sort-value]').forEach(item => {
        item.setAttribute('aria-selected', String(item === option));
      });
      closeSortDropdown();
      sortToggle.focus();
      renderTaskList();
    });

    option.addEventListener('keydown', event => {
      if (event.key === 'Escape') {
        closeSortDropdown();
        sortToggle.focus();
      } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        const options = Array.from(sortDropdown.querySelectorAll('[data-sort-value]'));
        const direction = event.key === 'ArrowDown' ? 1 : -1;
        const nextIndex = (options.indexOf(option) + direction + options.length) % options.length;
        options[nextIndex].focus();
      }
    });
  });

  sortToggle.addEventListener('keydown', event => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      closeOpenPopups(sortDropdown.querySelector('.sort-options'));
      sortDropdown.classList.add('open');
      sortToggle.setAttribute('aria-expanded', 'true');
      positionPopup(sortToggle, sortDropdown.querySelector('.sort-options'));
      const selected = sortDropdown.querySelector('[aria-selected="true"]');
      if (selected) selected.focus();
    }
  });

  document.addEventListener('click', event => {
    if (!sortDropdown.contains(event.target)) closeSortDropdown();
  });

  document.getElementById('themeToggle').addEventListener('click', () => {
    applyTheme(document.body.dataset.theme === 'dark' ? 'light' : 'dark', true);
  });

  // Task List actions
  document.getElementById('taskListContainer').addEventListener('click', e => {
    const tagChip = e.target.closest('[data-open-tag-id]');
    if (tagChip) {
      e.stopPropagation();
      openTagTasksPopup(tagChip.dataset.openTagId);
      return;
    }

    const itemEl = e.target.closest('.task-item');
    if (!itemEl) return;
    const id = itemEl.dataset.id;
    if (taskSelectionMode) {
      if (selectedTaskIds.has(id)) selectedTaskIds.delete(id);
      else selectedTaskIds.add(id);
      renderTaskList();
      return;
    }

    const actionEl = e.target.closest('[data-action]');
    const action = actionEl ? actionEl.dataset.action : null;

    if (action === 'toggle') {
      const task = state.tasks.find(t => t.id === id);
      if (task) {
        const wasCompleted = task.completed;
        setTaskCompleted(task, !task.completed);
        createNextOccurrence(task, wasCompleted);
        saveTasks();
        refreshAllViews();
      }
    } else if (action === 'delete') {
      deleteTaskWithUndo(id);
    } else if (action === 'edit') {
      openTaskModal(id);
    }
  });

  document.getElementById('taskSelectionModeBtn').addEventListener('click', () => {
    taskSelectionMode = !taskSelectionMode;
    if (!taskSelectionMode) selectedTaskIds.clear();
    renderTaskList();
  });

  document.getElementById('bulkCompleteTasks').addEventListener('click', () => {
    const selectedTasks = state.tasks.filter(task => selectedTaskIds.has(task.id));
    const pendingTasks = selectedTasks.filter(task => !task.completed);
    if (!pendingTasks.length) return;

    selectedTaskIds.clear();
    pendingTasks.forEach(task => {
      const wasCompleted = task.completed;
      setTaskCompleted(task, true);
      createNextOccurrence(task, wasCompleted);
    });
    saveTasks();
    refreshAllViews();
    showToast(`Đã đánh dấu ${pendingTasks.length} công việc hoàn thành`);
  });

  document.getElementById('bulkDeleteTasks').addEventListener('click', () => {
    const selectedTasks = state.tasks.filter(task => selectedTaskIds.has(task.id));
    if (!selectedTasks.length) return;
    if (!global.confirm(`Xóa ${selectedTasks.length} công việc đã chọn?`)) return;
    deleteTasksWithUndo(selectedTasks.map(task => task.id));
  });

  // Tag Manager actions
  document.getElementById('createTagForm').addEventListener('submit', e => {
    e.preventDefault();
    const nameInput = document.getElementById('newTagNameInput');
    const kwInput = document.getElementById('newTagKeywordsInput');
    const colorInput = document.getElementById('newTagColorInput');

    const name = nameInput.value.trim();
    if (!name) return;
    if (!isColorPickerValid('newTagColorInput')) {
      showToast('Nhập mã màu hợp lệ dạng #RRGGBB.', 'bi-exclamation-triangle-fill');
      return;
    }

    const keywords = kwInput.value
      .split(',')
      .map(s => s.trim().toLowerCase())
      .filter(Boolean);

    state.tags.push({
      id: genId('tag'),
      name,
      color: colorInput.value || '#83C6F7',
      keywords
    });

    saveTags();
    nameInput.value = '';
    kwInput.value = '';
    refreshAllViews();
    showToast(`Đã thêm tag "${name}"`);
  });

  document.getElementById('tagGridContainer').addEventListener('click', e => {
    const editBtn = e.target.closest('[data-tag-edit]');
    if (editBtn) {
      openEditTagModal(editBtn.dataset.tagEdit);
      return;
    }

    const delBtn = e.target.closest('[data-tag-delete]');
    if (delBtn) {
      const tagId = delBtn.dataset.tagDelete;
      state.tags = state.tags.filter(t => t.id !== tagId);
      state.tasks.forEach(t => {
        t.tagIds = (t.tagIds || []).filter(id => id !== tagId);
      });
      state.quickSelectedTagIds = state.quickSelectedTagIds.filter(id => id !== tagId);
      saveTags();
      saveTasks();
      refreshAllViews();
      showToast('Đã xóa tag', 'bi-trash3-fill');
      return;
    }

    const card = e.target.closest('[data-tag-card-id]');
    if (card) {
      openTagTasksPopup(card.dataset.tagCardId);
    }
  });

  document.getElementById('editTagForm').addEventListener('submit', e => {
    e.preventDefault();
    const id = document.getElementById('editTagId').value;
    const name = document.getElementById('editTagName').value.trim();
    const color = document.getElementById('editTagColor').value;
    if (!isColorPickerValid('editTagColor')) {
      showToast('Nhập mã màu hợp lệ dạng #RRGGBB.', 'bi-exclamation-triangle-fill');
      return;
    }
    const keywords = document.getElementById('editTagKeywords').value
      .split(',')
      .map(s => s.trim().toLowerCase())
      .filter(Boolean);

    const tag = getTagById(id);
    if (tag && name) {
      tag.name = name;
      tag.color = color;
      tag.keywords = keywords;
      saveTags();
      closeEditTagModal();
      refreshAllViews();
      showToast('Đã cập nhật tag');
    }
  });

  document.getElementById('editTagModalCloseBtn').addEventListener('click', closeEditTagModal);
  document.getElementById('editTagCancelBtn').addEventListener('click', closeEditTagModal);
  editTagBackdrop.addEventListener('click', e => {
    if (e.target === editTagBackdrop) closeEditTagModal();
  });

  // Tag Tasks Popup actions
  document.getElementById('tagTasksModalCloseBtn').addEventListener('click', closeTagTasksPopup);
  document.getElementById('tagTasksModalBackdrop').addEventListener('click', e => {
    if (e.target === document.getElementById('tagTasksModalBackdrop')) closeTagTasksPopup();
  });

  document.getElementById('tagTasksListContainer').addEventListener('click', e => {
    const toggleBtn = e.target.closest('[data-popup-toggle]');
    if (toggleBtn) {
      const task = state.tasks.find(t => t.id === toggleBtn.dataset.popupToggle);
      if (task) {
        const wasCompleted = task.completed;
        setTaskCompleted(task, !task.completed);
        createNextOccurrence(task, wasCompleted);
        saveTasks();
        refreshAllViews();
      }
      return;
    }

    const editBtn = e.target.closest('[data-popup-edit]');
    if (editBtn) {
      openTaskModal(editBtn.dataset.popupEdit);
    }
  });

  // Calendar Navigation
  document.getElementById('modeWeekBtn').addEventListener('click', () => {
    state.calMode = 'week';
    document.getElementById('modeWeekBtn').classList.add('active');
    document.getElementById('modeMonthBtn').classList.remove('active');
    renderCalendar({ onOpenCreateModal: openCreateModalFromSlot, onOpenEditModal: openTaskModal });
  });

  document.getElementById('modeMonthBtn').addEventListener('click', () => {
    state.calMode = 'month';
    document.getElementById('modeMonthBtn').classList.add('active');
    document.getElementById('modeWeekBtn').classList.remove('active');
    renderCalendar({ onOpenCreateModal: openCreateModalFromSlot, onOpenEditModal: openTaskModal });
  });

  document.getElementById('calTodayBtn').addEventListener('click', () => {
    state.calAnchorDate = new Date();
    renderCalendar({ onOpenCreateModal: openCreateModalFromSlot, onOpenEditModal: openTaskModal });
  });

  document.getElementById('calPrevBtn').addEventListener('click', () => {
    state.calAnchorDate =
      state.calMode === 'week'
        ? addDays(state.calAnchorDate, -7)
        : new Date(state.calAnchorDate.getFullYear(), state.calAnchorDate.getMonth() - 1, 1);
    renderCalendar({ onOpenCreateModal: openCreateModalFromSlot, onOpenEditModal: openTaskModal });
  });

  document.getElementById('calNextBtn').addEventListener('click', () => {
    state.calAnchorDate =
      state.calMode === 'week'
        ? addDays(state.calAnchorDate, 7)
        : new Date(state.calAnchorDate.getFullYear(), state.calAnchorDate.getMonth() + 1, 1);
    renderCalendar({ onOpenCreateModal: openCreateModalFromSlot, onOpenEditModal: openTaskModal });
  });

  // Task Modal Form
  document.getElementById('modalCloseBtn').addEventListener('click', closeTaskModal);
  document.getElementById('modalCancelBtn').addEventListener('click', closeTaskModal);
  document.getElementById('modalInlineTagAddBtn').addEventListener('click', handleModalInlineTagCreate);
  document.getElementById('modalInlineTagName').addEventListener('keydown', event => {
    if (event.key === 'Enter') {
      event.preventDefault();
      handleModalInlineTagCreate();
    }
  });
  modalBackdrop.addEventListener('click', e => {
    if (e.target === modalBackdrop) closeTaskModal();
  });

  document.getElementById('taskModalForm').addEventListener('submit', e => {
    e.preventDefault();
    const id = document.getElementById('modalTaskId').value;
    const title = document.getElementById('modalTaskTitle').value.trim();
    const enteredDate = modalTaskDate.value || null;
    const enteredEndDate = modalTaskEndDate.value || null;
    const time = document.getElementById('modalTaskTime').value || null;
    const completed = document.getElementById('modalTaskCompleted').checked;
    const needsAttention =
      document.getElementById('modalTaskAttention').checked || detectAttentionKeyword(title);

    if (!title) return;

    const date = enteredDate || (time ? toISODate(new Date()) : null);
    const recurrenceStartDate = modalRecurrenceStartDate.value || enteredDate || toISODate(new Date());
    const recurrenceResult = readModalRecurrence(recurrenceStartDate);
    if (recurrenceResult.error) {
      showToast(recurrenceResult.error, 'bi-exclamation-triangle-fill');
      return;
    }
    if (
      !recurrenceResult.recurrence &&
      enteredEndDate &&
      (!date || enteredEndDate < date)
    ) {
      showToast('Ngày kết thúc phải bằng hoặc sau ngày bắt đầu.', 'bi-exclamation-triangle-fill');
      return;
    }

    const fields = {
      title,
      date,
      endDate: recurrenceResult.recurrence ? null : enteredEndDate,
      time,
      tagIds: modalSelectedTagIds,
      needsAttention
    };
    const recurrence = recurrenceResult.recurrence;

    if (id) {
      const task = state.tasks.find(t => t.id === id);
      if (!task) return;
      const wasCompleted = task.completed;
      const editScope = document.querySelector('[name="recurrenceEditScope"]:checked').value;
      applyTaskEdit(task, fields, recurrence, editScope, completed);
      setTaskCompleted(task, completed);
      if (editScope === 'only' || !completed) {
        createNextOccurrence(task, wasCompleted);
      }
      showToast('Đã cập nhật công việc');
    } else {
      const newTask = {
        id: genId('t'),
        title,
        date: recurrence
          ? getOccurrenceDate(recurrence.startDate, recurrence, 1)
          : date,
        time,
        tagIds: [...modalSelectedTagIds],
        needsAttention,
        completed,
        createdAt: Date.now(),
        recurrence: recurrence ? { ...recurrence, occurrenceIndex: 1 } : null
      };
      state.tasks.unshift(newTask);
      createNextOccurrence(newTask, false);
      if (isTaskSoundEnabled()) playTaskSound('create');
      showToast('Đã thêm công việc mới');
      setTaskFilter('all');
      clearTaskSearchFilters();
    }

    saveTasks();
    modalTemporaryOccurrenceId = null;
    closeTaskModal();
    refreshAllViews();
  });

  document.getElementById('modalDeleteBtn').addEventListener('click', () => {
    const id = document.getElementById('modalTaskId').value;
    if (!id) return;
    deleteTaskWithUndo(id);
    closeTaskModal();
  });

  quickDatePicker = global.TaskFlowCalendar.createDatePicker({
    wrapper: document.getElementById('quickDatePickerWrap'),
    trigger: document.getElementById('quickDatePicker'),
    label: document.getElementById('quickDatePickerLabel'),
    popup: document.getElementById('quickDatePickerPopup'),
    getDate: () => quickDateInput.value,
    placeholder: 'Chọn ngày',
    inline: true,
    focusAfterSelect: false,
    onSelect: selectedISO => {
      quickDateInput.value = selectedISO;
      updateLivePreview();
      closeAllQuickPopovers();
    }
  });

  taskSearchDatePicker = global.TaskFlowCalendar.createDatePicker({
    wrapper: document.getElementById('taskSearchDatePickerWrap'),
    trigger: document.getElementById('taskSearchDateTrigger'),
    label: document.getElementById('taskSearchDateLabel'),
    popup: document.getElementById('taskSearchDatePopup'),
    getDate: () => taskSearchDate.value,
    placeholder: 'Tất cả ngày',
    allowClear: true,
    onSelect: selectedISO => {
      taskSearchDate.value = selectedISO;
      renderTaskList();
    }
  });

  [
    { id: 'modalTaskDate', placeholder: 'Chọn ngày' },
    { id: 'modalTaskEndDate', placeholder: 'Chọn ngày' },
    { id: 'modalRecurrenceStartDate', placeholder: 'Chọn ngày' },
    { id: 'modalRecurrenceEndDate', placeholder: 'Chọn ngày' }
  ].forEach(({ id, placeholder }) => {
    modalDatePickers[id] = global.TaskFlowCalendar.createDatePicker({
      wrapper: document.getElementById(`${id}PickerWrap`),
      trigger: document.getElementById(`${id}Trigger`),
      label: document.getElementById(`${id}PickerLabel`),
      popup: document.getElementById(`${id}Popup`),
      getDate: () => document.getElementById(id).value,
      placeholder,
      allowClear: true,
      onSelect: selectedISO => {
        document.getElementById(id).value = selectedISO;
        if (id === 'modalRecurrenceStartDate') {
          modalRecurrenceStartWasManuallyChanged = true;
        }
      }
    });
  });

  document.querySelectorAll('[data-quick-time]').forEach(button => {
    if (button.dataset.quickTime === 'clear') return;
    const category = button.textContent.trim().split(/\s+/)[0];
    button.textContent = `${category} ${formatDisplayTime(button.dataset.quickTime)}`;
  });
  renderModalTimeWheel();

  function init() {
    loadTheme();
    loadStorage();
    refreshAllViews();

    setInterval(() => {
      updateClockAndSummary();
    }, 1000);
  }

  init();
})(window);
