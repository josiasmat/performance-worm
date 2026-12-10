// Non-export dialogs and global keyboard dismissal behavior.
export function createDialogController({ $, document, window, appState, exportController, togglePlay }) {
    function showMismatch(message) {
        $('mismatchMessage').textContent = message;
        $('mismatchModal').classList.add('open');
    }

    function closeMismatch() {
        $('mismatchModal').classList.remove('open');
        appState.pendingMismatch = null;
    }

    function attachMismatch(onConfirm) {
        $('mismatchCancel').addEventListener('click', closeMismatch);
        $('mismatchOk').addEventListener('click', () => {
            const pending = appState.pendingMismatch;
            appState.pendingMismatch = null;
            $('mismatchModal').classList.remove('open');
            if (pending) onConfirm(pending);
        });
    }

    function attachKeyboardShortcuts() {
        document.addEventListener('keydown', e => {
            if (e.key === 'Escape') {
                const tempoPopover = $('tempoPopover');
                const dynamicsPopover = $('dynamicsPopover');
                const hasOpenAxisPopover = tempoPopover.classList.contains('open') || dynamicsPopover.classList.contains('open');
                if (hasOpenAxisPopover) {
                    tempoPopover.classList.remove('open');
                    dynamicsPopover.classList.remove('open');
                    e.preventDefault();
                } else if (exportController.isImageDialogOpen()) {
                    exportController.closeImageDialog();
                    e.preventDefault();
                } else if (exportController.isVideoDialogOpen()) {
                    exportController.closeVideoDialog();
                    e.preventDefault();
                } else {
                    const notice = $('notice');
                    if (notice.classList.contains('show')) {
                        notice.classList.remove('show');
                        clearTimeout(appState.noticeTimer);
                        appState.noticeTimer = null;
                        e.preventDefault();
                    }
                }
                return;
            }
            if (e.code === 'Space' || e.key === ' ') {
                e.preventDefault();
                if (!e.repeat && appState.series.length > 0) togglePlay();
            }
        }, true);
    }

    return { showMismatch, closeMismatch, attachMismatch, attachKeyboardShortcuts };
}
