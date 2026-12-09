(() => {
    'use strict';
    const $ = id => document.getElementById(id),
        canvas = $('view');
    let ctx = canvas.getContext('2d');
    let timing = [],
        dynamics = [],
        series = [],
        duration = 0,
        playhead = 0,
        playing = false,
        lastFrame = 0,
        rafId = 0,
        mode = '2d',
        yaw = -0.62,
        pitch = 0.22,
        drag = null,
        noticeTimer, audio = null,
        audioUrl = null,
        audioReady = false,
        audioEnded = false,
        playbackOffsetMs = 0,
        playRequest = 0,
        starting = false,
        plotBounds = null,
        pendingMismatch = null,
        axisModes = {
            tempo: 'auto',
            dynamics: 'auto'
        },
        manualRanges = {
            tempo: null,
            dynamics: null
        },
        axisHitBoxes = [],
        axisHover = null,
        axisRangeDrag = null;
    let exportRendering = false;
    let pointStyleCache = { key: '', color: null };
    let projectionCache = { capacity: 0, x: null, y: null, scale: null };
    let rebuildRafId = 0, pendingRebuildReset = false;
    const axisLabelLayer = $('axisLabelLayer'),
        axisTickLabels = $('axisTickLabels'),
        tempoHoverZone = axisLabelLayer.querySelector('.tempo-hover-zone'),
        dynamicsHoverZone = axisLabelLayer.querySelector('.dynamics-hover-zone'),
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

    function applyTheme(theme, persist = true) {
        document.documentElement.dataset.theme = theme;
        $('themeLight').classList.toggle('active', theme === 'light');
        $('themeDark').classList.toggle('active', theme === 'dark');
        $('themeLight').setAttribute('aria-pressed', String(theme === 'light'));
        $('themeDark').setAttribute('aria-pressed', String(theme === 'dark'));
        if (persist) writeStore(safeStore('localStorage'), 'pw.theme', theme);
    }

    function applyHighContrast(enabled, persist = true) {
        document.documentElement.dataset.contrast = enabled ? 'high' : 'normal';
        $('highContrast').checked = enabled;
        if (persist) writeStore(safeStore('localStorage'), 'pw.highContrast', enabled);
    }

    function getDecayMixFactor() {
        return ({
            strong: 0.75,
            medium: 0.45,
            weak:   0.15
        })[$('decayLevel').value] || 0.45;
    }

    function updateDecayLevelSwitch() {
        document.querySelectorAll('[data-decay-level]').forEach(button => {
            const active = button.dataset.decayLevel === $('decayLevel').value;
            button.classList.toggle('active', active);
            button.setAttribute('aria-pressed', String(active));
        });
    }

    function restorePreferences() {
        const default_theme = window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
        const theme = readStore(safeStore('localStorage'), 'pw.theme', default_theme) === 'light' ? 'light' : 'dark';
        const highcontrast = readStore(safeStore('localStorage'), 'pw.highContrast', 'false') === 'true';
        applyTheme(theme, false);
        applyHighContrast(highcontrast, false);
        $('smoothTempo').value = readStore(safeStore('sessionStorage'), 'pw.smoothTempo', '1.2');
        $('smoothDyn').value = readStore(safeStore('sessionStorage'), 'pw.smoothDyn', '1.2');
        const savedMode = readStore(safeStore('sessionStorage'), 'pw.mode', '2d');
        mode = savedMode === '3d' ? '3d' : '2d';
        $('pointSize').value = Math.max(5, Math.min(30, Number(readStore(safeStore('localStorage'), 'pw.pointSize',
            '15')) || 15));
        $('pointSizeVal').textContent = Number($('pointSize').value).toFixed(1);
        $('decaySize').checked = readStore(safeStore('localStorage'), 'pw.decaySize', 'true') === 'true';
        $('decayOpacity').checked = readStore(safeStore('localStorage'), 'pw.decayOpacity', 'false') === 'true';
        $('decaySaturation').checked = readStore(safeStore('localStorage'), 'pw.decaySaturation', 'false') ===
            'true';
        $('decayLevel').value = ['strong', 'medium', 'weak'].includes(
            readStore(safeStore('localStorage'), 'pw.decayLevel', 'medium'))
            ? readStore(safeStore('localStorage'), 'pw.decayLevel', 'medium') : 'medium';
        updateDecayLevelSwitch();
        $('dataPointBorders').checked = readStore(safeStore('localStorage'), 'pw.dataPointBorders', 'true') ===
            'true';
        $('connectPoints').checked = readStore(safeStore('localStorage'), 'pw.connectPoints', 'false') ===
            'true';
        $('tempoDeviation').setAttribute('aria-pressed',
            String(readStore(safeStore('sessionStorage'), 'pw.tempoDeviation', 'false') === 'true'));
        $('dynamicsDeviation').setAttribute('aria-pressed',
            String(readStore(safeStore('sessionStorage'), 'pw.dynamicsDeviation', 'false') === 'true'));
        playbackOffsetMs = Math.max(-1000, Math.min(1000, Number(readStore(safeStore('localStorage'),
            'pw.playbackOffsetMs', '0')) || 0));
        $('playbackOffset').value = playbackOffsetMs === 0 ? 0 :
            Math.sign(playbackOffsetMs) * Math.log2(Math.abs(playbackOffsetMs));
        $('playbackOffsetVal').textContent = `${playbackOffsetMs} ms`;
        $('pointColor').value = readStore(safeStore('localStorage'), 'pw.pointColor', '#f21c1c');
        $('smoothTempoVal').textContent = Number($('smoothTempo').value).toFixed(1) + ' s';
        $('smoothDynVal').textContent = Number($('smoothDyn').value).toFixed(1) + ' s';
        $('mode2d').classList.toggle('active', mode === '2d');
        $('mode3d').classList.toggle('active', mode === '3d');
        $('mode2d').setAttribute('aria-pressed', String(mode === '2d'));
        $('mode3d').setAttribute('aria-pressed', String(mode === '3d'));
    }
    restorePreferences();

    function message(s) {
        const n = $('notice');
        n.textContent = s;
        n.classList.add('show');
        clearTimeout(noticeTimer);
        noticeTimer = setTimeout(() => n.classList.remove('show'), 3500)
    }

    function parseRows(text) {
        const rows = [];
        for (const line of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
            const s = line.trim();
            if (!s || s.startsWith('#')) continue;
            let cells = s.includes('\t') ? s.split('\t') : s.includes(';') ? s.split(';') : s.includes(',') ? s
                .split(',') : s.split(/\s+/);
            cells = cells.map(x => x.trim().replace(/^"|"$/g, ''));
            const nums = cells.map(x => {
                const n = Number(x);
                return x !== '' && Number.isFinite(n) ? n : null
            });
            if (nums.some(x => x !== null)) rows.push({
                cells,
                nums
            });
        }
        return rows
    }

    function firstNumbers(rows, count) {
        return rows.map(r => r.nums.filter(x => x !== null)).filter(a => a.length >= count)
    }

    const TEMPO_UNITS = [
        { value: 4, name: 'whole note' },
        { value: 2, name: 'half note' },
        { value: 1, name: 'quarter note' },
        { value: 0.5, name: 'eighth note' },
        { value: 1 / 3, name: 'eighth-note triplet' },
        { value: 0.25, name: 'sixteenth note' },
        { value: 0.125, name: 'thirty-second note' }
    ];

    function median(values) {
        if (!values.length) return NaN;
        const sorted = [...values].sort((a, b) => a - b);
        const mid = Math.floor(sorted.length / 2);
        return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
    }

    function inferLabelUnit(rows, timestampColumn) {
        const beatCounts = new Map();
        for (const row of rows) {
            let parsed = null;
            for (let col = 0; col < row.cells.length; col++) {
                if (col === timestampColumn) continue;
                const match = row.cells[col].trim().match(/^(\d+)[.:](\d+)(?:[.:](\d+))?$/);
                if (match) { parsed = `${match[1]}.${match[2]}`; break; }
            }
            if (parsed) beatCounts.set(parsed, (beatCounts.get(parsed) || 0) + 1);
        }
        if (beatCounts.size < 8) return null;
        const counts = [...beatCounts.values()];
        const rounded = counts.map(n => Math.min(8, Math.max(1, Math.round(n))));
        const frequency = new Map();
        for (const n of rounded) frequency.set(n, (frequency.get(n) || 0) + 1);
        const [perBeat, occurrences] = [...frequency.entries()].sort((a, b) => b[1] - a[1])[0];
        const consistency = occurrences / rounded.length;
        if (consistency < 0.65) return null;
        const mapping = { 1: 1, 2: 0.5, 3: 1 / 3, 4: 0.25, 8: 0.125 };
        return mapping[perBeat] ? { value: mapping[perBeat], source: 'label', confidence: consistency } : null;
    }

    function inferStatisticalUnit(points) {
        const intervals = [];
        for (let i = 1; i < points.length; i++) {
            const dt = points[i].t - points[i - 1].t;
            if (Number.isFinite(dt) && dt > 0) intervals.push(dt);
        }
        if (intervals.length < 4) return { value: 1, source: 'fallback' };
        const interval = median(intervals);
        const candidates = TEMPO_UNITS.map(unit => ({
            ...unit,
            bpm: 60 * unit.value / interval
        })).filter(unit => unit.bpm >= 40 && unit.bpm <= 240);
        if (!candidates.length) return { value: 1, source: 'fallback' };
        candidates.sort((a, b) => Math.abs(Math.log(a.bpm / 80)) - Math.abs(Math.log(b.bpm / 80)));
        return { value: candidates[0].value, source: 'statistical', bpm: candidates[0].bpm };
    }

    function inferPointLabelUnit(points) {
        const counts = new Map();
        for (const point of points) {
            const match = String(point.label || '').match(/^(\d+)[.:](\d+)(?:[.:](\d+))?$/);
            if (match) {
                const key = `${match[1]}.${match[2]}`;
                counts.set(key, (counts.get(key) || 0) + 1);
            }
        }
        if (counts.size < 8) return null;
        const frequency = new Map();
        for (const count of counts.values()) frequency.set(count, (frequency.get(count) || 0) + 1);
        const [perBeat, occurrences] = [...frequency.entries()].sort((a, b) => b[1] - a[1])[0];
        const consistency = occurrences / counts.size;
        const mapping = { 1: 1, 2: 0.5, 3: 1 / 3, 4: 0.25, 8: 0.125 };
        return consistency >= 0.65 && mapping[perBeat] ? { value: mapping[perBeat], source: 'label', confidence: consistency } : null;
    }

    function detectTempoUnit(points, rows = null, timestampColumn = 0) {
        const label = rows ? inferLabelUnit(rows, timestampColumn) : inferPointLabelUnit(points);
        return label || inferStatisticalUnit(points);
    }

    function applyTempoUnit(value) {
        $('tapValue').value = String(value);
        const rhythmicValue = +$('tapValue').value;
        timing = timing.map(p => ({ ...p, bpm: rhythmicValue === 0 ? p.dt : 60 / p.dt * rhythmicValue }));
    }

    function isSvlDocument(text) {
        return /^\s*(?:<\?xml[\s\S]*?\?>\s*)?(?:<!DOCTYPE[\s\S]*?>\s*)?<sv(?:\s|>)/i.test(text);
    }

    function parseSvlPoints(text, kind) {
        if (typeof DOMParser === 'undefined') {
            throw Error('SVL import requires a browser with XML parsing support.');
        }
        const xml = new DOMParser().parseFromString(text, 'application/xml');
        if (xml.querySelector('parsererror') || xml.documentElement?.tagName !== 'sv') {
            throw Error('The selected file is not a valid Sonic Visualiser SVL annotation file.');
        }

        const models = [...xml.querySelectorAll('data > model')];
        const datasets = [...xml.querySelectorAll('data > dataset')];
        const candidates = [];

        for (const model of models) {
            const sampleRate = Number(model.getAttribute('sampleRate'));
            const datasetId = model.getAttribute('dataset');
            const dataset = datasets.find(item => item.getAttribute('id') === datasetId);
            if (!dataset || !Number.isFinite(sampleRate) || sampleRate <= 0) continue;

            const points = [...dataset.querySelectorAll('point')].map(point => {
                const frame = Number(point.getAttribute('frame'));
                const rawValue = point.getAttribute('value');
                const value = rawValue === null || rawValue.trim() === '' ? null : Number(rawValue);
                return {
                    frame,
                    t: frame / sampleRate,
                    value,
                    label: point.getAttribute('label') || ''
                };
            }).filter(point =>
                Number.isFinite(point.frame) && point.frame >= 0 &&
                Number.isFinite(point.t) &&
                (kind === 'timing'
                    ? point.value === null
                    : point.value !== null && Number.isFinite(point.value))
            ).sort((a, b) => a.frame - b.frame);

            if (points.length < 2) continue;
            const dimensions = Number(model.getAttribute('dimensions') || dataset.getAttribute('dimensions'));
            const dimensionMatch = kind === 'timing' ? dimensions === 1 : dimensions >= 2;
            candidates.push({ points, sampleRate, dimensionMatch });
        }

        candidates.sort((a, b) => Number(b.dimensionMatch) - Number(a.dimensionMatch));
        if (!candidates.length) {
            throw Error(kind === 'timing'
                ? 'No tapping/time-instant annotation layer with at least two points was found in this SVL file.'
                : 'No dynamics annotation layer with numeric point values was found in this SVL file.');
        }
        return candidates[0].points;
    }

    function readSvlTiming(text) {
        const source = parseSvlPoints(text, 'timing');
        const points = [];
        for (const point of source) {
            if (points.length && point.t <= points[points.length - 1].t) continue;
            points.push({ t: point.t, label: point.label || null });
        }
        if (points.length < 2) throw Error('The SVL tapping layer must contain at least two distinct time instants.');

        const result = points.map((point, index) => {
            let dt;
            if (index === 0) dt = points[1].t - point.t;
            else if (index === points.length - 1) dt = point.t - points[index - 1].t;
            else dt = (points[index + 1].t - points[index - 1].t) / 2;
            return { ...point, dt, bpm: 60 / dt };
        }).filter(point => point.dt > 0 && Number.isFinite(point.dt));
        result._detection = detectTempoUnit(result);
        return result;
    }

    function readSvlDynamics(text) {
        const source = parseSvlPoints(text, 'dynamics');
        const points = source.map(point => ({ t: point.t, v: point.value }));
        if (points.length < 2) throw Error('The SVL dynamics layer must contain at least two numeric samples.');
        return points;
    }

    function readTiming(text) {
        if (isSvlDocument(text)) return readSvlTiming(text);
        const rows = parseRows(text);
        if (rows.length < 2) throw Error('At least two tapping timestamps are required.');
        // Select the numeric column that behaves most like an increasing time axis.
        const columnCount = Math.max(...rows.map(row => row.cells.length));
        let bestColumn = -1, bestScore = -Infinity, timestamps = [];
        for (let col = 0; col < columnCount; col++) {
            const values = rows.map(row => {
                const raw = row.cells[col];
                const n = Number(raw);
                return raw !== undefined && raw.trim() !== '' && Number.isFinite(n) ? n : null;
            });
            const present = values.filter(v => v !== null);
            if (present.length < 2) continue;
            let increasing = 0;
            for (let i = 1; i < present.length; i++) if (present[i] > present[i - 1]) increasing++;
            const ratio = increasing / (present.length - 1);
            const intervals = present.slice(1).map((v, i) => v - present[i]).filter(v => v > 0);
            const med = median(intervals);
            const plausible = med >= 0.005 && med <= 30 ? 1 : 0;
            const score = ratio * 10 + plausible + (col === 0 ? 0.05 : 0);
            if (score > bestScore) { bestScore = score; bestColumn = col; timestamps = values; }
        }
        if (bestColumn < 0) throw Error('Could not identify an increasing timestamp column in the tapping CSV.');
        const ts = [], timestampRows = new Map();
        let lastTimestamp = -Infinity;
        for (let i = 0; i < timestamps.length; i++) {
            const value = timestamps[i];
            if (value !== null && value > lastTimestamp) {
                ts.push(value);
                lastTimestamp = value;
                timestampRows.set(value, rows[i]);
            }
        }
        if (ts.length < 2) throw Error('At least two increasing tapping timestamps are required.');
        const points = ts.map((t, i) => {
            const row = timestampRows.get(t);
            let dt;
            if (i === 0) dt = ts[1] - ts[0];
            else if (i === ts.length - 1) dt = ts[i] - ts[i - 1];
            else dt = (ts[i + 1] - ts[i - 1]) / 2;
            let label = null;
            if (row) for (let col = 0; col < row.cells.length; col++) {
                if (col === bestColumn) continue;
                if (/^\d+[.:]\d+(?:[.:]\d+)?$/.test(row.cells[col].trim())) { label = row.cells[col].trim(); break; }
            }
            return { t, dt, bpm: 60 / dt, label };
        }).filter(p => p.dt > 0 && Number.isFinite(p.dt));
        points._detection = detectTempoUnit(points, rows, bestColumn);
        return points;
    }

    function readDynamics(text) {
        if (isSvlDocument(text)) return readSvlDynamics(text);
        const vals = firstNumbers(parseRows(text), 2).map(a => ({
            t: a[0],
            v: a[1]
        })).sort((a, b) => a.t - b.t);
        if (vals.length < 2) throw Error('Dynamics CSV must contain timestamp and measurement columns.');
        return vals
    }

    // Gaussian smoothing with monotonic window cursors. Source timestamps are
    // ordered, so each cursor advances at most data.length times per pass.
    function smoothValues(data, key, sigma) {
        const count = data.length;
        const values = new Float64Array(count);
        if (sigma <= 0) {
            for (let i = 0; i < count; i++) values[i] = data[i][key];
            return values;
        }

        const radius = 3 * sigma;
        let lo = 0, hi = 0;
        for (let i = 0; i < count; i++) {
            const t = data[i].t;
            const left = t - radius, right = t + radius;
            while (lo < count && data[lo].t < left) lo++;
            if (hi < lo) hi = lo;
            while (hi < count && data[hi].t <= right) hi++;

            let sum = 0, weightSum = 0;
            for (let j = lo; j < hi; j++) {
                const point = data[j];
                const distance = (point.t - t) / sigma;
                const weight = Math.exp(-0.5 * distance * distance);
                sum += point[key] * weight;
                weightSum += weight;
            }
            values[i] = weightSum ? sum / weightSum : data[i][key];
        }
        return values;
    }

    function interpolate(data, t, key) {
        if (t <= data[0].t) return data[0][key];
        const n = data.length;
        if (t >= data[n - 1].t) return data[n - 1][key];
        let lo = 0,
            hi = n - 1;
        while (hi - lo > 1) {
            const m = (lo + hi) >> 1;
            if (data[m].t <= t) lo = m;
            else hi = m
        }
        const a = data[lo],
            b = data[hi],
            f = (t - a.t) / (b.t - a.t || 1);
        return a[key] + (b[key] - a[key]) * f
    }
    // Sample the dense loudness curve around each timing instant. The window extends
    // halfway to the neighboring timing events, as in Langner & Goebl (2003).
    function alignDynamics() {
        const result = new Array(timing.length);
        let lo = 0, hi = 0;
        const last = dynamics.length - 1;
        for (let i = 0; i < timing.length; i++) {
            const p = timing[i];
            const left = i ? ((timing[i - 1].t + p.t) / 2) :
                (p.t - (timing[1].t - p.t) / 2);
            const right = i < timing.length - 1 ? ((p.t + timing[i + 1].t) / 2) :
                (p.t + (p.t - timing[i - 1].t) / 2);
            // Timing and dynamics are chronological. Advance the inclusive
            // [left, right] window boundaries instead of binary-searching twice
            // for every timing observation.
            while (lo < dynamics.length && dynamics[lo].t < left) lo++;
            if (hi < lo) hi = lo;
            while (hi < dynamics.length && dynamics[hi].t <= right) hi++;
            let max = -Infinity;
            for (let j = lo; j < hi; j++)
                if (dynamics[j].v > max) max = dynamics[j].v;
            if (!Number.isFinite(max)) max = interpolate(dynamics, p.t, 'v');
            result[i] = { t: p.t, bpm: p.bpm, db: max };
        }
        return result;
    }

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
        const timingEnd = timing.length ? timing[timing.length - 1].t : 0;
        const dynamicsEnd = dynamics.length ? dynamics[dynamics.length - 1].t : 0;
        const audioEnd = audio && Number.isFinite(audio.duration) ? audio.duration : 0;
        duration = Math.max(0, timingEnd, dynamicsEnd, audioEnd);
        playhead = Math.min(playhead, duration);
        $('scrub').value = duration ? playhead / duration * 1000 : 0;
        updateClock();
        updateStatistics();
    }

    function rebuild(resetPlayheadToEnd = false) {
        // Keep the current absolute playback position when recalculating the
        // visualization (e.g. unit or smoothing changes). Only a fresh data
        // load explicitly requests the initial end position.
        const previousPlayhead = playhead;

        if (!timing.length || !dynamics.length) {
            series = [];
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
        series = raw.map((p, i) => ({
            t: p.t,
            rawBpm: p.bpm,
            rawDb: p.db,
            bpm: smoothedTempo[i],
            db: smoothedDynamics[i]
        }));
        plotBounds = calculateBounds();
        updateDuration();
        playhead = resetPlayheadToEnd
            ? duration
            : Math.min(previousPlayhead, duration);
        $('scrub').value = duration ? playhead / duration * 1000 : 0;
        syncAxisInputs();
        updateStatistics();
        updateClock();
        draw()
    }

    function updateClock() {
        const fmt = t => `${String(Math.floor(t/60)).padStart(2,'0')}:${(t%60).toFixed(1).padStart(4,'0')}`;
        $('clock').textContent = fmt(playhead);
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
        const tempoStats = summarize(timing, point => point.bpm);
        const dynamicsStats = summarize(dynamics, point => point.v, 2);
        $('statTapping').textContent = fmtInt(timing.length);
        $('statDynamics').textContent = fmtInt(dynamics.length);
        $('statAligned').textContent = fmtInt(series.length);
        $('statTempoRange').textContent = tempoStats.range;
        $('statTempoAverage').textContent = tempoStats.average;
        $('statDynamicsRange').textContent = dynamicsStats.range;
        $('statDynamicsAverage').textContent = dynamicsStats.average;
        $('statAudio').textContent = audioReady && audio
            ? (audio.duration > 0 ? 'Loaded' : 'Loaded (duration unknown)')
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
        drag = null;
        canvas.classList.remove('dragging');
        resize();
        requestAnimationFrame(resize)
    }

    function resize() {
        const r = canvas.getBoundingClientRect(),
            dpr = Math.min(devicePixelRatio || 1, 2);
        canvas.width = Math.max(1, Math.round(r.width * dpr));
        canvas.height = Math.max(1, Math.round(r.height * dpr));
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        draw()
    }

    function calculateBounds() {
        if (!series.length) return {
            xmin: 40,
            xmax: 180,
            ymin: -80,
            ymax: 0
        };
        let xmin = Infinity,
            xmax = -Infinity,
            ymin = Infinity,
            ymax = -Infinity;
        for (const p of series) {
            const sourceTempo = Number.isFinite(p.rawBpm) ? p.rawBpm : p.bpm,
                sourceDynamics = Number.isFinite(p.rawDb) ? p.rawDb : p.db;
            if (sourceTempo < xmin) xmin = sourceTempo;
            if (sourceTempo > xmax) xmax = sourceTempo;
            if (sourceDynamics < ymin) ymin = sourceDynamics;
            if (sourceDynamics > ymax) ymax = sourceDynamics
        }
        const xp = (xmax - xmin) || 10,
            yp = (ymax - ymin) || 10;
        return {
            xmin: Math.max(0, xmin - xp * .025),
            xmax: xmax + xp * .025,
            ymin: ymin - yp * .015,
            ymax: ymax + yp * .015
        }
    }

    function bounds() {
        const a = plotBounds || calculateBounds(),
            t = axisModes.tempo === 'manual' && manualRanges.tempo ? manualRanges.tempo : null,
            d = axisModes.dynamics === 'manual' && manualRanges.dynamics ? manualRanges.dynamics : null;
        return {
            xmin: t ? t.min : a.xmin,
            xmax: t ? t.max : a.xmax,
            ymin: d ? d.min : a.ymin,
            ymax: d ? d.max : a.ymax
        }
    }

    function syncAxisInputs() {
        $('tempoPopover').querySelector('h3').textContent = isIoiMode() ?
            'Inter-onset interval range (s)' : 'Tempo range (BPM)';
        const a = plotBounds || calculateBounds();
        for (const [axis, minId, maxId, amin, amax] of [
                ['tempo', 'tempoMin', 'tempoMax', a.xmin, a.xmax],
                ['dynamics', 'dynamicsMin', 'dynamicsMax', a.ymin, a.ymax]
            ]) {
            if (!manualRanges[axis]) manualRanges[axis] = {
                min: amin,
                max: amax
            };
            if (axisModes[axis] === 'auto') manualRanges[axis] = {
                min: amin,
                max: amax
            };
            $(minId).value = manualRanges[axis].min.toFixed(2);
            $(maxId).value = manualRanges[axis].max.toFixed(2);
            $(minId).disabled = $(maxId).disabled = axisModes[axis] === 'auto';
            document.querySelectorAll(`[data-axis="${axis}"]`).forEach(b => b.classList.toggle('active', b.dataset
                .mode === axisModes[axis]));
        }
    }

    function setAxisMode(axis, mode) {
        if (mode === 'manual' && plotBounds) {
            const a = plotBounds;
            manualRanges[axis] = axis === 'tempo' ? {
                min: a.xmin,
                max: a.xmax
            } : {
                min: a.ymin,
                max: a.ymax
            }
        }
        const previousMode = axisModes[axis];
        axisModes[axis] = mode;
        if (axis === 'tempo' && mode === 'auto' && previousMode === 'manual' && timing.length) {
            const detection = detectTempoUnit(timing);
            applyTempoUnit(detection.value);
            rebuild();
            const unit = TEMPO_UNITS.find(item => Math.abs(item.value - detection.value) < 1e-9);
            message(`Tempo unit detected (${detection.source}): ${unit ? unit.name : 'quarter note'}.`);
        }
        syncAxisInputs();
        draw()
    }

    function updateAxisRange(axis) {
        const min = +(axis === 'tempo' ? $('tempoMin') : $('dynamicsMin')).value,
            max = +(axis === 'tempo' ? $('tempoMax') : $('dynamicsMax')).value;
        if (Number.isFinite(min) && Number.isFinite(max) && min < max && (axis !== 'tempo' || min >= 0)) {
            manualRanges[axis] = {
                min,
                max
            };
            draw()
        } else message(axis === 'tempo' ? 'Tempo minimum must be 0 BPM or greater, and lower than the maximum.' :
            axis === 'dynamics' ? 'Dynamics maximum must be greater than the minimum.' :
            'The minimum must be lower than the maximum.');
        syncAxisInputs()
    }

    function draw(renderWidth = canvas.clientWidth, renderHeight = canvas.clientHeight, exportMode = false) {
        const css = getComputedStyle(document.documentElement);
        COLORS.grid = css.getPropertyValue('--grid').trim();
        COLORS.muted = css.getPropertyValue('--axis').trim();
        COLORS.text = css.getPropertyValue('--canvas-text').trim();
        COLORS.pointBorder = css.getPropertyValue('--point-border').trim();
        const renderConfig = readRenderConfig();
        COLORS.accent = renderConfig.accentColor;
        const w = renderWidth,
            h = renderHeight;
        ctx.clearRect(0, 0, w, h);
        axisHitBoxes = [];
        if (!series.length) {
            axisLabelLayer.classList.add('hidden');
            hideFloatingAxisLabel();
            hideCoordinateGuides();
            ctx.fillStyle = COLORS.muted;
            ctx.textAlign = 'center';
            ctx.font = '14px system-ui';
            ctx.fillText('Load timing and dynamics CSV files to visualize a performance', w / 2, h / 2 - 8);
            return
        }
        if (mode === '2d') 
            draw2d(w, h, exportMode, renderConfig);
        else {
            axisLabelLayer.classList.add('hidden');
            hideFloatingAxisLabel();
            hideCoordinateGuides();
            draw3d(w, h, renderConfig);
        }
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
            decayMixFactor: getDecayMixFactor(),
            dataPointBorders: $('dataPointBorders').checked,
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
    function getPointStyleBase(config) {
        const key = [config.pointColorHex, config.pointSize, config.decayMixFactor,
            config.decaySize, config.decayOpacity, config.decaySaturation].join('|');
        if (pointStyleCache.key === key && pointStyleCache.color) return pointStyleCache.color;

        const hex = config.pointColorHex;
        const r = parseInt(hex.slice(1, 3), 16) / 255;
        const g = parseInt(hex.slice(3, 5), 16) / 255;
        const b = parseInt(hex.slice(5, 7), 16) / 255;
        const max = Math.max(r, g, b), min = Math.min(r, g, b);
        const lightness = (max + min) / 2;
        let hue = 0, saturation = 0;
        if (max !== min) {
            const delta = max - min;
            saturation = lightness > .5 ? delta / (2 - max - min) : delta / (max + min);
            if (max === r) hue = (g - b) / delta + (g < b ? 6 : 0);
            else if (max === g) hue = (b - r) / delta + 2;
            else hue = (r - g) / delta + 4;
            hue /= 6;
        }
        const color = { hue, saturation, lightness };
        color.rgb = getPointColor(1, { decaySaturation: true }, color);
        pointStyleCache = { key, color };
        return color;
    }

    function getDecayFactor(index, end, decay, config) {
        if (!config.decaySize && !config.decayOpacity && !config.decaySaturation) return 1;
        decay *= (end <= 1) ? 0 : (end - 1 - index) / (end - 1);
        return config.decayMixFactor * (Math.pow(0.00000001, decay) - 0.1)
               + (1.0 - config.decayMixFactor) * (Math.pow(0.15, decay) - 0.05);
    }

    function hueToRgb(p, q, t) {
        if (t < 0) t += 1;
        if (t > 1) t -= 1;
        if (t < 1 / 6) return p + (q - p) * 6 * t;
        if (t < 1 / 2) return q;
        if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
        return p;
    }

    function getPointColor(factor, config, baseColor) {
        if (!config.decaySaturation) return baseColor.rgb;
        const saturation = baseColor.saturation * factor;
        const l = baseColor.lightness, h = baseColor.hue;
        let r, g, b;
        if (saturation === 0) r = g = b = l;
        else {
            const q = l < .5 ? l * (1 + saturation) : l + saturation - l * saturation;
            const a = 2 * l - q;
            r = hueToRgb(a, q, h + 1 / 3);
            g = hueToRgb(a, q, h);
            b = hueToRgb(a, q, h - 1 / 3);
        }
        return `rgb(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)})`;
    }

    function getPointRadius(factor, config) {
        return config.decaySize ? 2 + (config.pointSize - 2) * factor : config.pointSize;
    }

    function getPointAlpha(factor, config, is3d = false) {
        return config.decayOpacity ? .1 + .85 * factor : (is3d ? .95 : 1);
    }

    function scheduleRebuild(resetPlayheadToEnd = false) {
        pendingRebuildReset = pendingRebuildReset || resetPlayheadToEnd;
        if (rebuildRafId) return;
        rebuildRafId = requestAnimationFrame(() => {
            rebuildRafId = 0;
            const reset = pendingRebuildReset;
            pendingRebuildReset = false;
            rebuild(reset);
        });
    }

    function openAxisPopover(axis) {
        const other = axis === 'tempo' ? 'dynamics' : 'tempo';
        $(other + 'Popover').classList.remove('open');
        $(axis + 'Popover').classList.toggle('open')
    }

    function registerAxisHit(axis, x, y, w, h) {
        axisHitBoxes.push({
            axis,
            x: x - w / 2,
            y: y - h / 2,
            w,
            h
        })
    }

    function axisLabelStyle(axis) {
        return axisHover === axis ? '#e35d52' : COLORS.muted
    }

    function isIoiMode() {
        return +$('tapValue').value === 0;
    }

    function tempoAxisLabel(ioiMode = isIoiMode()) {
        return ioiMode ? 'INTER-ONSET INTERVAL (S)' : 'TEMPO (BPM)';
    }

    function formatTempoValue(value, ioiMode = isIoiMode()) {
        return value.toFixed(ioiMode ? 2 : 1);
    }

    function get2DLayout(w, h) {
        const b = bounds(),
            pad = { l: 64, r: 28, t: 48, b: 52 },
            pw = w - pad.l - pad.r,
            ph = h - pad.t - pad.b;
        return { b, pad, pw, ph };
    }

    function renderAxisLabels2d(w, h, layout, ioiMode) {
        const { b, pad, pw, ph } = layout;
        if (exportRendering) return;
        axisLabelLayer.classList.remove('hidden');
        tempoHoverZone.style.cssText =
            `left:${pad.l}px;top:${pad.t + ph}px;width:${pw}px;height:18px`;
        dynamicsHoverZone.style.cssText =
            `left:28px;top:${pad.t}px;width:${Math.max(0, pad.l - 28)}px;height:${ph}px`;
        axisTickLabels.replaceChildren();
        for (let i = 0; i <= 5; i++) {
            const x = pad.l + pw * i / 5;
            const label = document.createElement('div');
            label.className = 'axis-tick-label tempo-tick';
            label.dataset.axis = 'tempo';
            label.dataset.value = String(b.xmin + (b.xmax - b.xmin) * i / 5);
            label.textContent = formatTempoValue(+label.dataset.value, ioiMode);
            label.style.left = `${x}px`;
            label.style.top = `${pad.t + ph + 10}px`;
            axisTickLabels.appendChild(label);
        }
        for (let i = 0; i <= 5; i++) {
            const y = pad.t + ph - ph * i / 5;
            const label = document.createElement('div');
            label.className = 'axis-tick-label dynamics-tick';
            label.dataset.axis = 'dynamics';
            label.dataset.value = String(b.ymin + (b.ymax - b.ymin) * i / 5);
            label.textContent = (+label.dataset.value).toFixed(1);
            label.style.left = `${pad.l - 10}px`;
            label.style.top = `${y}px`;
            axisTickLabels.appendChild(label);
        }
        if (!axisRangeDrag) hideFloatingAxisLabel();
    }

    function valueAtAxisPointer(axis, clientX, clientY) {
        const rect = canvas.getBoundingClientRect(),
            w = canvas.clientWidth,
            h = canvas.clientHeight,
            { b, pad, pw, ph } = get2DLayout(w, h);
        if (axis === 'tempo') {
            const x = Math.max(pad.l, Math.min(pad.l + pw, clientX - rect.left));
            return b.xmin + (x - pad.l) / pw * (b.xmax - b.xmin);
        }
        const y = Math.max(pad.t, Math.min(pad.t + ph, clientY - rect.top));
        return b.ymin + (pad.t + ph - y) / ph * (b.ymax - b.ymin);
    }

    function setFloatingAxisValue(axis, clientX, clientY, displayValue = null) {
        const rect = canvas.getBoundingClientRect(),
            { pad, pw, ph } = get2DLayout(canvas.clientWidth, canvas.clientHeight),
            value = valueAtAxisPointer(axis, clientX, clientY),
            shownValue = Number.isFinite(displayValue) ? displayValue : value,
            element = axis === 'tempo' ? axisFloatingTempo : axisFloatingDynamics;

        element.textContent = axis === 'tempo' ? formatTempoValue(shownValue) : shownValue.toFixed(1);
        element.classList.add('visible');

        if (axis === 'tempo') {
            const x = Math.max(pad.l, Math.min(pad.l + pw, clientX - rect.left));
            element.style.left = `${x}px`;
            element.style.top = `${pad.t + ph - 6}px`;
        } else {
            const y = Math.max(pad.t, Math.min(pad.t + ph, clientY - rect.top));
            element.style.left = `${pad.l + 5}px`;
            element.style.top = `${y}px`;
        }
    }

    function updateFloatingAxisLabel(axis, clientX, clientY, displayValue = null) {
        axisFloatingTempo.classList.toggle('visible', axis === 'tempo');
        axisFloatingDynamics.classList.toggle('visible', axis === 'dynamics');
        axisFloatingLabel.classList.add('visible');
        setFloatingAxisValue(axis, clientX, clientY, displayValue);
    }

    function updateFloatingAxisLabels(clientX, clientY) {
        axisFloatingLabel.classList.add('visible');
        setFloatingAxisValue('tempo', clientX, clientY);
        setFloatingAxisValue('dynamics', clientX, clientY);
    }

    function hideFloatingAxisLabel() {
        if (axisRangeDrag) return;
        axisFloatingLabel.classList.remove('visible');
        axisFloatingTempo.classList.remove('visible');
        axisFloatingDynamics.classList.remove('visible');
        axisTickLabels.querySelectorAll('.axis-tick-label').forEach(el => el.style.visibility = '');
    }

    function hideCoordinateGuides() {
        axisCrosshairV.classList.remove('visible');
        axisCrosshairH.classList.remove('visible');
        hideFloatingAxisLabel();
    }

    function updateCoordinateGuides(x, y, showVertical, showHorizontal, showAxisLabel) {
        const { pad, pw, ph } = get2DLayout(canvas.clientWidth, canvas.clientHeight);
        const clampedX = Math.max(pad.l, Math.min(pad.l + pw, x));
        const clampedY = Math.max(pad.t, Math.min(pad.t + ph, y));

        axisCrosshairV.classList.toggle('visible', showVertical);
        axisCrosshairH.classList.toggle('visible', showHorizontal);
        axisCrosshairV.style.left = `${clampedX}px`;
        axisCrosshairV.style.top = `${pad.t}px`;
        axisCrosshairV.style.height = `${ph + 28}px`;
        axisCrosshairH.style.left = `${Math.max(0, pad.l - 28)}px`;
        axisCrosshairH.style.top = `${clampedY}px`;
        axisCrosshairH.style.width = `${pw + 28}px`;

        if (showAxisLabel) {
            const rect = canvas.getBoundingClientRect();
            updateFloatingAxisLabels(
                rect.left + clampedX,
                rect.top + clampedY
            );
        }
    }

    function draw2d(w, h, exportMode = false, config) {
        const layout = get2DLayout(w, h),
            b = layout.b,
            pad = layout.pad,
            pw = layout.pw,
            ph = layout.ph;
        if (exportMode) exportRendering = true;
        renderAxisLabels2d(w, h, layout, config.ioiMode);
        if (exportMode) {
            ctx.save();
            ctx.fillStyle = COLORS.muted;
            ctx.font = '11px system-ui, -apple-system, "Segoe UI", sans-serif';
            ctx.textBaseline = 'middle';
            for (let i = 0; i <= 5; i++) {
                const x = pad.l + pw * i / 5;
                ctx.textAlign = 'center';
                ctx.fillText(formatTempoValue(b.xmin + (b.xmax - b.xmin) * i / 5, config.ioiMode), x, pad.t + ph + 19);
                const y = pad.t + ph - ph * i / 5;
                ctx.textAlign = 'right';
                ctx.fillText((b.ymin + (b.ymax - b.ymin) * i / 5).toFixed(1), pad.l - 10, y);
            }
            ctx.restore();
            exportRendering = false;
        }
        ctx.strokeStyle = COLORS.grid;
        ctx.lineWidth = 1;
        ctx.fillStyle = COLORS.muted;
        ctx.font = '11px system-ui';
        ctx.textAlign = 'center';
        for (let i = 0; i <= 5; i++) {
            let x = pad.l + pw * i / 5;
            ctx.beginPath();
            ctx.moveTo(x, pad.t);
            ctx.lineTo(x, pad.t + ph);
            ctx.stroke();
            
        }
        ctx.textAlign = 'right';
        for (let i = 0; i <= 5; i++) {
            let y = pad.t + ph - ph * i / 5;
            ctx.beginPath();
            ctx.moveTo(pad.l, y);
            ctx.lineTo(pad.l + pw, y);
            ctx.stroke();
            
        }
        ctx.textAlign = 'center';
        ctx.fillStyle = axisLabelStyle('tempo');
        ctx.fillText(tempoAxisLabel(config.ioiMode), pad.l + pw / 2, h - 12);
        registerAxisHit('tempo', pad.l + pw / 2, h - 16, 112, 24);
        ctx.save();
        ctx.translate(17, pad.t + ph / 2);
        ctx.rotate(-Math.PI / 2);
        ctx.fillStyle = axisLabelStyle('dynamics');
        ctx.fillText('DYNAMICS', 0, 0);
        ctx.restore();
        registerAxisHit('dynamics', 17, pad.t + ph / 2, 24, 90);
        const sx = x => pad.l + (x - b.xmin) / (b.xmax - b.xmin) * pw,
            sy = y => pad.t + ph - (y - b.ymin) / (b.ymax - b.ymin) * ph;
        const end = upperBoundTime(playhead),
            decay = duration > 0 ? Math.max(0, Math.min(1, playhead / duration)) : 0,
            pointStyleBase = getPointStyleBase(config);
        if (config.connectPoints && end > 1) {
            // Clip connections to the plot area. Clamping each endpoint independently
            // can create artificial horizontal/vertical segments along the axes.
            ctx.save();
            ctx.beginPath();
            ctx.rect(pad.l, pad.t, pw, ph);
            ctx.clip();
            ctx.strokeStyle = config.connectionColor;
            ctx.lineWidth = 1;
            for (let i = 1; i < end; i++) {
                const p0 = series[i - 1],
                    p1 = series[i],
                    opacity = config.decayOpacity 
                        ? (getPointAlpha(getDecayFactor(i - 1, end, decay, config), config) +
                           getPointAlpha(getDecayFactor(i, end, decay, config), config)) * 0.75 
                        : 1;
                ctx.globalAlpha = opacity;
                ctx.beginPath();
                ctx.moveTo(sx(p0.bpm), sy(p0.db));
                ctx.lineTo(sx(p1.bpm), sy(p1.db));
                ctx.stroke();
            }
            ctx.restore();
        }
        const showTempoDeviation = config.tempoDeviation,
            showDynamicsDeviation = config.dynamicsDeviation;
        if (showTempoDeviation || showDynamicsDeviation) {
            ctx.save();
            ctx.strokeStyle = 'rgba(130,144,161,.72)';
            ctx.lineWidth = 1;
            for (let i = 0; i < end; i++) {
                const p = series[i];
                if (!Number.isFinite(p.rawBpm) || !Number.isFinite(p.rawDb)) continue;
                const x0 = Math.max(pad.l, Math.min(pad.l + pw, sx(p.bpm))),
                    y0 = Math.max(pad.t, Math.min(pad.t + ph, sy(p.db))),
                    x1 = Math.max(pad.l, Math.min(pad.l + pw, sx(showTempoDeviation ? p.rawBpm : p.bpm))),
                    y1 = Math.max(pad.t, Math.min(pad.t + ph, sy(showDynamicsDeviation ? p.rawDb : p.db)));
                if (Math.hypot(x1 - x0, y1 - y0) < .5) continue;
                const pointAlpha = getPointAlpha(getDecayFactor(i, end, decay, config), config);
                ctx.globalAlpha = .72 * pointAlpha;
                ctx.beginPath();
                ctx.moveTo(x0, y0);
                ctx.lineTo(x1, y1);
                ctx.stroke();
            }
            ctx.restore();
        }
        for (let i = 0; i < end; i++) {
            const p = series[i];
            const factor = getDecayFactor(i, end, decay, config);
            const pointAlpha = getPointAlpha(factor, config);
            ctx.globalAlpha = pointAlpha;
            ctx.beginPath();
            ctx.fillStyle = getPointColor(factor, config, pointStyleBase);
            ctx.arc(Math.max(pad.l, Math.min(pad.l + pw, sx(p.bpm))), Math.max(pad.t, Math.min(pad.t + ph, sy(p
                .db))), getPointRadius(factor, config), 0, Math.PI * 2);
            ctx.fill();
            if (config.dataPointBorders && i < end - 1) {
                ctx.globalAlpha = Math.min(pointAlpha*4, 1.0);
                ctx.strokeStyle = COLORS.pointBorder;
                ctx.lineWidth = .5;
                ctx.stroke();
            }
        }
        ctx.globalAlpha = 1;
        if (end) {
            const p = series[end - 1];
            ctx.beginPath();
            ctx.fillStyle = COLORS.accent;
            ctx.arc(Math.max(pad.l, Math.min(pad.l + pw, sx(p.bpm))), Math.max(pad.t, Math.min(pad.t + ph, sy(p
                .db))), Math.max(6, config.pointSize) + 0.8, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = COLORS.pointBorder;
            ctx.lineWidth = 2;
            ctx.stroke()
        }
    }

    function upperBoundTime(t) {
        let l = 0,
            r = series.length;
        while (l < r) {
            let m = (l + r) >> 1;
            if (series[m].t <= t) l = m + 1;
            else r = m
        }
        return l
    }

    function project3(p, w, h, b, depth) {
        let x = Math.max(-.5, Math.min(.5, (p.bpm - (b.xmin + b.xmax) / 2) / (b.xmax - b.xmin))),
            y = Math.max(-.5, Math.min(.5, (p.db - (b.ymin + b.ymax) / 2) / (b.ymax - b.ymin))),
            z = (duration / 2 - p.t) / (duration || 1);
        let cy = Math.cos(yaw),
            sy = Math.sin(yaw),
            cp = Math.cos(pitch),
            sp = Math.sin(pitch);
        let xr = x * cy - z * sy,
            zr = x * sy + z * cy,
            yr = y * cp - zr * sp,
            z2 = y * sp + zr * cp;
        const perspective = 3.0 / (3.0 + z2 * 1.15);
        return {
            x: w / 2 + xr * w * .40 * perspective,
            y: h / 2 - yr * h * .40 * perspective,
            z: z2,
            scale: perspective
        }
    }

    function draw3d(w, h, config) {
        const b = bounds(),
            end = upperBoundTime(playhead),
            decay = duration > 0 ? Math.max(0, Math.min(1, playhead / duration)) : 0,
            pointStyleBase = getPointStyleBase(config),
            cy = Math.cos(yaw),
            sy = Math.sin(yaw),
            cp = Math.cos(pitch),
            sp = Math.sin(pitch);
        const project = p => {
            const xr = p.x * cy - p.z * sy,
                zr = p.x * sy + p.z * cy,
                yr = p.y * cp - zr * sp,
                z2 = p.y * sp + zr * cp,
                sc = 3 / (3 + z2 * 1.15);
            return {
                x: w / 2 + xr * w * .40 * sc,
                y: h / 2 - yr * h * .40 * sc,
                z: z2,
                scale: sc
            }
        };
        const corners = [];
        for (const x of [-.5, .5])
            for (const y of [-.5, .5])
                for (const z of [-.5, .5]) corners.push({
                    x,
                    y,
                    z
                });
        const edges = [
            [0, 1],
            [0, 2],
            [0, 4],
            [1, 3],
            [1, 5],
            [2, 3],
            [2, 6],
            [3, 7],
            [4, 5],
            [4, 6],
            [5, 7],
            [6, 7]
        ];
        ctx.strokeStyle = COLORS.grid;
        ctx.lineWidth = 1;
        for (const [a, bi] of edges) {
            const p = project(corners[a]),
                q = project(corners[bi]);
            ctx.beginPath();
            ctx.moveTo(p.x, p.y);
            ctx.lineTo(q.x, q.y);
            ctx.stroke()
        }
        // Axis labels are anchored to their respective projected axis endpoints and rotate with them.
        function axisLabel(axis, a, bp, text) {
            const p = project(a),
                q = project(bp),
                dx = q.x - p.x,
                dy = q.y - p.y;
            let angle = Math.atan2(dy, dx);
            if (text === 'TIME' && (angle > Math.PI / 2 || angle < -Math.PI / 2)) angle += Math.PI;
            ctx.save();
            ctx.translate(q.x, q.y);
            ctx.rotate(angle);
            ctx.fillStyle = axisLabelStyle(axis);
            ctx.font = '11px system-ui';
            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';
            ctx.fillText(text, 7, 0);
            ctx.restore();
            registerAxisHit(axis, q.x + Math.cos(angle) * 34, q.y + Math.sin(angle) * 34, Math.max(70, text.length *
                7), 22)
        }
        axisLabel('tempo', {
            x: -.5,
            y: -.5,
            z: .5
        }, {
            x: .5,
            y: -.5,
            z: .5
        }, tempoAxisLabel(config.ioiMode));
        axisLabel('dynamics', {
            x: -.5,
            y: -.5,
            z: .5
        }, {
            x: -.5,
            y: .5,
            z: .5
        }, 'DYNAMICS');
        axisLabel(null, {
            x: .5,
            y: -.5,
            z: .5
        }, {
            x: .5,
            y: -.5,
            z: -.5
        }, 'TIME');
        const n = end;
        // Reuse typed buffers across frames. Each visible point is normalized
        // and projected once, then shared by connections, deviations and dots.
        if (projectionCache.capacity < n) {
            const capacity = Math.max(n, projectionCache.capacity ? projectionCache.capacity * 2 : 256);
            projectionCache = {
                capacity,
                x: new Float64Array(capacity),
                y: new Float64Array(capacity),
                scale: new Float64Array(capacity)
            };
        }
        const projectedX = projectionCache.x;
        const projectedY = projectionCache.y;
        const projectedScale = projectionCache.scale;
        const xRange = b.xmax - b.xmin || 1;
        const yRange = b.ymax - b.ymin || 1;
        const xCenter = (b.xmin + b.xmax) / 2;
        const yCenter = (b.ymin + b.ymax) / 2;
        const timeScale = duration || 1;
        for (let i = 0; i < n; i++) {
            const point = series[i];
            const coordX = Math.max(-.5, Math.min(.5, (point.bpm - xCenter) / xRange));
            const coordY = Math.max(-.5, Math.min(.5, (point.db - yCenter) / yRange));
            const coordZ = (duration / 2 - point.t) / timeScale;
            const xr = coordX * cy - coordZ * sy;
            const zr = coordX * sy + coordZ * cy;
            const yr = coordY * cp - zr * sp;
            const z2 = coordY * sp + zr * cp;
            const scale = 3 / (3 + z2 * 1.15);
            projectedX[i] = w / 2 + xr * w * .40 * scale;
            projectedY[i] = h / 2 - yr * h * .40 * scale;
            projectedScale[i] = scale;
        }
        if (config.connectPoints && n > 1) {
            ctx.save();
            ctx.strokeStyle = config.connectionColor;
            ctx.lineWidth = 1;
            for (let i = 1; i < n; i++) {
                const opacity = config.decayOpacity 
                    ? (getPointAlpha(getDecayFactor(i - 1, end, decay, config), config) +
                       getPointAlpha(getDecayFactor(i, end, decay, config), config)) / 2 
                    : 1;
                ctx.globalAlpha = opacity;
                ctx.beginPath();
                ctx.moveTo(projectedX[i - 1], projectedY[i - 1]);
                ctx.lineTo(projectedX[i], projectedY[i]);
                ctx.stroke()
            }
            ctx.restore();
        }
        const showTempoDeviation = config.tempoDeviation,
            showDynamicsDeviation = config.dynamicsDeviation;
        if (showTempoDeviation || showDynamicsDeviation) {
            ctx.save();
            ctx.strokeStyle = 'rgba(130,144,161,.72)';
            ctx.lineWidth = 1;
            for (let i = 0; i < n; i++) {
                const p = series[i];
                if (!Number.isFinite(p.rawBpm) || !Number.isFinite(p.rawDb)) continue;
                const devX = Math.max(-.5, Math.min(.5, ((showTempoDeviation ? p.rawBpm : p.bpm) - xCenter) / xRange));
                const devY = Math.max(-.5, Math.min(.5, ((showDynamicsDeviation ? p.rawDb : p.db) - yCenter) / yRange));
                const zr = devX * sy + ((duration / 2 - p.t) / timeScale) * cy;
                const xr = devX * cy - ((duration / 2 - p.t) / timeScale) * sy;
                const yr = devY * cp - zr * sp;
                const devZ = devY * sp + zr * cp;
                const devScale = 3 / (3 + devZ * 1.15);
                const devScreenX = w / 2 + xr * w * .40 * devScale;
                const devScreenY = h / 2 - yr * h * .40 * devScale;
                if (Math.hypot(devScreenX - projectedX[i], devScreenY - projectedY[i]) < .5) continue;
                const pointAlpha = getPointAlpha(getDecayFactor(i, end, decay, config), config);
                ctx.globalAlpha = .72 * pointAlpha;
                ctx.beginPath();
                ctx.moveTo(projectedX[i], projectedY[i]);
                ctx.lineTo(devScreenX, devScreenY);
                ctx.stroke();
            }
            ctx.restore();
        }
        for (let i = 0; i < n; i++) {
            const factor = getDecayFactor(i, n, decay, config);
            const r = getPointRadius(factor, config) * projectedScale[i];
            const pointAlpha = getPointAlpha(factor, config, true);
            ctx.globalAlpha = pointAlpha;
            ctx.beginPath();
            ctx.fillStyle = getPointColor(factor, config, pointStyleBase);
            ctx.arc(projectedX[i], projectedY[i], Math.max(1, r), 0, Math.PI * 2);
            ctx.fill();
            if (config.dataPointBorders && i < n - 1) {
                ctx.strokeStyle = COLORS.pointBorder;
                ctx.lineWidth = .5;
                ctx.stroke();
            }
            ctx.globalAlpha = 1;
        }
        if (end) {
            const markerIndex = end - 1;
            ctx.beginPath();
            ctx.fillStyle = COLORS.accent;
            ctx.arc(projectedX[markerIndex], projectedY[markerIndex],
                Math.max(6, config.pointSize + 0.5) * projectedScale[markerIndex], 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = COLORS.pointBorder;
            ctx.lineWidth = 2;
            ctx.stroke()
        }
        ctx.fillStyle = COLORS.muted;
        ctx.font = '11px system-ui';
        ctx.textAlign = 'left';
        ctx.fillText('Drag to rotate', 18, h - 16)
    }

    function stopPlayback() {
        playing = false;
        starting = false;
        playRequest++;
        if (rafId) cancelAnimationFrame(rafId);
        rafId = 0;
        if (audio && !audio.paused) audio.pause();
        $('playBtn').textContent = '▶';
        $('playBtn').setAttribute('aria-label', 'Play');
        $('playBtn').title = 'Play'
    }

    function tick(now) {
        if (!playing) return;
        if (audio && audioReady && !audioEnded && !audio.paused) {
            // Keep audio as the reference clock; shift only the visualization timeline.
            playhead = Math.min(duration, Math.max(0, audio.currentTime - playbackOffsetMs / 1000))
            lastFrame = now;
        } else {
            if (!lastFrame) lastFrame = now;
            const dt = Math.min(.1, (now - lastFrame) / 1000);
            lastFrame = now;
            playhead = Math.min(duration, playhead + dt)
        }
        $('scrub').value = duration ? playhead / duration * 1000 : 0;
        updateClock();
        draw();
        if (playhead >= duration) {
            stopPlayback();
            $('playBtn').textContent = '▶';
            $('playBtn').setAttribute('aria-label', 'Play');
            $('playBtn').title = 'Play';
            return
        }
        rafId = requestAnimationFrame(tick)
    }
    async function togglePlay() {
        if (starting) {
            stopPlayback();
            return
        }
        if (!series.length) {
            message('Load both timing and dynamics data first.');
            return
        }
        if (playing) {
            stopPlayback();
            return
        }
        if (playhead >= duration) playhead = 0;
        const request = ++playRequest;
        starting = true;
        $('playBtn').textContent = '▶';
        $('playBtn').setAttribute('aria-label', 'Play');
        $('playBtn').title = 'Play';
        if (audio) {
            try {
                if (!audioReady) {
                    await new Promise((resolve, reject) => {
                        const media = audio,
                            ok = () => {
                                cleanup();
                                if (media === audio && media.readyState >= 4) {
                                    audioReady = true;
                                    resolve()
                                } else if (media !== audio) reject(Error('Audio selection changed'))
                            },
                            bad = () => {
                                cleanup();
                                reject(Error('Audio could not be prepared'))
                            },
                            cleanup = () => {
                                media.removeEventListener('canplaythrough', ok);
                                media.removeEventListener('error', bad)
                            };
                        media.addEventListener('canplaythrough', ok, {
                            once: true
                        });
                        media.addEventListener('error', bad, {
                            once: true
                        });
                        if (media.readyState >= 4) ok()
                    })
                }
                if (request !== playRequest) return;
                // Do not seek audio to compensate for the offset: the audio clock
                // remains unchanged, and the offset is applied only in tick().
                audioEnded = !Number.isFinite(audio.duration) || audio.currentTime >= audio.duration;
                await (audioEnded ? Promise.resolve() : audio.play());
                if (request !== playRequest) {
                    audio.pause();
                    return
                }
                if (!audioEnded) playhead = Math.min(duration, Math.max(0,
                    audio.currentTime - playbackOffsetMs / 1000))
            } catch (err) {
                if (request !== playRequest) return;
                starting = false;
                message('Audio playback could not start. Check the file format or try again.');
                $('playBtn').textContent = '▶';
                $('playBtn').setAttribute('aria-label', 'Play');
                $('playBtn').title = 'Play';
                return
            }
        }
        if (request !== playRequest) return;
        starting = false;
        playing = true;
        lastFrame = 0;
        $('playBtn').textContent = 'Ⅱ';
        $('playBtn').setAttribute('aria-label', 'Pause');
        $('playBtn').title = 'Pause';
        rafId = requestAnimationFrame(tick)
    }
    $('timingBtn').addEventListener('click', () => $('timingFile').click());
    $('timingFile').addEventListener('change', e => {
        handleTimingFile(e.target.files[0]);
        e.target.value = ''
    });
    $('dynamicsBtn').addEventListener('click', () => $('dynamicsFile').click());
    $('dynamicsFile').addEventListener('change', e => {
        handleDynamicsFile(e.target.files[0]);
        e.target.value = ''
    });

    document.querySelectorAll('[data-axis][data-mode]').forEach(b => b.addEventListener('click', () => setAxisMode(b
        .dataset.axis, b.dataset.mode)));
    for (const [axis, minId, maxId] of [
            ['tempo', 'tempoMin', 'tempoMax'],
            ['dynamics', 'dynamicsMin', 'dynamicsMax']
        ]) {
        $(minId).addEventListener('change', () => updateAxisRange(axis));
        $(maxId).addEventListener('change', () => updateAxisRange(axis));
    }
    document.addEventListener('pointerdown', e => {
        if (!e.target.closest('.axis-popover') && !e.target.closest('.axis-popover')) {
            $('tempoPopover').classList.remove('open');
            $('dynamicsPopover').classList.remove('open')
        }
    });

    // Global keyboard shortcuts: Escape dismisses transient UI; Space controls playback.
    document.addEventListener('keydown', e => {
        if (e.key === 'Escape') {
            const tempoPopover = $('tempoPopover');
            const dynamicsPopover = $('dynamicsPopover');
            const hasOpenAxisPopover = tempoPopover.classList.contains('open') ||
                dynamicsPopover.classList.contains('open');

            if (hasOpenAxisPopover) {
                tempoPopover.classList.remove('open');
                dynamicsPopover.classList.remove('open');
                e.preventDefault();
            } else if (exportModal.classList.contains('open')) {
                closeExportDialog();
                e.preventDefault();
            } else {
                const notice = $('notice');
                if (notice.classList.contains('show')) {
                    notice.classList.remove('show');
                    clearTimeout(noticeTimer);
                    noticeTimer = null;
                    e.preventDefault();
                }
            }
            return;
        }

        // Space is reserved for playback and must never activate a focused button.
        if (e.code === 'Space' || e.key === ' ') {
            e.preventDefault();
            if (!e.repeat && series.length > 0) togglePlay();
        }
    }, true);

    let smoothingSyncEnabled = readStore(safeStore('localStorage'), 'pw.smoothingSync', 'false') === 'true';
    $('smoothingSync').setAttribute('aria-pressed', String(smoothingSyncEnabled));
    $('smoothingSync').classList.toggle('active', smoothingSyncEnabled);

    function setSmoothingValue(id, value) {
        const input = $(id);
        const outputId = id === 'smoothTempo' ? 'smoothTempoVal' : 'smoothDynVal';
        const normalized = Math.max(Number(input.min), Math.min(Number(input.max),
            Math.round(value * 10) / 10));
        input.value = normalized.toFixed(1);
        $(outputId).textContent = normalized.toFixed(1) + ' s';
        writeStore(safeStore('sessionStorage'),
            id === 'smoothTempo' ? 'pw.smoothTempo' : 'pw.smoothDyn', input.value);
    }

    for (const [id, out, otherId] of [
            ['smoothTempo', 'smoothTempoVal', 'smoothDyn'],
            ['smoothDyn', 'smoothDynVal', 'smoothTempo']
        ]) $(id).addEventListener('input', () => {
        const value = Number($(id).value);
        $(out).textContent = value.toFixed(1) + ' s';
        writeStore(safeStore('sessionStorage'),
            id === 'smoothTempo' ? 'pw.smoothTempo' : 'pw.smoothDyn', $(id).value);

        if (smoothingSyncEnabled) {
            setSmoothingValue(otherId, value);
        }
        scheduleRebuild();
    });

    $('smoothingSync').addEventListener('click', () => {
        smoothingSyncEnabled = !smoothingSyncEnabled;
        writeStore(safeStore('localStorage'), 'pw.smoothingSync', smoothingSyncEnabled);
        if (smoothingSyncEnabled) {
            const average = (Number($('smoothTempo').value) + Number($('smoothDyn').value)) / 2;
            setSmoothingValue('smoothTempo', average);
            setSmoothingValue('smoothDyn', average);
            rebuild();
        }
        $('smoothingSync').setAttribute('aria-pressed', String(smoothingSyncEnabled));
        $('smoothingSync').classList.toggle('active', smoothingSyncEnabled);
    });
    $('tapValue').addEventListener('change', () => {
        const rhythmicValue = +$('tapValue').value;
        timing = timing.map(p => ({
            ...p,
            bpm: rhythmicValue === 0 ? p.dt : 60 / p.dt * rhythmicValue
        }));
        syncAxisInputs();
        rebuild();
    });
    $('mode2d').addEventListener('click', () => setMode('2d'));
    $('mode3d').addEventListener('click', () => setMode('3d'));
    $('playBtn').addEventListener('click', togglePlay);
    $('scrub').addEventListener('input', () => {
        playhead = duration * (+$('scrub').value / 1000);
        if (audio && audioReady && Number.isFinite(audio.duration) && audio.duration > 0) {
            const audioPosition = playhead + playbackOffsetMs / 1000;
            audio.currentTime = Math.min(audio.duration, Math.max(0, audioPosition));
            audioEnded = audio.currentTime >= audio.duration;
        }
        updateClock();
        draw()
    });
    function stateValueForDrag(axis) {
        if (!axisRangeDrag || axisRangeDrag.axis !== axis) return null;
        const range = manualRanges[axis];
        return axisRangeDrag.selectedLimit === 'min' ? range.min : range.max;
    }

    function isPointerInsideCanvas(event) {
        const rect = canvas.getBoundingClientRect();
        return (
            event.clientX >= rect.left &&
            event.clientX <= rect.right &&
            event.clientY >= rect.top &&
            event.clientY <= rect.bottom
        );
    }

    function beginAxisRangeDrag(axis, selectionValue, referenceValue, e) {
        if (mode !== '2d' || !Number.isFinite(selectionValue) || !Number.isFinite(referenceValue)) return;
        const current = bounds(),
            min = axis === 'tempo' ? current.xmin : current.ymin,
            max = axis === 'tempo' ? current.xmax : current.ymax,
            midpoint = (min + max) / 2,
            selectedLimit = selectionValue > midpoint ? 'max' : selectionValue < midpoint ? 'min' : null;
        if (!selectedLimit) return;
        const { pad, pw, ph } = get2DLayout(canvas.clientWidth, canvas.clientHeight),
            rect = canvas.getBoundingClientRect(),
            pointerX = e.clientX - rect.left,
            pointerY = e.clientY - rect.top,
            startQ = axis === 'tempo'
                ? (pointerX - pad.l) / pw
                : (pad.t + ph - pointerY) / ph;
        if (axisModes[axis] !== 'manual') {
            manualRanges[axis] = { min, max };
            axisModes[axis] = 'manual';
            syncAxisInputs();
        }
        axisRangeDrag = {
            axis,
            selectedLimit,
            referenceValue,
            startX: e.clientX,
            startY: e.clientY,
            startQ,
            plotWidth: pw,
            plotHeight: ph,
            startRange: { min, max }
        };
        axisLabelLayer.classList.add('dragging');
        axisLabelLayer.setPointerCapture(e.pointerId);
        e.preventDefault();
        draw();
    }

    axisLabelLayer.addEventListener('pointermove', e => {
        if (mode !== '2d') return;
        if (axisRangeDrag) {
            const state = axisRangeDrag,
                minGap = 0.1,
                epsilon = 1e-6,
                qRaw = state.axis === 'tempo'
                    ? state.startQ + (e.clientX - state.startX) / state.plotWidth
                    : state.startQ - (e.clientY - state.startY) / state.plotHeight,
                q = Math.max(epsilon, Math.min(1 - epsilon, qRaw)),
                fixedMin = state.startRange.min,
                fixedMax = state.startRange.max;
            // Solve the axis mapping directly so the original reference value
            // remains under the pointer throughout the drag.
            let next = state.selectedLimit === 'max'
                ? fixedMin + (state.referenceValue - fixedMin) / q
                : (state.referenceValue - q * fixedMax) / (1 - q);
            if (state.axis === 'tempo' && state.selectedLimit === 'min') next = Math.max(0, next);
            if (state.selectedLimit === 'min') next = Math.min(next, fixedMax - minGap);
            else next = Math.max(next, fixedMin + minGap);
            manualRanges[state.axis] = {
                min: state.selectedLimit === 'min' ? next : fixedMin,
                max: state.selectedLimit === 'max' ? next : fixedMax
            };
            syncAxisInputs();
            draw();
            updateFloatingAxisLabel(state.axis, e.clientX, e.clientY, state.referenceValue);
            const canvasRect = canvas.getBoundingClientRect();
            updateCoordinateGuides(
                e.clientX - canvasRect.left,
                e.clientY - canvasRect.top,
                state.axis === 'tempo',
                state.axis === 'dynamics',
                false
            );
            return;
        }
        const target = e.target.closest('[data-axis]');
        const rect = axisLabelLayer.getBoundingClientRect();
        let axis = target?.dataset.axis || null;
        if (!axis) {
            const x = e.clientX - rect.left, y = e.clientY - rect.top;
            const { pad, pw, ph } = get2DLayout(canvas.clientWidth, canvas.clientHeight);
            if (x >= pad.l && x <= pad.l + pw &&
                y >= pad.t + ph + 5 && y <= pad.t + ph + 23) axis = 'tempo';
            else if (x >= 30 && x <= pad.l - 18 && y >= pad.t && y <= pad.t + ph) axis = 'dynamics';
        }
        if (axis) {
            updateFloatingAxisLabel(axis, e.clientX, e.clientY);
            const canvasRect = canvas.getBoundingClientRect();
            const px = e.clientX - canvasRect.left;
            const py = e.clientY - canvasRect.top;
            updateCoordinateGuides(px, py, axis === 'tempo', axis === 'dynamics', false);
        } else {
            hideFloatingAxisLabel();
            hideCoordinateGuides();
        }
    });

    axisLabelLayer.addEventListener('pointerdown', e => {
        if (mode !== '2d') return;
        const tick = e.target.closest('.axis-tick-label'),
            zone = e.target.closest('.axis-hover-zone'),
            axis = tick?.dataset.axis || zone?.dataset.axis;
        if (!axis) return;
        const selectionValue = tick ? Number(tick.dataset.value) : valueAtAxisPointer(axis, e.clientX, e.clientY),
            referenceValue = valueAtAxisPointer(axis, e.clientX, e.clientY);
        beginAxisRangeDrag(axis, selectionValue, referenceValue, e);
    });

    function finishAxisRangeDrag(e) {
        if (!axisRangeDrag) return;
        axisRangeDrag = null;
        axisLabelLayer.classList.remove('dragging');
        if (axisLabelLayer.hasPointerCapture(e.pointerId)) axisLabelLayer.releasePointerCapture(e.pointerId);
        syncAxisInputs();
        draw();
    }
    
    axisLabelLayer.addEventListener('pointerup', finishAxisRangeDrag);
    axisLabelLayer.addEventListener('pointercancel', finishAxisRangeDrag);
    axisLabelLayer.addEventListener('pointerleave', e => {
        if (!axisRangeDrag && !axisLabelLayer.contains(e.relatedTarget)) hideFloatingAxisLabel();
    });

    canvas.addEventListener('pointermove', e => {
        if (drag) return;
        const r = canvas.getBoundingClientRect(),
            x = e.clientX - r.left,
            y = e.clientY - r.top;
        const hit = axisHitBoxes.find(b => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h);
        const next = hit?.axis || null;
        const { pad, pw, ph } = get2DLayout(canvas.clientWidth, canvas.clientHeight);
        const inPlot = mode === '2d' && x >= pad.l && x <= pad.l + pw &&
            y >= pad.t && y <= pad.t + ph;
        if (next !== axisHover) {
            axisHover = next;
            canvas.style.cursor = next ? 'pointer' : (mode === '3d' ? 'grab' : (inPlot ? 'crosshair' : 'default'));
            draw();
        } else if (mode === '2d') {
            canvas.style.cursor = next ? 'pointer' : (inPlot ? 'crosshair' : 'default');
        }
        if (inPlot && !next) {
            updateCoordinateGuides(x, y, true, true, true);
        } else if (!axisLabelLayer.contains(e.target)) {
            hideCoordinateGuides();
        }
    });

    function pointerOutOfCanvasHandler(event) {
        if (!isPointerInsideCanvas(event)) {
            if (!axisRangeDrag) hideCoordinateGuides();
            if (mode === '2d' && !axisRangeDrag) canvas.style.cursor = 'default';
        }
    }
    canvas.addEventListener('pointerleave', pointerOutOfCanvasHandler);
    window.addEventListener('pointerleave', pointerOutOfCanvasHandler);
    $('stage').addEventListener('pointerleave', pointerOutOfCanvasHandler);
    $('sidebar').addEventListener('pointerenter', pointerOutOfCanvasHandler);

    canvas.addEventListener('click', e => {
        const r = canvas.getBoundingClientRect(),
            x = e.clientX - r.left,
            y = e.clientY - r.top;
        const hit = axisHitBoxes.find(b => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h);
        if (hit?.axis) openAxisPopover(hit.axis)
    });
    canvas.addEventListener('pointerdown', e => {
        if (mode !== '3d') return;
        const r = canvas.getBoundingClientRect(),
            x = e.clientX - r.left,
            y = e.clientY - r.top;
        if (axisHitBoxes.some(b => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h)) return;
        drag = {
            x: e.clientX,
            y: e.clientY
        };
        canvas.setPointerCapture(e.pointerId);
        canvas.classList.add('dragging')
    });
    canvas.addEventListener('pointermove', e => {
        if (!drag) return;
        yaw += (e.clientX - drag.x) * .008;
        pitch = Math.max(-1.35, Math.min(1.35, pitch - (e.clientY - drag.y) * .008));
        drag = {
            x: e.clientX,
            y: e.clientY
        };
        draw()
    });

    function endDrag() {
        drag = null;
        canvas.classList.remove('dragging')
    }
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);
    canvas.addEventListener('wheel', e => {
        if (mode !== '3d') return;
        e.preventDefault();
        const slider = $('pointSize');
        const current = +$('pointSize').value;
        const factor = e.deltaY > 0 ? .92 : 1.08;
        const stepped = Math.round((current * factor - 5) / .2) * .2 + 5;
        const next = Math.max(5, Math.min(30, Number(stepped.toFixed(1))));
        if (next === current) return;
        slider.value = String(next);
        $('pointSizeVal').textContent = next.toFixed(1);
        writeStore(safeStore('localStorage'), 'pw.pointSize', slider.value);
        draw();
    }, {
        passive: false
    });
    $('pointSize').addEventListener('input', () => {
        $('pointSizeVal').textContent = (+$('pointSize').value).toFixed(1);
        writeStore(safeStore('localStorage'), 'pw.pointSize', $('pointSize').value);
        draw()
    });
    for (const id of ['decaySize', 'decayOpacity', 'decaySaturation']) $(id).addEventListener('change', () => {
        writeStore(safeStore('localStorage'), 'pw.' + id, $(id).checked);
        draw()
    });
    document.querySelectorAll('[data-decay-level]').forEach(button => {
        button.addEventListener('click', () => {
            $('decayLevel').value = button.dataset.decayLevel;
            updateDecayLevelSwitch();
            writeStore(safeStore('localStorage'), 'pw.decayLevel', $('decayLevel').value);
            draw();
        });
    });
    $('pointColor').addEventListener('input', () => {
        writeStore(safeStore('localStorage'), 'pw.pointColor', $('pointColor').value);
        draw()
    });
    $('dataPointBorders').addEventListener('change', () => {
        writeStore(safeStore('localStorage'), 'pw.dataPointBorders', $('dataPointBorders').checked);
        draw();
    });
    function applyPlaybackOffset(previousOffsetMs) {
        if (audio && audioReady && Number.isFinite(audio.duration)) {
            const wasAtEnd = duration > 0 && playhead >= duration - 0.001;
            const audioClockIsActive = playing && !audioEnded && !audio.paused;

            // Only read audio.currentTime while playback is actually running.
            // Before the first Play or scrub action, the audio element is still
            // at time zero even though rebuild() intentionally places the
            // visualization cursor at the end of the loaded data.
            const requestedPlayhead = audioClockIsActive
                ? audio.currentTime - playbackOffsetMs / 1000
                : playhead + (previousOffsetMs - playbackOffsetMs) / 1000;

            // Preserve an existing end position and clamp all other positions.
            // This prevents the initial offset adjustment from replacing the
            // data-end cursor with the audio element's untouched zero position.
            playhead = wasAtEnd || requestedPlayhead >= duration
                ? duration
                : Math.max(0, requestedPlayhead);

            updateClock();
            $('scrub').value = duration ? playhead / duration * 1000 : 0;
        }
        draw();
    }

    $('playbackOffset').addEventListener('input', () => {
        const previousOffsetMs = playbackOffsetMs;
        const sliderValue = Number($('playbackOffset').value) || 0;
        playbackOffsetMs = Math.max(-1000, Math.min(1000, Math.round(
            sliderValue == 0 ? 0 :
            sliderValue > 0 ? Math.pow(2, sliderValue) : 
            -Math.pow(2, -sliderValue)
        )));
        $('playbackOffsetVal').textContent = `${playbackOffsetMs} ms`;
        writeStore(safeStore('localStorage'), 'pw.playbackOffsetMs', playbackOffsetMs);
        applyPlaybackOffset(previousOffsetMs);
    });
    $('playbackOffsetReset').addEventListener('click', () => {
        const previousOffsetMs = playbackOffsetMs;
        playbackOffsetMs = 0;
        $('playbackOffset').value = '0';
        $('playbackOffsetVal').textContent = '0 ms';
        writeStore(safeStore('localStorage'), 'pw.playbackOffsetMs', 0);
        applyPlaybackOffset(previousOffsetMs);
    });
    $('connectPoints').addEventListener('change', () => {
        writeStore(safeStore('localStorage'), 'pw.connectPoints', $('connectPoints').checked);
        draw();
    });
    function bindDeviationToggle(id, storageKey) {
        const button = $(id);
        button.addEventListener('click', () => {
            const enabled = button.getAttribute('aria-pressed') !== 'true';
            button.setAttribute('aria-pressed', String(enabled));
            writeStore(safeStore('sessionStorage'), storageKey, enabled);
            draw();
        });
    }
    bindDeviationToggle('tempoDeviation', 'pw.tempoDeviation');
    bindDeviationToggle('dynamicsDeviation', 'pw.dynamicsDeviation');
    const app = $('app');
    const sidebarScrollContainer = $('sidebarScrollContainer');
    const sidebarContent = $('sidebarContent');

    function updateSidebarScrollShadows() {
        if (!sidebarScrollContainer || !sidebarContent) return;

        const atTop = sidebarContent.scrollTop <= 1;
        const atBottom = sidebarContent.scrollTop + sidebarContent.clientHeight >=
            sidebarContent.scrollHeight - 1;

        sidebarScrollContainer.classList.toggle('has-scroll-top', !atTop);
        sidebarScrollContainer.classList.toggle('has-scroll-bottom', !atBottom);
    }

    sidebarContent.addEventListener('scroll', updateSidebarScrollShadows, {
        passive: true
    });
    window.addEventListener('resize', updateSidebarScrollShadows);

    // Recalculate when the sidebar's available height or its content changes.
    if ('ResizeObserver' in window) {
        const sidebarResizeObserver = new ResizeObserver(updateSidebarScrollShadows);
        sidebarResizeObserver.observe(sidebarScrollContainer);
        sidebarResizeObserver.observe(sidebarContent);
    }
    if ('MutationObserver' in window) {
        const sidebarMutationObserver = new MutationObserver(updateSidebarScrollShadows);
        sidebarMutationObserver.observe(sidebarContent, {
            childList: true,
            subtree: true,
            characterData: true
        });
    }
    requestAnimationFrame(updateSidebarScrollShadows);

    const sidebarIsMobile = () => window.matchMedia('(max-width:760px)').matches;

    function refreshLayout() {
        requestAnimationFrame(() => resize())
    }

    function closeMobileSidebar() {
        app.classList.remove('mobile-sidebar-open')
    }

    function toggleSidebar() {
        if (sidebarIsMobile()) {
            app.classList.toggle('mobile-sidebar-open')
        } else {
            app.classList.toggle('sidebar-collapsed');
            writeStore(safeStore('localStorage'), 'pw.sidebarCollapsed', app.classList.contains(
                'sidebar-collapsed'))
        }
        refreshLayout()
    }
    if (readStore(safeStore('localStorage'), 'pw.sidebarCollapsed') === 'true' && !sidebarIsMobile()) app.classList
        .add('sidebar-collapsed');
    $('sidebarToggle').addEventListener('click', () => {
        if (sidebarIsMobile()) closeMobileSidebar();
        else toggleSidebar();
        refreshLayout()
    });
    $('sidebarOpen').addEventListener('click', toggleSidebar);
    $('sidebarMobileToggle').addEventListener('click', toggleSidebar);
    $('sidebarBackdrop').addEventListener('click', () => {
        closeMobileSidebar();
        refreshLayout()
    });
    window.addEventListener('resize', () => {
        if (!sidebarIsMobile()) closeMobileSidebar();
        refreshLayout()
    });
    $('themeLight').addEventListener('click', () => {
        applyTheme('light');
        draw()
    });
    $('themeDark').addEventListener('click', () => {
        applyTheme('dark');
        draw()
    });
    $('highContrast').addEventListener('change', () => {
        applyHighContrast($('highContrast').checked);
        draw()
    });

    // Image export uses the existing drawing routines with a separate off-screen canvas.
    const exportModal = $('exportModal'),
        exportWidth = $('exportWidth'),
        exportHeight = $('exportHeight'),
        exportLockRatio = $('exportLockRatio'),
        exportTheme = $('exportTheme'),
        exportTransparent = $('exportTransparent'),
        exportScale = $('exportScale'),
        exportPreset = $('exportPreset');

    const EXPORT_PRESETS = {
        fhd1x1: {width: 1920, height: 1920, ratio: 1 },
        fhd4x3: { width: 1920, height: 1440, ratio: 4/3 },
        uhd1x1: { width: 4000, height: 4000, ratio: 1/1 },
        uhd4x3: { width: 4000, height: 3000, ratio: 4/3 },
    };

    function currentStageRatio() {
        const width = Math.max(1, canvas.clientWidth),
            height = Math.max(1, canvas.clientHeight);
        return width / height;
    }

    function exportRatio() {
        const preset = EXPORT_PRESETS[exportPreset.value];
        if (preset) return preset.ratio;
        const width = Number(exportWidth.value),
            height = Number(exportHeight.value);
        return Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0
            ? width / height
            : currentStageRatio();
    }

    function updateExportDimensions(changed, ratio = exportRatio()) {
        if (!exportLockRatio.checked) return;
        if (changed === 'width') {
            const width = Number(exportWidth.value);
            if (Number.isFinite(width) && width > 0) exportHeight.value = String(Math.round(width / ratio));
        } else {
            const height = Number(exportHeight.value);
            if (Number.isFinite(height) && height > 0) exportWidth.value = String(Math.round(height * ratio));
        }
    }

    function matchExportPreset() {
        const width = Number(exportWidth.value),
            height = Number(exportHeight.value);
        const match = Object.entries(EXPORT_PRESETS).find(([, preset]) =>
            width === preset.width && height === preset.height);
        exportPreset.value = match ? match[0] : 'custom';
    }

    function applyExportPreset(name) {
        const preset = EXPORT_PRESETS[name];
        if (!preset) return;
        exportWidth.value = String(preset.width);
        exportHeight.value = String(preset.height);
        exportLockRatio.checked = true;
        saveExportSettings();
    }

    function updateExportButtonState() {
        const ready = timing.length > 0 && dynamics.length > 0;
        $('exportImageBtn').disabled = !ready;
        $('exportVideoBtn').disabled = !ready;
        $('exportVideoBtn').title = ready
            ? 'Export the current performance as a video'
            : 'Load both tapping and dynamics data to enable video export';
        $('exportImageBtn').title = ready
            ? 'Export the current visualization'
            : 'Load both tapping and dynamics data to enable image export';
    }

    function setExportError(text = '') {
        const error = $('exportError');
        error.textContent = text;
        error.hidden = !text;
    }

    const EXPORT_SETTINGS_KEY = 'pw.exportSettings';

    function readExportSettings() {
        try {
            const saved = JSON.parse(readStore(safeStore('localStorage'), EXPORT_SETTINGS_KEY, '{}'));
            return saved && typeof saved === 'object' ? saved : {};
        } catch {
            return {};
        }
    }

    function saveExportSettings() {
        const settings = {
            ...readExportSettings(),
            preset: exportPreset.value,
            width: exportWidth.value,
            height: exportHeight.value,
            lockRatio: exportLockRatio.checked,
            scale: exportScale.value,
            theme: exportTheme.value,
            transparent: exportTransparent.checked
        };
        writeStore(safeStore('localStorage'), EXPORT_SETTINGS_KEY, JSON.stringify(settings));
    }

    function saveVideoExportSettings() {
        const settings = {
            ...readExportSettings(),
            videoPreset: $('videoPreset').value,
            videoFps: $('videoFps').value,
            videoCompression: $('videoCompression').value,
            scale: $('videoScale').value,
            theme: $('videoTheme').value,
            videoIncludeAudio: $('videoIncludeAudio').checked
        };
        writeStore(safeStore('localStorage'), EXPORT_SETTINGS_KEY, JSON.stringify(settings));
    }

    function updateExportScaleLabel() {
        $('exportScaleValue').textContent = `${exportScale.value}%`;
    }

    function openExportDialog() {
        const ratio = currentStageRatio(),
            defaults = { width: 2400, height: Math.max(1, Math.round(2400 / ratio)) },
            saved = readExportSettings();
        exportWidth.value = String(saved.width ?? defaults.width);
        exportHeight.value = String(saved.height ?? defaults.height);
        const hasSavedDimensions = saved.width !== undefined || saved.height !== undefined,
            savedPreset = Object.hasOwn(EXPORT_PRESETS, saved.preset)
                ? saved.preset
                : hasSavedDimensions ? 'custom' : 'fhd4x3';
        exportPreset.value = savedPreset;
        if (savedPreset !== 'custom') {
            const preset = EXPORT_PRESETS[savedPreset];
            if (saved.width === undefined && saved.height === undefined) {
                exportWidth.value = String(preset.width);
                exportHeight.value = String(preset.height);
            } else if (Number(exportWidth.value) !== preset.width || Number(exportHeight.value) !== preset.height) {
                exportPreset.value = 'custom';
            }
        }
        exportTheme.value = saved.theme === 'light' ? 'light' :
            saved.theme === 'dark' ? 'dark' :
            (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');
        exportTransparent.checked = saved.transparent === true || saved.transparent === 'true';
        exportLockRatio.checked = saved.lockRatio === undefined ? true :
            saved.lockRatio === true || saved.lockRatio === 'true';
        exportScale.value = String(Math.max(50, Math.min(300, Number(saved.scale) || 100)));
        updateExportScaleLabel();
        setExportError();
        exportModal.classList.add('open');
        exportWidth.focus();
        exportWidth.select();
    }


    function closeExportDialog() {
        exportModal.classList.remove('open');
        $('exportImageBtn').focus();
    }

    const VIDEO_PRESETS = {
        '720sq': { width: 720, height: 720 },
        '72043': { width: 960, height: 720 },
        '1080sq': { width: 1080, height: 1080 },
        '108043': { width: 1440, height: 1080 },
        '2160sq': { width: 2160, height: 2160 },
        '216043': { width: 2880, height: 2160 }
    };
    let activeVideoExport = null;

    function setVideoExportError(text = '') {
        const error = $('videoExportError');
        error.textContent = text;
        error.hidden = !text;
    }

    function openVideoExportDialog() {
        const saved = readExportSettings();
        $('videoTheme').value = saved.theme === 'light' || saved.theme === 'dark'
            ? saved.theme : (document.documentElement.dataset.theme === 'light' ? 'light' : 'dark');
        $('videoScale').value = String(Math.max(50, Math.min(300, Number(saved.scale) || 100)));
        $('videoScaleValue').textContent = `${$('videoScale').value}%`;
        $('videoFps').value = ['24', '30', '60'].includes(String(saved.videoFps)) ? String(saved.videoFps) : '30';
        $('videoPreset').value = Object.hasOwn(VIDEO_PRESETS, saved.videoPreset) ? saved.videoPreset : '1080sq';
        $('videoCompression').value = ['high', 'medium', 'low'].includes(saved.videoCompression) ? saved.videoCompression : 'high';
        $('videoIncludeAudio').disabled = !audio || !audioReady;
        $('videoIncludeAudio').checked = saved.videoIncludeAudio === undefined ? !!audio && audioReady :
            (saved.videoIncludeAudio === true || saved.videoIncludeAudio === 'true');
        if (!$('videoIncludeAudio').disabled) $('videoIncludeAudio').checked = !!$('videoIncludeAudio').checked;
        setVideoExportError();
        $('videoExportModal').classList.add('open');
        $('videoPreset').focus();
    }

    function closeVideoExportDialog() {
        $('videoExportModal').classList.remove('open');
        $('exportVideoBtn').focus();
    }

    function formatVideoClock(seconds) {
        const value = Math.max(0, Math.floor(seconds || 0));
        return `${String(Math.floor(value / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`;
    }

    function updateVideoProgress(done, total, startedAt) {
        const ratio = total ? Math.min(0.99, done / total * 0.99) : 0,
            elapsed = (performance.now() - startedAt) / 1000,
            remaining = done > 0 ? elapsed / done * (total - done) : 0;
        $('videoProgressTrack').classList.remove('indeterminate');
        $('videoProgressBar').style.width = `${(ratio * 100).toFixed(1)}%`;
        $('videoProgressPercent').textContent = `${Math.floor(ratio * 100)}%`;
        $('videoProgressFrames').textContent = `${done.toLocaleString()} / ${total.toLocaleString()} frames`;
        $('videoProgressElapsed').textContent = `Elapsed: ${formatVideoClock(elapsed)}`;
        $('videoProgressRemaining').textContent = done >= total
            ? 'Preparing final output…' : `Remaining: ${formatVideoClock(remaining)}`;
    }

    function setVideoProgressStage(label, startedAt) {
        const elapsed = (performance.now() - startedAt) / 1000;
        $('videoProgressTrack').classList.add('indeterminate');
        $('videoProgressBar').style.width = '35%';
        $('videoProgressPercent').textContent = '99%';
        $('videoProgressElapsed').textContent = `Elapsed: ${formatVideoClock(elapsed)}`;
        $('videoProgressRemaining').textContent = label;
    }

    function completeVideoProgress(startedAt) {
        const elapsed = (performance.now() - startedAt) / 1000;
        $('videoProgressTrack').classList.remove('indeterminate');
        $('videoProgressBar').style.width = '100%';
        $('videoProgressPercent').textContent = '100%';
        $('videoProgressElapsed').textContent = `Elapsed: ${formatVideoClock(elapsed)}`;
        $('videoProgressRemaining').textContent = 'Complete';
    }

    function paintVideoBackground(targetContext, width, height, stageA, stageB) {
        targetContext.save();
        targetContext.globalCompositeOperation = 'destination-over';
        targetContext.setTransform(1, 0, 0, 1, 0, 0);
        targetContext.translate(width / 2, height * .45);
        targetContext.scale(width * .68, height * .68);
        const gradient = targetContext.createRadialGradient(0, 0, 0, 0, 0, 1);
        gradient.addColorStop(0, stageA);
        gradient.addColorStop(1, stageB);
        targetContext.fillStyle = gradient;
        targetContext.fillRect(-1 / 1.36, -.45 / .68, 1 / .68, 1 / .68);
        targetContext.restore();
    }

    function renderVideoFrame(targetCanvas, targetContext, width, height, timestamp, settings, renderState) {
        const previousContext = ctx,
            previousTheme = document.documentElement.dataset.theme,
            previousContrast = document.documentElement.dataset.contrast,
            previousColors = { ...COLORS },
            previousAxisHover = axisHover,
            previousExportRendering = exportRendering,
            previousPlayhead = playhead;
        try {
            document.documentElement.dataset.theme = settings.theme;
            document.documentElement.dataset.contrast = 'high';
            const computed = getComputedStyle(document.documentElement),
                stageA = computed.getPropertyValue('--stage-a').trim(),
                stageB = computed.getPropertyValue('--stage-b').trim(),
                screenWidth = Math.max(1, canvas.clientWidth),
                screenHeight = Math.max(1, canvas.clientHeight),
                automaticScale = Math.sqrt((width * height) / (screenWidth * screenHeight)),
                effectiveScale = automaticScale * settings.scale,
                logicalWidth = width / effectiveScale,
                logicalHeight = height / effectiveScale;
            ctx = targetContext;
            targetContext.setTransform(effectiveScale, 0, 0, effectiveScale, 0, 0);
            playhead = timestamp;
            axisHover = null;
            exportRendering = true;
            draw(logicalWidth, logicalHeight, true);
            exportRendering = false;
            paintVideoBackground(targetContext, width, height, stageA, stageB);
            renderState.lastTime = timestamp;
        } finally {
            ctx = previousContext;
            playhead = previousPlayhead;
            exportRendering = previousExportRendering;
            if (previousTheme === undefined) delete document.documentElement.dataset.theme;
            else document.documentElement.dataset.theme = previousTheme;
            if (previousContrast === undefined) delete document.documentElement.dataset.contrast;
            else document.documentElement.dataset.contrast = previousContrast;
            Object.assign(COLORS, previousColors);
            axisHover = previousAxisHover;
        }
    }

    function videoExportFilename() {
        return `performance-worm-${new Date().toISOString().replace(/[:.]/g, '-')}.webm`;
    }

    async function openVideoOutput() {
        const filename = videoExportFilename();
        if (window.showSaveFilePicker) {
            const handle = await window.showSaveFilePicker({
                suggestedName: filename,
                types: [{ description: 'WebM video', accept: { 'video/webm': ['.webm'] } }]
            });
            const fileWriter = await handle.createWritable();
            return {
                mode: 'file',
                write: bytes => fileWriter.write(bytes),
                close: () => fileWriter.close(),
                abort: reason => fileWriter.abort(reason)
            };
        }

        const streamSaver = window.streamSaver;
        if (!streamSaver?.createWriteStream) {
            throw new Error('StreamSaver.js was not found. Place StreamSaver.js in the Performance Worm directory and reload the application.');
        }
        if (!('serviceWorker' in navigator) || !('WritableStream' in window)) {
            throw new Error('This browser does not provide the Service Worker and Streams features required for streaming downloads.');
        }
        // Use the locally distributed StreamSaver MITM page and Service Worker.
        // Keep these files beside index.html so localhost and GitHub Pages both work.
        streamSaver.mitm = new URL('./mitm.html', document.baseURI).href;
        const downloadStream = streamSaver.createWriteStream(filename);
        const writer = downloadStream.getWriter();
        return {
            mode: 'stream',
            write: bytes => writer.write(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)),
            close: () => writer.close(),
            abort: reason => writer.abort(reason)
        };
    }

    function ebmlVint(value) {
        for (let length = 1; length <= 8; length++) {
            const max = (2 ** (7 * length)) - 2;
            if (value <= max) {
                const out = new Uint8Array(length);
                let n = value;
                for (let i = length - 1; i >= 0; i--) { out[i] = n & 255; n = Math.floor(n / 256); }
                out[0] |= 1 << (8 - length);
                return out;
            }
        }
        throw new Error('WebM element is too large.');
    }

    function ebmlElement(id, data) {
        const idBytes = typeof id === 'string' ? Uint8Array.from(id.match(/../g).map(x => parseInt(x, 16))) : id;
        const body = data instanceof Uint8Array ? data : new Uint8Array(data);
        const size = ebmlVint(body.length), out = new Uint8Array(idBytes.length + size.length + body.length);
        out.set(idBytes); out.set(size, idBytes.length); out.set(body, idBytes.length + size.length);
        return out;
    }

    function ebmlUint(value) {
        let length = 1;
        while (value >= 2 ** (8 * length) && length < 8) length++;
        const out = new Uint8Array(length), view = new DataView(out.buffer);
        for (let i = length - 1, n = value; i >= 0; i--, n = Math.floor(n / 256)) out[i] = n & 255;
        return out;
    }

    function ebmlFloat(value) {
        const out = new Uint8Array(8); new DataView(out.buffer).setFloat64(0, value); return out;
    }

    function ebmlText(value) { return new TextEncoder().encode(value); }
    function ebmlMaster(id, children) {
        const length = children.reduce((n, child) => n + child.length, 0), body = new Uint8Array(length);
        let offset = 0; for (const child of children) { body.set(child, offset); offset += child.length; }
        return ebmlElement(id, body);
    }

    function makeOpusHead(channels, inputSampleRate = 48000) {
        const out = new Uint8Array(19), view = new DataView(out.buffer);
        out.set(ebmlText('OpusHead'), 0); out[8] = 1; out[9] = channels;
        view.setUint16(10, 312, true); view.setUint32(12, inputSampleRate, true);
        view.setInt16(16, 0, true); out[18] = 0;
        return out;
    }

    function makeWebMStreamHeader(width, height, videoCodec, audioChannels, audioInputSampleRate = 48000, durationSeconds = 0) {
        const ebmlHeader = ebmlMaster('1a45dfa3', [
            ebmlElement('4286', ebmlUint(1)), ebmlElement('42f7', ebmlUint(1)),
            ebmlElement('42f2', ebmlUint(4)), ebmlElement('42f3', ebmlUint(8)),
            ebmlElement('4282', ebmlText('webm')), ebmlElement('4287', ebmlUint(4)),
            ebmlElement('4285', ebmlUint(2))
        ]);
        const info = ebmlMaster('1549a966', [
            ebmlElement('2ad7b1', ebmlUint(1000000)),
            ebmlElement('4d80', ebmlText('Performance Worm')),
            ebmlElement('5741', ebmlText('Performance Worm')),
            ebmlElement('4489', ebmlFloat(durationSeconds * 1000))
        ]);
        const videoTrack = ebmlMaster('ae', [
            ebmlElement('d7', ebmlUint(1)), ebmlElement('73c5', ebmlUint(1)),
            ebmlElement('83', ebmlUint(1)), ebmlElement('86', ebmlText(videoCodec)),
            ebmlMaster('e0', [ebmlElement('b0', ebmlUint(width)), ebmlElement('ba', ebmlUint(height))])
        ]);
        const audioTrack = audioChannels ? ebmlMaster('ae', [
            ebmlElement('d7', ebmlUint(2)), ebmlElement('73c5', ebmlUint(2)),
            ebmlElement('83', ebmlUint(2)), ebmlElement('86', ebmlText('A_OPUS')),
            ebmlElement('63a2', makeOpusHead(audioChannels, audioInputSampleRate)),
            ebmlElement('56aa', ebmlUint(6500000)), ebmlElement('56bb', ebmlUint(80000000)),
            ebmlMaster('e1', [ebmlElement('b5', ebmlFloat(48000)), ebmlElement('9f', ebmlUint(audioChannels))])
        ]) : null;
        const tracks = ebmlMaster('1654ae6b', audioTrack ? [videoTrack, audioTrack] : [videoTrack]);
        // Unknown-size Segment allows clusters to be appended directly to the
        // destination file without buffering or rewriting the complete file.
        const unknownSegmentSize = Uint8Array.from([0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]);
        const segmentId = Uint8Array.from([0x18, 0x53, 0x80, 0x67]);
        const output = new Uint8Array(ebmlHeader.length + segmentId.length + unknownSegmentSize.length + info.length + tracks.length);
        let offset = 0;
        for (const part of [ebmlHeader, segmentId, unknownSegmentSize, info, tracks]) { output.set(part, offset); offset += part.length; }
        return { bytes: output, segmentContentLength: info.length + tracks.length };
    }

    function makeWebMCluster(packets, clusterTimeMs) {
        const blocks = [ebmlElement('e7', ebmlUint(clusterTimeMs))];
        packets.sort((a, b) => a.timestamp - b.timestamp);
        for (const packet of packets) {
            const timeMs = Math.max(0, Math.round(packet.timestamp / 1000));
            const relative = timeMs - clusterTimeMs;
            if (relative < -32768 || relative > 32767) continue;
            const track = packet.track, trackVint = ebmlVint(track), payload = packet.data,
                block = new Uint8Array(trackVint.length + 3 + payload.length);
            block.set(trackVint, 0);
            new DataView(block.buffer).setInt16(trackVint.length, relative);
            block[trackVint.length + 2] = track === 1 && packet.type === 'key' ? 0x80 : 0;
            block.set(payload, trackVint.length + 3);
            blocks.push(ebmlElement('a3', block));
        }
        return ebmlMaster('1f43b675', blocks);
    }

    function makeWebMCues(entries) {
        return ebmlMaster('1c53bb6b', entries.map(entry => ebmlMaster('bb', [
            ebmlElement('b3', ebmlUint(entry.time)),
            ebmlMaster('b7', [ebmlElement('f7', ebmlUint(1)), ebmlElement('f1', ebmlUint(entry.position))])
        ])));
    }

    function createVideoEncoderWorker() {
        const source = `
            let encoder = null;
            self.onmessage = async event => {
                const message = event.data;
                try {
                    if (message.type === 'init') {
                        encoder = new VideoEncoder({
                            output: chunk => {
                                const data = new ArrayBuffer(chunk.byteLength);
                                chunk.copyTo(new Uint8Array(data));
                                self.postMessage({ type: 'packet', timestamp: chunk.timestamp, duration: chunk.duration || 0, key: chunk.type === 'key', data }, [data]);
                            },
                            error: error => self.postMessage({ type: 'error', message: error.message || String(error) })
                        });
                        encoder.configure(message.config);
                        self.postMessage({ type: 'ready' });
                    } else if (message.type === 'frame') {
                        const frame = message.frame;
                        try { encoder.encode(frame, { keyFrame: message.keyFrame }); }
                        finally { frame.close(); }
                    } else if (message.type === 'flush') {
                        await encoder.flush();
                        self.postMessage({ type: 'flushed' });
                    } else if (message.type === 'close') {
                        if (encoder && encoder.state !== 'closed') encoder.close();
                        self.postMessage({ type: 'closed' });
                    }
                } catch (error) {
                    self.postMessage({ type: 'error', message: error.message || String(error) });
                }
            };
        `;
        const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
        const worker = new Worker(url);
        return { worker, url };
    }

    async function resampleAudioBuffer(buffer, sampleRate) {
        if (buffer.sampleRate === sampleRate) return buffer;
        const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
        if (!Offline) throw new Error('Audio resampling is unavailable in this browser.');
        const length = Math.ceil(buffer.duration * sampleRate), offline = new Offline(buffer.numberOfChannels, length, sampleRate), source = offline.createBufferSource();
        source.buffer = buffer; source.connect(offline.destination); source.start(0);
        return await offline.startRendering();
    }

    function getFlacSampleRate(bytes) {
        if (bytes.length < 22 || bytes[0] !== 0x66 || bytes[1] !== 0x4c || bytes[2] !== 0x61 || bytes[3] !== 0x43) return null;
        // STREAMINFO follows the four-byte metadata block header. Its first
        // 20 bits of the packed rate/channel/sample-size field hold sample rate.
        const rate = (bytes[18] << 12) | (bytes[19] << 4) | (bytes[20] >> 4);
        return rate >= 8000 && rate <= 192000 ? rate : null;
    }

    async function createVideoAudioEncoder(audioBuffer, sourceSampleRate, bitrate, onPacket) {
        if (!window.AudioEncoder || !window.AudioData) throw new Error('This browser does not support WebCodecs audio encoding. Disable Include audio or use a compatible browser.');
        const channels = Math.min(2, Math.max(1, audioBuffer.numberOfChannels));
        const candidates = [...new Set([audioBuffer.sampleRate, sourceSampleRate || 0, 48000].filter(Boolean))];
        let sampleRate = null, config = null;
        for (const candidateRate of candidates) {
            const candidate = { codec: 'opus', sampleRate: candidateRate, numberOfChannels: channels, bitrate };
            try { const support = await AudioEncoder.isConfigSupported(candidate); if (support.supported) { sampleRate = candidateRate; config = support.config || candidate; break; } } catch {}
        }
        if (!config) throw new Error('The browser does not support Opus audio encoding at the decoded source sample rate or 48 kHz.');
        const target = audioBuffer.sampleRate === sampleRate ? audioBuffer : await resampleAudioBuffer(audioBuffer, sampleRate);
        let error = null;
        const encoder = new AudioEncoder({
            output: chunk => { const data = new Uint8Array(chunk.byteLength); chunk.copyTo(data); onPacket({ timestamp: chunk.timestamp, duration: chunk.duration || 20000, data, type: chunk.type, track: 2 }); },
            error: value => { error = value; }
        });
        encoder.configure(config);
        return { encoder, target, channels, sampleRate, getError: () => error };
    }

    async function encodeAudioInterval(audioState, startSeconds, endSeconds, offsetSeconds, cancelledCheck) {
        if (!audioState) return;
        const { encoder, target, channels, sampleRate } = audioState;
        const frameSize = Math.round(sampleRate * 0.02);
        const startFrame = Math.floor(startSeconds * sampleRate), endFrame = Math.min(Math.ceil(endSeconds * sampleRate), Math.ceil(duration * sampleRate));
        const sourceOffset = Math.floor(Math.max(0, offsetSeconds) * sampleRate);
        const destinationOffset = Math.floor(Math.max(0, -offsetSeconds) * sampleRate);
        for (let offset = startFrame; offset < endFrame; offset += frameSize) {
            if (cancelledCheck()) throw new DOMException('Video export cancelled.', 'AbortError');
            const count = Math.min(frameSize, endFrame - offset), planar = new Float32Array(channels * count);
            for (let channel = 0; channel < channels; channel++) {
                const inputStart = offset - destinationOffset + sourceOffset;
                const from = Math.max(0, inputStart), to = Math.min(target.length, inputStart + count);
                if (to > from) planar.set(target.getChannelData(Math.min(channel, target.numberOfChannels - 1)).subarray(from, to), channel * count + (from - inputStart));
            }
            const audioData = new AudioData({ format: 'f32-planar', sampleRate, numberOfFrames: count, numberOfChannels: channels, timestamp: Math.round(offset / sampleRate * 1e6), data: planar });
            encoder.encode(audioData); audioData.close();
            if (encoder.encodeQueueSize > 8) await new Promise(resolve => setTimeout(resolve, 0));
        }
        // Do not flush here: the same Opus encoder must remain continuous across
        // all one-second muxing intervals. Flush exactly once after the full track.
        if (audioState.getError()) throw audioState.getError();
    }

    async function prepareVideoAudio() {
        if (!audio || !audioReady || !audioUrl) throw new Error('The selected audio is not ready.');
        const response = await fetch(audioUrl);
        if (!response.ok) throw new Error('The audio file could not be read.');
        const bytes = await response.arrayBuffer(), sourceSampleRate = getFlacSampleRate(new Uint8Array(bytes));
        let context;
        if (sourceSampleRate) {
            try { context = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: sourceSampleRate }); }
            catch { context = null; }
        }
        if (!context) context = new (window.AudioContext || window.webkitAudioContext)();
        try {
            const buffer = await context.decodeAudioData(bytes.slice(0));
            return { buffer, sourceSampleRate: sourceSampleRate || buffer.sampleRate };
        } finally { await context.close(); }
    }

    async function exportVideo() {
        if (!series.length) { setVideoExportError('Load tapping and dynamics data before exporting a video.'); return; }
        if (!window.VideoEncoder || !window.VideoFrame) { setVideoExportError('This browser does not support WebCodecs video encoding. Use a recent desktop version of Firefox, Chrome, or Edge.'); return; }
        const preset = VIDEO_PRESETS[$('videoPreset').value], fps = Number($('videoFps').value),
            width = preset?.width, height = preset?.height, totalFrames = Math.max(1, Math.ceil(duration * fps)),
            includeAudio = $('videoIncludeAudio').checked, compression = $('videoCompression').value;
        if (!preset || ![24, 30, 60].includes(fps) || !Number.isFinite(duration) || duration <= 0) { setVideoExportError('The video settings or performance duration are invalid.'); return; }
        if (includeAudio && (!audio || !audioReady)) { setVideoExportError('Audio is no longer available. Disable Include audio or reload the audio file.'); return; }

        // Prefer native direct file writing. Browsers without the File System
        // Access picker use StreamSaver's streaming download path instead.
        let outputTarget;
        try {
            outputTarget = await openVideoOutput();
        } catch (error) {
            if (error.name === 'AbortError') return;
            setVideoExportError(error.message || 'The video output could not be opened.');
            return;
        }

        const output = document.createElement('canvas'); output.width = width; output.height = height;
        const outputContext = output.getContext('2d', { alpha: true });
        if (!outputContext) { setVideoExportError('The browser could not create the video canvas.'); return; }
        const bitrateBase = width >= 2160 ? 18000000 : width >= 1440 || height >= 1080 ? 9000000 : 5000000,
            bitrateMultiplier = compression === 'low' ? 2 : compression === 'medium' ? 1.5 : 1,
            videoBitrate = Math.round(bitrateBase * bitrateMultiplier);
        const settings = { theme: $('videoTheme').value, scale: Number($('videoScale').value) / 100 };
        const previous = { playhead, wasPlaying: playing, audioTime: audio && Number.isFinite(audio.currentTime) ? audio.currentTime : 0, audioEnded, axisHover };
        let cancelled = false, videoWorker = null, workerUrl = null, audioState = null, writable = outputTarget, workerError = null;
        let flushResolver = null, readyResolver = null;
        let currentVideoPackets = [], audioPackets = [], audioPacketIndex = 0;
        const workerPacketHandler = event => {
            const message = event.data;
            if (message.type === 'packet') currentVideoPackets.push({ timestamp: message.timestamp, duration: message.duration, data: new Uint8Array(message.data), type: message.key ? 'key' : 'delta', track: 1 });
            else if (message.type === 'ready') readyResolver?.();
            else if (message.type === 'flushed') flushResolver?.();
            else if (message.type === 'error') { workerError = new Error(message.message || 'Video worker failed.'); flushResolver?.(); readyResolver?.(); }
        };
        activeVideoExport = { cancel: () => { cancelled = true; flushResolver?.(); } };
        $('videoExportModal').classList.remove('open'); $('videoProgressModal').classList.add('open');
        $('videoExportAbort').disabled = false; $('videoExportAbort').textContent = 'Cancel'; $('videoProgressError').hidden = true;
        const startedAt = performance.now(); updateVideoProgress(0, totalFrames, startedAt);
        try {
            stopPlayback();
            const codecCandidates = [{ codec: 'vp09.00.10.08', id: 'V_VP9' }, { codec: 'vp8', id: 'V_VP8' }];
            let selected = null;
            for (const candidate of codecCandidates) {
                const config = { codec: candidate.codec, width, height, bitrate: videoBitrate, framerate: fps, latencyMode: 'quality', bitrateMode: 'variable', alpha: 'discard' };
                try { const support = await VideoEncoder.isConfigSupported(config); if (support.supported) { selected = { ...candidate, config: support.config || config }; break; } } catch {}
            }
            if (!selected) throw new Error('No compatible VP9 or VP8 WebCodecs encoder is available for this resolution.');
            const workerBundle = createVideoEncoderWorker(); videoWorker = workerBundle.worker; workerUrl = workerBundle.url;
            videoWorker.onmessage = workerPacketHandler;
            videoWorker.onerror = event => { workerError = new Error(event.message || 'Video encoding worker failed.'); flushResolver?.(); readyResolver?.(); };
            const ready = new Promise(resolve => { readyResolver = resolve; });
            videoWorker.postMessage({ type: 'init', config: selected.config });
            await ready;
            if (workerError) throw workerError;
            if (includeAudio) {
                setVideoProgressStage('Preparing audio…', startedAt);
                const audioSource = await prepareVideoAudio();
                const audioBitrate = compression === 'high' ? 160000 : compression === 'medium' ? 256000 : 320000;
                audioState = await createVideoAudioEncoder(audioSource.buffer, audioSource.sourceSampleRate, audioBitrate, packet => audioPackets.push(packet));
                setVideoProgressStage('Encoding audio…', startedAt);
                await encodeAudioInterval(audioState, 0, duration, playbackOffsetMs / 1000, () => cancelled);
                await audioState.encoder.flush();
                if (audioState.getError()) throw audioState.getError();
                audioPackets.sort((a, b) => a.timestamp - b.timestamp);
            }
            const webmHeader = makeWebMStreamHeader(width, height, selected.id, audioState?.channels || 0, audioState?.sampleRate || 48000, duration);
            await writable.write(webmHeader.bytes);

            const segmentCount = Math.ceil(duration), frameInterval = 1 / fps;
            let renderedFrames = 0, writtenClusterBytes = 0;
            const cuePoints = [];
            for (let segment = 0; segment < segmentCount; segment++) {
                if (cancelled) throw new DOMException('Video export cancelled.', 'AbortError');
                const segmentStart = segment, segmentEnd = Math.min(duration, segment + 1), segmentStartMs = segment * 1000;
                currentVideoPackets = [];
                const firstFrame = Math.ceil(segmentStart * fps - 1e-7), lastFrame = Math.min(totalFrames, Math.ceil(segmentEnd * fps - 1e-7));
                for (let frame = firstFrame; frame < lastFrame; frame++) {
                    if (cancelled) throw new DOMException('Video export cancelled.', 'AbortError');
                    if (workerError) throw workerError;
                    const timestamp = Math.min(duration, frame * frameInterval), timestampUs = Math.round(timestamp * 1e6), frameDurationUs = Math.round(1e6 / fps);
                    renderVideoFrame(output, outputContext, width, height, timestamp, settings, { lastTime: timestamp });
                    const videoFrame = new VideoFrame(output, { timestamp: timestampUs, duration: frameDurationUs });
                    videoWorker.postMessage({ type: 'frame', frame: videoFrame, keyFrame: frame === 0 || frame % (fps * 2) === 0 }, [videoFrame]);
                    renderedFrames++;
                    updateVideoProgress(renderedFrames, totalFrames, startedAt);
                }
                const flushed = new Promise(resolve => { flushResolver = resolve; });
                videoWorker.postMessage({ type: 'flush' });
                await flushed; flushResolver = null;
                if (workerError) throw workerError;
                if (cancelled) throw new DOMException('Video export cancelled.', 'AbortError');
                const segmentStartUs = segmentStart * 1e6, segmentEndUs = segmentEnd * 1e6;
                const segmentAudioPackets = [];
                while (audioPacketIndex < audioPackets.length && audioPackets[audioPacketIndex].timestamp < segmentEndUs) {
                    const packet = audioPackets[audioPacketIndex++];
                    if (packet.timestamp >= segmentStartUs || segment === 0) segmentAudioPackets.push(packet);
                }
                const packets = [...currentVideoPackets, ...segmentAudioPackets];
                if (packets.length) {
                    const cluster = makeWebMCluster(packets, segmentStartMs);
                    const keyframe = packets.find(packet => packet.track === 1 && packet.type === 'key');
                    if (keyframe) cuePoints.push({ time: Math.max(0, Math.round(keyframe.timestamp / 1000)), position: webmHeader.segmentContentLength + writtenClusterBytes });
                    await writable.write(cluster);
                    writtenClusterBytes += cluster.length;
                }
            }
            if (cuePoints.length) await writable.write(makeWebMCues(cuePoints));
            if (audioState) {
                if (audioState.encoder.state !== 'closed') audioState.encoder.close();
                if (audioState.getError()) throw audioState.getError();
            }
            if (cancelled) throw new DOMException('Video export cancelled.', 'AbortError');
            setVideoProgressStage('Finalizing WebM file…', startedAt);
            videoWorker.postMessage({ type: 'close' });
            await writable.close(); writable = null;
            completeVideoProgress(startedAt);
            $('videoProgressModal').classList.remove('open');
            message(`Video ${outputTarget.mode === 'file' ? 'saved' : 'download started'}: ${width} × ${height}, ${fps} FPS.`);
        } catch (error) {
            try { if (writable) { await writable.abort(error); writable = null; } } catch {}
            if (error.name === 'AbortError' || cancelled) { $('videoProgressModal').classList.remove('open'); message('Video export cancelled.'); }
            else { console.error('Video export failed:', error); $('videoProgressError').textContent = error.message || 'Video export failed.'; $('videoProgressError').hidden = false; $('videoExportAbort').textContent = 'Close'; }
        } finally {
            try { if (audioState?.encoder && audioState.encoder.state !== 'closed') audioState.encoder.close(); } catch {}
            try { videoWorker?.terminate(); } catch {}
            if (workerUrl) URL.revokeObjectURL(workerUrl);
            playhead = previous.playhead; audioEnded = previous.audioEnded;
            if (audio && Number.isFinite(previous.audioTime)) { try { audio.currentTime = Math.min(previous.audioTime, Number.isFinite(audio.duration) ? audio.duration : previous.audioTime); } catch {} }
            $('scrub').value = duration ? playhead / duration * 1000 : 0; updateClock(); draw();
            activeVideoExport = null; if (previous.wasPlaying) togglePlay();
        }
    }

    function crc32(bytes) {
        let crc = 0xffffffff;
        for (const byte of bytes) {
            crc ^= byte;
            for (let bit = 0; bit < 8; bit++) {
                crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
            }
        }
        return (crc ^ 0xffffffff) >>> 0;
    }

    function embedPngDpi(bytes, dpi) {
        const ppm = Math.round(dpi / 0.0254),
            type = new TextEncoder().encode('pHYs'),
            data = new Uint8Array(9),
            view = new DataView(data.buffer);
        view.setUint32(0, ppm);
        view.setUint32(4, ppm);
        data[8] = 1; // Pixels per metre.
        const chunkBody = new Uint8Array(type.length + data.length);
        chunkBody.set(type, 0);
        chunkBody.set(data, type.length);
        const chunk = new Uint8Array(4 + chunkBody.length + 4),
            chunkView = new DataView(chunk.buffer);
        chunkView.setUint32(0, chunkBody.length);
        chunk.set(chunkBody, 4);
        chunkView.setUint32(chunk.length - 4, crc32(chunkBody));
        // Insert pHYs immediately after IHDR.
        const ihdrEnd = 8 + 12 + 13,
            result = new Uint8Array(bytes.length + chunk.length);
        result.set(bytes.subarray(0, ihdrEnd), 0);
        result.set(chunk, ihdrEnd);
        result.set(bytes.subarray(ihdrEnd), ihdrEnd + chunk.length);
        return result;
    }

    function embedJpegDpi(bytes, dpi) {
        const result = new Uint8Array(bytes.length),
            view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return bytes;
        let offset = 2;
        while (offset + 4 < bytes.length && bytes[offset] === 0xff) {
            const marker = bytes[offset + 1],
                length = view.getUint16(offset + 2);
            if (marker === 0xe0 && length >= 16 &&
                String.fromCharCode(...bytes.subarray(offset + 4, offset + 9)) === 'JFIF\0') {
                const patched = bytes.slice();
                patched[offset + 11] = 1; // DPI units.
                new DataView(patched.buffer).setUint16(offset + 12, dpi);
                new DataView(patched.buffer).setUint16(offset + 14, dpi);
                return patched;
            }
            if (marker === 0xda || marker === 0xd9) break;
            offset += 2 + length;
        }
        // Insert a minimal JFIF APP0 segment directly after SOI.
        const app0 = new Uint8Array([
            0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00,
            0x01, 0x01, 0x01, (dpi >> 8) & 255, dpi & 255,
            (dpi >> 8) & 255, dpi & 255, 0x00, 0x00
        ]);
        const patched = new Uint8Array(bytes.length + app0.length);
        patched.set(bytes.subarray(0, 2), 0);
        patched.set(app0, 2);
        patched.set(bytes.subarray(2), 2 + app0.length);
        return patched;
    }

    function exportCanvasImage() {
        const width = Math.round(Number(exportWidth.value)),
            height = Math.round(Number(exportHeight.value)),
            maxPixels = 40000000;

        if (!Number.isInteger(width) || !Number.isInteger(height) ||
            width < 320 || height < 240 || width > 10000 || height > 10000 ||
            width * height > maxPixels) {
            setExportError('Choose valid dimensions: minimum 320 × 240 px, maximum 10,000 px per side and 40 megapixels total.');
            return false;
        }
        if (!series.length) {
            setExportError('Load timing and dynamics data before exporting an image.');
            return false;
        }

        const output = document.createElement('canvas');
        output.width = width;
        output.height = height;
        const outputContext = output.getContext('2d');
        if (!outputContext) {
            setExportError('The browser could not create an export canvas.');
            return false;
        }

        const previousContext = ctx,
            previousTheme = document.documentElement.dataset.theme,
            previousContrast = document.documentElement.dataset.contrast,
            previousAxisHover = axisHover,
            previousColors = { ...COLORS };

        try {
            // The export theme is temporary and does not alter persisted user preferences.
            document.documentElement.dataset.theme = exportTheme.value;
            // Exports always use the high-contrast palette for the selected theme.
            document.documentElement.dataset.contrast = 'high';
            const computed = getComputedStyle(document.documentElement),
                stageA = computed.getPropertyValue('--stage-a').trim(),
                stageB = computed.getPropertyValue('--stage-b').trim();

            // Scale visual elements according to the ratio between export pixel
            // area and the on-screen canvas area. Drawing in correspondingly
            // reduced logical dimensions preserves the requested aspect ratio
            // while enlarging fonts, strokes, points, margins and spacing.
            const screenWidth = Math.max(1, canvas.clientWidth),
                screenHeight = Math.max(1, canvas.clientHeight),
                automaticScale = Math.sqrt((width * height) / (screenWidth * screenHeight)),
                manualScale = Number(exportScale.value) / 100,
                effectiveScale = automaticScale * manualScale,
                logicalWidth = width / effectiveScale,
                logicalHeight = height / effectiveScale;

            ctx = outputContext;
            ctx.setTransform(effectiveScale, 0, 0, effectiveScale, 0, 0);
            exportRendering = true;
            axisHover = null;
            draw(logicalWidth, logicalHeight, true);
            exportRendering = false;
            // Restore an identity transform before painting the full-size background.
            outputContext.setTransform(1, 0, 0, 1, 0, 0);

            // The renderer clears its drawing surface first, so paint the background
            // afterward using destination-over to keep it behind the visualization.
            if (!exportTransparent.checked) {
                outputContext.save();
                outputContext.globalCompositeOperation = 'destination-over';
                outputContext.translate(width / 2, height * .45);
                outputContext.scale(width * .68, height * .68);
                const gradient = outputContext.createRadialGradient(0, 0, 0, 0, 0, 1);
                gradient.addColorStop(0, stageA);
                gradient.addColorStop(1, stageB);
                outputContext.fillStyle = gradient;
                outputContext.fillRect(
                    -width / (2 * width * .68),
                    -height * .45 / (height * .68),
                    width / (width * .68),
                    height / (height * .68)
                );
                outputContext.restore();
            }

            const mime = 'image/png',
                extension = 'png';
            output.toBlob(async blob => {
                if (!blob) {
                    setExportError('The browser could not encode the exported image. Try smaller dimensions.');
                    return;
                }
                try {
                    const url = URL.createObjectURL(blob);
                    const link = document.createElement('a');
                    link.href = url;
                    link.download = `performance-worm-${new Date().toISOString().replace(/[:.]/g, '-')}.${extension}`;
                    document.body.appendChild(link);
                    link.click();
                    link.remove();
                    setTimeout(() => URL.revokeObjectURL(url), 1000);
                    closeExportDialog();
                    message(`Image exported as ${width} × ${height} ${extension.toUpperCase()}.`);
                } catch (error) {
                    console.error('Image export failed:', error);
                    setExportError('An error occurred when exporting the image.');
                }
            }, mime, mime === 'image/jpeg' ? 0.95 : undefined);
            return true;
        } catch (error) {
            console.error('Image export failed:', error);
            setExportError('Image export failed. Try smaller dimensions.');
            return false;
        } finally {
            ctx = previousContext;
            exportRendering = false;
            if (previousTheme === undefined) delete document.documentElement.dataset.theme;
            else document.documentElement.dataset.theme = previousTheme;
            if (previousContrast === undefined) delete document.documentElement.dataset.contrast;
            else document.documentElement.dataset.contrast = previousContrast;
            Object.assign(COLORS, previousColors);
            axisHover = previousAxisHover;
            draw();
        }
    }

    $('exportImageBtn').addEventListener('click', openExportDialog);
    $('exportVideoBtn').addEventListener('click', openVideoExportDialog);
    $('videoExportClose').addEventListener('click', closeVideoExportDialog);
    $('videoExportCancel').addEventListener('click', closeVideoExportDialog);
    $('videoExportModal').addEventListener('click', event => { if (event.target === $('videoExportModal')) closeVideoExportDialog(); });
    $('videoScale').addEventListener('input', () => { $('videoScaleValue').textContent = `${$('videoScale').value}%`; saveVideoExportSettings(); });
    ['videoPreset', 'videoFps', 'videoCompression', 'videoTheme', 'videoIncludeAudio'].forEach(id => {
        $(id).addEventListener('change', saveVideoExportSettings);
    });
    $('videoExportForm').addEventListener('submit', event => { event.preventDefault(); setVideoExportError(); exportVideo(); });
    $('videoExportAbort').addEventListener('click', () => {
        if ($('videoExportAbort').textContent === 'Close') { $('videoProgressModal').classList.remove('open'); return; }
        if (activeVideoExport) { $('videoExportAbort').disabled = true; $('videoExportAbort').textContent = 'Cancelling…'; activeVideoExport.cancel(); }
    });
    $('exportClose').addEventListener('click', closeExportDialog);
    $('exportCancel').addEventListener('click', closeExportDialog);
    exportModal.addEventListener('click', event => {
        if (event.target === exportModal) closeExportDialog();
    });
    exportPreset.addEventListener('change', () => {
        if (exportPreset.value !== 'custom') applyExportPreset(exportPreset.value);
        else saveExportSettings();
        setExportError();
    });
    exportWidth.addEventListener('input', () => {
        setExportError();
        const ratio = exportRatio();
        updateExportDimensions('width', ratio);
        matchExportPreset();
        saveExportSettings();
    });
    exportHeight.addEventListener('input', () => {
        setExportError();
        const ratio = exportRatio();
        updateExportDimensions('height', ratio);
        matchExportPreset();
        saveExportSettings();
    });
    exportLockRatio.addEventListener('change', saveExportSettings);
    exportTheme.addEventListener('change', saveExportSettings);
    exportTransparent.addEventListener('change', saveExportSettings);
    exportScale.addEventListener('input', () => {
        updateExportScaleLabel();
        saveExportSettings();
    });
    $('exportForm').addEventListener('submit', event => {
        event.preventDefault();
        saveExportSettings();
        exportCanvasImage();
    });

    function loadAudioFile(f) {
        if (!f) return;
        if (!f.type.startsWith('audio/')) {
            message('Please select a supported audio file.');
            return
        }
        stopPlayback();
        if (audio) {
            audio.pause();
            audio.removeAttribute('src');
            audio.load()
        }
        if (audioUrl) URL.revokeObjectURL(audioUrl);
        const media = new Audio();
        audio = media;
        audioUrl = URL.createObjectURL(f);
        audioReady = false;
        audioEnded = false;
        media.preload = 'auto';
        const status = $('audioName');
        status.textContent = 'Loading audio…';
        status.classList.remove('failed');
        status.classList.add('loading');
        const markLoaded = () => {
            if (audio !== media || audioReady) return;
            audioReady = true;
            status.classList.remove('loading', 'failed');
            status.textContent = f.name;
            $('playbackOffset').removeAttribute('disabled');
            $('playbackOffsetReset').removeAttribute('disabled');
            updateStatistics();
            message('Audio loaded and ready for playback.');
        };
        const markFailed = () => {
            if (audio !== media) return;
            audioReady = false;
            updateStatistics();
            status.classList.remove('loading');
            status.classList.add('failed');
            status.textContent = `Audio load failed · ${f.name}`;
            $('playbackOffset').setAttribute('disabled');
            $('playbackOffsetReset').setAttribute('disabled');
            message('Unable to load or decode the selected audio file.');
        };
        media.addEventListener('loadedmetadata', () => {
            if (audio !== media) return;
            updateDuration();
        });
        media.addEventListener('durationchange', () => {
            if (audio !== media) return;
            updateDuration();
        });
        media.addEventListener('canplaythrough', markLoaded);
        media.addEventListener('error', markFailed);
        media.addEventListener('ended', () => {
            if (audio !== media) return;
            audioEnded = true;
            // Continue the data timeline after the audio clip ends, if necessary.
            lastFrame = 0;
        });
        media.src = audioUrl;
        media.load();
    }
    $('audioBtn').addEventListener('click', () => $('audioFile').click());
    $('audioFile').addEventListener('change', e => {
        loadAudioFile(e.target.files[0]);
        e.target.value = ''
    });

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
        const other = kind === 'timing' ? dynamics : timing;
        if (!other.length || !recordingsMayDiffer(data, other)) return false;
        pendingMismatch = {
            kind,
            file,
            data
        };
        $('mismatchMessage').textContent =
            `The selected ${kind} file does not appear to correspond to the same recording as the ${kind==='timing'?'dynamics':'timing'} file currently loaded. Do you want to load it anyway?`;
        $('mismatchModal').classList.add('open');
        return true;
    }

    function commitDataFile(kind, file, data) {
        let detectionNotice = '';
        if (kind === 'timing') {
            timing = data;
            if (axisModes.tempo === 'auto') {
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
            dynamics = data;
            $('dynamicsName').textContent = file.name;
            $('dynamicsName').classList.remove('missing')
        }
        playhead = 0;
        rebuild(true);
        updateExportButtonState();
        message((kind === 'timing' ? `Loaded ${data.length} tapping observations.` :
            `Loaded ${data.length.toLocaleString()} dynamics samples.`) + detectionNotice);
    }
    $('mismatchCancel').addEventListener('click', () => {
        $('mismatchModal').classList.remove('open');
        pendingMismatch = null
    });
    $('mismatchOk').addEventListener('click', () => {
        const pending = pendingMismatch;
        pendingMismatch = null;
        $('mismatchModal').classList.remove('open');
        if (pending) commitDataFile(pending.kind, pending.file, pending.data)
    });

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
    for (const zone of document.querySelectorAll('.dropzone')) {
        const kind = zone.dataset.drop;
        zone.addEventListener('dragover', e => {
            e.preventDefault();
            zone.classList.add('dragover')
        });
        zone.addEventListener('dragleave', e => {
            if (!zone.contains(e.relatedTarget)) zone.classList.remove('dragover')
        });
        zone.addEventListener('drop', e => {
            e.preventDefault();
            zone.classList.remove('dragover');
            const file = e.dataTransfer.files[0];
            if (!file) return;
            if (kind === 'timing') {
                handleTimingFile(file)
            } else if (kind === 'dynamics') {
                handleDynamicsFile(file)
            } else handleAudioFile(file)
        })
    }
    updateExportButtonState();
    window.addEventListener('resize', resize);
    resize();
    updateClock();
    updateStatistics();
})();
