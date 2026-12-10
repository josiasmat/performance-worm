// Audio loading and playback transport. UI/data/rendering operations are injected
// so this module does not depend on the application entry point or plot modules.
export function createPlaybackController({
    appState, $, getDuration, updateClock, updateDuration, updateStatistics,
    draw, message, writeStore, safeStore
}) {
    const setPlayButton = playing => {
        // $('playBtn').textContent = playing ? 'Ⅱ' : '▶';
        $('playBtn').setAttribute('aria-label', playing ? 'Pause' : 'Play');
        $('playBtn').title = playing ? 'Pause' : 'Play';
    };

    function stop() {
        appState.playing = false;
        appState.starting = false;
        appState.playRequest++;
        if (appState.rafId) cancelAnimationFrame(appState.rafId);
        appState.rafId = 0;
        if (appState.audio && !appState.audio.paused) appState.audio.pause();
        setPlayButton(false);
    }

    function tick(now) {
        if (!appState.playing) return;
        const duration = getDuration();
        if (appState.audio && appState.audioReady && !appState.audioEnded && !appState.audio.paused) {
            // Audio remains the reference clock; offset affects only visualization time.
            appState.playhead = Math.min(duration, Math.max(0,
                appState.audio.currentTime - appState.playbackOffsetMs / 1000));
            appState.lastFrame = now;
        } else {
            if (!appState.lastFrame) appState.lastFrame = now;
            const dt = Math.min(.1, (now - appState.lastFrame) / 1000);
            appState.lastFrame = now;
            appState.playhead = Math.min(duration, appState.playhead + dt);
        }
        $('scrub').value = duration ? appState.playhead / duration * 1000 : 0;
        updateClock();
        draw();
        if (appState.playhead >= duration) {
            stop();
            return;
        }
        appState.rafId = requestAnimationFrame(tick);
    }

    async function toggle() {
        if (appState.starting) { stop(); return; }
        if (!appState.series.length) { message('Load both timing and dynamics data first.'); return; }
        if (appState.playing) { stop(); return; }
        const duration = getDuration();
        if (appState.playhead >= duration) appState.playhead = 0;
        const request = ++appState.playRequest;
        appState.starting = true;
        setPlayButton(false);
        if (appState.audio) {
            try {
                if (!appState.audioReady) {
                    await new Promise((resolve, reject) => {
                        const media = appState.audio;
                        const cleanup = () => {
                            media.removeEventListener('canplaythrough', ok);
                            media.removeEventListener('error', bad);
                        };
                        const ok = () => {
                            cleanup();
                            if (media === appState.audio && media.readyState >= 4) {
                                appState.audioReady = true;
                                resolve();
                            } else if (media !== appState.audio) reject(Error('Audio selection changed'));
                        };
                        const bad = () => { cleanup(); reject(Error('Audio could not be prepared')); };
                        media.addEventListener('canplaythrough', ok, { once: true });
                        media.addEventListener('error', bad, { once: true });
                        if (media.readyState >= 4) ok();
                    });
                }
                if (request !== appState.playRequest) return;
                appState.audioEnded = !Number.isFinite(appState.audio.duration) ||
                    appState.audio.currentTime >= appState.audio.duration;
                await (appState.audioEnded ? Promise.resolve() : appState.audio.play());
                if (request !== appState.playRequest) { appState.audio.pause(); return; }
                if (!appState.audioEnded) {
                    appState.playhead = Math.min(duration, Math.max(0,
                        appState.audio.currentTime - appState.playbackOffsetMs / 1000));
                }
            } catch {
                if (request !== appState.playRequest) return;
                appState.starting = false;
                message('Audio playback could not start. Check the file format or try again.');
                setPlayButton(false);
                return;
            }
        }
        if (request !== appState.playRequest) return;
        appState.starting = false;
        appState.playing = true;
        appState.lastFrame = 0;
        setPlayButton(true);
        appState.rafId = requestAnimationFrame(tick);
    }

    function seekToPlayhead() {
        const duration = getDuration();
        appState.playhead = duration * (+$('scrub').value / 1000);
        if (appState.audio && appState.audioReady && Number.isFinite(appState.audio.duration) && appState.audio.duration > 0) {
            const audioPosition = appState.playhead + appState.playbackOffsetMs / 1000;
            appState.audio.currentTime = Math.min(appState.audio.duration, Math.max(0, audioPosition));
            appState.audioEnded = appState.audio.currentTime >= appState.audio.duration;
        }
        updateClock();
        draw();
    }

    function applyOffset(previousOffsetMs) {
        const duration = getDuration();
        if (appState.audio && appState.audioReady && Number.isFinite(appState.audio.duration)) {
            const wasAtEnd = duration > 0 && appState.playhead >= duration - 0.001;
            const audioClockIsActive = appState.playing && !appState.audioEnded && !appState.audio.paused;
            const requestedPlayhead = audioClockIsActive
                ? appState.audio.currentTime - appState.playbackOffsetMs / 1000
                : appState.playhead + (previousOffsetMs - appState.playbackOffsetMs) / 1000;
            appState.playhead = wasAtEnd || requestedPlayhead >= duration
                ? duration : Math.max(0, requestedPlayhead);
            updateClock();
            $('scrub').value = duration ? appState.playhead / duration * 1000 : 0;
        }
        draw();
    }

    function loadAudioFile(file) {
        if (!file) return;
        if (!file.type.startsWith('audio/')) { message('Please select a supported audio file.'); return; }
        stop();
        if (appState.audio) {
            appState.audio.pause();
            appState.audio.removeAttribute('src');
            appState.audio.load();
        }
        if (appState.audioUrl) URL.revokeObjectURL(appState.audioUrl);
        const media = new Audio();
        appState.audio = media;
        appState.audioUrl = URL.createObjectURL(file);
        appState.audioReady = false;
        appState.audioEnded = false;
        media.preload = 'auto';
        const status = $('audioName');
        status.textContent = 'Loading audio…';
        status.classList.remove('failed');
        status.classList.add('loading');
        const markLoaded = () => {
            if (appState.audio !== media || appState.audioReady) return;
            appState.audioReady = true;
            status.classList.remove('loading', 'failed');
            status.textContent = file.name;
            $('playbackOffset').removeAttribute('disabled');
            $('playbackOffsetReset').removeAttribute('disabled');
            updateStatistics();
            message('Audio loaded and ready for playback.');
        };
        const markFailed = () => {
            if (appState.audio !== media) return;
            appState.audioReady = false;
            updateStatistics();
            status.classList.remove('loading');
            status.classList.add('failed');
            status.textContent = `Audio load failed · ${file.name}`;
            $('playbackOffset').setAttribute('disabled', '');
            $('playbackOffsetReset').setAttribute('disabled', '');
            message('Unable to load or decode the selected audio file.');
        };
        media.addEventListener('loadedmetadata', () => { if (appState.audio === media) updateDuration(); });
        media.addEventListener('durationchange', () => { if (appState.audio === media) updateDuration(); });
        media.addEventListener('canplaythrough', markLoaded);
        media.addEventListener('error', markFailed);
        media.addEventListener('ended', () => {
            if (appState.audio !== media) return;
            appState.audioEnded = true;
            appState.lastFrame = 0;
        });
        media.src = appState.audioUrl;
        media.load();
    }

    function attach() {
        $('playBtn').addEventListener('click', toggle);
        $('scrub').addEventListener('input', seekToPlayhead);
        $('audioBtn').addEventListener('click', () => $('audioFile').click());
        $('audioFile').addEventListener('change', event => {
            loadAudioFile(event.target.files[0]);
            event.target.value = '';
        });
        $('playbackOffset').addEventListener('input', () => {
            const previousOffsetMs = appState.playbackOffsetMs;
            const sliderValue = Number($('playbackOffset').value) || 0;
            appState.playbackOffsetMs = Math.max(-1000, Math.min(1000, Math.round(
                sliderValue == 0 ? 0 : sliderValue > 0 ? Math.pow(2, sliderValue) : -Math.pow(2, -sliderValue))));
            $('playbackOffsetVal').textContent = `${appState.playbackOffsetMs} ms`;
            writeStore(safeStore('localStorage'), 'pw.playbackOffsetMs', appState.playbackOffsetMs);
            applyOffset(previousOffsetMs);
        });
        $('playbackOffsetReset').addEventListener('click', () => {
            const previousOffsetMs = appState.playbackOffsetMs;
            appState.playbackOffsetMs = 0;
            $('playbackOffset').value = '0';
            $('playbackOffsetVal').textContent = '0 ms';
            writeStore(safeStore('localStorage'), 'pw.playbackOffsetMs', 0);
            applyOffset(previousOffsetMs);
        });
    }

    return { attach, stop, toggle, loadAudioFile, seekToPlayhead, applyOffset };
}
