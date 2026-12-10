import { appState } from '../state.js';

    export function smoothValues(data, key, sigma) {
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

    export function interpolate(data, t, key) {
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
    export function alignDynamics() {
        const result = new Array(appState.timing.length);
        let lo = 0, hi = 0;
        const last = appState.dynamics.length - 1;
        for (let i = 0; i < appState.timing.length; i++) {
            const p = appState.timing[i];
            const left = i ? ((appState.timing[i - 1].t + p.t) / 2) :
                (p.t - (appState.timing[1].t - p.t) / 2);
            const right = i < appState.timing.length - 1 ? ((p.t + appState.timing[i + 1].t) / 2) :
                (p.t + (p.t - appState.timing[i - 1].t) / 2);
            // Timing and dynamics are chronological. Advance the inclusive
            // [left, right] window boundaries instead of binary-searching twice
            // for every timing observation.
            while (lo < appState.dynamics.length && appState.dynamics[lo].t < left) lo++;
            if (hi < lo) hi = lo;
            while (hi < appState.dynamics.length && appState.dynamics[hi].t <= right) hi++;
            let max = -Infinity;
            for (let j = lo; j < hi; j++)
                if (appState.dynamics[j].v > max) max = appState.dynamics[j].v;
            if (!Number.isFinite(max)) max = interpolate(appState.dynamics, p.t, 'v');
            result[i] = { t: p.t, bpm: p.bpm, db: max };
        }
        return result;
    }

