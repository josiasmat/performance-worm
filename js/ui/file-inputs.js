// File picker buttons and drag-and-drop zones.
export function createFileInputController({ $, document, onTimingFile, onDynamicsFile, onAudioFile }) {
    function attach() {
        $('timingBtn').addEventListener('click', () => $('timingFile').click());
        $('timingFile').addEventListener('change', e => { onTimingFile(e.target.files[0]); e.target.value = ''; });
        $('dynamicsBtn').addEventListener('click', () => $('dynamicsFile').click());
        $('dynamicsFile').addEventListener('change', e => { onDynamicsFile(e.target.files[0]); e.target.value = ''; });
        for (const zone of document.querySelectorAll('.dropzone')) {
            const kind = zone.dataset.drop;
            zone.addEventListener('dragover', e => { e.preventDefault(); zone.classList.add('dragover'); });
            zone.addEventListener('dragleave', e => { if (!zone.contains(e.relatedTarget)) zone.classList.remove('dragover'); });
            zone.addEventListener('drop', e => {
                e.preventDefault(); zone.classList.remove('dragover');
                const file = e.dataTransfer.files[0];
                if (!file) return;
                if (kind === 'timing') onTimingFile(file);
                else if (kind === 'dynamics') onDynamicsFile(file);
                else onAudioFile(file);
            });
        }
    }
    return { attach };
}
