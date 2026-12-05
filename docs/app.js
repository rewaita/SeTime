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
    const DOUBLE_TAP_MS = 350;
    const LONG_PRESS_MS = 1000;
    const TAP_MOVE_TOLERANCE_PX = 10;

    // --- State ---
    let schedules = loadArray('setime_schedules');
    let presets = loadArray('setime_presets');

    let tags = loadArray('setime_tags');
    if (tags.length === 0) {
        tags = [
            { id: '1', name: '睡眠', color: '#506dff' },
            { id: '2', name: 'ゲーム', color: '#b6f884' },
            { id: '3', name: '課題', color: '#fa9b3b' }
        ];
        saveTags();
    }

    let cycleStartMs = 0;
    // mode: 'idle' | 'end-select' | 'draft' (new schedule) | 'edit' (existing schedule)
    let mode = 'idle';
    let draftSchedule = null;
    let editingBackup = null;
    let pendingNew = null; // { startSlot, title, color, tagId } while choosing the end slot
    let newStartSlot = 0;
    let infoScheduleId = null;
    let creatingMode = 'tag';
    let selectedTagIdForNew = null;
    let openedFromScheduleModal = false;
    let lastKnownScheduleId = 'UNSET';
    let lastSlotTap = null; // { slot, time } for double-tap detection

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
    const presetBtn = document.getElementById('preset-btn');

    const scheduleInfo = document.getElementById('schedule-info');
    const scheduleInfoDot = document.getElementById('schedule-info-dot');
    const scheduleInfoTitle = document.getElementById('schedule-info-title');
    const scheduleInfoTime = document.getElementById('schedule-info-time');

    const endSelectActions = document.getElementById('end-select-actions');
    const cancelEndSelectBtn = document.getElementById('cancel-end-select-btn');

    const draftActions = document.getElementById('draft-actions');
    const confirmDraftBtn = document.getElementById('confirm-draft-btn');
    const cancelDraftBtn = document.getElementById('cancel-draft-btn');

    const editActions = document.getElementById('edit-actions');
    const confirmEditBtn = document.getElementById('confirm-edit-btn');
    const deleteEditBtn = document.getElementById('delete-edit-btn');

    const newScheduleModal = document.getElementById('new-schedule-modal');
    const newScheduleStart = document.getElementById('new-schedule-start');
    const tabButtons = document.querySelectorAll('.tab-btn');
    const tagTabPanel = document.getElementById('tag-tab');
    const customTabPanel = document.getElementById('custom-tab');
    const newScheduleTagOptions = document.getElementById('new-schedule-tag-options');
    const openCreateTagBtn = document.getElementById('open-create-tag-btn');
    const customTitleInput = document.getElementById('custom-title-input');
    const proceedScheduleBtn = document.getElementById('proceed-schedule-btn');
    const closeNewScheduleBtn = document.getElementById('close-new-schedule-btn');

    const createTagModal = document.getElementById('create-tag-modal');
    const saveTagBtn = document.getElementById('save-tag-btn');
    const closeTagModalBtn = document.getElementById('close-tag-modal-btn');
    const newTagNameInput = document.getElementById('new-tag-name');
    const newTagColorInput = document.getElementById('new-tag-color');

    const presetModal = document.getElementById('preset-modal');
    const presetList = document.getElementById('preset-list');
    const presetTitleInput = document.getElementById('preset-title-input');
    const savePresetBtn = document.getElementById('save-preset-btn');
    const closePresetModalBtn = document.getElementById('close-preset-modal-btn');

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
                exitToIdle();
                renderSchedules();
            }
            tick();
        }
    });

    function loadArray(key) {
        try {
            const raw = JSON.parse(localStorage.getItem(key) || '[]');
            return Array.isArray(raw) ? raw : [];
        } catch (e) {
            return [];
        }
    }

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
            path.setAttribute('d', slotArcD(i, 1));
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

    function slotArcD(startSlot, duration) {
        const startAngle = (startSlot * SLOT_ANGLE) + 90;
        const endAngle = ((startSlot + duration) * SLOT_ANGLE) + 90;
        return describeArc(CENTER.x, CENTER.y, CLOCK_RADIUS, INNER_RADIUS, startAngle, endAngle);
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

    function clientToSvg(clientX, clientY) {
        const ctm = clockSvg.getScreenCTM();
        if (!ctm) return null;
        const pt = clockSvg.createSVGPoint();
        pt.x = clientX;
        pt.y = clientY;
        return pt.matrixTransform(ctm.inverse());
    }

    function getSlotFromClientPoint(clientX, clientY) {
        const svgPoint = clientToSvg(clientX, clientY);
        if (!svgPoint) return null;
        const dx = svgPoint.x - CENTER.x;
        const dy = svgPoint.y - CENTER.y;
        const angleDeg = Math.atan2(dy, dx) * (180 / Math.PI);
        const shifted = (angleDeg - 90 + 360) % 360;
        return Math.floor(shifted / SLOT_ANGLE);
    }

    // Slot under the point, or null when the point is off the donut ring.
    function getRingSlotFromClientPoint(clientX, clientY) {
        const svgPoint = clientToSvg(clientX, clientY);
        if (!svgPoint) return null;
        const dist = Math.hypot(svgPoint.x - CENTER.x, svgPoint.y - CENTER.y);
        if (dist < INNER_RADIUS || dist > CLOCK_RADIUS) return null;
        return getSlotFromClientPoint(clientX, clientY);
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

    // --- Persistence & data helpers ---

    function saveSchedules() {
        localStorage.setItem('setime_schedules', JSON.stringify(schedules));
    }

    function saveTags() {
        localStorage.setItem('setime_tags', JSON.stringify(tags));
    }

    function savePresets() {
        localStorage.setItem('setime_presets', JSON.stringify(presets));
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

    function slotToTimeLabel(slot) {
        const d = new Date(cycleStartMs + slot * SLOT_MINUTES * 60 * 1000);
        return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
    }

    function formatRange(startSlot, duration) {
        return `${slotToTimeLabel(startSlot)}〜${slotToTimeLabel(startSlot + duration)}（${formatDuration(duration)}）`;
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

    // --- UI mode helpers ---

    function updateFloatingUI() {
        endSelectActions.classList.toggle('hidden', mode !== 'end-select');
        draftActions.classList.toggle('hidden', mode !== 'draft');
        editActions.classList.toggle('hidden', mode !== 'edit');
        scheduleInfo.classList.toggle('hidden', !(mode === 'idle' && infoScheduleId));
        // The gear button shares the bottom edge with the floating bars; hide it while one is shown.
        presetBtn.classList.toggle('hidden', mode !== 'idle' || !!infoScheduleId);
    }

    function exitToIdle() {
        mode = 'idle';
        draftSchedule = null;
        editingBackup = null;
        pendingNew = null;
        infoScheduleId = null;
        draftGroup.innerHTML = '';
        updateFloatingUI();
    }

    // --- Confirmed schedule rendering ---

    function renderSchedules() {
        schedulesGroup.innerHTML = '';
        schedules.forEach(sch => {
            const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
            path.setAttribute('d', slotArcD(sch.startSlot, sch.duration));
            path.setAttribute('class', 'schedule-arc' + (sch.id === infoScheduleId ? ' selected' : ''));
            path.dataset.id = sch.id;
            path.style.fill = sch.color;
            schedulesGroup.appendChild(path);
        });
    }

    // --- Schedule info (single tap) ---

    function showScheduleInfo(sch) {
        infoScheduleId = sch.id;
        scheduleInfoDot.style.backgroundColor = sch.color;
        scheduleInfoTitle.textContent = sch.title;
        scheduleInfoTime.textContent = formatRange(sch.startSlot, sch.duration);
        updateFloatingUI();
        renderSchedules();
    }

    function hideScheduleInfo() {
        if (!infoScheduleId) return;
        infoScheduleId = null;
        updateFloatingUI();
        renderSchedules();
    }

    // --- Clock pointer handling: tap / double-tap / long-press ---

    let press = null; // { pointerId, x, y, slot, scheduleId, timer, longFired }

    clockSvg.addEventListener('pointerdown', (e) => {
        if (mode === 'draft' || mode === 'edit') return; // draft arc handles its own pointers
        if (press) cancelPress();
        const slot = getRingSlotFromClientPoint(e.clientX, e.clientY);
        const sch = (mode === 'idle' && slot !== null) ? findScheduleAtSlot(slot) : null;
        press = {
            pointerId: e.pointerId,
            x: e.clientX,
            y: e.clientY,
            slot,
            scheduleId: sch ? sch.id : null,
            timer: null,
            longFired: false
        };
        if (mode === 'end-select') {
            // Keep receiving moves/release even if the finger slides off the clock.
            try { clockSvg.setPointerCapture(e.pointerId); } catch (err) {}
            updateEndPreview(getEndSelectSlot(e.clientX, e.clientY));
            return;
        }
        if (sch) {
            setPressingVisual(sch.id, true);
            press.timer = setTimeout(() => {
                if (!press) return;
                press.longFired = true;
                setPressingVisual(press.scheduleId, false);
                startEditing(press.scheduleId);
            }, LONG_PRESS_MS);
        }
    });

    clockSvg.addEventListener('pointermove', (e) => {
        if (mode === 'end-select' && pendingNew) {
            updateEndPreview(getEndSelectSlot(e.clientX, e.clientY));
            return; // dragging is allowed while choosing the end slot
        }
        if (!press || e.pointerId !== press.pointerId) return;
        if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > TAP_MOVE_TOLERANCE_PX) {
            cancelPress();
        }
    });

    clockSvg.addEventListener('pointerup', (e) => {
        if (!press || e.pointerId !== press.pointerId) return;
        const p = press;
        cancelPress();
        if (mode === 'end-select') {
            // Tap or drag-and-release: the slot under the finger at release becomes the end.
            try { clockSvg.releasePointerCapture(e.pointerId); } catch (err) {}
            const endSlot = getEndSelectSlot(e.clientX, e.clientY);
            if (endSlot !== null) chooseEndSlot(endSlot);
            return;
        }
        if (p.longFired) return;
        handleTap(p.slot);
    });

    // While choosing the end slot, any point outside the centre circle maps to a slot by angle,
    // so a drag that drifts just past the ring still lands on the slot the user is pointing at.
    function getEndSelectSlot(clientX, clientY) {
        const svgPoint = clientToSvg(clientX, clientY);
        if (!svgPoint) return null;
        const dist = Math.hypot(svgPoint.x - CENTER.x, svgPoint.y - CENTER.y);
        if (dist < INNER_RADIUS) return null;
        return getSlotFromClientPoint(clientX, clientY);
    }

    clockSvg.addEventListener('pointercancel', () => {
        cancelPress();
        if (mode === 'end-select') updateEndPreview(null);
    });
    clockSvg.addEventListener('pointerleave', () => {
        if (mode === 'end-select' && !press) updateEndPreview(null);
    });
    clockSvg.addEventListener('contextmenu', (e) => e.preventDefault());
    // iOS Safari can still zoom on a double tap even with touch-action set, so cancel the
    // browser's default touch handling on the clock. Pointer events still fire normally.
    clockSvg.addEventListener('touchend', (e) => e.preventDefault(), { passive: false });

    function cancelPress() {
        if (!press) return;
        clearTimeout(press.timer);
        if (press.scheduleId && !press.longFired) setPressingVisual(press.scheduleId, false);
        press = null;
    }

    function setPressingVisual(id, on) {
        const el = schedulesGroup.querySelector(`[data-id="${CSS.escape(id)}"]`);
        if (el) el.classList.toggle('pressing', on);
    }

    function handleTap(slot) {
        if (mode !== 'idle') return;

        if (slot === null) {
            lastSlotTap = null;
            hideScheduleInfo();
            return;
        }

        const now = Date.now();
        if (lastSlotTap && lastSlotTap.slot === slot && now - lastSlotTap.time <= DOUBLE_TAP_MS) {
            lastSlotTap = null;
            hideScheduleInfo();
            openNewScheduleModal(slot);
            return;
        }
        lastSlotTap = { slot, time: now };

        const sch = findScheduleAtSlot(slot);
        if (sch) {
            showScheduleInfo(sch);
        } else {
            hideScheduleInfo();
        }
    }

    // --- New schedule: start slot -> modal -> end slot -> draft ---

    function openNewScheduleModal(startSlot) {
        newStartSlot = startSlot;
        selectedTagIdForNew = null;
        customTitleInput.value = '';
        newScheduleStart.textContent = `開始 ${slotToTimeLabel(startSlot)}`;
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

            const dot = document.createElement('div');
            dot.className = 'tag-color-dot';
            dot.style.backgroundColor = tag.color;
            const name = document.createElement('span');
            name.textContent = tag.name;
            const removeBtn = document.createElement('button');
            removeBtn.className = 'remove-tag-btn';
            removeBtn.textContent = '×';
            div.append(dot, name, removeBtn);

            div.addEventListener('click', () => {
                selectedTagIdForNew = tag.id;
                renderNewScheduleTagOptions();
            });
            removeBtn.addEventListener('click', (e) => {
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

        newScheduleModal.classList.add('hidden');
        pendingNew = { startSlot: newStartSlot, title, color, tagId };
        mode = 'end-select';
        infoScheduleId = null;
        renderSchedules();
        renderEndSelect();
        updateFloatingUI();
    });

    function renderEndSelect() {
        draftGroup.innerHTML = '';
        const preview = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        preview.setAttribute('class', 'end-preview');
        preview.style.fill = pendingNew.color;
        preview.style.display = 'none';
        draftGroup.appendChild(preview);

        const marker = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        marker.setAttribute('class', 'start-marker');
        marker.setAttribute('d', slotArcD(pendingNew.startSlot, 1));
        marker.style.fill = pendingNew.color;
        draftGroup.appendChild(marker);
    }

    function updateEndPreview(slot) {
        const preview = draftGroup.querySelector('.end-preview');
        if (!preview || !pendingNew) return;
        if (slot === null || slot < pendingNew.startSlot) {
            preview.style.display = 'none';
            return;
        }
        preview.setAttribute('d', slotArcD(pendingNew.startSlot, slot - pendingNew.startSlot + 1));
        preview.style.display = '';
    }

    function chooseEndSlot(endSlot) {
        if (!pendingNew) return;
        if (endSlot < pendingNew.startSlot) return; // the end must be at or after the start
        const duration = endSlot - pendingNew.startSlot + 1;
        draftSchedule = {
            id: genId(),
            startSlot: pendingNew.startSlot,
            duration,
            tagId: pendingNew.tagId,
            title: pendingNew.title,
            color: pendingNew.color
        };
        pendingNew = null;
        mode = 'draft';
        updateFloatingUI();
        showDraftUI();
    }

    cancelEndSelectBtn.addEventListener('click', exitToIdle);

    // --- Draft arc (new schedule placement / existing schedule edit) ---

    function showDraftUI() {
        draftGroup.innerHTML = '';

        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('class', 'draft-arc');
        path.style.fill = draftSchedule.color;
        draftGroup.appendChild(path);
        updateDraftPathD();

        let dragging = false;
        let downAt = null;
        let lastTapAt = 0;
        path.addEventListener('pointerdown', (e) => {
            dragging = true;
            downAt = { x: e.clientX, y: e.clientY };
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
            // Touch screens don't reliably fire dblclick, so detect a double tap here too.
            const moved = downAt && Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > TAP_MOVE_TOLERANCE_PX;
            if (moved) { lastTapAt = 0; return; }
            const now = Date.now();
            if (now - lastTapAt <= DOUBLE_TAP_MS) {
                lastTapAt = 0;
                confirmDraft();
            } else {
                lastTapAt = now;
            }
        });
        path.addEventListener('dblclick', (e) => {
            e.stopPropagation();
            confirmDraft();
        });
    }

    function updateDraftPathD() {
        const path = draftGroup.querySelector('.draft-arc');
        if (!path || !draftSchedule) return;
        path.setAttribute('d', slotArcD(draftSchedule.startSlot, draftSchedule.duration));
    }

    function confirmDraft() {
        if (!draftSchedule) return;
        insertSchedule(draftSchedule);
        saveSchedules();
        exitToIdle();
        renderSchedules();
        tick();
    }

    function cancelDraft() {
        if (editingBackup) {
            schedules.push(editingBackup);
        }
        exitToIdle();
        renderSchedules();
    }

    confirmDraftBtn.addEventListener('click', confirmDraft);
    cancelDraftBtn.addEventListener('click', cancelDraft);

    // --- Edit mode (long press on a schedule) ---

    function startEditing(id) {
        const idx = schedules.findIndex(s => s.id === id);
        if (idx === -1) return;
        lastSlotTap = null;
        infoScheduleId = null;
        editingBackup = schedules[idx];
        schedules.splice(idx, 1);
        draftSchedule = { ...editingBackup };
        mode = 'edit';
        if (navigator.vibrate) navigator.vibrate(30);
        renderSchedules();
        updateFloatingUI();
        showDraftUI();
    }

    confirmEditBtn.addEventListener('click', confirmDraft);

    deleteEditBtn.addEventListener('click', () => {
        if (mode !== 'edit') return;
        if (!confirm('この予定を削除しますか?')) return;
        // The schedule was already removed from the list when editing started.
        saveSchedules();
        exitToIdle();
        renderSchedules();
        tick();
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

    // --- Presets ---

    function openPresetModal() {
        hideScheduleInfo();
        presetTitleInput.value = '';
        renderPresetList();
        presetModal.classList.remove('hidden');
    }

    function renderPresetList() {
        presetList.innerHTML = '';
        if (presets.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'preset-empty';
            empty.textContent = '保存されたプリセットはありません';
            presetList.appendChild(empty);
            return;
        }
        presets.forEach(preset => {
            const item = document.createElement('div');
            item.className = 'preset-item';

            const header = document.createElement('div');
            header.className = 'preset-header';
            const title = document.createElement('span');
            title.className = 'preset-title';
            title.textContent = preset.title;
            const removeBtn = document.createElement('button');
            removeBtn.className = 'remove-tag-btn';
            removeBtn.textContent = '×';
            header.append(title, removeBtn);

            item.append(header, buildPresetBand(preset.schedules));

            item.addEventListener('click', () => applyPreset(preset));
            removeBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                if (!confirm(`プリセット「${preset.title}」を削除しますか?`)) return;
                presets = presets.filter(p => p.id !== preset.id);
                savePresets();
                renderPresetList();
            });
            presetList.appendChild(item);
        });
    }

    // A horizontal 12-hour bar (6:00 -> 18:00) showing each schedule as a coloured segment.
    function buildPresetBand(items) {
        const wrap = document.createElement('div');
        const band = document.createElement('div');
        band.className = 'preset-band';
        items.forEach(sch => {
            const seg = document.createElement('div');
            seg.className = 'preset-band-seg';
            seg.style.left = `${(sch.startSlot / TOTAL_SLOTS) * 100}%`;
            seg.style.width = `${(sch.duration / TOTAL_SLOTS) * 100}%`;
            seg.style.backgroundColor = sch.color;
            seg.title = sch.title;
            band.appendChild(seg);
        });
        const labels = document.createElement('div');
        labels.className = 'preset-band-labels';
        ['6', '9', '12', '15', '18'].forEach(t => {
            const s = document.createElement('span');
            s.textContent = t;
            labels.appendChild(s);
        });
        wrap.append(band, labels);
        return wrap;
    }

    savePresetBtn.addEventListener('click', () => {
        const title = presetTitleInput.value.trim();
        if (!title) {
            alert('プリセット名を入力してください');
            return;
        }
        if (schedules.length === 0) {
            alert('予定がありません');
            return;
        }
        presets.push({
            id: genId(),
            title,
            schedules: schedules
                .slice()
                .sort((a, b) => a.startSlot - b.startSlot)
                .map(({ startSlot, duration, tagId, title, color }) => ({ startSlot, duration, tagId, title, color }))
        });
        savePresets();
        presetTitleInput.value = '';
        renderPresetList();
    });

    function applyPreset(preset) {
        if (!confirm(`「${preset.title}」を反映しますか?\n現在の予定はすべて上書きされます。`)) return;
        // Reset, then create each schedule fresh (no overlap handling needed).
        schedules = preset.schedules.map(s => ({ ...s, id: genId() }));
        saveSchedules();
        lastKnownScheduleId = 'UNSET'; // don't fire an "ended" notification for the overwrite
        presetModal.classList.add('hidden');
        exitToIdle();
        renderSchedules();
        tick();
    }

    presetBtn.addEventListener('click', openPresetModal);
    closePresetModalBtn.addEventListener('click', () => presetModal.classList.add('hidden'));

    // --- Reset button ---

    resetBtn.addEventListener('click', () => {
        if (confirm('すべての予定をリセットしますか?')) {
            schedules = [];
            saveSchedules();
            exitToIdle();
            renderSchedules();
            tick();
        }
    });

});
