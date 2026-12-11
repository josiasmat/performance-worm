import { appState } from './state.js';
import { createRenderHelpers } from './render/render.js';
import { create2DRenderer } from './render/render2d.js';
import { create3DRenderer } from './render/render3d.js';
import { createAxisController } from './axes.js';
import { createPlaybackController } from './playback.js';
import { createExportController } from './export.js';
import { createSidebarController } from './ui/sidebar.js';
import { createDialogController } from './ui/dialogs.js';
import { createControlsController } from './ui/controls.js';
import { createCanvasInteractionController } from './ui/canvas.js';
import { createFileInputController } from './ui/file-inputs.js';
import {
    TEMPO_UNITS,
    detectTempoUnit,
    inferStatisticalUnit,
    readTiming,
    readDynamics
} from './data/parsers.js';
import {
    smoothValues,
    interpolate,
    alignDynamics
} from './data/processing.js';
import {
    getDecayMixFactor,
    restorePreferences
} from './preferences.js';

const $ = id => document.getElementById(id),
    canvas = $('view');
let ctx = canvas.getContext('2d');
let duration = 0, mode = '2d';
const axisLabelLayer = $('axisLabelLayer'),
    axisTickLabels = $('axisTickLabels'),
    axisFloatingLabel = $('axisFloatingLabel'),
    axisFloatingTempo = $('axisFloatingTempo'),
    axisFloatingDynamics = $('axisFloatingDynamics'),
    axisCrosshairV = $('axisCrosshairV'),
    axisCrosshairH = $('axisCrosshairH');
const COLORS = {
    accent: '#e35d52',
    cyan: '#70c9d5',
    grid: 'rgba(151,168,188,.13)',
    muted: '#8290a1',
    text: '#e9eef5'
};
const safeStore = kind => {
    try {
        return window[kind]
    } catch {
        return null
    }
};
const readStore = (store, key, fallback) => {
    try {
        const v = store?.getItem(key);
        return v === null || v === undefined ? fallback : v
    } catch {
        return fallback
    }
};
const writeStore = (store, key, value) => {
    try {
        store?.setItem(key, String(value))
    } catch {}
};

mode = restorePreferences($, safeStore, readStore, writeStore, appState);

function message(s) {
    const n = $('notice');
    n.textContent = s;
    n.classList.add('show');
    clearTimeout(appState.noticeTimer);
    appState.noticeTimer = setTimeout(() => n.classList.remove('show'), 3500)
}

function applyTempoUnit(value) {
    $('tapValue').value = String(value);
    const rhythmicValue = +$('tapValue').value;
    appState.timing = appState.timing.map(p => ({ ...p, bpm: rhythmicValue === 0 ? p.dt : 60 / p.dt * rhythmicValue }));
}

// Gaussian smoothing with monotonic window cursors. Source timestamps are
// ordered, so each cursor advances at most data.length times per pass.
function lowerBound(a, t) {
    let l = 0,
        r = a.length;
    while (l < r) {
        let m = (l + r) >> 1;
        if (a[m].t < t) l = m + 1;
        else r = m
    }
    return l
}

function upperBound(a, t) {
    let l = 0,
        r = a.length;
    while (l < r) {
        let m = (l + r) >> 1;
        if (a[m].t <= t) l = m + 1;
        else r = m
    }
    return l
}

function updateDuration() {
    const timingEnd = appState.timing.length ? appState.timing[appState.timing.length - 1].t : 0;
    const dynamicsEnd = appState.dynamics.length ? appState.dynamics[appState.dynamics.length - 1].t : 0;
    const audioEnd = appState.audio && Number.isFinite(appState.audio.duration) ? appState.audio.duration : 0;
    duration = Math.max(0, timingEnd, dynamicsEnd, audioEnd);
    appState.playhead = Math.min(appState.playhead, duration);
    $('scrub').value = duration ? appState.playhead / duration * 1000 : 0;
    updateClock();
    updateStatistics();
}

