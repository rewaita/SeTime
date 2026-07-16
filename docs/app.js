document.addEventListener('DOMContentLoaded', () => {
    // --- Constants ---
    const TOTAL_SLOTS = 24; // 12 hours * 2 (30 min slots)
    const SLOT_ANGLE = 360 / TOTAL_SLOTS;
    const CLOCK_RADIUS = 48; // SVG viewBox is 100x100, center is 50,50
    const INNER_RADIUS = 30; // Inner radius of the donut
    const CENTER = { x: 50, y: 50 };
    const SLOT_MINUTES = 30;
    const DEFAULT_CUSTOM_COLOR = '#7f8c8d';
    const TICK_INTERVAL_MS = 30000;

    // --- State ---
    let schedules;
    try {
        const raw = JSON.parse(localStorage.getItem('setime_schedules') || '[]');
        schedules = Array.isArray(raw) ? raw : [];
    } catch (e) {
        schedules = [];
    }

    let tags = JSON.parse(localStorage.getItem('setime_tags') || '[]');
    if (tags.length === 0) {
        tags = [
            { id: '1', name: '睡眠', color: '#506dff' },
            { id: '2', name: 'ゲーム', color: '#b6f884' },
            { id: '3', name: '課題', color: '#fa9b3b' }
        ];
        saveTags();
    }

    let cycleStartMs = 0;
    let draftSchedule = null;
    let editingBackup = null;
    let selectedScheduleId = null;
    let creatingMode = 'tag';
    let selectedTagIdForNew = null;
    let openedFromScheduleModal = false;
    let lastKnownScheduleId = 'UNSET';

    // --- DOM Elements ---
    const slotsGroup = document.getElementById('slots-group');
    const schedulesGroup = document.getElementById('schedules-group');
    const draftGroup = document.getElementById('draft-group');
    const numbersGroup = document.getElementById('numbers-group');
    const currentTimeDisplay = document.getElementById('current-time-display');
    const hourHand = document.getElementById('hour-hand');
    const clockSvg = document.getElementById('schedule-clock');
    const currentScheduleBanner = document.getElementById('current-schedule-banner');
    const resetBtn = document.getElementById('reset-btn');
    const addScheduleBtn = document.getElementById('add-schedule-btn');

    const selectedActions = document.getElementById('selected-actions');
    const editSelectedBtn = document.getElementById('edit-selected-btn');
    const deleteSelectedBtn = document.getElementById('delete-selected-btn');
    const closeSelectedBtn = document.getElementById('close-selected-btn');

    const draftActions = document.getElementById('draft-actions');
    const confirmDraftBtn = document.getElementById('confirm-draft-btn');
    const cancelDraftBtn = document.getElementById('cancel-draft-btn');

    const newScheduleModal = document.getElementById('new-schedule-modal');
    const tabButtons = document.querySelectorAll('.tab-btn');
    const tagTabPanel = document.getElementById('tag-tab');
    const customTabPanel = document.getElementById('custom-tab');
    const newScheduleTagOptions = document.getElementById('new-schedule-tag-options');
    const openCreateTagBtn = document.getElementById('open-create-tag-btn');
    const customTitleInput = document.getElementById('custom-title-input');
    const durationSlider = document.getElementById('duration-slider');
    const durationLabel = document.getElementById('duration-label');
    const proceedScheduleBtn = document.getElementById('proceed-schedule-btn');
    const closeNewScheduleBtn = document.getElementById('close-new-schedule-btn');

    const createTagModal = document.getElementById('create-tag-modal');
    const saveTagBtn = document.getElementById('save-tag-btn');
    const closeTagModalBtn = document.getElementById('close-tag-modal-btn');
    const newTagNameInput = document.getElementById('new-tag-name');
    const newTagColorInput = document.getElementById('new-tag-color');

    // --- Init ---
    checkAndResetIfNeeded();
    initClock();
    renderSchedules();
    requestNotificationPermission();
    tick();
    setInterval(tick, TICK_INTERVAL_MS);

    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
            const resetHappened = checkAndResetIfNeeded();
            if (resetHappened) {
                renderSchedules();
            }
            tick();
        }
    });

    // --- Cycle / Reset ---

    function getCycleStartDate(date) {
        const d = new Date(date);
        const hour = d.getHours();
        let boundaryHour;
        if (hour >= 6 && hour < 18) {
            boundaryHour = 6;
        } else if (hour >= 18) {
            boundaryHour = 18;
        } else {
            d.setDate(d.getDate() - 1);
            boundaryHour = 18;
        }
        d.setHours(boundaryHour, 0, 0, 0);
        return d;
    }

    function checkAndResetIfNeeded() {
        const now = new Date();
        const currentCycleStart = getCycleStartDate(now).getTime();
        const storedCycleStart = parseInt(localStorage.getItem('setime_cycle_start') || '0', 10);

        if (currentCycleStart !== storedCycleStart) {
            schedules = [];
            saveSchedules();
            localStorage.setItem('setime_cycle_start', String(currentCycleStart));
            cycleStartMs = currentCycleStart;
            return true;
        }

        cycleStartMs = storedCycleStart;
        return false;
    }

    // --- Clock rendering ---

    function initClock() {
        slotsGroup.innerHTML = '';
        for (let i = 0; i < TOTAL_SLOTS; i++) {
            const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
            const startAngle = (i * SLOT_ANGLE) + 90;
            const endAngle = ((i + 1) * SLOT_ANGLE) + 90;
            path.setAttribute('d', describeArc(CENTER.x, CENTER.y, CLOCK_RADIUS, INNER_RADIUS, startAngle, endAngle));
            path.setAttribute('class', 'slot-bg');
            slotsGroup.appendChild(path);
        }
        renderClockNumbers();
    }

    function renderClockNumbers() {
        numbersGroup.innerHTML = '';
        for (let i = 1; i <= 12; i++) {
            const angleDeg = (i * 30) - 90;
            const angleRad = angleDeg * (Math.PI / 180);
            const r = 24;
            const x = CENTER.x + r * Math.cos(angleRad);
            const y = CENTER.y + r * Math.sin(angleRad);

            const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
            text.setAttribute('x', x);
            text.setAttribute('y', y);
            text.setAttribute('class', 'clock-number');
            text.textContent = i;
            numbersGroup.appendChild(text);
        }
    }

    function describeArc(x, y, radius, innerRadius, startAngle, endAngle) {
        const start = polarToCartesian(x, y, radius, endAngle);
        const end = polarToCartesian(x, y, radius, startAngle);
        const innerStart = polarToCartesian(x, y, innerRadius, endAngle);
        const innerEnd = polarToCartesian(x, y, innerRadius, startAngle);

        const largeArcFlag = endAngle - startAngle <= 180 ? "0" : "1";

        return [
            "M", start.x, start.y,
            "A", radius, radius, 0, largeArcFlag, 0, end.x, end.y,
            "L", innerEnd.x, innerEnd.y,
            "A", innerRadius, innerRadius, 0, largeArcFlag, 1, innerStart.x, innerStart.y,
            "Z"
        ].join(" ");
    }

    function polarToCartesian(centerX, centerY, radius, angleInDegrees) {
        const angleInRadians = angleInDegrees * Math.PI / 180.0;
        return {
            x: centerX + (radius * Math.cos(angleInRadians)),
            y: centerY + (radius * Math.sin(angleInRadians))
        };
    }

    function getSlotFromClientPoint(clientX, clientY) {
        const ctm = clockSvg.getScreenCTM();
        if (!ctm) return null;
        const pt = clockSvg.createSVGPoint();
        pt.x = clientX;
        pt.y = clientY;
        const svgPoint = pt.matrixTransform(ctm.inverse());
        const dx = svgPoint.x - CENTER.x;
        const dy = svgPoint.y - CENTER.y;
        const angleDeg = Math.atan2(dy, dx) * (180 / Math.PI);
        const shifted = (angleDeg - 90 + 360) % 360;
        return Math.floor(shifted / SLOT_ANGLE);
    }

    // --- Tick: digital clock, hour hand, current-schedule banner, notifications ---

    function tick() {
        updateAnalogClock();
        const now = new Date();
        const slotIndex = getCurrentSlotIndex(now);
        const current = findScheduleAtSlot(slotIndex);
        updateBanner(current);
        checkScheduleTransition(current);
    }

    function updateAnalogClock() {
        const now = new Date();
        const hrs = String(now.getHours() % 12 || 12).padStart(2, '0');
        const mins = String(now.getMinutes()).padStart(2, '0');
        currentTimeDisplay.textContent = `${hrs}:${mins}`;

        const h = now.getHours() % 12;
        const m = now.getMinutes();
        const hourAngle = (h * 30) + (m * 0.5);
        hourHand.setAttribute('transform', `rotate(${hourAngle} 50 50)`);
    }

    function getCurrentSlotIndex(now) {
        const diffMs = now.getTime() - cycleStartMs;
        const slot = Math.floor(diffMs / (SLOT_MINUTES * 60 * 1000));
        return Math.max(0, Math.min(TOTAL_SLOTS - 1, slot));
    }

    function findScheduleAtSlot(slotIndex) {
        return schedules.find(s => slotIndex >= s.startSlot && slotIndex < s.startSlot + s.duration) || null;
    }

    function updateBanner(current) {
        currentScheduleBanner.textContent = current ? current.title : '予定無し';
    }

    function checkScheduleTransition(current) {
        const currentId = current ? current.id : null;
        if (lastKnownScheduleId === 'UNSET') {
            lastKnownScheduleId = currentId;
            return;
        }
        if (currentId !== lastKnownScheduleId) {
            if (lastKnownScheduleId !== null) {
                const prevSchedule = schedules.find(s => s.id === lastKnownScheduleId);
                const prevTitle = prevSchedule ? prevSchedule.title : '前の予定';
                const nextTitle = current ? current.title : '予定無し';
                fireEndNotification(prevTitle, nextTitle);
            }
            lastKnownScheduleId = currentId;
        }
    }

    function requestNotificationPermission() {
        if ('Notification' in window && Notification.permission === 'default') {
            Notification.requestPermission().catch(() => {});
        }
    }

    function fireEndNotification(prevTitle, nextTitle) {
        if (!('Notification' in window) || Notification.permission !== 'granted') return;
        try {
            new Notification('SeTime', {
                body: `${prevTitle}終了です。次は${nextTitle}`,
                silent: true,
                tag: 'setime-transition'
            });
        } catch (e) {
            // Notification not available in this context; ignore.
        }
    }

    // --- Schedule persistence & data helpers ---

    function saveSchedules() {
        localStorage.setItem('setime_schedules', JSON.stringify(schedules));
    }

    function saveTags() {
        localStorage.setItem('setime_tags', JSON.stringify(tags));
    }

    function genId() {
        return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    }

    function formatDuration(slots) {
        const mins = slots * SLOT_MINUTES;
        const h = Math.floor(mins / 60);
        const m = mins % 60;
        if (h === 0) return `${m}分`;
        if (m === 0) return `${h}時間`;
        return `${h}時間${m}分`;
    }

    function defaultStartSlot(duration) {
        const current = getCurrentSlotIndex(new Date());
        return Math.max(0, Math.min(TOTAL_SLOTS - duration, current));
    }

    // --- Insert with split & cascade ---

    function insertSchedule(newSched) {
        const s = newSched.startSlot;
        const e = s + newSched.duration;

        // Split whichever existing schedule straddles the insertion point.
        const target = schedules.find(sch => sch.startSlot < s && sch.startSlot + sch.duration > s);
        if (target) {
            const remainderDuration = (target.startSlot + target.duration) - s;
            target.duration = s - target.startSlot;
            schedules.push({
                id: genId(),
                startSlot: s,
                duration: remainderDuration,
                tagId: target.tagId,
                title: target.title,
                color: target.color
            });
        }

        // Cascade-push everything at/after the insertion point so nothing overlaps.
        let cursor = e;
        const toShift = schedules
            .filter(sch => sch.startSlot >= s)
            .sort((a, b) => a.startSlot - b.startSlot);
        toShift.forEach(sch => {
            if (sch.startSlot < cursor) {
                sch.startSlot = cursor;
            }
            cursor = Math.max(cursor, sch.startSlot + sch.duration);
        });

        schedules.push(newSched);

        // Anything pushed past the 6:00/18:00 boundary is dropped or truncated.
        schedules = schedules.filter(sch => sch.startSlot < TOTAL_SLOTS);
        schedules.forEach(sch => {
            if (sch.startSlot + sch.duration > TOTAL_SLOTS) {
                sch.duration = TOTAL_SLOTS - sch.startSlot;
            }
        });
    }

    // --- Confirmed schedule rendering & selection ---

    function renderSchedules() {
        schedulesGroup.innerHTML = '';
        schedules.forEach(sch => {
            const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
            const startAngle = (sch.startSlot * SLOT_ANGLE) + 90;
            const endAngle = ((sch.startSlot + sch.duration) * SLOT_ANGLE) + 90;
            path.setAttribute('d', describeArc(CENTER.x, CENTER.y, CLOCK_RADIUS, INNER_RADIUS, startAngle, endAngle));
            path.setAttribute('class', 'schedule-arc' + (sch.id === selectedScheduleId ? ' selected' : ''));
            path.style.fill = sch.color;
            path.addEventListener('click', (e) => {
                e.stopPropagation();
                if (draftSchedule) return;
                selectSchedule(sch.id);
            });
            schedulesGroup.appendChild(path);
        });
    }

    function selectSchedule(id) {
        selectedScheduleId = id;
        selectedActions.classList.remove('hidden');
        renderSchedules();
    }

    function clearSelection() {
        selectedScheduleId = null;
        selectedActions.classList.add('hidden');
        renderSchedules();
    }

    clockSvg.addEventListener('click', () => {
        if (!draftSchedule) clearSelection();
    });

    // --- Draft (create / edit placement) ---

    function showDraftUI() {
        draftActions.classList.remove('hidden');
        draftGroup.innerHTML = '';

        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('class', 'draft-arc');
        path.style.fill = draftSchedule.color;
        draftGroup.appendChild(path);
        updateDraftPathD();

        let dragging = false;
        path.addEventListener('pointerdown', (e) => {
            dragging = true;
            path.setPointerCapture(e.pointerId);
        });
        path.addEventListener('pointermove', (e) => {
            if (!dragging || !draftSchedule) return;
            const slot = getSlotFromClientPoint(e.clientX, e.clientY);
            if (slot === null) return;
            const clamped = Math.max(0, Math.min(TOTAL_SLOTS - draftSchedule.duration, slot));
            if (clamped !== draftSchedule.startSlot) {
                draftSchedule.startSlot = clamped;
                updateDraftPathD();
            }
        });
        path.addEventListener('pointerup', (e) => {
            dragging = false;
            try { path.releasePointerCapture(e.pointerId); } catch (err) {}
        });
        path.addEventListener('dblclick', (e) => {
            e.stopPropagation();
            confirmDraft();
        });
    }

    function updateDraftPathD() {
        const path = draftGroup.querySelector('.draft-arc');
        if (!path || !draftSchedule) return;
        const startAngle = (draftSchedule.startSlot * SLOT_ANGLE) + 90;
        const endAngle = ((draftSchedule.startSlot + draftSchedule.duration) * SLOT_ANGLE) + 90;
        path.setAttribute('d', describeArc(CENTER.x, CENTER.y, CLOCK_RADIUS, INNER_RADIUS, startAngle, endAngle));
    }

    function hideDraftUI() {
        draftActions.classList.add('hidden');
        draftGroup.innerHTML = '';
    }

    function confirmDraft() {
        if (!draftSchedule) return;
        insertSchedule(draftSchedule);
        saveSchedules();
        draftSchedule = null;
        editingBackup = null;
        hideDraftUI();
        renderSchedules();
        tick();
    }

    function cancelDraft() {
        if (editingBackup) {
            schedules.push(editingBackup);
        }
        draftSchedule = null;
        editingBackup = null;
        hideDraftUI();
        renderSchedules();
    }

    confirmDraftBtn.addEventListener('click', confirmDraft);
    cancelDraftBtn.addEventListener('click', cancelDraft);

    // --- Selected schedule actions ---

    editSelectedBtn.addEventListener('click', () => {
        if (!selectedScheduleId) return;
        const idx = schedules.findIndex(s => s.id === selectedScheduleId);
        if (idx === -1) return;
        editingBackup = schedules[idx];
        schedules.splice(idx, 1);
        draftSchedule = { ...editingBackup };
        clearSelection();
        renderSchedules();
        showDraftUI();
    });

    deleteSelectedBtn.addEventListener('click', () => {
        if (!selectedScheduleId) return;
        if (!confirm('この予定を削除しますか?')) return;
        schedules = schedules.filter(s => s.id !== selectedScheduleId);
        saveSchedules();
        clearSelection();
        renderSchedules();
        tick();
    });

    closeSelectedBtn.addEventListener('click', clearSelection);

    // --- New schedule modal ---

    function openNewScheduleModal() {
        clearSelection();
        selectedTagIdForNew = null;
        customTitleInput.value = '';
        durationSlider.value = 1;
        updateDurationLabel();
        setTab('tag');
        renderNewScheduleTagOptions();
        newScheduleModal.classList.remove('hidden');
    }

    function setTab(tab) {
        creatingMode = tab;
        tabButtons.forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
        tagTabPanel.classList.toggle('hidden', tab !== 'tag');
        customTabPanel.classList.toggle('hidden', tab !== 'custom');
    }

    tabButtons.forEach(btn => {
        btn.addEventListener('click', () => setTab(btn.dataset.tab));
    });

    function renderNewScheduleTagOptions() {
        newScheduleTagOptions.innerHTML = '';
        tags.forEach(tag => {
            const div = document.createElement('div');
            div.className = 'tag-option selectable' + (selectedTagIdForNew === tag.id ? ' selected' : '');
            div.innerHTML = `
                <div class="tag-color-dot" style="background-color: ${tag.color}"></div>
                <span>${tag.name}</span>
                <button class="remove-tag-btn" data-id="${tag.id}">×</button>
            `;
            div.addEventListener('click', () => {
                selectedTagIdForNew = tag.id;
                renderNewScheduleTagOptions();
            });
            div.querySelector('.remove-tag-btn').addEventListener('click', (e) => {
                e.stopPropagation();
                deleteTag(tag.id);
                if (selectedTagIdForNew === tag.id) selectedTagIdForNew = null;
                renderNewScheduleTagOptions();
            });
            newScheduleTagOptions.appendChild(div);
        });
    }

    function deleteTag(id) {
        tags = tags.filter(t => t.id !== id);
        saveTags();
    }

    function updateDurationLabel() {
        durationLabel.textContent = formatDuration(parseInt(durationSlider.value, 10));
    }

    durationSlider.addEventListener('input', updateDurationLabel);

    addScheduleBtn.addEventListener('click', openNewScheduleModal);

    closeNewScheduleBtn.addEventListener('click', () => {
        newScheduleModal.classList.add('hidden');
    });

    proceedScheduleBtn.addEventListener('click', () => {
        let title, color, tagId;
        if (creatingMode === 'tag') {
            if (!selectedTagIdForNew) {
                alert('タグを選択してください');
                return;
            }
            const tag = tags.find(t => t.id === selectedTagIdForNew);
            title = tag.name;
            color = tag.color;
            tagId = tag.id;
        } else {
            const text = customTitleInput.value.trim();
            if (!text) {
                alert('内容を入力してください');
                return;
            }
            title = text;
            color = DEFAULT_CUSTOM_COLOR;
            tagId = null;
        }

        const duration = parseInt(durationSlider.value, 10);
        const startSlot = defaultStartSlot(duration);

        draftSchedule = { id: genId(), startSlot, duration, tagId, title, color };
        newScheduleModal.classList.add('hidden');
        showDraftUI();
    });

    // --- Create tag modal ---

    openCreateTagBtn.addEventListener('click', () => {
        openedFromScheduleModal = true;
        newScheduleModal.classList.add('hidden');
        newTagNameInput.value = '';
        createTagModal.classList.remove('hidden');
    });

    saveTagBtn.addEventListener('click', () => {
        const name = newTagNameInput.value.trim();
        const color = newTagColorInput.value;
        if (!name) return;

        const newTag = { id: genId(), name, color };
        tags.push(newTag);
        saveTags();
        createTagModal.classList.add('hidden');
        newTagNameInput.value = '';

        if (openedFromScheduleModal) {
            openedFromScheduleModal = false;
            selectedTagIdForNew = newTag.id;
            renderNewScheduleTagOptions();
            newScheduleModal.classList.remove('hidden');
        }
    });

    closeTagModalBtn.addEventListener('click', () => {
        createTagModal.classList.add('hidden');
        if (openedFromScheduleModal) {
            openedFromScheduleModal = false;
            newScheduleModal.classList.remove('hidden');
        }
    });

    // --- Reset button ---

    resetBtn.addEventListener('click', () => {
        if (confirm('Are you sure you want to reset all schedules?')) {
            schedules = [];
            saveSchedules();
            clearSelection();
            renderSchedules();
            tick();
        }
    });

});
