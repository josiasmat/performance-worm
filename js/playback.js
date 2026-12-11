// Audio loading and playback transport.
// Audio is decoded once to PCM and played through AudioBufferSourceNodes.
// This avoids repeated HTMLMediaElement seeks, which are unreliable in some
// browser/codec combinations (notably VBR MP3 seeking in Firefox).
export function createPlaybackController({
    appState, $, window, getDuration, updateClock, updateDuration, updateStatistics,
    draw, message, writeStore, safeStore
}) {
    let audioLoadRequest = 0;
    const scheduledAudioSources = new Set();

    const SEEK_FADE_OUT_SECONDS = 0.02;
    const SEEK_FADE_IN_SECONDS = 0.1;
    const PLAY_START_FADE_IN_SECONDS = 0.02;
    const PLAY_STOP_FADE_OUT_SECONDS = 0.02;
    
    let stopTimer = 0;
    let stopTransitionId = 0;

    const setPlayButton = playing => {
        $('playBtn').setAttribute('aria-label', playing ? 'Pause' : 'Play');
        $('playBtn').title = playing ? 'Pause' : 'Play';
    };

    function rampGain(parameter, target, startTime, duration) {
        // Hold the instantaneous value before scheduling the new ramp. This
        // avoids jumps when rapid pointer movements replace pending ramps.
        if (typeof parameter.cancelAndHoldAtTime === 'function') {
            parameter.cancelAndHoldAtTime(startTime);
        } else {
            parameter.cancelScheduledValues(startTime);
            parameter.setValueAtTime(parameter.value, startTime);
        }
        parameter.linearRampToValueAtTime(target, startTime + duration);
    }

    function ensureMasterGain() {
        const context = ensureAudioContext();
        if (!appState.audioMasterGainNode) {
            const gain = context.createGain();
            gain.gain.value = 1;
            gain.connect(context.destination);
            appState.audioMasterGainNode = gain;
        }
        return appState.audioMasterGainNode;
    }

    function setSeekingGain(seeking) {
        appState.isSeeking = seeking;
        const gain = appState.audioMasterGainNode,
            context = appState.audioContext;
        if (!gain || !context || context.state === 'closed') return;
        rampGain(gain.gain, 1, context.currentTime, seeking ? 0.008 : 0.015);
    }

    function disposeAudioSource(source, sourceGain) {
        source.onended = null;
        try { source.stop(); } catch {}
        try { source.disconnect(); } catch {}
        try { sourceGain?.disconnect(); } catch {}
        for (const entry of scheduledAudioSources) {
            if (entry.source === source) {
                scheduledAudioSources.delete(entry);
                break;
            }
        }
    }

    function stopAllAudioSources() {
        appState.audioSource = null;
        appState.audioSourceGainNode = null;
        for (const entry of [...scheduledAudioSources]) {
            disposeAudioSource(entry.source, entry.gain);
        }
    }

    function stopAudioSource(fadeOutSeconds = 0) {
        const source = appState.audioSource,
            sourceGain = appState.audioSourceGainNode;
        appState.audioSource = null;
        appState.audioSourceGainNode = null;
        if (!source) return;

        const context = appState.audioContext;
        if (fadeOutSeconds > 0 && sourceGain && context?.state === 'running') {
            const now = context.currentTime;
            rampGain(sourceGain.gain, 0, now, fadeOutSeconds);
            // Let the short fade finish before stopping and disconnecting the
            // old source. Keep it tracked so pause/file replacement can still
            // stop it immediately if the transition is interrupted.
            try {
                source.stop(now + fadeOutSeconds + 0.001);
                return;
            } catch {}
        }
        disposeAudioSource(source, sourceGain);
    }

    function ensureAudioContext() {
        if (appState.audioContext) return appState.audioContext;
        const AudioContextClass = window.AudioContext || window.webkitAudioContext;
        if (!AudioContextClass) throw new Error('Web Audio is not supported by this browser.');
        appState.audioContext = new AudioContextClass();
        return appState.audioContext;
    }

    function getAudioPosition(playhead = appState.playhead) {
        if (!appState.audioReady || !appState.audioBuffer) return { state: 'unavailable', time: null };
        const time = playhead + appState.playbackOffsetMs / 1000;
        if (!Number.isFinite(time) || time < 0) return { state: 'before', time: null };
        if (time >= appState.audioBuffer.duration) return { state: 'after', time: null };
        return { state: 'within', time };
    }

    // Schedule the exact audio position corresponding to the visualization
    // playhead. Negative audio positions are represented as a delayed start:
    // the source begins at buffer time zero when the timeline reaches it.
    function scheduleAudio(playhead = appState.playhead, fadeInSeconds = SEEK_FADE_IN_SECONDS) {
        // A seek replaces the old source with a brief fade-out/fade-in rather
        // than an instantaneous stop/start, reducing waveform discontinuities.
        stopAudioSource(SEEK_FADE_OUT_SECONDS);
        const context = appState.audioContext,
            buffer = appState.audioBuffer,
            position = getAudioPosition(playhead);
        appState.audioEnded = position.state === 'after';
        if (!context || !buffer || !appState.audioReady || position.state === 'after' ||
            position.state === 'unavailable') return;

        const delay = position.state === 'before' ? -(
            playhead + appState.playbackOffsetMs / 1000) : 0;
        const bufferOffset = position.state === 'before' ? 0 : position.time;
        if (bufferOffset >= buffer.duration) return;

        const source = context.createBufferSource(),
            sourceGain = context.createGain(),
            masterGain = ensureMasterGain(),
            startAt = context.currentTime + Math.max(0, delay);
        source.buffer = buffer;
        sourceGain.gain.setValueAtTime(0, startAt);
        sourceGain.gain.linearRampToValueAtTime(1, startAt + fadeInSeconds);
        source.connect(sourceGain);
        sourceGain.connect(masterGain);
        appState.audioSource = source;
        appState.audioSourceGainNode = sourceGain;
        appState.audioEnded = false;
        const sourceEntry = { source, gain: sourceGain };
        scheduledAudioSources.add(sourceEntry);
        source.onended = () => {
            if (appState.audioSource === source) {
                appState.audioSource = null;
                appState.audioSourceGainNode = null;
                appState.audioEnded = true;
            }
            scheduledAudioSources.delete(sourceEntry);
            try { source.disconnect(); } catch {}
            try { sourceGain.disconnect(); } catch {}
        };
        try {
            source.start(startAt, bufferOffset);
        } catch (error) {
            if (appState.audioSource === source) {
                appState.audioSource = null;
                appState.audioSourceGainNode = null;
            }
            appState.audioEnded = true;
            scheduledAudioSources.delete(sourceEntry);
            try { source.disconnect(); } catch {}
            try { sourceGain.disconnect(); } catch {}
            console.warn('Audio source could not be scheduled:', error);
        }
    }

    function setPlaybackAnchor() {
        const context = appState.audioContext;
        if (appState.audioReady && context && context.state === 'running') {
            appState.playbackAnchorPlayhead = appState.playhead;
            appState.playbackAnchorContextTime = context.currentTime;
            appState.playbackClock = 'audio-context';
        } else {
            appState.lastFrame = 0;
            appState.playbackClock = 'animation-frame';
        }
    }

    function cancelPendingStop() {
        stopTransitionId++;
        if (stopTimer) window.clearTimeout(stopTimer);
        stopTimer = 0;
    }

    function getOutputDrainSeconds(context) {
        // Keep the AudioContext alive long enough for audio already queued by
        // the output device to drain after the gain ramp reaches silence.
        const baseLatency = Number.isFinite(context.baseLatency)
            ? Math.max(0, context.baseLatency) : 0;
        const outputLatency = Number.isFinite(context.outputLatency)
            ? Math.max(0, context.outputLatency) : 0;
        return Math.min(0.5, baseLatency + outputLatency + 0.02);
    }

    function restoreMasterGain() {
        const context = appState.audioContext,
            masterGain = appState.audioMasterGainNode;
        if (!context || context.state !== 'running' || !masterGain) return;
        rampGain(masterGain.gain, 1, context.currentTime, 0.008);
    }

    function stop({ immediate = false } = {}) {
        appState.playing = false;
        appState.starting = false;
        appState.playRequest++;
        if (appState.rafId) cancelAnimationFrame(appState.rafId);
        appState.rafId = 0;
        setPlayButton(false);

        const context = appState.audioContext,
            masterGain = appState.audioMasterGainNode;
        if (!immediate && appState.audioReady && context?.state === 'running' && masterGain) {
            cancelPendingStop();
            // Fade the master output, not just the currently selected source.
            // This also covers short-lived sources left over from rapid seeks.
            rampGain(masterGain.gain, 0, context.currentTime, PLAY_STOP_FADE_OUT_SECONDS);
            const transition = stopTransitionId;
            stopTimer = window.setTimeout(() => {
                if (transition !== stopTransitionId) return;
                stopTimer = 0;
                // All sources are now silent. Stop and disconnect them, but
                // leave the context running while the device drains queued audio.
                stopAllAudioSources();
                if (context !== appState.audioContext || context.state !== 'running') return;
                const drainMs = Math.ceil(getOutputDrainSeconds(context) * 1000);
                stopTimer = window.setTimeout(() => {
                    if (transition !== stopTransitionId) return;
                    stopTimer = 0;
                    if (context === appState.audioContext && context.state === 'running') {
                        context.suspend().catch(() => {});
                    }
                }, drainMs);
            }, Math.ceil(PLAY_STOP_FADE_OUT_SECONDS * 1000) + 2);
            return;
        }

        cancelPendingStop();
        stopAllAudioSources();
        if (context?.state === 'running') context.suspend().catch(() => {});
    }

    function tick(now) {
        if (!appState.playing) return;
        const duration = getDuration(),
            context = appState.audioContext;

        if (appState.audioReady && context?.state === 'running' &&
            appState.playbackClock === 'audio-context') {
            appState.playhead = Math.min(duration, Math.max(0,
                appState.playbackAnchorPlayhead +
                context.currentTime - appState.playbackAnchorContextTime));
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
        cancelPendingStop();
        const request = ++appState.playRequest;
        appState.starting = true;
        setPlayButton(false);

        try {
            if (appState.audioReady && appState.audioBuffer) {
                const context = ensureAudioContext();
                if (context.state !== 'running') await context.resume();
                if (request !== appState.playRequest) return;
            }
        } catch (error) {
            if (request !== appState.playRequest) return;
            appState.starting = false;
            message(`Audio playback could not start: ${error.message || 'Web Audio is unavailable.'}`);
            setPlayButton(false);
            return;
        }

        if (request !== appState.playRequest) return;
        appState.starting = false;
        appState.playing = true;
        restoreMasterGain();
        setPlaybackAnchor();
        if (appState.playbackClock === 'audio-context') {
            scheduleAudio(appState.playhead, PLAY_START_FADE_IN_SECONDS);
        }
        setPlayButton(true);
        appState.rafId = requestAnimationFrame(tick);
    }

    function seekTo(time) {
        const duration = getDuration();
        appState.playhead = Math.max(0, Math.min(duration, Number(time) || 0));
        $('scrub').value = duration ? appState.playhead / duration * 1000 : 0;
        if (appState.playing) {
            setPlaybackAnchor();
            if (appState.playbackClock === 'audio-context') scheduleAudio();
        } else {
            stopAudioSource();
            const position = getAudioPosition();
            appState.audioEnded = position.state === 'after';
        }
        updateClock();
        draw();
    }

    function seekToPlayhead() {
        const duration = getDuration();
        seekTo(duration * (+$('scrub').value / 1000));
    }

    function applyOffset(previousOffsetMs) {
        const duration = getDuration();
        if (appState.audioReady && appState.audioBuffer) {
            if (!appState.playing) {
                const requestedPlayhead = appState.playhead +
                    (previousOffsetMs - appState.playbackOffsetMs) / 1000;
                appState.playhead = Math.max(0, Math.min(duration, requestedPlayhead));
            }
            if (appState.playing) {
                setPlaybackAnchor();
                if (appState.playbackClock === 'audio-context') scheduleAudio();
            } else {
                stopAudioSource();
                appState.audioEnded = getAudioPosition().state === 'after';
            }
            updateClock();
            $('scrub').value = duration ? appState.playhead / duration * 1000 : 0;
        }
        draw();
    }

    async function loadAudioFile(file) {
        if (!file) return;
        if (!file.type.startsWith('audio/')) {
            message('Please select a supported audio file.');
            return;
        }

        stop({ immediate: true });
        const loadRequest = ++audioLoadRequest;
        const previousContext = appState.audioContext;
        appState.audioContext = null;
        appState.audioMasterGainNode = null;
        appState.audioSourceGainNode = null;
        appState.audioSource = null;
        appState.isSeeking = false;
        if (previousContext) {
            try { await previousContext.close(); } catch {}
        }

        appState.audio = { duration: 0 };
        appState.audioBuffer = null;
        appState.audioReady = false;
        appState.audioEnded = false;

        const status = $('audioName');
        status.textContent = 'Loading audio…';
        status.classList.remove('failed');
        status.classList.add('loading');
        $('playbackOffset').setAttribute('disabled', '');
        $('playbackOffsetReset').setAttribute('disabled', '');
        updateDuration();
        updateStatistics();

        try {
            const context = ensureAudioContext();
            const bytes = await file.arrayBuffer();
            if (loadRequest !== audioLoadRequest) return;
            const buffer = await context.decodeAudioData(bytes);
            // Ignore a stale decode if the user selected another file meanwhile.
            if (loadRequest !== audioLoadRequest) return;
            appState.audioBuffer = buffer;
            appState.audio.duration = buffer.duration;
            appState.audioReady = true;
            appState.audioEnded = false;
            status.classList.remove('loading', 'failed');
            status.textContent = file.name;
            $('playbackOffset').removeAttribute('disabled');
            $('playbackOffsetReset').removeAttribute('disabled');
            updateDuration();
            updateStatistics();
            message('Audio loaded and ready for playback.');
        } catch (error) {
            if (loadRequest !== audioLoadRequest) return;
            appState.audioReady = false;
            appState.audioBuffer = null;
            const failedContext = appState.audioContext;
            appState.audioContext = null;
            if (failedContext) {
                try { await failedContext.close(); } catch {}
            }
            status.classList.remove('loading');
            status.classList.add('failed');
            status.textContent = `Audio load failed · ${file.name}`;
            updateDuration();
            updateStatistics();
            message(`Unable to load or decode the selected audio file: ${error.message || 'Unsupported audio format.'}`);
        }
    }

    function attach() {
        const scrub = $('scrub');
        scrub.addEventListener('pointerdown', () => setSeekingGain(true));
        window.addEventListener('pointerup', () => setSeekingGain(false));
        window.addEventListener('pointercancel', () => setSeekingGain(false));
        window.addEventListener('blur', () => setSeekingGain(false));
        $('playBtn').addEventListener('click', toggle);
        $('seekStartBtn').addEventListener('click', () => seekTo(0));
        $('seekEndBtn').addEventListener('click', () => seekTo(getDuration()));
        scrub.addEventListener('input', seekToPlayhead);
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
