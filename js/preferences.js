// Preference and appearance management.
// Storage access and DOM lookup are injected by the application entry point.

export function applyTheme(theme, $, safeStore, writeStore, persist = true) {
    document.documentElement.dataset.theme = theme;
    $('colorScheme').setAttribute('content', theme);
    $('themeLight').classList.toggle('active', theme === 'light');
    $('themeDark').classList.toggle('active', theme === 'dark');
    $('themeLight').setAttribute('aria-pressed', String(theme === 'light'));
    $('themeDark').setAttribute('aria-pressed', String(theme === 'dark'));
    if (persist) writeStore(safeStore('localStorage'), 'pw.theme', theme);
}

export function applyHighContrast(enabled, $, safeStore, writeStore, persist = true) {
    document.documentElement.dataset.contrast = enabled ? 'high' : 'normal';
    $('highContrast').checked = enabled;
    if (persist) writeStore(safeStore('localStorage'), 'pw.highContrast', enabled);
}

export function getDecayMixFactor($) {
    return ({
        strong: 0.75,
        medium: 0.45,
        weak: 0.15
    })[$('decayLevel').value] || 0.45;
}

export function updateDecayLevelSwitch($) {
    document.querySelectorAll('[data-decay-level]').forEach(button => {
        const active = button.dataset.decayLevel === $('decayLevel').value;
        button.classList.toggle('active', active);
        button.setAttribute('aria-pressed', String(active));
    });
}

export function restorePreferences($, safeStore, readStore, writeStore, state) {
    const default_theme = window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
    const theme = readStore(safeStore('localStorage'), 'pw.theme', default_theme) === 'light' ? 'light' : 'dark';
    const highcontrast = readStore(safeStore('localStorage'), 'pw.highContrast', 'false') === 'true';
    applyTheme(theme, $, safeStore, writeStore, false);
    applyHighContrast(highcontrast, $, safeStore, writeStore, false);
    $('smoothTempo').value = readStore(safeStore('sessionStorage'), 'pw.smoothTempo', '1.2');
    $('smoothDyn').value = readStore(safeStore('sessionStorage'), 'pw.smoothDyn', '1.2');
    const savedMode = readStore(safeStore('sessionStorage'), 'pw.mode', '2d');
    const savedAspectRatio = readStore(safeStore('localStorage'), 'pw.aspectRatio', 'free');
    state.aspectRatio = ['free', '1:1', '4:3'].includes(savedAspectRatio) ? savedAspectRatio : 'free';
    const mode = savedMode === '3d' ? '3d' : '2d';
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
    updateDecayLevelSwitch($);
    $('dataPointBorders').checked = readStore(safeStore('localStorage'), 'pw.dataPointBorders', 'true') ===
        'true';
    $('connectPoints').checked = readStore(safeStore('localStorage'), 'pw.connectPoints', 'false') ===
        'true';
    $('plotGridLines').checked = readStore(safeStore('localStorage'), 'pw.plotGridLines', 'true') ===
        'true';
    $('plotAxisLabels').checked = readStore(safeStore('localStorage'), 'pw.plotAxisLabels', 'true') ===
        'true';
    state.plotAxisLabels = $('plotAxisLabels').checked;
    $('tempoDeviation').setAttribute('aria-pressed',
        String(readStore(safeStore('sessionStorage'), 'pw.tempoDeviation', 'false') === 'true'));
    $('dynamicsDeviation').setAttribute('aria-pressed',
        String(readStore(safeStore('sessionStorage'), 'pw.dynamicsDeviation', 'false') === 'true'));
    state.playbackOffsetMs = Math.max(-1000, Math.min(1000, Number(readStore(safeStore('localStorage'),
        'pw.playbackOffsetMs', '0')) || 0));
    $('playbackOffset').value = state.playbackOffsetMs === 0 ? 0 :
        Math.sign(state.playbackOffsetMs) * Math.log2(Math.abs(state.playbackOffsetMs));
    $('playbackOffsetVal').textContent = `${state.playbackOffsetMs} ms`;
    $('pointColor').value = readStore(safeStore('localStorage'), 'pw.pointColor', '#f21c1c');
    $('smoothTempoVal').textContent = Number($('smoothTempo').value).toFixed(1) + ' s';
    $('smoothDynVal').textContent = Number($('smoothDyn').value).toFixed(1) + ' s';
    $('mode2d').classList.toggle('active', mode === '2d');
    $('mode3d').classList.toggle('active', mode === '3d');
    $('mode2d').setAttribute('aria-pressed', String(mode === '2d'));
    $('mode3d').setAttribute('aria-pressed', String(mode === '3d'));
    document.querySelectorAll('[data-aspect-ratio]').forEach(button => {
        const active = button.dataset.aspectRatio === state.aspectRatio;
        button.classList.toggle('active', active);
        button.setAttribute('aria-pressed', String(active));
    });
    return mode;
}
