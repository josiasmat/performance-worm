// Canvas pointer, axis hover, 3D orbit and zoom interactions.
export function createCanvasInteractionController({ $, window, canvas, appState, axes, get2DLayout, getMode,
    draw, resize, safeStore, writeStore }) {
    function pointerOutOfCanvasHandler(event) {
        if (!axes.isPointerInsideCanvas(event)) {
            if (!appState.axisRangeDrag) axes.hideGuides();
            if (getMode() === '2d' && !appState.axisRangeDrag) canvas.style.cursor = 'default';
        }
    }

    function attach() {
        // Keep right-click on the visualization canvas from opening the browser context menu.
        canvas.addEventListener('contextmenu', event => event.preventDefault());
        window.addEventListener('resize', resize);
        canvas.addEventListener('pointermove', e => {
            if (appState.drag) return;
            const r = canvas.getBoundingClientRect(), v = appState.plotViewport;
            const x = e.clientX - r.left - (v?.x || 0), y = e.clientY - r.top - (v?.y || 0);
            const hit = appState.axisHitBoxes.find(b => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h);
            const next = hit?.axis || null;
            const { pad, pw, ph } = get2DLayout(v?.width || canvas.clientWidth, v?.height || canvas.clientHeight);
            const inPlot = getMode() === '2d' && x >= pad.l && x <= pad.l + pw && y >= pad.t && y <= pad.t + ph;
            if (next !== appState.axisHover) {
                appState.axisHover = next;
                canvas.style.cursor = next ? 'pointer' : (getMode() === '3d' ? 'grab' : (inPlot ? 'crosshair' : 'default'));
                draw();
            } else if (getMode() === '2d') canvas.style.cursor = next ? 'pointer' : (inPlot ? 'crosshair' : 'default');
            if (inPlot && !next) axes.updateGuides(x, y, true, true, true);
            else if (!$('axisLabelLayer').contains(e.target)) axes.hideGuides();
        });
        canvas.addEventListener('pointerleave', pointerOutOfCanvasHandler);
        window.addEventListener('pointerleave', pointerOutOfCanvasHandler);
        $('stage').addEventListener('pointerleave', pointerOutOfCanvasHandler);
        $('sidebar').addEventListener('pointerenter', pointerOutOfCanvasHandler);
        canvas.addEventListener('click', e => {
            const r = canvas.getBoundingClientRect(), v = appState.plotViewport;
            const x = e.clientX - r.left - (v?.x || 0), y = e.clientY - r.top - (v?.y || 0);
            const hit = appState.axisHitBoxes.find(b => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h);
            if (hit?.axis) axes.openPopover(hit.axis);
        });
        canvas.addEventListener('pointerdown', e => {
            if (getMode() !== '3d') return;
            const r = canvas.getBoundingClientRect(), v = appState.plotViewport;
            const x = e.clientX - r.left - (v?.x || 0), y = e.clientY - r.top - (v?.y || 0);
            if (appState.axisHitBoxes.some(b => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h)) return;
            appState.drag = { x: e.clientX, y: e.clientY };
            canvas.setPointerCapture(e.pointerId);
            canvas.classList.add('dragging');
        });
        canvas.addEventListener('pointermove', e => {
            if (!appState.drag) return;
            appState.yaw += (e.clientX - appState.drag.x) * .008;
            appState.pitch = Math.max(-1.35, Math.min(1.35, appState.pitch - (e.clientY - appState.drag.y) * .008));
            appState.drag = { x: e.clientX, y: e.clientY };
            draw();
        });
        const endDrag = () => { appState.drag = null; canvas.classList.remove('dragging'); };
        canvas.addEventListener('pointerup', endDrag);
        canvas.addEventListener('pointercancel', endDrag);
        canvas.addEventListener('wheel', e => {
            if (getMode() !== '3d') return;
            e.preventDefault();
            const slider = $('pointSize'), current = +slider.value;
            const factor = e.deltaY > 0 ? .92 : 1.08;
            const stepped = Math.round((current * factor - 5) / .2) * .2 + 5;
            const next = Math.max(5, Math.min(30, Number(stepped.toFixed(1))));
            if (next === current) return;
            slider.value = String(next);
            $('pointSizeVal').textContent = next.toFixed(1);
            writeStore(safeStore('localStorage'), 'pw.pointSize', slider.value);
            draw();
        }, { passive: false });
    }
    return { attach };
}
