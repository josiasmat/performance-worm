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

    function getDecayBase() {
        return ({
            strong: 0.05,
            medium: 0.2,
            weak: 0.4
        })[$('decayLevel').value] || 0.05;
    }

    function updateDecayLevelSwitch() {
        document.querySelectorAll('[data-decay-level]').forEach(button => {
            const active = button.dataset.decayLevel === $('decayLevel').value;
            button.classList.toggle('active', active);
            button.setAttribute('aria-pressed', String(active));
        });
    }

    function restorePreferences() {
        $('smoothTempo').value = readStore(safeStore('sessionStorage'), 'pw.smoothTempo', '1.2');
        $('smoothDyn').value = readStore(safeStore('sessionStorage'), 'pw.smoothDyn', '1.2');
        $('hybridMix').value = Math.max(0, Math.min(100, Number(
            readStore(safeStore('sessionStorage'), 'pw.hybridMix', '20'))));
        updateHybridBalanceLabels();
        const savedMode = readStore(safeStore('sessionStorage'), 'pw.mode', '2d');
        mode = savedMode === '3d' ? '3d' : '2d';
        $('pointSize').value = Math.max(5, Math.min(30, Number(readStore(safeStore('localStorage'), 'pw.pointSize',
            '5')) || 5));
        $('pointSizeVal').textContent = Number($('pointSize').value).toFixed(1);
        $('decaySize').checked = readStore(safeStore('localStorage'), 'pw.decaySize', 'true') === 'true';
        $('decayOpacity').checked = readStore(safeStore('localStorage'), 'pw.decayOpacity', 'true') === 'true';
        $('decaySaturation').checked = readStore(safeStore('localStorage'), 'pw.decaySaturation', 'false') ===
            'true';
        $('decayLevel').value = ['strong', 'medium', 'weak'].includes(
            readStore(safeStore('localStorage'), 'pw.decayLevel', 'strong'))
            ? readStore(safeStore('localStorage'), 'pw.decayLevel', 'strong') : 'strong';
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
            Math.sign(playbackOffsetMs) * Math.log10(Math.abs(playbackOffsetMs));
        $('playbackOffsetVal').textContent = `${playbackOffsetMs} ms`;
        $('pointColor').value = readStore(safeStore('localStorage'), 'pw.pointColor', '#e35d52');
        const theme = readStore(safeStore('localStorage'), 'pw.theme', 'dark') === 'light' ? 'light' : 'dark';
        applyTheme(theme, false);
        applyHighContrast(readStore(safeStore('localStorage'), 'pw.highContrast', 'false') === 'true', false);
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

    function readTiming(text) {
        const rows = parseRows(text);
        const rhythmicValue = +$('tapValue').value;
        const vals = firstNumbers(rows, 1).map(a => a[0]).filter(Number.isFinite);
        const ts = vals.filter((v, i) => i === 0 || v > vals[i - 1]);
        if (ts.length < 2) throw Error('At least two increasing tapping timestamps are required.');
        return ts.map((t, i) => {
            let dt;
            if (i === 0) dt = ts[1] - ts[0];
            else if (i === ts.length - 1) dt = ts[i] - ts[i - 1];
            else dt = (ts[i + 1] - ts[i - 1]) / 2;
            return {
                t,
                dt,
                bpm: rhythmicValue === 0 ? dt : 60 / dt * rhythmicValue
            }
        }).filter(p => p.bpm > 0 && (rhythmicValue === 0 || p.bpm < 1000))
    }

    function readDynamics(text) {
        const vals = firstNumbers(parseRows(text), 2).map(a => ({
            t: a[0],
            v: a[1]
        })).sort((a, b) => a.t - b.t);
        if (vals.length < 2) throw Error('Dynamics CSV must contain timestamp and measurement columns.');
        return vals
    }

    // Smoothing windows are expressed in seconds, not sample counts. This keeps
    // the controls meaningful when observations are irregularly spaced.
    function windowSlice(data, t, radius) {
        const lo = lowerBound(data, t - radius);
        const hi = upperBound(data, t + radius);
        return data.slice(lo, hi);
    }

    function solvePolynomialAtCenter(samples, key, order) {
        // Least-squares polynomial fit in normalized time coordinates.
        // The requested output is the fitted value at x=0 (the intercept).
        const n = order + 1;
        const matrix = Array.from({ length: n }, () => Array(n + 1).fill(0));
        for (const p of samples) {
            const powers = Array(2 * order + 1).fill(1);
            for (let k = 1; k < powers.length; k++) powers[k] = powers[k - 1] * p.x;
            for (let row = 0; row < n; row++) {
                for (let col = 0; col < n; col++) {
                    matrix[row][col] += p.w * powers[row + col];
                }
                matrix[row][n] += p.w * p[key] * powers[row];
            }
        }

        // Gaussian elimination with partial pivoting.
        for (let col = 0; col < n; col++) {
            let pivot = col;
            for (let row = col + 1; row < n; row++) {
                if (Math.abs(matrix[row][col]) > Math.abs(matrix[pivot][col])) pivot = row;
            }
            if (Math.abs(matrix[pivot][col]) < 1e-11) return null;
            [matrix[col], matrix[pivot]] = [matrix[pivot], matrix[col]];
            const divisor = matrix[col][col];
            for (let j = col; j <= n; j++) matrix[col][j] /= divisor;
            for (let row = 0; row < n; row++) {
                if (row === col) continue;
                const factor = matrix[row][col];
                for (let j = col; j <= n; j++) matrix[row][j] -= factor * matrix[col][j];
            }
        }
        return matrix[0][n];
    }

    function gaussianAt(data, t, key, sigma) {
        if (sigma <= 0) return interpolate(data, t, key);
        const points = windowSlice(data, t, 3 * sigma);
        let sum = 0, wSum = 0;
        for (const p of points) {
            const d = (p.t - t) / sigma;
            const w = Math.exp(-0.5 * d * d);
            sum += p[key] * w;
            wSum += w;
        }
        return wSum ? sum / wSum : interpolate(data, t, key);
    }

    function quadraticAt(data, t, key, sigma, order) {
        const radius = 2 * sigma;
        const points = windowSlice(data, t, radius);
        if (points.length < order + 1) return gaussianAt(data, t, key, sigma);
        const samples = points.map(p => ({
            ...p,
            x: (p.t - t) / radius,
            w: 1
        }));
        return solvePolynomialAtCenter(samples, key, order) ?? gaussianAt(data, t, key, sigma);
    }

    function smoothAt(data, t, key, sigma, quadraticMix) {
        if (sigma <= 0) return interpolate(data, t, key);
        const mix = Math.max(0, Math.min(1, quadraticMix));
        if (mix == 0)
            return gaussianAt(data, t, key, sigma);
        if (mix == 1)
            return quadraticAt(data, t, key, sigma * 1.7, 2);
        const gaussian = gaussianAt(data, t, key, sigma);
        const quadratic = quadraticAt(data, t, key, sigma * 1.7, 2);
        return gaussian * (1 - mix) + quadratic * mix;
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
        return timing.map((p, i) => {
            const left = i ? ((timing[i - 1].t + p.t) / 2) : (p.t - (timing[1].t - p.t) / 2);
            const right = i < timing.length - 1 ? ((p.t + timing[i + 1].t) / 2) : (p.t + (p.t - timing[i -
                1].t) / 2);
            let max = -Infinity;
            let lo = lowerBound(dynamics, left),
                hi = upperBound(dynamics, right);
            for (let j = lo; j < hi; j++)
                if (dynamics[j].v > max) max = dynamics[j].v;
            if (!Number.isFinite(max)) max = interpolate(dynamics, p.t, 'v');
            return {
                t: p.t,
                bpm: p.bpm,
                db: max
            }
        })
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
    }

    function rebuild(resetPlayheadToEnd = false) {
        // Keep the current absolute playback position when recalculating the
        // visualization (e.g. unit or smoothing changes). Only a fresh data
        // load explicitly requests the initial end position.
        const previousPlayhead = playhead;

        if (!timing.length || !dynamics.length) {
            series = [];
            updateDuration();
            draw();
            return
        }
        const raw = alignDynamics();
        const st = +$('smoothTempo').value,
            sd = +$('smoothDyn').value,
            hybridMix = Number($('hybridMix').value) / 100;
        series = raw.map(p => ({
            t: p.t,
            rawBpm: p.bpm,
            rawDb: p.db,
            bpm: smoothAt(raw, p.t, 'bpm', st, hybridMix),
            db: smoothAt(raw, p.t, 'db', sd, hybridMix)
        }));
        plotBounds = calculateBounds();
        updateDuration();
        playhead = resetPlayheadToEnd
            ? duration
            : Math.min(previousPlayhead, duration);
        $('scrub').value = duration ? playhead / duration * 1000 : 0;
        syncAxisInputs();
        $('pointCount').textContent = `${series.length.toLocaleString()} aligned points`;
        updateClock();
        draw()
    }

    function updateClock() {
        const fmt = t => `${String(Math.floor(t/60)).padStart(2,'0')}:${(t%60).toFixed(1).padStart(4,'0')}`;
        $('clock').textContent = `${fmt(playhead)} / ${fmt(duration)}`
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
        axisModes[axis] = mode;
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
        COLORS.accent = $('pointColor').value;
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
        if (mode === '2d') draw2d(w, h, exportMode);
        else {
            axisLabelLayer.classList.add('hidden');
            hideFloatingAxisLabel();
            hideCoordinateGuides();
            draw3d(w, h);
        }
    }

    function pointColor(saturation, alpha) {
        const hex = $('pointColor').value;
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

    function tempoAxisLabel() {
        return isIoiMode() ? 'INTER-ONSET INTERVAL (S)' : 'TEMPO (BPM)';
    }

    function formatTempoValue(value) {
        return value.toFixed(isIoiMode() ? 2 : 1);
    }

    function get2DLayout(w, h) {
        const b = bounds(),
            pad = { l: 64, r: 28, t: 48, b: 52 },
            pw = w - pad.l - pad.r,
            ph = h - pad.t - pad.b;
        return { b, pad, pw, ph };
    }

    function renderAxisLabels2d(w, h, layout) {
        const { b, pad, pw, ph } = layout;
        if (exportRendering) return;
        axisLabelLayer.classList.remove('hidden');
        axisLabelLayer.querySelector('.tempo-hover-zone').style.cssText =
            `left:${pad.l}px;top:${pad.t + ph}px;width:${pw}px;height:18px`;
        axisLabelLayer.querySelector('.dynamics-hover-zone').style.cssText =
            `left:28px;top:${pad.t}px;width:${Math.max(0, pad.l - 28)}px;height:${ph}px`;
        axisTickLabels.replaceChildren();
        for (let i = 0; i <= 5; i++) {
            const x = pad.l + pw * i / 5;
            const label = document.createElement('div');
            label.className = 'axis-tick-label tempo-tick';
            label.dataset.axis = 'tempo';
            label.dataset.value = String(b.xmin + (b.xmax - b.xmin) * i / 5);
            label.textContent = formatTempoValue(+label.dataset.value);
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

    function draw2d(w, h, exportMode = false) {
        const layout = get2DLayout(w, h),
            b = layout.b,
            pad = layout.pad,
            pw = layout.pw,
            ph = layout.ph;
        if (exportMode) exportRendering = true;
        renderAxisLabels2d(w, h, layout);
        if (exportMode) {
            ctx.save();
            ctx.fillStyle = COLORS.muted;
            ctx.font = '11px system-ui, -apple-system, "Segoe UI", sans-serif';
            ctx.textBaseline = 'middle';
            for (let i = 0; i <= 5; i++) {
                const x = pad.l + pw * i / 5;
                ctx.textAlign = 'center';
                ctx.fillText(formatTempoValue(b.xmin + (b.xmax - b.xmin) * i / 5), x, pad.t + ph + 19);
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
        ctx.fillText(tempoAxisLabel(), pad.l + pw / 2, h - 12);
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
            decayBase = getDecayBase();
        if ($('connectPoints').checked && end > 1) {
            // Clip connections to the plot area. Clamping each endpoint independently
            // can create artificial horizontal/vertical segments along the axes.
            ctx.save();
            ctx.beginPath();
            ctx.rect(pad.l, pad.t, pw, ph);
            ctx.clip();
            ctx.strokeStyle = document.documentElement.dataset.theme === 'dark' ? pointColor(100, 1) : COLORS
                .pointBorder;
            ctx.lineWidth = 1;
            for (let i = 1; i < end; i++) {
                const p0 = series[i - 1],
                    p1 = series[i],
                    age0 = (end - i) / (end - 1),
                    age1 = (end - 1 - i) / (end - 1),
                    opacity = $('decayOpacity').checked ? ((.1 + .9 * Math.pow(decayBase, age0 * decay)) + (.1 + .9 * Math.pow(decayBase,
                        age1 * decay))) / 2 : 1;
                ctx.globalAlpha = opacity;
                ctx.beginPath();
                ctx.moveTo(sx(p0.bpm), sy(p0.db));
                ctx.lineTo(sx(p1.bpm), sy(p1.db));
                ctx.stroke();
            }
            ctx.restore();
        }
        const showTempoDeviation = $('tempoDeviation').getAttribute('aria-pressed') === 'true',
            showDynamicsDeviation = $('dynamicsDeviation').getAttribute('aria-pressed') === 'true';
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
                const age = end <= 1 ? 0 : (end - 1 - i) / (end - 1),
                    pointAlpha = $('decayOpacity').checked ? .1 + .9 * Math.pow(decayBase, age * decay) : 1;
                ctx.globalAlpha = .72 * pointAlpha;
                ctx.beginPath();
                ctx.moveTo(x0, y0);
                ctx.lineTo(x1, y1);
                ctx.stroke();
            }
            ctx.restore();
        }
        for (let i = 0; i < end; i++) {
            const p = series[i],
                age = end <= 1 ? 0 : (end - 1 - i) / (end - 1);
            const pointSize = +$('pointSize').value,
                decayFactor = Math.pow(decayBase, age * decay),
                radius = $('decaySize').checked ? 2 + (pointSize - 2) * decayFactor : pointSize,
                alpha = $('decayOpacity').checked ? .1 + .9 * decayFactor : 1,
                sat = $('decaySaturation').checked ? 100 * decayFactor : 100;
            ctx.beginPath();
            ctx.fillStyle = pointColor(sat, alpha);
            ctx.arc(Math.max(pad.l, Math.min(pad.l + pw, sx(p.bpm))), Math.max(pad.t, Math.min(pad.t + ph, sy(p
                .db))), radius, 0, Math.PI * 2);
            ctx.fill();
            if ($('dataPointBorders').checked && i < end - 1) {
                ctx.strokeStyle = COLORS.pointBorder;
                ctx.lineWidth = .5;
                ctx.stroke()
            }
        }
        if (end) {
            const p = series[end - 1];
            ctx.beginPath();
            ctx.fillStyle = COLORS.accent;
            ctx.arc(Math.max(pad.l, Math.min(pad.l + pw, sx(p.bpm))), Math.max(pad.t, Math.min(pad.t + ph, sy(p
                .db))), Math.max(6, +$('pointSize').value) + 0.8, 0, Math.PI * 2);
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

    function draw3d(w, h) {
        const b = bounds(),
            end = upperBoundTime(playhead),
            decay = duration > 0 ? Math.max(0, Math.min(1, playhead / duration)) : 0,
            decayBase = getDecayBase(),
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
        }, tempoAxisLabel());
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
        if ($('connectPoints').checked && n > 1) {
            ctx.save();
            ctx.strokeStyle = document.documentElement.dataset.theme === 'dark' ? pointColor(100, 1) : COLORS
                .pointBorder;
            ctx.lineWidth = 1;
            for (let i = 1; i < n; i++) {
                const p0 = series[i - 1],
                    p1 = series[i],
                    coord = p => ({
                        x: Math.max(-.5, Math.min(.5, (p.bpm - (b.xmin + b.xmax) / 2) / (b.xmax - b.xmin))),
                        y: Math.max(-.5, Math.min(.5, (p.db - (b.ymin + b.ymax) / 2) / (b.ymax - b.ymin))),
                        z: (duration / 2 - p.t) / (duration || 1)
                    }),
                    q0 = project(coord(p0)),
                    q1 = project(coord(p1)),
                    age0 = end <= 1 ? 0 : (end - i) / (end - 1),
                    age1 = end <= 1 ? 0 : (end - 1 - i) / (end - 1),
                    opacity = $('decayOpacity').checked ? ((.1 + .9 * Math.pow(decayBase, age0 * decay)) + (.1 + .9 * Math.pow(decayBase,
                        age1 * decay))) / 2 : 1;
                ctx.globalAlpha = opacity;
                ctx.beginPath();
                ctx.moveTo(q0.x, q0.y);
                ctx.lineTo(q1.x, q1.y);
                ctx.stroke()
            }
            ctx.restore();
        }
        const showTempoDeviation = $('tempoDeviation').getAttribute('aria-pressed') === 'true',
            showDynamicsDeviation = $('dynamicsDeviation').getAttribute('aria-pressed') === 'true';
        if (showTempoDeviation || showDynamicsDeviation) {
            ctx.save();
            ctx.strokeStyle = 'rgba(130,144,161,.72)';
            ctx.lineWidth = 1;
            for (let i = 0; i < n; i++) {
                const p = series[i];
                if (!Number.isFinite(p.rawBpm) || !Number.isFinite(p.rawDb)) continue;
                const smoothed = project({
                        x: Math.max(-.5, Math.min(.5, (p.bpm - (b.xmin + b.xmax) / 2) / (b.xmax - b.xmin))),
                        y: Math.max(-.5, Math.min(.5, (p.db - (b.ymin + b.ymax) / 2) / (b.ymax - b.ymin))),
                        z: (duration / 2 - p.t) / (duration || 1)
                    }),
                    deviationEnd = project({
                        x: Math.max(-.5, Math.min(.5, ((showTempoDeviation ? p.rawBpm : p.bpm) -
                            (b.xmin + b.xmax) / 2) / (b.xmax - b.xmin))),
                        y: Math.max(-.5, Math.min(.5, ((showDynamicsDeviation ? p.rawDb : p.db) -
                            (b.ymin + b.ymax) / 2) / (b.ymax - b.ymin))),
                        z: (duration / 2 - p.t) / (duration || 1)
                    });
                if (Math.hypot(deviationEnd.x - smoothed.x, deviationEnd.y - smoothed.y) < .5) continue;
                const age = n <= 1 ? 0 : (n - 1 - i) / (n - 1),
                    pointAlpha = $('decayOpacity').checked ? .1 + .9 * Math.pow(decayBase, age * decay) : 1;
                ctx.globalAlpha = .72 * pointAlpha;
                ctx.beginPath();
                ctx.moveTo(smoothed.x, smoothed.y);
                ctx.lineTo(deviationEnd.x, deviationEnd.y);
                ctx.stroke();
            }
            ctx.restore();
        }
        for (let i = 0; i < n; i++) {
            const p = series[i],
                x = Math.max(-.5, Math.min(.5, (p.bpm - (b.xmin + b.xmax) / 2) / (b.xmax - b.xmin))),
                y = Math.max(-.5, Math.min(.5, (p.db - (b.ymin + b.ymax) / 2) / (b.ymax - b.ymin))),
                z = (duration / 2 - p.t) / (duration || 1),
                q = project({
                    x,
                    y,
                    z
                }),
                age = n <= 1 ? 0 : (n - 1 - i) / (n - 1);
            const pointSize = +$('pointSize').value,
                decayFactor = Math.pow(decayBase, age * decay),
                r = ($('decaySize').checked ? 2 + (pointSize - 2) * decayFactor : pointSize) * q.scale,
                alpha = $('decayOpacity').checked ? .1 + .9 * decayFactor : .88,
                sat = $('decaySaturation').checked ? 100 * decayFactor : 100;
            ctx.beginPath();
            ctx.fillStyle = pointColor(sat, alpha);
            ctx.arc(q.x, q.y, Math.max(1, r), 0, Math.PI * 2);
            ctx.fill();
            if ($('dataPointBorders').checked && i < n - 1) {
                ctx.strokeStyle = COLORS.pointBorder;
                ctx.lineWidth = .5;
                ctx.stroke()
            }
        }
        if (end) {
            const p = series[end - 1],
                x = Math.max(-.5, Math.min(.5, (p.bpm - (b.xmin + b.xmax) / 2) / (b.xmax - b.xmin))),
                y = Math.max(-.5, Math.min(.5, (p.db - (b.ymin + b.ymax) / 2) / (b.ymax - b.ymin))),
                z = (duration / 2 - p.t) / (duration || 1),
                q = project({
                    x,
                    y,
                    z
                });
            ctx.beginPath();
            ctx.fillStyle = COLORS.accent;
            ctx.arc(q.x, q.y, Math.max(6, +$('pointSize').value + 0.5) * q.scale, 0, Math.PI * 2);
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
        rebuild();
    });

    function updateHybridBalanceLabels() {
        const quadratic = Math.max(0, Math.min(100, Number($('hybridMix').value)));
        $('gaussianMixLabel').textContent = `${100 - quadratic}% Gaussian`;
        $('quadraticMixLabel').textContent = `Quadratic ${quadratic}%`;
    }

    $('hybridMix').addEventListener('input', () => {
        updateHybridBalanceLabels();
        writeStore(safeStore('sessionStorage'), 'pw.hybridMix', $('hybridMix').value);
        rebuild();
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
        rebuild();
    });
    $('mode2d').addEventListener('click', () => setMode('2d'));
    $('mode3d').addEventListener('click', () => setMode('3d'));
    $('playBtn').addEventListener('click', togglePlay);
    $('scrub').addEventListener('input', () => {
        stopPlayback();
        playhead = duration * (+$('scrub').value / 1000);
        if (audio && audioReady && Number.isFinite(audio.duration) && audio.duration > 0) {
            audio.currentTime = Math.min(audio.duration, Math.max(0, playhead));
            audioEnded = playhead >= audio.duration;
        }
        updateClock();
        draw()
    });
    function stateValueForDrag(axis) {
        if (!axisRangeDrag || axisRangeDrag.axis !== axis) return null;
        const range = manualRanges[axis];
        return axisRangeDrag.selectedLimit === 'min' ? range.min : range.max;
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
    canvas.addEventListener('pointerleave', () => {
        if (!axisRangeDrag) hideCoordinateGuides();
        if (mode === '2d' && !axisRangeDrag) canvas.style.cursor = 'default';
    });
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
            sliderValue > 0 ? Math.pow(10, sliderValue) : 
            -Math.pow(10, -sliderValue)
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
            message('Audio loaded and ready for playback.');
        };
        const markFailed = () => {
            if (audio !== media) return;
            audioReady = false;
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
        if (kind === 'timing') {
            timing = data;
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
        message(kind === 'timing' ? `Loaded ${data.length} tapping observations.` :
            `Loaded ${data.length.toLocaleString()} dynamics samples.`);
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
})();
