// Sidebar controls and their persistence/event wiring.
import { applyTheme, applyHighContrast, updateDecayLevelSwitch } from '../preferences.js';

export function createControlsController({ $, document, safeStore, readStore, writeStore, appState,
    draw, rebuild, scheduleRebuild, setMode, setAspectRatio, syncAxisInputs }) {
    let smoothingSyncEnabled = readStore(safeStore('localStorage'), 'pw.smoothingSync', 'false') === 'true';

    function setSmoothingValue(id, value) {
        const input = $(id);
        const outputId = id === 'smoothTempo' ? 'smoothTempoVal' : 'smoothDynVal';
        const normalized = Math.max(Number(input.min), Math.min(Number(input.max), Math.round(value * 10) / 10));
        input.value = normalized.toFixed(1);
        $(outputId).textContent = normalized.toFixed(1) + ' s';
        writeStore(safeStore('sessionStorage'), id === 'smoothTempo' ? 'pw.smoothTempo' : 'pw.smoothDyn', input.value);
    }

    function bindSmoothing() {
        $('smoothingSync').setAttribute('aria-pressed', String(smoothingSyncEnabled));
        $('smoothingSync').classList.toggle('active', smoothingSyncEnabled);
        for (const [id, out, otherId] of [['smoothTempo', 'smoothTempoVal', 'smoothDyn'], ['smoothDyn', 'smoothDynVal', 'smoothTempo']]) {
            $(id).addEventListener('input', () => {
                const value = Number($(id).value);
                $(out).textContent = value.toFixed(1) + ' s';
                writeStore(safeStore('sessionStorage'), id === 'smoothTempo' ? 'pw.smoothTempo' : 'pw.smoothDyn', $(id).value);
                if (smoothingSyncEnabled) setSmoothingValue(otherId, value);
                scheduleRebuild();
            });
        }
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
    }

    function bindRenderControls() {
        $('tapValue').addEventListener('change', () => {
            const rhythmicValue = +$('tapValue').value;
            appState.timing = appState.timing.map(p => ({ ...p, bpm: rhythmicValue === 0 ? p.dt : 60 / p.dt * rhythmicValue }));
            syncAxisInputs();
            rebuild();
        });
        $('mode2d').addEventListener('click', () => setMode('2d'));
        $('mode3d').addEventListener('click', () => setMode('3d'));
        document.querySelectorAll('[data-aspect-ratio]').forEach(button =>
            button.addEventListener('click', () => setAspectRatio(button.dataset.aspectRatio)));
        $('pointSize').addEventListener('input', () => {
            $('pointSizeVal').textContent = (+$('pointSize').value).toFixed(1);
            writeStore(safeStore('localStorage'), 'pw.pointSize', $('pointSize').value);
            draw();
        });
        for (const id of ['decaySize', 'decayOpacity', 'decaySaturation']) $(id).addEventListener('change', () => {
            writeStore(safeStore('localStorage'), 'pw.' + id, $(id).checked); draw();
        });
        document.querySelectorAll('[data-decay-level]').forEach(button => button.addEventListener('click', () => {
            $('decayLevel').value = button.dataset.decayLevel;
            updateDecayLevelSwitch($);
            writeStore(safeStore('localStorage'), 'pw.decayLevel', $('decayLevel').value);
            draw();
        }));
        $('pointColor').addEventListener('input', () => { writeStore(safeStore('localStorage'), 'pw.pointColor', $('pointColor').value); draw(); });
        $('dataPointBorders').addEventListener('change', () => { writeStore(safeStore('localStorage'), 'pw.dataPointBorders', $('dataPointBorders').checked); draw(); });
        $('connectPoints').addEventListener('change', () => { writeStore(safeStore('localStorage'), 'pw.connectPoints', $('connectPoints').checked); draw(); });
        $('plotGridLines').addEventListener('change', () => {
            writeStore(safeStore('localStorage'), 'pw.plotGridLines', $('plotGridLines').checked);
            draw();
        });
        $('plotAxisLabels').addEventListener('change', () => {
            appState.plotAxisLabels = $('plotAxisLabels').checked;
            writeStore(safeStore('localStorage'), 'pw.plotAxisLabels', $('plotAxisLabels').checked);
            draw();
        });
        const bindDeviationToggle = (id, storageKey) => {
            const button = $(id);
            button.addEventListener('click', () => {
                const enabled = button.getAttribute('aria-pressed') !== 'true';
                button.setAttribute('aria-pressed', String(enabled));
                writeStore(safeStore('sessionStorage'), storageKey, enabled);
                draw();
            });
        };
        bindDeviationToggle('tempoDeviation', 'pw.tempoDeviation');
        bindDeviationToggle('dynamicsDeviation', 'pw.dynamicsDeviation');
    }

    function bindAppearanceControls() {
        $('themeLight').addEventListener('click', () => { applyTheme('light', $, safeStore, writeStore); draw(); });
        $('themeDark').addEventListener('click', () => { applyTheme('dark', $, safeStore, writeStore); draw(); });
        $('highContrast').addEventListener('change', () => { applyHighContrast($('highContrast').checked, $, safeStore, writeStore); draw(); });
    }

    function attach() { bindSmoothing(); bindRenderControls(); bindAppearanceControls(); }
    return { attach, get smoothingSyncEnabled() { return smoothingSyncEnabled; } };
}
