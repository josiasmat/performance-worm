// Image and video export pipelines, settings and dialogs. Application services are injected.
export function createExportController({
    appState, $, document, window, canvas, COLORS, getDuration, draw,
    stopPlayback, togglePlay, updateClock, message, safeStore, readStore, writeStore
}) {
    const duration = () => getDuration();
    // Image export uses the existing drawing routines with a separate off-screen canvas.
    const exportModal = $('exportModal'),
        exportVideoModal = $('videoExportModal'),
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
        const ready = appState.timing.length > 0 && appState.dynamics.length > 0;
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
        $('videoIncludeAudio').disabled = !appState.audio || !appState.audioReady;
        $('videoIncludeAudio').checked = saved.videoIncludeAudio === undefined ? !!appState.audio && appState.audioReady :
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
        const previousTheme = document.documentElement.dataset.theme,
            previousContrast = document.documentElement.dataset.contrast,
            previousColors = { ...COLORS },
            previousAxisHover = appState.axisHover,
            previousExportRendering = appState.exportRendering,
            previousPlayhead = appState.playhead;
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
            targetContext.setTransform(effectiveScale, 0, 0, effectiveScale, 0, 0);
            appState.playhead = timestamp;
            appState.axisHover = null;
            appState.exportRendering = true;
            draw(logicalWidth, logicalHeight, true, targetContext);
            appState.exportRendering = false;
            paintVideoBackground(targetContext, width, height, stageA, stageB);
            renderState.lastTime = timestamp;
        } finally {
            appState.playhead = previousPlayhead;
            appState.exportRendering = previousExportRendering;
            if (previousTheme === undefined) delete document.documentElement.dataset.theme;
            else document.documentElement.dataset.theme = previousTheme;
            if (previousContrast === undefined) delete document.documentElement.dataset.contrast;
            else document.documentElement.dataset.contrast = previousContrast;
            Object.assign(COLORS, previousColors);
            appState.axisHover = previousAxisHover;
        }
    }

    function videoExportFilename() {
        return `performance-worm-${new Date().toISOString().replace(/[:.]/g, '-')}.webm`;
    }

    async function openVideoOutput() {
        const filename = videoExportFilename();

        // Prefer the native save-file picker. The writable stream is staged by
        // the browser and committed only by close(); abort() discards the
        // incomplete write without requiring directory access or a folder picker.
        if (window.showSaveFilePicker) {
            const handle = await window.showSaveFilePicker({
                suggestedName: filename,
                types: [{
                    description: 'WebM video',
                    accept: { 'video/webm': ['.webm'] }
                }]
            });
            const fileWriter = await handle.createWritable({ keepExistingData: false });
            let settled = false;
            return {
                mode: 'file',
                handle,
                filename: handle.name || filename,
                write: bytes => {
                    if (settled) throw new Error('The video output is no longer writable.');
                    return fileWriter.write(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
                },
                close: async () => {
                    if (settled) return;
                    settled = true;
                    await fileWriter.close();
                },
                abort: async reason => {
                    if (settled) return;
                    settled = true;
                    await fileWriter.abort(reason);
                }
            };
        }

        // Firefox and other browsers without showSaveFilePicker use StreamSaver.
        const streamSaver = window.streamSaver;
        if (!streamSaver?.createWriteStream) {
            throw new Error('This browser does not provide the File System Access save picker or StreamSaver download support.');
        }
        if (!('serviceWorker' in navigator) || !('WritableStream' in window)) {
            throw new Error('This browser does not provide the Service Worker and Streams features required for streaming downloads.');
        }
        streamSaver.mitm = new URL('./dep/mitm.html', document.baseURI).href;
        const downloadStream = streamSaver.createWriteStream(filename);
        const writer = downloadStream.getWriter();
        let settled = false;
        return {
            mode: 'stream',
            filename,
            write: bytes => {
                if (settled) throw new Error('The video download stream is no longer writable.');
                return writer.write(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
            },
            close: async () => {
                if (settled) return;
                settled = true;
                await writer.close();
            },
            abort: async reason => {
                if (settled) return;
                settled = true;
                await writer.abort(reason);
            }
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
        const startFrame = Math.floor(startSeconds * sampleRate), endFrame = Math.min(Math.ceil(endSeconds * sampleRate), Math.ceil(duration() * sampleRate));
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
        if (!appState.audio || !appState.audioReady || !appState.audioUrl) throw new Error('The selected audio is not ready.');
        const response = await fetch(appState.audioUrl);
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
        if (activeVideoExport) return;
        if (!appState.series.length) { setVideoExportError('Load tapping and dynamics data before exporting a video.'); return; }
        if (!window.VideoEncoder || !window.VideoFrame) { setVideoExportError('This browser does not support WebCodecs video encoding. Use a recent desktop version of Firefox, Chrome, or Edge.'); return; }
        const preset = VIDEO_PRESETS[$('videoPreset').value], fps = Number($('videoFps').value),
            width = preset?.width, height = preset?.height, totalFrames = Math.max(1, Math.ceil(duration() * fps)),
            includeAudio = !!appState.audio && !!appState.audioReady && $('videoIncludeAudio').checked,
            compression = $('videoCompression').value;
        if (!preset || ![24, 30, 60].includes(fps) || !Number.isFinite(duration()) || duration() <= 0) { setVideoExportError('The video settings or performance duration are invalid.'); return; }

        // Allocate the offscreen canvas before opening the save dialog. No
        // progress UI, playback changes, or encoding work starts until the
        // user has selected an output destination.
        const output = document.createElement('canvas'); output.width = width; output.height = height;
        const outputContext = output.getContext('2d', { alpha: true });
        if (!outputContext) { setVideoExportError('The browser could not create the video canvas.'); return; }

        let outputTarget;
        try {
            outputTarget = await openVideoOutput();
        } catch (error) {
            // AbortError means the user cancelled the native picker. Nothing
            // else in the export pipeline has been started at this point.
            if (error.name === 'AbortError') return;
            setVideoExportError(error.message || 'The video output could not be opened.');
            return;
        }
        if (!outputTarget) return;

        const bitrateBase = width >= 2160 ? 18000000 : width >= 1440 || height >= 1080 ? 9000000 : 5000000,
            bitrateMultiplier = compression === 'low' ? 2 : compression === 'medium' ? 1.5 : 1,
            videoBitrate = Math.round(bitrateBase * bitrateMultiplier);
        const settings = { theme: $('videoTheme').value, scale: Number($('videoScale').value) / 100 };
        const previous = { playhead: appState.playhead, wasPlaying: appState.playing, audioTime: appState.audio && Number.isFinite(appState.audio.currentTime) ? appState.audio.currentTime : 0, audioEnded: appState.audioEnded, axisHover: appState.axisHover };
        let cancelled = false, finalizing = false, videoWorker = null, workerUrl = null, audioState = null, writable = outputTarget, workerError = null, outputAbortPromise = null;
        let flushResolver = null, readyResolver = null, currentVideoPackets = [], audioPackets = [], audioPacketIndex = 0;
        const throwIfCancelled = () => { if (cancelled) throw new DOMException('Video export cancelled.', 'AbortError'); };
        const abortOutput = reason => {
            if (!writable) return outputAbortPromise || Promise.resolve();
            if (!outputAbortPromise) {
                const target = writable;
                outputAbortPromise = Promise.resolve().then(() => target.abort(reason)).finally(() => { writable = null; });
            }
            return outputAbortPromise;
        };
        const workerPacketHandler = event => {
            if (cancelled) return;
            const message = event.data;
            if (message.type === 'packet') currentVideoPackets.push({ timestamp: message.timestamp, duration: message.duration, data: new Uint8Array(message.data), type: message.key ? 'key' : 'delta', track: 1 });
            else if (message.type === 'ready') readyResolver?.();
            else if (message.type === 'flushed') flushResolver?.();
            else if (message.type === 'error') { workerError = new Error(message.message || 'Video worker failed.'); flushResolver?.(); readyResolver?.(); }
        };
        activeVideoExport = {
            cancel: () => {
                if (cancelled || finalizing) return;
                cancelled = true;
                // Terminate frame encoding immediately rather than allowing
                // queued frames to continue after the user presses Cancel.
                try { videoWorker?.terminate(); } catch {}
                try { if (audioState?.encoder && audioState.encoder.state !== 'closed') audioState.encoder.close(); } catch {}
                void abortOutput(new DOMException('Video export cancelled.', 'AbortError')).catch(error => console.warn('Could not abort the video output immediately:', error));
                flushResolver?.();
                readyResolver?.();
            }
        };
        $('videoExportModal').classList.remove('open');
        $('videoProgressModal').classList.add('open');
        $('videoExportAbort').disabled = false;
        $('videoExportAbort').textContent = 'Cancel';
        $('videoProgressError').hidden = true;
        const startedAt = performance.now();
        updateVideoProgress(0, totalFrames, startedAt);
        try {
            throwIfCancelled();
            stopPlayback();
            const codecCandidates = [{ codec: 'vp09.00.10.08', id: 'V_VP9' }, { codec: 'vp8', id: 'V_VP8' }];
            let selected = null;
            for (const candidate of codecCandidates) {
                throwIfCancelled();
                const config = { codec: candidate.codec, width, height, bitrate: videoBitrate, framerate: fps, latencyMode: 'quality', bitrateMode: 'variable', alpha: 'discard' };
                try {
                    const support = await VideoEncoder.isConfigSupported(config);
                    throwIfCancelled();
                    if (support.supported) { selected = { ...candidate, config: support.config || config }; break; }
                } catch (error) { throwIfCancelled(); }
            }
            if (!selected) throw new Error('No compatible VP9 or VP8 WebCodecs encoder is available for this resolution.');
            const workerBundle = createVideoEncoderWorker();
            videoWorker = workerBundle.worker;
            workerUrl = workerBundle.url;
            videoWorker.onmessage = workerPacketHandler;
            videoWorker.onerror = event => { workerError = new Error(event.message || 'Video encoding worker failed.'); flushResolver?.(); readyResolver?.(); };
            const ready = new Promise(resolve => { readyResolver = resolve; });
            videoWorker.postMessage({ type: 'init', config: selected.config });
            await ready;
            readyResolver = null;
            throwIfCancelled();
            if (workerError) throw workerError;

            if (includeAudio) {
                setVideoProgressStage('Preparing audio…', startedAt);
                const audioSource = await prepareVideoAudio();
                throwIfCancelled();
                const audioBitrate = compression === 'high' ? 160000 : compression === 'medium' ? 256000 : 320000;
                audioState = await createVideoAudioEncoder(audioSource.buffer, audioSource.sourceSampleRate, audioBitrate, packet => {
                    if (!cancelled) audioPackets.push(packet);
                });
                throwIfCancelled();
                setVideoProgressStage('Encoding audio…', startedAt);
                await encodeAudioInterval(audioState, 0, duration(), appState.playbackOffsetMs / 1000, () => cancelled);
                throwIfCancelled();
                await audioState.encoder.flush();
                throwIfCancelled();
                if (audioState.getError()) throw audioState.getError();
                audioPackets.sort((a, b) => a.timestamp - b.timestamp);
            }

            throwIfCancelled();
            const webmHeader = makeWebMStreamHeader(width, height, selected.id, audioState?.channels || 0, audioState?.sampleRate || 48000, duration());
            await writable.write(webmHeader.bytes);
            throwIfCancelled();

            const segmentCount = Math.ceil(duration()), frameInterval = 1 / fps;
            let renderedFrames = 0, writtenClusterBytes = 0;
            const cuePoints = [];
            for (let segment = 0; segment < segmentCount; segment++) {
                throwIfCancelled();
                const segmentStart = segment, segmentEnd = Math.min(duration(), segment + 1), segmentStartMs = segment * 1000;
                currentVideoPackets = [];
                const firstFrame = Math.ceil(segmentStart * fps - 1e-7);
                appState.lastFrame = Math.min(totalFrames, Math.ceil(segmentEnd * fps - 1e-7));
                for (let frame = firstFrame; frame < appState.lastFrame; frame++) {
                    throwIfCancelled();
                    if (workerError) throw workerError;
                    const timestamp = Math.min(duration(), frame * frameInterval), timestampUs = Math.round(timestamp * 1e6), frameDurationUs = Math.round(1e6 / fps);
                    renderVideoFrame(output, outputContext, width, height, timestamp, settings, { lastTime: timestamp });
                    const videoFrame = new VideoFrame(output, { timestamp: timestampUs, duration: frameDurationUs });
                    try { videoWorker.postMessage({ type: 'frame', frame: videoFrame, keyFrame: frame === 0 || frame % (fps * 2) === 0 }, [videoFrame]); }
                    catch (error) { videoFrame.close(); throw error; }
                    renderedFrames++;
                    updateVideoProgress(renderedFrames, totalFrames, startedAt);
                }
                const flushed = new Promise(resolve => { flushResolver = resolve; });
                videoWorker.postMessage({ type: 'flush' });
                await flushed;
                flushResolver = null;
                throwIfCancelled();
                if (workerError) throw workerError;
                const segmentStartUs = segmentStart * 1e6, segmentEndUs = segmentEnd * 1e6, segmentAudioPackets = [];
                while (audioPacketIndex < audioPackets.length && audioPackets[audioPacketIndex].timestamp < segmentEndUs) {
                    const packet = audioPackets[audioPacketIndex++];
                    if (packet.timestamp >= segmentStartUs || segment === 0) segmentAudioPackets.push(packet);
                }
                const packets = [...currentVideoPackets, ...segmentAudioPackets];
                if (packets.length) {
                    const cluster = makeWebMCluster(packets, segmentStartMs);
                    const keyframe = packets.find(packet => packet.track === 1 && packet.type === 'key');
                    if (keyframe) cuePoints.push({ time: Math.max(0, Math.round(keyframe.timestamp / 1000)), position: webmHeader.segmentContentLength + writtenClusterBytes });
                    throwIfCancelled();
                    await writable.write(cluster);
                    throwIfCancelled();
                    writtenClusterBytes += cluster.length;
                }
            }
            throwIfCancelled();
            if (cuePoints.length) await writable.write(makeWebMCues(cuePoints));
            throwIfCancelled();
            if (audioState) {
                if (audioState.encoder.state !== 'closed') audioState.encoder.close();
                if (audioState.getError()) throw audioState.getError();
            }
            setVideoProgressStage('Finalizing WebM file…', startedAt);
            finalizing = true;
            $('videoExportAbort').disabled = true;
            $('videoExportAbort').textContent = 'Finalizing…';
            videoWorker.postMessage({ type: 'close' });
            await writable.close();
            writable = null;
            completeVideoProgress(startedAt);
            $('videoProgressModal').classList.remove('open');
            message(`Video ${outputTarget.mode === 'file' ? `saved as ${outputTarget.filename}` : 'download started'}: ${width} × ${height}, ${fps} FPS.`);
        } catch (error) {
            try { await abortOutput(error); } catch (abortError) { console.warn('Could not fully abort the video output:', abortError); }
            if (error.name === 'AbortError' || cancelled) {
                $('videoProgressModal').classList.remove('open');
                message('Video export cancelled.');
            } else {
                console.error('Video export failed:', error);
                $('videoProgressError').textContent = error.message || 'Video export failed.';
                $('videoProgressError').hidden = false;
                $('videoExportAbort').textContent = 'Close';
            }
        } finally {
            try { if (audioState?.encoder && audioState.encoder.state !== 'closed') audioState.encoder.close(); } catch {}
            try { videoWorker?.terminate(); } catch {}
            if (workerUrl) URL.revokeObjectURL(workerUrl);
            appState.playhead = previous.playhead;
            appState.audioEnded = previous.audioEnded;
            if (appState.audio && Number.isFinite(previous.audioTime)) {
                try { appState.audio.currentTime = Math.min(previous.audioTime, Number.isFinite(appState.audio.duration) ? appState.audio.duration : previous.audioTime); } catch {}
            }
            $('scrub').value = duration() ? appState.playhead / duration() * 1000 : 0;
            updateClock();
            draw();
            activeVideoExport = null;
            $('videoExportAbort').disabled = false;
            if (previous.wasPlaying && !cancelled) togglePlay();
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

    async function exportCanvasImage() {
        const width = Math.round(Number(exportWidth.value)),
            height = Math.round(Number(exportHeight.value)),
            maxPixels = 40000000;

        if (!Number.isInteger(width) || !Number.isInteger(height) ||
            width < 320 || height < 240 || width > 10000 || height > 10000 ||
            width * height > maxPixels) {
            setExportError('Choose valid dimensions: minimum 320 × 240 px, maximum 10,000 px per side and 40 megapixels total.');
            return false;
        }
        if (!appState.series.length) {
            setExportError('Load timing and dynamics data before exporting an image.');
            return false;
        }

        const extension = 'png',
            filename = `performance-worm-${new Date().toISOString().replace(/[:.]/g, '-')}.${extension}`;
        let fileHandle = null;
        if (window.showSaveFilePicker) {
            try {
                // Open the native save dialog before doing any rendering work.
                fileHandle = await window.showSaveFilePicker({
                    suggestedName: filename,
                    types: [{ description: 'PNG image', accept: { 'image/png': ['.png'] } }]
                });
            } catch (error) {
                if (error.name === 'AbortError') return false;
                console.error('Image save picker failed:', error);
                setExportError(error.message || 'The image save dialog could not be opened.');
                return false;
            }
        }

        const output = document.createElement('canvas');
        output.width = width;
        output.height = height;
        const outputContext = output.getContext('2d');
        if (!outputContext) {
            setExportError('The browser could not create an export canvas.');
            return false;
        }

        const previousTheme = document.documentElement.dataset.theme,
            previousContrast = document.documentElement.dataset.contrast,
            previousAxisHover = appState.axisHover,
            previousColors = { ...COLORS };
        let fileWriter = null;
        try {
            document.documentElement.dataset.theme = exportTheme.value;
            document.documentElement.dataset.contrast = 'high';
            const computed = getComputedStyle(document.documentElement),
                stageA = computed.getPropertyValue('--stage-a').trim(),
                stageB = computed.getPropertyValue('--stage-b').trim(),
                screenWidth = Math.max(1, canvas.clientWidth),
                screenHeight = Math.max(1, canvas.clientHeight),
                automaticScale = Math.sqrt((width * height) / (screenWidth * screenHeight)),
                manualScale = Number(exportScale.value) / 100,
                effectiveScale = automaticScale * manualScale,
                logicalWidth = width / effectiveScale,
                logicalHeight = height / effectiveScale;

            outputContext.setTransform(effectiveScale, 0, 0, effectiveScale, 0, 0);
            appState.exportRendering = true;
            appState.axisHover = null;
            draw(logicalWidth, logicalHeight, true, outputContext);
            appState.exportRendering = false;
            outputContext.setTransform(1, 0, 0, 1, 0, 0);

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

            const blob = await new Promise((resolve, reject) => {
                output.toBlob(result => result
                    ? resolve(result)
                    : reject(new Error('The browser could not encode the exported image. Try smaller dimensions.')),
                'image/png');
            });

            if (fileHandle) {
                fileWriter = await fileHandle.createWritable({ keepExistingData: false });
                await fileWriter.write(blob);
                await fileWriter.close();
                fileWriter = null;
            } else {
                // Fallback for browsers without the File System Access save picker.
                const url = URL.createObjectURL(blob),
                    link = document.createElement('a');
                link.href = url;
                link.download = filename;
                document.body.appendChild(link);
                link.click();
                link.remove();
                setTimeout(() => URL.revokeObjectURL(url), 1000);
            }

            closeExportDialog();
            message(`Image ${fileHandle ? `saved as ${fileHandle.name || filename}` : 'download started'}: ${width} × ${height} ${extension.toUpperCase()}.`);
            return true;
        } catch (error) {
            if (fileWriter) {
                try { await fileWriter.abort(error); } catch (abortError) { console.warn('Could not abort the incomplete image write:', abortError); }
            }
            console.error('Image export failed:', error);
            setExportError(error.message || 'Image export failed. Try smaller dimensions.');
            return false;
        } finally {
            appState.exportRendering = false;
            if (previousTheme === undefined) delete document.documentElement.dataset.theme;
            else document.documentElement.dataset.theme = previousTheme;
            if (previousContrast === undefined) delete document.documentElement.dataset.contrast;
            else document.documentElement.dataset.contrast = previousContrast;
            Object.assign(COLORS, previousColors);
            appState.axisHover = previousAxisHover;
            draw();
        }
    }

    $('exportImageBtn').addEventListener('click', openExportDialog);
    $('exportVideoBtn').addEventListener('click', openVideoExportDialog);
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


    return {
        updateButtonState: updateExportButtonState,
        isImageDialogOpen: () => exportModal.classList.contains('open'),
        isVideoDialogOpen: () => exportVideoModal.classList.contains('open'),
        closeImageDialog: closeExportDialog,
        closeVideoDialog: closeVideoExportDialog,
        cancelVideoExport: () => activeVideoExport?.cancel()
    };
}
