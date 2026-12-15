(function (global) {
  'use strict';

  const { state } = global.TaskFlowStorage;
  const {
    pad2,
    toISODate,
    addDays,
    formatDisplayDate,
    formatDisplayTime,
    isTaskOverdue,
    taskHasScheduledOccurrence,
    escapeHtml
  } = global.TaskFlowNLP;

  const dayNames = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
  const pickerDayNames = dayNames;
  const defaultEventColor = '#83C6F7';
  let calendarCallbacks = {};
  let calendarDatePicker = null;
  const positionedPopups = new Map();
  const popupBaseWidths = new WeakMap();
  const popupSpacers = new Map();
  const popupRepositionTimers = new Map();
  const observedPopupTargets = new Set();
  let popupPositionListenersAdded = false;
  let popupResizeObserver = null;
  let popupRepositionFrame = 0;

  function getWeekStart(date) {
    const result = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    const mondayOffset = (result.getDay() + 6) % 7;
    result.setDate(result.getDate() - mondayOffset);
    return result;
  }

  function parseISODate(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
    const [year, month, day] = value.split('-').map(Number);
    const date = new Date(year, month - 1, day);
    return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
      ? date
      : null;
  }

  function getPopupBounds(anchor, popup) {
    const viewport = {
      left: 12,
      top: 12,
      right: window.innerWidth - 12,
      bottom: window.innerHeight - 12
    };
    const parent = anchor.closest('.quick-popover, .modal-card');
    if (!parent || parent === popup || !parent.contains(popup)) return viewport;

    const rect = parent.getBoundingClientRect();
    const bounds = {
      left: Math.max(viewport.left, rect.left + 10),
      top: Math.max(viewport.top, rect.top + 10),
      right: Math.min(viewport.right, rect.right - 10),
      bottom: Math.min(viewport.bottom, rect.bottom - 10)
    };
    return bounds.right - bounds.left >= 120 && bounds.bottom - bounds.top >= 120
      ? bounds
      : viewport;
  }

  function getPopupAnchorRect(anchor) {
    const anchorRect = anchor.getBoundingClientRect();
    const row = anchor.closest('.form-row');
    if (!row || !row.contains(anchor)) return anchorRect;
    return {
      top: anchorRect.top,
      right: anchorRect.right,
      bottom: Math.max(anchorRect.bottom, row.getBoundingClientRect().bottom),
      left: anchorRect.left,
      width: anchorRect.width,
      height: anchorRect.height
    };
  }

  function updatePopupSpacer(anchor, popup, height) {
    const modal = anchor.closest('.modal-card');
    const layoutAnchor = anchor.closest('.form-row') || anchor.closest('.form-group');
    if (!modal || !modal.contains(popup) || !layoutAnchor) return;

    let spacer = popupSpacers.get(popup);
    if (!spacer) {
      spacer = document.createElement('div');
      spacer.setAttribute('aria-hidden', 'true');
      spacer.style.pointerEvents = 'none';
      spacer.style.visibility = 'hidden';
      popupSpacers.set(popup, spacer);
    }
    if (spacer.previousElementSibling !== layoutAnchor) {
      layoutAnchor.parentNode.insertBefore(spacer, layoutAnchor.nextSibling);
    }
    spacer.style.height = `${Math.ceil(height)}px`;
  }

  function positionPopup(anchor, popup) {
    if (!anchor || !popup || popup.classList.contains('inline')) return;
    positionedPopups.set(popup, anchor);
    if (!popupPositionListenersAdded) {
      const reposition = () => {
        if (popupRepositionFrame) return;
        popupRepositionFrame = window.requestAnimationFrame(() => {
          popupRepositionFrame = 0;
          positionedPopups.forEach((currentAnchor, currentPopup) => {
            if (currentPopup.isConnected) positionPopup(currentAnchor, currentPopup);
            else positionedPopups.delete(currentPopup);
          });
        });
      };
      window.addEventListener('resize', reposition);
      document.addEventListener('scroll', reposition, true);
      if (typeof ResizeObserver === 'function') {
        popupResizeObserver = new ResizeObserver(reposition);
        popupResizeObserver.observe(document.documentElement);
      }
      popupPositionListenersAdded = true;
    }
    const scrollParent = anchor.closest('.quick-popover, .modal-card');
    if (popupResizeObserver && scrollParent && !observedPopupTargets.has(scrollParent)) {
      popupResizeObserver.observe(scrollParent);
      observedPopupTargets.add(scrollParent);
    }

    popup.style.position = 'fixed';
    popup.style.left = '0px';
    popup.style.top = '0px';
    popup.style.right = 'auto';
    popup.style.bottom = 'auto';
    popup.style.margin = '0';
    popup.style.transform = 'none';
    popup.style.animation = 'none';
    popup.style.maxWidth = '';
    popup.style.maxHeight = '';
    popup.style.overflowY = '';
    if (!popupBaseWidths.has(popup)) {
      popupBaseWidths.set(popup, popup.getBoundingClientRect().width || popup.offsetWidth);
    }

    let bounds = getPopupBounds(anchor, popup);
    const edge = 8;
    const gap = 8;
    const maxWidth = Math.max(100, bounds.right - bounds.left - edge * 2);
    popup.style.maxWidth = `${maxWidth}px`;
    popup.style.width = `${Math.min(popupBaseWidths.get(popup), maxWidth)}px`;

    const popupRect = popup.getBoundingClientRect();
    const width = Math.min(popupRect.width || popup.offsetWidth, maxWidth);
    const height = popupRect.height || popup.offsetHeight;
    let anchorRect = getPopupAnchorRect(anchor);
    if (scrollParent && scrollParent.contains(popup) &&
      scrollParent.scrollHeight > scrollParent.clientHeight) {
      const currentSpaceBelow = bounds.bottom - anchorRect.bottom - gap;
      const scrollableDistance = scrollParent.scrollHeight -
        scrollParent.clientHeight - scrollParent.scrollTop;
      const scrollAmount = Math.min(Math.max(0, height - currentSpaceBelow), scrollableDistance);
      if (scrollAmount > 0) {
        scrollParent.scrollTop += scrollAmount;
        bounds = getPopupBounds(anchor, popup);
        anchorRect = getPopupAnchorRect(anchor);
        window.requestAnimationFrame(() => {
          if (positionedPopups.has(popup) && popup.isConnected) positionPopup(anchor, popup);
        });
      }
    }
    const minLeft = bounds.left + edge;
    const maxLeft = Math.max(minLeft, bounds.right - edge - width);
    let left = anchorRect.left;
    if (left + width > maxLeft) left = anchorRect.right - width;
    left = Math.min(maxLeft, Math.max(minLeft, left));

    const belowSpace = Math.max(0, bounds.bottom - anchorRect.bottom - gap);
    const top = anchorRect.bottom + gap;
    if (height > belowSpace) {
      popup.style.maxHeight = `${belowSpace}px`;
      popup.style.overflowY = 'auto';
    }
    popup.style.left = `${Math.round(left)}px`;
    popup.style.top = `${Math.round(top)}px`;
    updatePopupSpacer(anchor, popup, popup.getBoundingClientRect().height + gap);

    const animatedParent = anchor.closest('.modal-card, .quick-popover');
    const hasRunningAnimation = animatedParent &&
      animatedParent.getAnimations().some(animation => animation.playState === 'running');
    if (hasRunningAnimation && !popupRepositionTimers.has(popup)) {
      const timer = window.setTimeout(() => {
        popupRepositionTimers.delete(popup);
        if (positionedPopups.has(popup) && popup.isConnected) positionPopup(anchor, popup);
      }, 220);
      popupRepositionTimers.set(popup, timer);
    }
  }

  function clearPopupPosition(popup) {
    if (!popup) return;
    positionedPopups.delete(popup);
    popupBaseWidths.delete(popup);
    const spacer = popupSpacers.get(popup);
    if (spacer) {
      spacer.remove();
      popupSpacers.delete(popup);
    }
    if (popupRepositionTimers.has(popup)) {
      window.clearTimeout(popupRepositionTimers.get(popup));
      popupRepositionTimers.delete(popup);
    }
    [
      'position', 'left', 'top', 'right', 'bottom', 'margin', 'width', 'transform',
      'animation', 'max-width', 'max-height', 'overflow-y'
    ].forEach(property => popup.style.removeProperty(property));
  }

  function closeOpenPopups(exceptPopup) {
    const groups = [
      { wrapper: '.custom-select.open', popup: '.custom-select-options', trigger: '.custom-select-trigger' },
      { wrapper: '.sort-dropdown.open', popup: '.sort-options', trigger: '.sort-select-trigger' },
      { wrapper: '.cal-date-picker.open', popup: '.cal-date-picker-popup', trigger: '.cal-date-trigger' },
      { wrapper: '[data-color-picker].open', popup: '.color-picker-popup', trigger: '.color-picker-trigger' },
      { wrapper: '.time-picker-field.open', popup: '.time-picker-popup', trigger: '.time-picker-trigger' }
    ];

    document.querySelectorAll('.quick-popover.open').forEach(popup => {
      if (!exceptPopup || (popup !== exceptPopup && !popup.contains(exceptPopup))) {
        popup.classList.remove('open');
        clearPopupPosition(popup);
      }
    });
    groups.forEach(group => {
      document.querySelectorAll(group.wrapper).forEach(wrapper => {
        const popup = wrapper.querySelector(group.popup);
        if (exceptPopup && (popup === exceptPopup || popup.contains(exceptPopup))) return;
        if (!popup) return;
        wrapper.classList.remove('open');
        const trigger = wrapper.querySelector(group.trigger);
        if (trigger) trigger.setAttribute('aria-expanded', 'false');
        clearPopupPosition(popup);
      });
    });
  }

  function createDatePicker(options) {
    const { wrapper, trigger, label, popup, getDate, onSelect } = options;
    const placeholder = options.placeholder || 'Chọn ngày';
    const isInline = Boolean(options.inline);
    const allowClear = Boolean(options.allowClear);
    let pickerMonth = parseISODate(getDate()) || new Date();
    pickerMonth = new Date(pickerMonth.getFullYear(), pickerMonth.getMonth(), 1);
    popup.classList.toggle('inline', isInline);

    function setOpen(isOpen) {
      if (isOpen) closeOpenPopups(popup);
      wrapper.classList.toggle('open', isOpen);
      trigger.setAttribute('aria-expanded', String(isOpen));
      if (isOpen && !isInline) positionPopup(trigger, popup);
      else clearPopupPosition(popup);
    }

    function render() {
      const selectedISO = getDate();
      const selectedDate = parseISODate(selectedISO);
      const todayISO = toISODate(new Date());
      const gridStart = getWeekStart(
        new Date(pickerMonth.getFullYear(), pickerMonth.getMonth(), 1)
      );

      label.textContent = selectedDate
        ? `${pad2(selectedDate.getDate())}/${pad2(selectedDate.getMonth() + 1)}/${selectedDate.getFullYear()}`
        : placeholder;
      trigger.setAttribute(
        'aria-label',
        selectedDate ? `Chọn ngày, ${label.textContent}` : placeholder
      );

      let html = `
        <div class="cal-picker-heading">
          <button type="button" class="cal-picker-nav" data-calendar-picker-action="previous-month" aria-label="Tháng trước">
            <i class="bi bi-chevron-left" aria-hidden="true"></i>
          </button>
          <div class="cal-picker-month">${escapeHtml(pickerMonth.toLocaleDateString('vi-VN', { month: 'long', year: 'numeric' }))}</div>
          <button type="button" class="cal-picker-nav" data-calendar-picker-action="next-month" aria-label="Tháng sau">
            <i class="bi bi-chevron-right" aria-hidden="true"></i>
          </button>
        </div>
        <div class="cal-picker-weekdays">
          ${pickerDayNames.map(name => `<span>${name}</span>`).join('')}
        </div>
        <div class="cal-picker-days">
      `;

      for (let index = 0; index < 42; index++) {
        const date = addDays(gridStart, index);
        const iso = toISODate(date);
        const classes = [
          'cal-picker-day',
          date.getMonth() !== pickerMonth.getMonth() ? 'other-month' : '',
          iso === todayISO ? 'today' : '',
          iso === selectedISO ? 'selected' : ''
        ].filter(Boolean).join(' ');
        html += `
          <button type="button" class="${classes}" data-calendar-picker-date="${iso}"
                  aria-label="${pad2(date.getDate())}/${pad2(date.getMonth() + 1)}/${date.getFullYear()}"
                  aria-pressed="${iso === selectedISO}">
            ${date.getDate()}
          </button>
        `;
      }

      popup.innerHTML = `
        ${html}
        </div>
        <div class="cal-picker-footer">
          ${allowClear ? '<button type="button" class="cal-picker-clear" data-calendar-picker-action="clear">Xóa ngày</button>' : ''}
          <button type="button" class="cal-picker-today" data-calendar-picker-action="today">Hôm nay</button>
        </div>
      `;
      if (wrapper.classList.contains('open') && !isInline) positionPopup(trigger, popup);
    }

    wrapper.addEventListener('click', event => {
      const button = event.target.closest('button');
      if (!button || !wrapper.contains(button)) return;
      event.stopPropagation();

      if (button === trigger) {
        const opening = !wrapper.classList.contains('open');
        if (opening) {
          const selectedDate = parseISODate(getDate()) || new Date();
          pickerMonth = new Date(selectedDate.getFullYear(), selectedDate.getMonth(), 1);
          render();
        }
        setOpen(opening);
        return;
      }

      const action = button.dataset.calendarPickerAction;
      if (action === 'previous-month' || action === 'next-month') {
        const direction = action === 'previous-month' ? -1 : 1;
        pickerMonth = new Date(pickerMonth.getFullYear(), pickerMonth.getMonth() + direction, 1);
        render();
        wrapper.querySelector(`[data-calendar-picker-action="${action}"]`).focus();
        return;
      }

      const selectedISO = button.dataset.calendarPickerDate ||
        (action === 'today' ? toISODate(new Date()) : action === 'clear' ? '' : null);
      if (selectedISO === null) return;

      setOpen(false);
      onSelect(selectedISO);
      refresh();
      if (options.focusAfterSelect !== false) trigger.focus();
    });

    document.addEventListener('click', event => {
      if (!wrapper.contains(event.target)) setOpen(false);
    });

    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && wrapper.classList.contains('open')) {
        setOpen(false);
        trigger.focus();
      }
    });

    function refresh() {
      if (!wrapper.classList.contains('open')) {
        const selectedDate = parseISODate(getDate()) || new Date();
        pickerMonth = new Date(selectedDate.getFullYear(), selectedDate.getMonth(), 1);
      }
      render();
    }

    function close() {
      setOpen(false);
    }

    refresh();
    return { close, refresh };
  }

  function eventClass(task, occurrenceDate) {
    if (task.completed) return 'done';
    if (task.needsAttention) return 'attention';
    if (isTaskOverdue(task) && (!occurrenceDate || occurrenceDate === task.date)) return 'overdue';
    return '';
  }

  function eventStyle(task) {
    const tag = state.tags.find(item => Array.isArray(task.tagIds) && task.tagIds.includes(item.id));
    const color = tag && typeof tag.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(tag.color)
      ? tag.color
      : defaultEventColor;
    const rgb = color.slice(1).match(/.{2}/g).map(value => parseInt(value, 16)).join(', ');
    return `style="--event-rgb: ${rgb};"`;
  }

  function getCalendarTasksForDate(isoDate, includeTask) {
    const recurring = new Map();
    const selected = [];
    state.tasks.forEach((task, index) => {
      if (!includeTask(task) || !taskHasScheduledOccurrence(task, isoDate)) return;
      if (!task.recurrence) {
        selected.push({ task, index });
        return;
      }

      const familyId = task.recurrence.seriesRootId || task.recurrence.seriesId || task.id;
      const current = recurring.get(familyId);
      const isExactOccurrence = task.date === isoDate;
      const currentIsExactOccurrence = current && current.task.date === isoDate;
      if (
        !current ||
        (isExactOccurrence && !currentIsExactOccurrence) ||
        (isExactOccurrence === currentIsExactOccurrence &&
          (task.date > current.task.date ||
            (task.date === current.task.date &&
              task.recurrence.occurrenceIndex >= current.task.recurrence.occurrenceIndex)))
      ) {
        recurring.set(familyId, { task, index });
      }
    });

    return selected
      .concat(Array.from(recurring.values()))
      .sort((a, b) => a.index - b.index)
      .map(item => item.task);
  }

  function bindEventActions(container, callbacks) {
    container.onclick = event => {
      const chip = event.target.closest('[data-calendar-edit]');
      if (chip) {
        callbacks.onOpenEditModal(
          chip.dataset.calendarEdit,
          chip.dataset.calendarOccurrenceDate
        );
        return;
      }

      const slot = event.target.closest('[data-calendar-create]');
      if (slot) {
        callbacks.onOpenCreateModal(slot.dataset.calendarDate, slot.dataset.calendarTime || null);
      }
    };
  }

  function bindHorizontalScroll(container, scrollbarSelector, wrapperSelector, contentSelector) {
    const scrollbar = container.querySelector(scrollbarSelector);
    const wrapper = container.querySelector(wrapperSelector);
    const content = wrapper.querySelector(contentSelector);
    scrollbar.firstElementChild.style.width = `${content.scrollWidth}px`;
    scrollbar.addEventListener('scroll', () => {
      if (wrapper.scrollLeft !== scrollbar.scrollLeft) {
        wrapper.scrollLeft = scrollbar.scrollLeft;
      }
    });
    wrapper.addEventListener('scroll', () => {
      if (scrollbar.scrollLeft !== wrapper.scrollLeft) {
        scrollbar.scrollLeft = wrapper.scrollLeft;
      }
    });
  }

  function renderWeek(callbacks) {
    const container = document.getElementById('weekViewContainer');
    const monthContainer = document.getElementById('monthViewContainer');
    container.style.display = '';
    monthContainer.style.display = 'none';

    const weekStart = getWeekStart(state.calAnchorDate);
    const weekDates = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
    const todayStr = toISODate(new Date());

    const first = weekDates[0];
    const last = weekDates[6];
    document.getElementById('calTitle').textContent =
      first.getFullYear() === last.getFullYear()
        ? `Tuần ${pad2(first.getDate())}/${pad2(first.getMonth() + 1)} - ${pad2(last.getDate())}/${pad2(last.getMonth() + 1)}/${last.getFullYear()}`
        : `Tuần ${pad2(first.getDate())}/${pad2(first.getMonth() + 1)}/${first.getFullYear()} - ${pad2(last.getDate())}/${pad2(last.getMonth() + 1)}/${last.getFullYear()}`;

    let html = `
      <div class="week-scrollbar" tabindex="0" aria-label="Cuộn lịch theo chiều ngang">
        <div class="week-scrollbar-content"></div>
      </div>
      <div class="week-grid-wrapper"><div class="week-grid">
    `;
    html += '<div class="week-days-header"><div class="week-corner">Giờ</div>';
    weekDates.forEach((date, index) => {
      const iso = toISODate(date);
      html += `
        <div class="week-day-col-head ${iso === todayStr ? 'is-today' : ''}">
          <div class="week-day-name">${dayNames[index]}</div>
          <div class="week-day-num">${pad2(date.getDate())}</div>
        </div>
      `;
    });
    html += '</div>';

    html += '<div class="week-allday-row"><div class="allday-label">Cả ngày</div>';
    weekDates.forEach(date => {
      const iso = toISODate(date);
      const tasks = getCalendarTasksForDate(iso, task => !task.time || task.endDate);
      html += `<div class="allday-cell ${iso === todayStr ? 'is-today' : ''}" data-calendar-create="1" data-calendar-date="${iso}">`;
      tasks.forEach(task => {
        html += `<div class="cal-event-chip ${eventClass(task, iso)}" ${eventStyle(task)} data-calendar-edit="${escapeHtml(task.id)}" data-calendar-occurrence-date="${iso}" title="${escapeHtml(task.title)}">${escapeHtml(task.title)}</div>`;
      });
      html += '</div>';
    });
    html += '</div>';

    html += '<div class="week-time-scroll"><div class="week-time-grid">';
    html += '<div class="time-labels-col">';
    for (let hour = 0; hour < 24; hour++) {
      html += `<div class="time-slot-label">${pad2(hour)}:00</div>`;
    }
    html += '</div>';

    weekDates.forEach(date => {
      const iso = toISODate(date);
      html += `<div class="day-slots-col ${iso === todayStr ? 'is-today' : ''}">`;
      for (let hour = 0; hour < 24; hour++) {
        const hourLabel = pad2(hour);
        const tasks = getCalendarTasksForDate(iso, task =>
          !task.endDate && task.time && task.time.startsWith(hourLabel + ':')
        );
        html += `<div class="hour-cell" data-calendar-create="1" data-calendar-date="${iso}" data-calendar-time="${hourLabel}:00">`;
        tasks.forEach(task => {
          html += `<div class="cal-event-chip ${eventClass(task, iso)}" ${eventStyle(task)} data-calendar-edit="${escapeHtml(task.id)}" data-calendar-occurrence-date="${iso}" title="${escapeHtml(task.title)}">${escapeHtml(formatDisplayTime(task.time))} ${escapeHtml(task.title)}</div>`;
        });
        html += '</div>';
      }
      html += '</div>';
    });
    html += '</div></div></div></div>';

    container.innerHTML = html;
    bindHorizontalScroll(container, '.week-scrollbar', '.week-grid-wrapper', '.week-grid');
    bindEventActions(container, callbacks);
  }

  function renderMonth(callbacks) {
    const weekContainer = document.getElementById('weekViewContainer');
    const container = document.getElementById('monthViewContainer');
    weekContainer.style.display = 'none';
    container.style.display = '';

    const year = state.calAnchorDate.getFullYear();
    const month = state.calAnchorDate.getMonth();
    document.getElementById('calTitle').textContent =
      `Tháng ${pad2(month + 1)} / ${year}`;

    const monthStart = new Date(year, month, 1);
    const gridStart = getWeekStart(monthStart);
    const todayStr = toISODate(new Date());
    const weekdays = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

    let html = `
      <div class="month-scrollbar" tabindex="0" aria-label="Cuộn lịch tháng theo chiều ngang">
        <div class="month-scrollbar-content"></div>
      </div>
      <div class="month-grid-wrapper">
    `;
    html += '<div class="month-weekdays">';
    weekdays.forEach(name => {
      html += `<div class="month-weekday">${name}</div>`;
    });
    html += '</div><div class="month-days-grid">';

    for (let i = 0; i < 42; i++) {
      const date = addDays(gridStart, i);
      const iso = toISODate(date);
      const tasks = getCalendarTasksForDate(iso, () => true);
      html += `
        <div class="month-cell ${date.getMonth() !== month ? 'other-month' : ''} ${iso === todayStr ? 'is-today' : ''}"
             data-calendar-create="1" data-calendar-date="${iso}">
          <div class="month-date-num">${pad2(date.getDate())}</div>
      `;
      tasks.slice(0, 4).forEach(task => {
        html += `<div class="cal-event-chip ${eventClass(task, iso)}" ${eventStyle(task)} data-calendar-edit="${escapeHtml(task.id)}" data-calendar-occurrence-date="${iso}" title="${escapeHtml(task.title)}">${task.time ? escapeHtml(formatDisplayTime(task.time)) + ' ' : ''}${escapeHtml(task.title)}</div>`;
      });
      if (tasks.length > 4) {
        html += `<div class="cal-event-chip">+${tasks.length - 4} task</div>`;
      }
      html += '</div>';
    }

    html += '</div></div>';
    container.innerHTML = html;
    bindHorizontalScroll(container, '.month-scrollbar', '.month-grid-wrapper', '.month-days-grid');
    bindEventActions(container, callbacks);
  }

  function renderCalendar(callbacks) {
    if (!callbacks) callbacks = {};
    callbacks.onOpenCreateModal =
      callbacks.onOpenCreateModal || function () {};
    callbacks.onOpenEditModal =
      callbacks.onOpenEditModal || function () {};
    calendarCallbacks = callbacks;

    if (!calendarDatePicker) {
      calendarDatePicker = createDatePicker({
        wrapper: document.getElementById('calDatePickerWrap'),
        trigger: document.getElementById('calDatePicker'),
        label: document.getElementById('calDatePickerLabel'),
        popup: document.getElementById('calDatePickerPopup'),
        getDate: () => toISODate(state.calAnchorDate),
        onSelect: selectedISO => {
          state.calAnchorDate = parseISODate(selectedISO);
          renderCalendar(calendarCallbacks);
        }
      });
    }
    calendarDatePicker.refresh();
    if (state.calMode === 'month') {
      renderMonth(callbacks);
    } else {
      renderWeek(callbacks);
    }
  }

  global.TaskFlowCalendar = {
    createDatePicker,
    renderCalendar,
    positionPopup,
    clearPopupPosition,
    closeOpenPopups
  };
})(window);
