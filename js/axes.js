// Axis model, DOM presentation and pointer interactions.
// Dependencies are injected so this module does not own application startup.
export function createAxisController(deps) {
    const {
        appState, $, document, canvas, axisLabelLayer, axisTickLabels,
        axisFloatingLabel, axisFloatingTempo, axisFloatingDynamics,
        axisCrosshairV, axisCrosshairH, COLORS,
        getMode, draw, message, applyTempoUnit, rebuild,
        detectTempoUnit, TEMPO_UNITS
    } = deps;
    const tempoHoverZone = axisLabelLayer.querySelector('.tempo-hover-zone');
    const dynamicsHoverZone = axisLabelLayer.querySelector('.dynamics-hover-zone');

    function isIoiMode() { return +$('tapValue').value === 0; }
    function viewportSize() {
        const v = appState.plotViewport;
        return v?.width > 0 && v?.height > 0 ? v : { x: 0, y: 0, width: canvas.clientWidth, height: canvas.clientHeight };
    }
    function calculateBounds() {
        if (!appState.series.length) return { xmin: 40, xmax: 180, ymin: -80, ymax: 0 };
        let xmin = Infinity, xmax = -Infinity, ymin = Infinity, ymax = -Infinity;
        for (const p of appState.series) {
            const x = Number.isFinite(p.rawBpm) ? p.rawBpm : p.bpm;
            const y = Number.isFinite(p.rawDb) ? p.rawDb : p.db;
            if (x < xmin) xmin = x;
            if (x > xmax) xmax = x;
            if (y < ymin) ymin = y;
            if (y > ymax) ymax = y;
        }
        const xp = (xmax - xmin) || 10, yp = (ymax - ymin) || 10;
        return { xmin: Math.max(0, xmin - xp * .025), xmax: xmax + xp * .025,
            ymin: ymin - yp * .015, ymax: ymax + yp * .015 };
    }
    function dynamicsRangeConstraints() {
        let hasNegative = false, hasPositive = false;
        for (const point of appState.series) {
            const value = Number.isFinite(point.rawDb) ? point.rawDb : point.db;
            if (!Number.isFinite(value)) continue;
            if (value < 0) hasNegative = true;
            else if (value > 0) hasPositive = true;
            if (hasNegative && hasPositive) break;
        }
        // With exclusively one-sided data, prevent the corresponding axis
        // endpoint from being moved across zero. Mixed-sign and all-zero data
        // retain the existing unconstrained range-editing behavior.
        return {
            min: hasPositive && !hasNegative ? 0 : -Infinity,
            max: hasNegative && !hasPositive ? 0 : Infinity
        };
    }
    function bounds() {
        const a = appState.plotBounds || calculateBounds();
        const t = appState.axisModes.tempo === 'manual' ? appState.manualRanges.tempo : null;
        const d = appState.axisModes.dynamics === 'manual' ? appState.manualRanges.dynamics : null;
        return { xmin: t ? t.min : a.xmin, xmax: t ? t.max : a.xmax,
            ymin: d ? d.min : a.ymin, ymax: d ? d.max : a.ymax };
    }
    function get2DLayout(w, h) {
        const b = bounds(), pad = { l: 64, r: 28, t: 48, b: 52 };
        return { b, pad, pw: w - pad.l - pad.r, ph: h - pad.t - pad.b };
    }
    function syncInputs() {
        $('tempoPopover').querySelector('h3').textContent = isIoiMode()
            ? 'Inter-onset interval range (s)' : 'Tempo range (BPM)';
        const a = appState.plotBounds || calculateBounds();
        for (const [axis, minId, maxId, amin, amax] of [
            ['tempo', 'tempoMin', 'tempoMax', a.xmin, a.xmax],
            ['dynamics', 'dynamicsMin', 'dynamicsMax', a.ymin, a.ymax]
        ]) {
            if (!appState.manualRanges[axis] || appState.axisModes[axis] === 'auto')
                appState.manualRanges[axis] = { min: amin, max: amax };
            $(minId).value = appState.manualRanges[axis].min.toFixed(2);
            $(maxId).value = appState.manualRanges[axis].max.toFixed(2);
            $(minId).disabled = $(maxId).disabled = appState.axisModes[axis] === 'auto';
            document.querySelectorAll(`[data-axis="${axis}"]`).forEach(b =>
                b.classList.toggle('active', b.dataset.mode === appState.axisModes[axis]));
        }
    }
    function setMode(axis, axisMode) {
        if (axisMode === 'manual' && appState.plotBounds) {
            const a = appState.plotBounds;
            appState.manualRanges[axis] = axis === 'tempo'
                ? { min: a.xmin, max: a.xmax } : { min: a.ymin, max: a.ymax };
        }
        const previous = appState.axisModes[axis];
        appState.axisModes[axis] = axisMode;
        if (axis === 'tempo' && axisMode === 'auto' && previous === 'manual' && appState.timing.length) {
            const detection = detectTempoUnit(appState.timing);
            applyTempoUnit(detection.value);
            rebuild();
            const unit = TEMPO_UNITS.find(item => Math.abs(item.value - detection.value) < 1e-9);
            message(`Tempo unit detected (${detection.source}): ${unit ? unit.name : 'quarter note'}.`);
        }
        syncInputs(); draw();
    }
    function updateRange(axis) {
        const min = +$(axis === 'tempo' ? 'tempoMin' : 'dynamicsMin').value;
        const max = +$(axis === 'tempo' ? 'tempoMax' : 'dynamicsMax').value;
        const dynamicsLimits = axis === 'dynamics' ? dynamicsRangeConstraints() : null;
        const validDynamics = axis !== 'dynamics'
            || (min >= dynamicsLimits.min && max <= dynamicsLimits.max);
        if (Number.isFinite(min) && Number.isFinite(max) && min < max
            && (axis !== 'tempo' || min >= 0) && validDynamics) {
            appState.manualRanges[axis] = { min, max }; draw();
        } else message(axis === 'tempo'
            ? 'Tempo minimum must be 0 BPM or greater, and lower than the maximum.'
            : 'Dynamics range cannot cross zero beyond the range permitted by the data, and maximum must be greater than minimum.');
        syncInputs();
    }
    function registerHit(axis, x, y, w, h) {
        appState.axisHitBoxes.push({ axis, x: x - w / 2, y: y - h / 2, w, h });
    }
    function labelStyle(axis) { return appState.axisHover === axis ? '#e35d52' : COLORS.muted; }
    function tempoLabel(ioiMode = isIoiMode()) { return ioiMode ? 'INTER-ONSET INTERVAL (S)' : 'TEMPO (BPM)'; }
    function axisPrecision(axis, range) {
        if (axis === 'tempo') return range >= 100 ? 0 : range >= 10 ? 1 : 2;
        return range >= 20 ? 0 : range >= 2 ? 1 : 2;
    }
    const MAX_AXIS_DECIMALS = 2;
    function formatAxisValue(axis, value, axisBounds, ioiMode = isIoiMode(), extraDecimals = 0) {
        const range = axis === 'tempo'
            ? axisBounds.xmax - axisBounds.xmin
            : axisBounds.ymax - axisBounds.ymin;
        const decimals = Math.min(MAX_AXIS_DECIMALS, axisPrecision(axis, range) + extraDecimals);
        return Number(value).toFixed(decimals);
    }
    function formatTempo(value, ioiMode = isIoiMode()) {
        return Number(value).toFixed(ioiMode ? 2 : 1);
    }
    function createTickLabel(axis, value, axisBounds, ioiMode) {
        const label = document.createElement('div');
        label.className = axis === 'tempo'
            ? 'axis-tick-label tempo-tick' : 'axis-tick-label dynamics-tick';
        label.dataset.axis = axis;
        label.dataset.value = String(value);
        label.textContent = formatAxisValue(axis, value, axisBounds, ioiMode);
        return label;
    }
    function renderLabels2d(w, h, layout, ioiMode) {
        const { b, pad, pw, ph } = layout;
        if (appState.exportRendering) return;
        axisLabelLayer.classList.remove('hidden');
        axisLabelLayer.style.transform = `translate(${appState.plotViewport.x || 0}px, ${appState.plotViewport.y || 0}px)`;
        tempoHoverZone.style.cssText = `left:${pad.l}px;top:${pad.t + ph}px;width:${pw}px;height:18px`;
        dynamicsHoverZone.style.cssText = `left:28px;top:${pad.t}px;width:${Math.max(0, pad.l - 28)}px;height:${ph}px`;
        axisTickLabels.replaceChildren();
        const xRange = b.xmax - b.xmin;
        const yRange = b.ymax - b.ymin;
        if (appState.plotAxisLabels !== false) for (let i = 0; i <= 5; i++) {
            const x = pad.l + pw * i / 5;
            const xValue = b.xmin + xRange * i / 5;
            const xLabel = createTickLabel('tempo', xValue, b, ioiMode);
            xLabel.style.left = `${x}px`;
            xLabel.style.top = `${pad.t + ph + 10}px`;
            axisTickLabels.appendChild(xLabel);

            const y = pad.t + ph - ph * i / 5;
            const yValue = b.ymin + yRange * i / 5;
            const yLabel = createTickLabel('dynamics', yValue, b, ioiMode);
            yLabel.style.left = `${pad.l - 10}px`;
            yLabel.style.top = `${y}px`;
            axisTickLabels.appendChild(yLabel);
        }
        if (!appState.axisRangeDrag) hideFloatingLabel();
    }
    function valueAtPointer(axis, clientX, clientY) {
        const rect = canvas.getBoundingClientRect(), viewport = viewportSize();
        const { b, pad, pw, ph } = get2DLayout(viewport.width, viewport.height);
        if (axis === 'tempo') {
            const x = Math.max(pad.l, Math.min(pad.l + pw, clientX - rect.left - viewport.x));
            return b.xmin + (x - pad.l) / pw * (b.xmax - b.xmin);
        }
        const y = Math.max(pad.t, Math.min(pad.t + ph, clientY - rect.top - viewport.y));
        return b.ymin + (pad.t + ph - y) / ph * (b.ymax - b.ymin);
    }
    function setFloatingValue(axis, clientX, clientY, displayValue = null) {
        const rect = canvas.getBoundingClientRect(), viewport = viewportSize();
        const { pad, pw, ph } = get2DLayout(viewport.width, viewport.height);
        const value = valueAtPointer(axis, clientX, clientY);
        const shown = Number.isFinite(displayValue) ? displayValue : value;
        const element = axis === 'tempo' ? axisFloatingTempo : axisFloatingDynamics;
        const { b } = get2DLayout(viewport.width, viewport.height);
        // Floating labels show one additional decimal place, without exceeding
        // the maximum precision used by the corresponding axis labels.
        element.textContent = formatAxisValue(axis, shown, b, isIoiMode(), 1);
        element.classList.add('visible');
        if (axis === 'tempo') {
            const x = Math.max(pad.l, Math.min(pad.l + pw, clientX - rect.left - viewport.x));
            element.style.left = `${x}px`; element.style.top = `${pad.t + ph - 6}px`;
        } else {
            const y = Math.max(pad.t, Math.min(pad.t + ph, clientY - rect.top - viewport.y));
            element.style.left = `${pad.l + 5}px`; element.style.top = `${y}px`;
        }
    }
    function updateFloatingLabel(axis, x, y, value = null) {
        axisFloatingTempo.classList.toggle('visible', axis === 'tempo');
        axisFloatingDynamics.classList.toggle('visible', axis === 'dynamics');
        axisFloatingLabel.classList.add('visible'); setFloatingValue(axis, x, y, value);
    }
    function updateFloatingLabels(x, y) {
        axisFloatingLabel.classList.add('visible');
        setFloatingValue('tempo', x, y); setFloatingValue('dynamics', x, y);
    }
    function hideFloatingLabel() {
        if (appState.axisRangeDrag) return;
        axisFloatingLabel.classList.remove('visible');
        axisFloatingTempo.classList.remove('visible'); axisFloatingDynamics.classList.remove('visible');
        axisTickLabels.querySelectorAll('.axis-tick-label').forEach(el => el.style.visibility = '');
    }
    function hideGuides() {
        axisCrosshairV.classList.remove('visible'); axisCrosshairH.classList.remove('visible');
        hideFloatingLabel();
    }
    function updateGuides(x, y, showVertical, showHorizontal, showAxisLabel) {
        const viewport = viewportSize();
        const { pad, pw, ph } = get2DLayout(viewport.width, viewport.height);
        const cx = Math.max(pad.l, Math.min(pad.l + pw, x));
        const cy = Math.max(pad.t, Math.min(pad.t + ph, y));
        axisCrosshairV.classList.toggle('visible', showVertical);
        axisCrosshairH.classList.toggle('visible', showHorizontal);
        axisCrosshairV.style.left = `${cx}px`; axisCrosshairV.style.top = `${pad.t}px`;
        axisCrosshairV.style.height = `${ph + 28}px`;
        axisCrosshairH.style.left = `${Math.max(0, pad.l - 28)}px`; axisCrosshairH.style.top = `${cy}px`;
        axisCrosshairH.style.width = `${pw + 28}px`;
        if (showAxisLabel) {
            const rect = canvas.getBoundingClientRect();
            updateFloatingLabels(rect.left + viewport.x + cx, rect.top + viewport.y + cy);
        }
    }
    function openPopover(axis) {
        const other = axis === 'tempo' ? 'dynamics' : 'tempo';
        $(other + 'Popover').classList.remove('open'); $(axis + 'Popover').classList.toggle('open');
    }
    function isPointerInsideCanvas(event) {
        const r = canvas.getBoundingClientRect();
        return event.clientX >= r.left && event.clientX <= r.right && event.clientY >= r.top && event.clientY <= r.bottom;
    }
    function beginRangeDrag(axis, selectionValue, referenceValue, event) {
        if (getMode() !== '2d' || !Number.isFinite(selectionValue) || !Number.isFinite(referenceValue)) return;
        const current = bounds();
        const min = axis === 'tempo' ? current.xmin : current.ymin;
        const max = axis === 'tempo' ? current.xmax : current.ymax;
        const midpoint = (min + max) / 2;
        const selectedLimit = selectionValue > midpoint ? 'max' : selectionValue < midpoint ? 'min' : null;
        if (!selectedLimit) return;
        const viewport = viewportSize();
        const { pad, pw, ph } = get2DLayout(viewport.width, viewport.height);
        const rect = canvas.getBoundingClientRect();
        const startQ = axis === 'tempo' ? (event.clientX - rect.left - viewport.x - pad.l) / pw
            : (pad.t + ph - (event.clientY - rect.top - viewport.y)) / ph;
        if (appState.axisModes[axis] !== 'manual') {
            appState.manualRanges[axis] = { min, max }; appState.axisModes[axis] = 'manual'; syncInputs();
        }
        appState.axisRangeDrag = { axis, selectedLimit, referenceValue, startX: event.clientX,
            startY: event.clientY, startQ, plotWidth: pw, plotHeight: ph, startRange: { min, max } };
        axisLabelLayer.classList.add('dragging'); axisLabelLayer.setPointerCapture(event.pointerId);
        event.preventDefault(); draw();
    }
    function attachInteractions() {
        document.querySelectorAll('[data-axis][data-mode]').forEach(button =>
            button.addEventListener('click', () => setMode(button.dataset.axis, button.dataset.mode)));
        for (const [axis, minId, maxId] of [['tempo', 'tempoMin', 'tempoMax'], ['dynamics', 'dynamicsMin', 'dynamicsMax']]) {
            $(minId).addEventListener('change', () => updateRange(axis));
            $(maxId).addEventListener('change', () => updateRange(axis));
        }
        axisLabelLayer.addEventListener('pointermove', event => {
            if (getMode() !== '2d') return;
            if (appState.axisRangeDrag) {
                const state = appState.axisRangeDrag, epsilon = 1e-6, minGap = .1;
                const qRaw = state.axis === 'tempo'
                    ? state.startQ + (event.clientX - state.startX) / state.plotWidth
                    : state.startQ - (event.clientY - state.startY) / state.plotHeight;
                const q = Math.max(epsilon, Math.min(1 - epsilon, qRaw));
                const fixedMin = state.startRange.min, fixedMax = state.startRange.max;
                let next = state.selectedLimit === 'max'
                    ? fixedMin + (state.referenceValue - fixedMin) / q
                    : (state.referenceValue - q * fixedMax) / (1 - q);
                if (state.axis === 'tempo' && state.selectedLimit === 'min') next = Math.max(0, next);
                if (state.axis === 'dynamics') {
                    const limits = dynamicsRangeConstraints();
                    if (state.selectedLimit === 'min') next = Math.max(limits.min, next);
                    else next = Math.min(limits.max, next);
                }
                if (state.selectedLimit === 'min') next = Math.min(next, fixedMax - minGap);
                else next = Math.max(next, fixedMin + minGap);
                appState.manualRanges[state.axis] = {
                    min: state.selectedLimit === 'min' ? next : fixedMin,
                    max: state.selectedLimit === 'max' ? next : fixedMax
                };
                syncInputs(); draw(); updateFloatingLabel(state.axis, event.clientX, event.clientY, state.referenceValue);
                const r = canvas.getBoundingClientRect();
                const viewport = viewportSize();
                updateGuides(event.clientX - r.left - viewport.x, event.clientY - r.top - viewport.y,
                    state.axis === 'tempo', state.axis === 'dynamics', false);
                return;
            }
            const target = event.target.closest('[data-axis]');
            const rect = axisLabelLayer.getBoundingClientRect();
            let axis = target?.dataset.axis || null;
            if (!axis) {
                const x = event.clientX - rect.left, y = event.clientY - rect.top;
                const viewport = viewportSize();
                const { pad, pw, ph } = get2DLayout(viewport.width, viewport.height);
                if (x >= pad.l && x <= pad.l + pw && y >= pad.t + ph + 5 && y <= pad.t + ph + 23) axis = 'tempo';
                else if (x >= 30 && x <= pad.l - 18 && y >= pad.t && y <= pad.t + ph) axis = 'dynamics';
            }
            if (axis) {
                updateFloatingLabel(axis, event.clientX, event.clientY);
                const r = canvas.getBoundingClientRect();
                const viewport = viewportSize();
                updateGuides(event.clientX - r.left - viewport.x, event.clientY - r.top - viewport.y, axis === 'tempo', axis === 'dynamics', false);
            } else { hideFloatingLabel(); hideGuides(); }
        });
        axisLabelLayer.addEventListener('pointerdown', event => {
            if (getMode() !== '2d') return;
            const tick = event.target.closest('.axis-tick-label');
            const zone = event.target.closest('.axis-hover-zone');
            const axis = tick?.dataset.axis || zone?.dataset.axis;
            if (!axis) return;
            beginRangeDrag(axis, tick ? Number(tick.dataset.value) : valueAtPointer(axis, event.clientX, event.clientY),
                valueAtPointer(axis, event.clientX, event.clientY), event);
        });
        function finishRangeDrag(event) {
            if (!appState.axisRangeDrag) return;
            appState.axisRangeDrag = null; axisLabelLayer.classList.remove('dragging');
            if (axisLabelLayer.hasPointerCapture(event.pointerId)) axisLabelLayer.releasePointerCapture(event.pointerId);
            syncInputs(); draw();
        }
        axisLabelLayer.addEventListener('pointerup', finishRangeDrag);
        axisLabelLayer.addEventListener('pointercancel', finishRangeDrag);
        axisLabelLayer.addEventListener('pointerleave', event => {
            if (!appState.axisRangeDrag && !axisLabelLayer.contains(event.relatedTarget)) hideFloatingLabel();
        });
        document.addEventListener('pointerdown', event => {
            if (!event.target.closest('.axis-popover')) {
                $('tempoPopover').classList.remove('open'); $('dynamicsPopover').classList.remove('open');
            }
        });
    }
    return { calculateBounds, bounds, get2DLayout, syncInputs, setMode, updateRange,
        registerHit, labelStyle, tempoLabel, formatTempo, renderLabels2d, valueAtPointer,
        updateFloatingLabel, hideFloatingLabel, hideGuides, updateGuides,
        openPopover, isPointerInsideCanvas, attachInteractions };
}