function rebuild(resetPlayheadToEnd = false) {
    // Keep the current absolute playback position when recalculating the
    // visualization (e.g. unit or smoothing changes). Only a fresh data
    // load explicitly requests the initial end position.
    const previousPlayhead = appState.playhead;

    if (!appState.timing.length || !appState.dynamics.length) {
        appState.series = [];
        updateDuration();
        updateStatistics();
        syncAxisInputs();
        draw();
        return
    }
    const raw = alignDynamics();
    const st = +$('smoothTempo').value,
        sd = +$('smoothDyn').value;
    const smoothedTempo = smoothValues(raw, 'bpm', st);
    const smoothedDynamics = smoothValues(raw, 'db', sd);
    appState.series = raw.map((p, i) => ({
        t: p.t,
        rawBpm: p.bpm,
        rawDb: p.db,
        bpm: smoothedTempo[i],
        db: smoothedDynamics[i]
    }));
    appState.plotBounds = calculateBounds();
    updateDuration();
    appState.playhead = resetPlayheadToEnd
        ? duration
        : Math.min(previousPlayhead, duration);
    $('scrub').value = duration ? appState.playhead / duration * 1000 : 0;
    syncAxisInputs();
    updateStatistics();
    updateClock();
    draw()
}

function updateClock() {
    const fmt = t => `${String(Math.floor(t/60)).padStart(2,'0')}:${(t%60).toFixed(1).padStart(4,'0')}`;
    $('clock').textContent = fmt(appState.playhead);
    $('totalTime').textContent = fmt(duration)
}

function updateStatistics() {
    const fmtInt = value => Number(value || 0).toLocaleString();
    const summarize = (items, getValue, digits = 1) => {
        let min = Infinity, max = -Infinity, sum = 0, count = 0;
        for (const item of items) {
            const value = getValue(item);
            if (!Number.isFinite(value)) continue;
            if (value < min) min = value;
            if (value > max) max = value;
            sum += value;
            count++;
        }
        return count ? {
            range: `[${min.toFixed(digits)}, ${max.toFixed(digits)}]`,
            average: (sum / count).toFixed(digits)
        } : { range: '—', average: '—' };
    };
    const tempoStats = summarize(appState.timing, point => point.bpm);
    const dynamicsStats = summarize(appState.dynamics, point => point.v, 2);
    $('statTapping').textContent = fmtInt(appState.timing.length);
    $('statDynamics').textContent = fmtInt(appState.dynamics.length);
    $('statAligned').textContent = fmtInt(appState.series.length);
    $('statTempoRange').textContent = tempoStats.range;
    $('statTempoAverage').textContent = tempoStats.average;
    $('statDynamicsRange').textContent = dynamicsStats.range;
    $('statDynamicsAverage').textContent = dynamicsStats.average;
    $('statAudio').textContent = appState.audioReady && appState.audio
        ? (appState.audio.duration > 0 ? 'Loaded' : 'Loaded (duration unknown)')
        : 'Not loaded';
}

function setMode(m) {
    if (m !== '2d' && m !== '3d') return;
    mode = m;
    writeStore(safeStore('sessionStorage'), 'pw.mode', m);
    $('mode2d').classList.toggle('active', m === '2d');
    $('mode3d').classList.toggle('active', m === '3d');
    $('mode2d').setAttribute('aria-pressed', String(m === '2d'));
    $('mode3d').setAttribute('aria-pressed', String(m === '3d'));
    const hint = $('hint');
    if (hint) hint.textContent = m === '2d' ? 'TEMPO · BPM   /   DYNAMICS' :
        'TEMPO · BPM   /   DYNAMICS   /   TIME · DEPTH';
    canvas.style.cursor = m === '3d' ? 'grab' : 'default';
    appState.drag = null;
    canvas.classList.remove('dragging');
    resize();
    requestAnimationFrame(resize)
}

function setAspectRatio(value) {
    if (!['free', '1:1', '4:3'].includes(value)) return;
    appState.aspectRatio = value;
    writeStore(safeStore('localStorage'), 'pw.aspectRatio', value);
    document.querySelectorAll('[data-aspect-ratio]').forEach(button => {
        const active = button.dataset.aspectRatio === value;
        button.classList.toggle('active', active);
        button.setAttribute('aria-pressed', String(active));
    });
    draw();
}

