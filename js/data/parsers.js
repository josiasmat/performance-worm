    export function parseRows(text) {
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

    export function firstNumbers(rows, count) {
        return rows.map(r => r.nums.filter(x => x !== null)).filter(a => a.length >= count)
    }

    export const TEMPO_UNITS = [
        { value: 4, name: 'whole note' },
        { value: 2, name: 'half note' },
        { value: 1, name: 'quarter note' },
        { value: 0.5, name: 'eighth note' },
        { value: 1 / 3, name: 'eighth-note triplet' },
        { value: 0.25, name: 'sixteenth note' },
        { value: 0.125, name: 'thirty-second note' }
    ];

    export function median(values) {
        if (!values.length) return NaN;
        const sorted = [...values].sort((a, b) => a - b);
        const mid = Math.floor(sorted.length / 2);
        return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
    }

    function extractLabelEntries(rows, timestampColumn) {
        const entries = [];
        rows.forEach((row, index) => {
            for (let col = 0; col < row.cells.length; col++) {
                if (col === timestampColumn) continue;
                const label = row.cells[col].trim();
                if (/^\d+(?:[.:]\d+){0,2}$/.test(label)) {
                    entries.push({ index, label });
                    break;
                }
            }
        });
        return entries;
    }

    function unitForSubdivisions(subdivisions) {
        const mapping = { 1: 1, 2: 0.5, 3: 1 / 3, 4: 0.25, 8: 0.125 };
        return mapping[subdivisions] ?? null;
    }

    function consistentTypicalValue(values, minimumCount = 2) {
        if (values.length < minimumCount) return null;
        const frequency = new Map();
        for (const value of values) frequency.set(value, (frequency.get(value) || 0) + 1);
        const [value, occurrences] = [...frequency.entries()].sort((a, b) => b[1] - a[1])[0];
        const consistency = occurrences / values.length;
        return consistency >= 0.65 ? { value, confidence: consistency } : null;
    }

    function inferDirectLabelUnit(entries) {
        // Explicit bar.beat.division labels provide the strongest evidence.
        const divisionGroups = new Map();
        for (const { label } of entries) {
            const match = label.match(/^(\d+)[.:](\d+)[.:](\d+)$/);
            if (!match) continue;
            const beatKey = `${match[1]}.${match[2]}`;
            if (!divisionGroups.has(beatKey)) divisionGroups.set(beatKey, new Set());
            divisionGroups.get(beatKey).add(Number(match[3]));
        }
        if (divisionGroups.size >= 2) {
            const counts = [...divisionGroups.values()].map(divisions => divisions.size);
            const typical = consistentTypicalValue(counts);
            const value = typical && unitForSubdivisions(typical.value);
            if (value) return { value, source: 'inferred from labels', confidence: typical.confidence };
        }

        // For bar.beat labels, use the distance between successive beat markers.
        // This works both when each beat label is repeated on every tap and when
        // it appears only on the first tap of that beat.
        const beatPositions = new Map();
        for (const { index, label } of entries) {
            const match = label.match(/^(\d+)[.:](\d+)$/);
            if (!match) continue;
            const key = `${match[1]}.${match[2]}`;
            if (!beatPositions.has(key)) beatPositions.set(key, index);
        }
        const orderedBeatPositions = [...beatPositions.values()].sort((a, b) => a - b);
        const beatSpacings = [];
        for (let i = 1; i < orderedBeatPositions.length; i++) {
            const distance = orderedBeatPositions[i] - orderedBeatPositions[i - 1];
            if (distance > 0) beatSpacings.push(distance);
        }
        const typicalSpacing = consistentTypicalValue(beatSpacings);
        const beatUnit = typicalSpacing && unitForSubdivisions(typicalSpacing.value);
        if (beatUnit) return { value: beatUnit, source: 'inferred from labels', confidence: typicalSpacing.confidence };

        return null;
    }

    function inferBarConstrainedUnit(entries, statistical) {
        const barPositions = new Map();
        for (const { index, label } of entries) {
            if (!/^\d+$/.test(label)) continue;
            const bar = Number(label);
            if (!barPositions.has(bar)) barPositions.set(bar, index);
        }
        const orderedBarPositions = [...barPositions.values()].sort((a, b) => a - b);
        const barSpacings = [];
        for (let i = 1; i < orderedBarPositions.length; i++) {
            const distance = orderedBarPositions[i] - orderedBarPositions[i - 1];
            if (distance > 0) barSpacings.push(distance);
        }
        const typicalBarSpacing = consistentTypicalValue(barSpacings);
        if (!typicalBarSpacing) return null;

        // Bar labels establish taps per measure, but not the meter. Consider
        // the two common simple-meter interpretations discussed for this data:
        // 2 or 4 beats per bar. The statistical estimate chooses between them.
        const candidates = [2, 4]
            .map(beatsPerBar => typicalBarSpacing.value / beatsPerBar)
            .filter(Number.isInteger)
            .map(unitForSubdivisions)
            .filter(value => value !== null);
        if (!candidates.length) return null;

        const selected = candidates.sort((a, b) =>
            Math.abs(Math.log2(a / statistical.value)) -
            Math.abs(Math.log2(b / statistical.value))
        )[0];
        return {
            value: selected,
            source: 'inferred from hybrid method',
            confidence: typicalBarSpacing.confidence,
            unconstrainedValue: statistical.value
        };
    }

    export function inferLabelUnit(rows, timestampColumn) {
        return inferDirectLabelUnit(extractLabelEntries(rows, timestampColumn));
    }

    export function inferStatisticalUnit(points) {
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
        return { value: candidates[0].value, source: 'inferred from statistical method', bpm: candidates[0].bpm };
    }

    export function inferPointLabelUnit(points) {
        const entries = points.map((point, index) => ({
            index,
            label: String(point.label || '').trim()
        })).filter(entry => entry.label && /^\d+(?:[.:]\d+){0,2}$/.test(entry.label));
        return inferDirectLabelUnit(entries);
    }

    export function detectTempoUnit(points, rows = null, timestampColumn = 0) {
        const entries = rows
            ? extractLabelEntries(rows, timestampColumn)
            : points.map((point, index) => ({ index, label: String(point.label || '').trim() }))
                .filter(entry => entry.label && /^\d+(?:[.:]\d+){0,2}$/.test(entry.label));

        const direct = inferDirectLabelUnit(entries);
        if (direct) return direct;

        const statistical = inferStatisticalUnit(points);
        return inferBarConstrainedUnit(entries, statistical) || statistical;
    }

    export function isSvlDocument(text) {
        return /^\s*(?:<\?xml[\s\S]*?\?>\s*)?(?:<!DOCTYPE[\s\S]*?>\s*)?<sv(?:\s|>)/i.test(text);
    }

    export function parseSvlPoints(text, kind) {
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

    export function readSvlTiming(text) {
        const source = parseSvlPoints(text, 'timing');
        const points = [];
        for (const point of source) {
            if (points.length && point.t <= points[points.length - 1].t) continue;
            points.push({ t: point.t, label: point.label || null });
        }
        if (points.length < 2) throw Error('The SVL tapping layer must contain at least two distinct time instants.');

        const result = points.map((point, index) => {
            let dt;
            if (index !== 0) 
                dt = point.t - points[index - 1].t;
            else 
                dt = points[index + 1].t - point.t;
            return { ...point, dt, bpm: 60 / dt };
        }).filter(point => point.dt > 0 && Number.isFinite(point.dt));
        result._detection = detectTempoUnit(result);
        return result;
    }

    export function readSvlDynamics(text) {
        const source = parseSvlPoints(text, 'dynamics');
        const points = source.map(point => ({ t: point.t, v: point.value }));
        if (points.length < 2) throw Error('The SVL dynamics layer must contain at least two numeric samples.');
        return points;
    }

    export function readTiming(text) {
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

    export function readDynamics(text) {
        if (isSvlDocument(text)) return readSvlDynamics(text);
        const vals = firstNumbers(parseRows(text), 2).map(a => ({
            t: a[0],
            v: a[1]
        })).sort((a, b) => a.t - b.t);
        if (vals.length < 2) throw Error('Dynamics CSV must contain timestamp and measurement columns.');
        return vals
    }

