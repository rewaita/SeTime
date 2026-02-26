document.addEventListener('DOMContentLoaded', () => {
    // --- State and Constants ---
    const TOTAL_SLOTS = 24; // 12 hours * 2 (30 min slots)
    const SLOT_ANGLE = 360 / TOTAL_SLOTS;
    const CLOCK_RADIUS = 48; // SVG viewBox is 100x100, center is 50,50
    const INNER_RADIUS = 30; // Inner radius of the donut
    const CENTER = { x: 50, y: 50 };

    let schedules = JSON.parse(localStorage.getItem('setime_schedules') || '{}'); 
    let tags = JSON.parse(localStorage.getItem('setime_tags') || '[]');
    
    // Default tags if none exist
    if (tags.length === 0) {
        tags = [
            { id: '1', name: '睡眠', color: '#506dff' },
            { id: '2', name: 'ゲーム', color: '#b6f884' },
            { id: '3', name: '課題', color: '#fa9b3b' }
        ];
        saveTags();
    }

    let selectionStart = null;
    let tempSelection = null; // for modal target
    let isSelecting = false;

    // --- DOM Elements ---
    const slotsGroup = document.getElementById('slots-group');
    const numbersGroup = document.getElementById('numbers-group');
    const currentTimeDisplay = document.getElementById('current-time-display');
    const tagList = document.getElementById('tag-list');
    const addTagBtn = document.getElementById('add-tag-btn');
    const resetBtn = document.getElementById('reset-btn');
    
    // Modals
    const tagSelectModal = document.getElementById('tag-select-modal');
    const tagOptionsContainer = document.getElementById('tag-options');
    const cancelSelectionBtn = document.getElementById('cancel-selection-btn');
    
    const createTagModal = document.getElementById('create-tag-modal');
    const saveTagBtn = document.getElementById('save-tag-btn');
    const closeTagModalBtn = document.getElementById('close-tag-modal-btn');
    const newTagNameInput = document.getElementById('new-tag-name');
    const newTagColorInput = document.getElementById('new-tag-color');

    // --- Initialization ---
    initClock();
    renderTags();
    updateClockDisplay();
    setInterval(updateClockDisplay, 300000);

    // --- Clock Logic ---

    function initClock() {
        // Create numbers 1-12
        for (let i = 1; i <= 12; i++) {
            const angleDeg = (i * 30) - 90;
            const angleRad = angleDeg * (Math.PI / 180);
            const r = 24; // Distance from center for numbers
            const x = CENTER.x + r * Math.cos(angleRad);
            const y = CENTER.y + r * Math.sin(angleRad);
            
            const text = document.createElementNS('http://www.w3.org/2000/svg', 'text');
            text.setAttribute('x', x);
            text.setAttribute('y', y);
            text.setAttribute('class', 'clock-number');
            text.textContent = i;
            numbersGroup.appendChild(text);
        }

        // Create 30-min slots
        for (let i = 0; i < TOTAL_SLOTS; i++) {
            const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
            const startAngle = (i * SLOT_ANGLE) - 90;
            const endAngle = ((i + 1) * SLOT_ANGLE) - 90;
            
            path.setAttribute('d', describeArc(CENTER.x, CENTER.y, CLOCK_RADIUS, INNER_RADIUS, startAngle, endAngle));
            path.setAttribute('class', 'slot');
            path.setAttribute('data-id', i);
            
            // Events
            path.addEventListener('click', () => handleSlotClick(i));
            path.addEventListener('mouseenter', () => handleSlotHover(i));
            
            slotsGroup.appendChild(path);
        }
        
        applySchedules();
    }

    function describeArc(x, y, radius, innerRadius, startAngle, endAngle) {
        const start = polarToCartesian(x, y, radius, endAngle);
        const end = polarToCartesian(x, y, radius, startAngle);
        const innerStart = polarToCartesian(x, y, innerRadius, endAngle);
        const innerEnd = polarToCartesian(x, y, innerRadius, startAngle);

        const arcSweep = endAngle - startAngle <= 180 ? "0" : "1";

        const d = [
            "M", start.x, start.y,
            "A", radius, radius, 0, arcSweep, 0, end.x, end.y,
            "L", innerEnd.x, innerEnd.y,
            "A", innerRadius, innerRadius, 0, arcSweep, 1, innerStart.x, innerStart.y,
            "Z"
        ].join(" ");

        return d;
    }

    function polarToCartesian(centerX, centerY, radius, angleInDegrees) {
        const angleInRadians = (angleInDegrees) * Math.PI / 180.0;
        return {
            x: centerX + (radius * Math.cos(angleInRadians)),
            y: centerY + (radius * Math.sin(angleInRadians))
        };
    }

    function updateClockDisplay() {
        const now = new Date();
        const hrs = String(now.getHours() % 12 || 12).padStart(2, '0');
        const mins = String(now.getMinutes()).padStart(2, '0');
        currentTimeDisplay.textContent = `${hrs}:${mins}`;

        // Update hour hand angle
        const h = now.getHours() % 12;
        const m = now.getMinutes();
        const hourAngle = (h * 30) + (m * 0.5); // 360/12=30° per hour, 0.5° per minute
        const hourHand = document.getElementById('hour-hand');
        if (hourHand) {
            hourHand.setAttribute('transform', `rotate(${hourAngle} 50 50)`);
        }
    }

    // --- Schedule Handling ---

    function handleSlotClick(id) {
        if (selectionStart === null) {
            // First click: start selection
            selectionStart = id;
            isSelecting = true;
            highlightSelection(id, id);
        } else {
            // Second click: end selection
            const start = Math.min(selectionStart, id);
            const end = Math.max(selectionStart, id);
            
            tempSelection = { start, end };
            openTagSelectModal();
            
            // Reset selection state
            selectionStart = null;
            isSelecting = false;
        }
    }

    function handleSlotHover(id) {
        if (isSelecting && selectionStart !== null) {
            const start = Math.min(selectionStart, id);
            const end = Math.max(selectionStart, id);
            highlightSelection(start, end);
        }
    }

    function highlightSelection(start, end) {
        const slots = document.querySelectorAll('.slot');
        slots.forEach(slot => {
            const id = parseInt(slot.getAttribute('data-id'));
            if (id >= start && id <= end) {
                slot.classList.add('selecting');
            } else {
                slot.classList.remove('selecting');
            }
        });
    }

    function applySchedules() {
        const slots = document.querySelectorAll('.slot');
        slots.forEach(slot => {
            const id = slot.getAttribute('data-id');
            const tagId = schedules[id];
            if (tagId) {
                const tag = tags.find(t => t.id == tagId);
                if (tag) {
                    slot.style.setProperty('--tag-color', tag.color);
                    slot.classList.add('scheduled');
                    slot.classList.remove('selecting');
                } else {
                    slot.style.removeProperty('--tag-color');
                    slot.classList.remove('scheduled');
                }
            } else {
                slot.style.removeProperty('--tag-color');
                slot.classList.remove('scheduled');
            }
        });
    }

    function saveSchedules() {
        localStorage.setItem('setime_schedules', JSON.stringify(schedules));
    }

    function saveTags() {
        localStorage.setItem('setime_tags', JSON.stringify(tags));
    }

    // --- Tag Logic ---

    function renderTags() {
        tagList.innerHTML = '';
        tags.forEach(tag => {
            const div = document.createElement('div');
            div.className = 'tag-item';
            div.innerHTML = `
                <div class="tag-color-dot" style="background-color: ${tag.color}"></div>
                <span>${tag.name}</span>
                <button class="remove-tag-btn" data-id="${tag.id}">-</button>
            `;
            tagList.appendChild(div);
        });

        // Add delete event listeners
        document.querySelectorAll('.remove-tag-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const id = btn.getAttribute('data-id');
                deleteTag(id);
            });
        });
    }

    function deleteTag(id) {
        tags = tags.filter(t => t.id != id);
        // Clear schedules using this tag
        for (let slotId in schedules) {
            if (schedules[slotId] == id) {
                delete schedules[slotId];
            }
        }
        saveTags();
        saveSchedules();
        renderTags();
        applySchedules();
    }

    function openTagSelectModal() {
        tagOptionsContainer.innerHTML = '';
        tags.forEach(tag => {
            const div = document.createElement('div');
            div.className = 'tag-option';
            div.innerHTML = `
                <div class="tag-color-dot" style="background-color: ${tag.color}"></div>
                <span>${tag.name}</span>
            `;
            div.onclick = () => {
                applyTagToSelection(tag.id);
                closeModal(tagSelectModal);
            };
            tagOptionsContainer.appendChild(div);
        });
        
        // Add "Clear" option
        const clearDiv = document.createElement('div');
        clearDiv.className = 'tag-option';
        clearDiv.innerHTML = `<span>(Clear Selection)</span>`;
        clearDiv.onclick = () => {
            applyTagToSelection(null);
            closeModal(tagSelectModal);
        };
        tagOptionsContainer.appendChild(clearDiv);

        tagSelectModal.classList.remove('hidden');
    }

    function applyTagToSelection(tagId) {
        if (!tempSelection) return;
        
        for (let i = tempSelection.start; i <= tempSelection.end; i++) {
            if (tagId === null) {
                delete schedules[i];
            } else {
                schedules[i] = tagId;
            }
        }
        
        saveSchedules();
        applySchedules();
        tempSelection = null;
    }

    function closeModal(modal) {
        modal.classList.add('hidden');
        // Clean up selecting classes
        document.querySelectorAll('.slot').forEach(s => s.classList.remove('selecting'));
    }

    // --- Buttons and Modals Event Listeners ---

    addTagBtn.addEventListener('click', () => {
        createTagModal.classList.remove('hidden');
    });

    closeTagModalBtn.addEventListener('click', () => {
        createTagModal.classList.add('hidden');
    });

    saveTagBtn.addEventListener('click', () => {
        const name = newTagNameInput.value.trim();
        const color = newTagColorInput.value;
        if (name) {
            const newTag = {
                id: Date.now().toString(),
                name,
                color
            };
            tags.push(newTag);
            saveTags();
            renderTags();
            createTagModal.classList.add('hidden');
            newTagNameInput.value = '';
        }
    });

    cancelSelectionBtn.addEventListener('click', () => {
        closeModal(tagSelectModal);
        tempSelection = null;
    });

    resetBtn.addEventListener('click', () => {
        if (confirm('Are you sure you want to reset all schedules?')) {
            schedules = {};
            saveSchedules();
            applySchedules();
        }
    });

});