function getPlotViewport(width, height, useAspectRatio = true) {
    let plotWidth = width, plotHeight = height;
    const ratio = useAspectRatio
        ? appState.aspectRatio === '1:1' ? 1 : appState.aspectRatio === '4:3' ? 4 / 3 : null
        : null;
    if (ratio) {
        if (width / height > ratio) plotWidth = height * ratio;
        else plotHeight = width / ratio;
    }
    return {
        x: (width - plotWidth) / 2,
        y: (height - plotHeight) / 2,
        width: plotWidth,
        height: plotHeight
    };
}

function resize() {
    const r = canvas.getBoundingClientRect(),
        dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round(r.width * dpr));
    canvas.height = Math.max(1, Math.round(r.height * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    draw()
}

const axes = createAxisController({
    appState, $, document, canvas, axisLabelLayer, axisTickLabels,
    axisFloatingLabel, axisFloatingTempo, axisFloatingDynamics,
    axisCrosshairV, axisCrosshairH, COLORS,
    getMode: () => mode, draw,
    message, applyTempoUnit, rebuild, detectTempoUnit, TEMPO_UNITS
});
const { calculateBounds, bounds, get2DLayout } = axes;
const syncAxisInputs = axes.syncInputs;


const renderHelpers = createRenderHelpers(appState);
const draw2DPlot = create2DRenderer({
    appState, ctx, COLORS, getDuration: () => duration, get2DLayout,
    renderAxisLabels2d: axes.renderLabels2d, axisLabelStyle: axes.labelStyle, registerAxisHit: axes.registerHit, tempoAxisLabel: axes.tempoLabel,
    formatTempoValue: axes.formatTempo, helpers: renderHelpers
});
const draw3DPlot = create3DRenderer({
    appState, ctx, COLORS, getDuration: () => duration, bounds,
    axisLabelStyle: axes.labelStyle, registerAxisHit: axes.registerHit, tempoAxisLabel: axes.tempoLabel, helpers: renderHelpers
});

function draw(renderWidth = canvas.clientWidth, renderHeight = canvas.clientHeight, exportMode = false, targetContext = ctx) {
    const css = getComputedStyle(document.documentElement);
    COLORS.grid = css.getPropertyValue('--grid').trim();
    COLORS.muted = css.getPropertyValue('--axis').trim();
    COLORS.text = css.getPropertyValue('--canvas-text').trim();
    COLORS.pointBorder = css.getPropertyValue('--point-border').trim();
    const renderConfig = readRenderConfig();
    COLORS.accent = renderConfig.accentColor;
    const w = renderWidth,
        h = renderHeight;
    targetContext.clearRect(0, 0, w, h);
    appState.axisHitBoxes = [];
    if (!appState.series.length) {
        appState.plotViewport = { x: 0, y: 0, width: w, height: h };
        axisLabelLayer.classList.add('hidden');
        axisLabelLayer.style.transform = '';
        axes.hideFloatingLabel();
        axes.hideGuides();
        targetContext.fillStyle = COLORS.muted;
        targetContext.textAlign = 'center';
        targetContext.font = '14px system-ui';
        targetContext.fillText('Load timing and dynamics data files to visualize a performance', w / 2, h / 2, w - 32);
        return
    }
    // Interactive rendering honors the sidebar setting. Export calls explicitly
    // use the full target canvas, preserving the established export behavior.
    const viewport = getPlotViewport(w, h, !exportMode);
    if (!exportMode) appState.plotViewport = viewport;
    targetContext.save();
    targetContext.translate(viewport.x, viewport.y);
    if (mode === '2d') {
        if (!exportMode) axisLabelLayer.style.transform = `translate(${viewport.x}px, ${viewport.y}px)`;
        draw2DPlot(viewport.width, viewport.height, exportMode, renderConfig, targetContext);
    } else {
        axisLabelLayer.classList.add('hidden');
        axisLabelLayer.style.transform = '';
        axes.hideFloatingLabel();
        axes.hideGuides();
        draw3DPlot(viewport.width, viewport.height, renderConfig, targetContext);
    }
    targetContext.restore();
}

function pointColor(saturation, alpha, hex) {
    const r = parseInt(hex.slice(1, 3), 16) / 255,
        g = parseInt(hex.slice(3, 5), 16) / 255,
        b = parseInt(hex.slice(5, 7), 16) / 255;
    const max = Math.max(r, g, b),
        min = Math.min(r, g, b),
        l = (max + min) / 2;
    let h = 0,
        s = 0;
    if (max !== min) {
        const d = max - min;
        s = l > .5 ? d / (2 - max - min) : d / (max + min);
        switch (max) {
            case r:
                h = (g - b) / d + (g < b ? 6 : 0);
                break;
            case g:
                h = (b - r) / d + 2;
                break;
            default:
                h = (r - g) / d + 4;
        }
        h /= 6;
    }
    s *= saturation / 100;
    const hue2rgb = (p, q, t) => {
        if (t < 0) t += 1;
        if (t > 1) t -= 1;
        if (t < 1 / 6) return p + (q - p) * 6 * t;
        if (t < 1 / 2) return q;
        if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
        return p
    };
    let rr, gg, bb;
    if (s === 0) rr = gg = bb = l;
    else {
        const q = l < .5 ? l * (1 + s) : l + s - l * s,
            p = 2 * l - q;
        rr = hue2rgb(p, q, h + 1 / 3);
        gg = hue2rgb(p, q, h);
        bb = hue2rgb(p, q, h - 1 / 3)
    }
    return `rgba(${Math.round(rr*255)},${Math.round(gg*255)},${Math.round(bb*255)},${alpha})`
}

function readRenderConfig() {
    const pointColorHex = $('pointColor').value;
    return {
        pointColorHex,
        pointSize: Number($('pointSize').value),
        connectPoints: $('connectPoints').checked,
        decaySize: $('decaySize').checked,
        decayOpacity: $('decayOpacity').checked,
        decaySaturation: $('decaySaturation').checked,
        decayMixFactor: getDecayMixFactor($),
        dataPointBorders: $('dataPointBorders').checked,
        plotGridLines: $('plotGridLines').checked,
        plotAxisLabels: $('plotAxisLabels').checked,
        tempoDeviation: $('tempoDeviation').getAttribute('aria-pressed') === 'true',
        dynamicsDeviation: $('dynamicsDeviation').getAttribute('aria-pressed') === 'true',
        darkTheme: document.documentElement.dataset.theme === 'dark',
        ioiMode: Number($('tapValue').value) === 0,
        accentColor: pointColorHex,
        pointBorder: COLORS.pointBorder,
        deviationColor: 'rgba(130,144,161,.72)',
        connectionColor: document.documentElement.dataset.theme === 'dark'
            ? pointColor(100, 1, pointColorHex) : COLORS.pointBorder
    };
}

// Cache only playback-invariant color data. Decay depends on the currently
// visible prefix, so its factor is calculated with inexpensive arithmetic
// while drawing instead of rebuilding an O(n) style array every frame.

function scheduleRebuild(resetPlayheadToEnd = false) {
    appState.pendingRebuildReset = appState.pendingRebuildReset || resetPlayheadToEnd;
    if (appState.rebuildRafId) return;
    appState.rebuildRafId = requestAnimationFrame(() => {
        appState.rebuildRafId = 0;
        const reset = appState.pendingRebuildReset;
        appState.pendingRebuildReset = false;
        rebuild(reset);
    });
}

const playback = createPlaybackController({
    appState, $, window,
    getDuration: () => duration,
    updateClock,
    updateDuration,
    updateStatistics,
    draw,
    message,
    writeStore,
    safeStore
});
playback.attach();
const stopPlayback = playback.stop;
const togglePlay = playback.toggle;

axes.attachInteractions();

const exportController = createExportController({
    appState, $, document, window, canvas, COLORS,
    getDuration: () => duration, draw, stopPlayback, togglePlay, updateClock,
    message, safeStore, readStore, writeStore
});
const updateExportButtonState = exportController.updateButtonState;

const loadAudioFile = playback.loadAudioFile;

const sidebar = createSidebarController({ $, window, safeStore, readStore, writeStore, refreshLayout: () => requestAnimationFrame(resize) });
sidebar.attach();

const dialogs = createDialogController({ $, document, window, appState, exportController, togglePlay });
dialogs.attachKeyboardShortcuts();

const controls = createControlsController({ $, document, safeStore, readStore, writeStore, appState, draw, rebuild, scheduleRebuild, setMode, setAspectRatio, syncAxisInputs });
controls.attach();

const canvasInteractions = createCanvasInteractionController({ $, window, canvas, appState, axes, get2DLayout, getMode: () => mode, draw, resize, safeStore, writeStore });
canvasInteractions.attach();

function timeSpan(points, key = 't') {
    const first = points[0]?.[key],
        last = points[points.length - 1]?.[key];
    return Number.isFinite(first) && Number.isFinite(last) ? {
        start: first,
        end: last,
        duration: last - first
    } : null;
}

function recordingsMayDiffer(candidate, other) {
    if (!candidate?.length || !other?.length) return false;
    const a = timeSpan(candidate),
        b = timeSpan(other);
    if (!a || !b || a.duration <= 0 || b.duration <= 0) return false;
    const overlap = Math.max(0, Math.min(a.end, b.end) - Math.max(a.start, b.start));
    const shorter = Math.min(a.duration, b.duration),
        longer = Math.max(a.duration, b.duration);
    return overlap / shorter < 0.5 || longer / shorter > 2.0;
}

function confirmMismatch(kind, file, data) {
    const other = kind === 'timing' ? appState.dynamics : appState.timing;
    if (!other.length || !recordingsMayDiffer(data, other)) return false;
    appState.pendingMismatch = {
        kind,
        file,
        data
    };
    dialogs.showMismatch(
        `The selected ${kind} file does not appear to correspond to the same recording as the ${kind==='timing'?'dynamics':'timing'} file currently loaded. Do you want to load it anyway?`
    );
    return true;
}

function dynamicsSignScale(data) {
    let hasNegative = false, hasPositive = false;
    for (const point of data) {
        const value = Number(point.v);
        if (!Number.isFinite(value)) continue;
        if (value < 0) hasNegative = true;
        else if (value > 0) hasPositive = true;
        if (hasNegative && hasPositive) return 'mixed';
    }
    if (hasPositive) return 'positive';
    if (hasNegative) return 'negative';
    return 'zero';
}

function commitDataFile(kind, file, data) {
    let detectionNotice = '';
    if (kind === 'timing') {
        appState.timing = data;
        if (appState.axisModes.tempo === 'auto') {
            const detection = data._detection || inferStatisticalUnit(data);
            applyTempoUnit(detection.value);
            const unit = TEMPO_UNITS.find(item => Math.abs(item.value - detection.value) < 1e-9);
            detectionNotice = ` Tempo unit: ${unit ? unit.name : 'quarter note'} (${detection.source}).`;
        } else {
            applyTempoUnit(+ $('tapValue').value);
        }
        $('timingName').textContent = file.name;
        $('timingName').classList.remove('missing')
    } else {
        const previousDynamics = appState.dynamics;
        if (previousDynamics.length
            && dynamicsSignScale(previousDynamics) !== dynamicsSignScale(data)) {
            appState.axisModes.dynamics = 'auto';
        }
        appState.dynamics = data;
        $('dynamicsName').textContent = file.name;
        $('dynamicsName').classList.remove('missing')
    }
    appState.playhead = 0;
    rebuild(true);
    updateExportButtonState();
    message((kind === 'timing' ? `Loaded ${data.length} tapping observations.` :
        `Loaded ${data.length.toLocaleString()} dynamics samples.`) + detectionNotice);
}
dialogs.attachMismatch(pending => commitDataFile(pending.kind, pending.file, pending.data));

function handleTimingFile(file) {
    if (!file) return;
    file.text().then(text => {
        const data = readTiming(text);
        if (!confirmMismatch('timing', file, data)) commitDataFile('timing', file, data)
    }).catch(err => message(err.message))
}

function handleDynamicsFile(file) {
    if (!file) return;
    file.text().then(text => {
        const data = readDynamics(text);
        if (!confirmMismatch('dynamics', file, data)) commitDataFile('dynamics', file, data)
    }).catch(err => message(err.message))
}

function handleAudioFile(file) {
    loadAudioFile(file)
}
const fileInputs = createFileInputController({ $, document, onTimingFile: handleTimingFile, onDynamicsFile: handleDynamicsFile, onAudioFile: handleAudioFile });
fileInputs.attach();

updateExportButtonState();
resize();
updateClock();
updateStatistics();
