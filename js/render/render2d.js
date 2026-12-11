// 2D Cartesian plot renderer. Axis DOM and pointer interactions are injected.
export function create2DRenderer(deps) {
 const { appState, COLORS, getDuration, get2DLayout, renderAxisLabels2d, axisLabelStyle, registerAxisHit, tempoAxisLabel, formatTempoValue, helpers } = deps;
 const { getPointStyleBase, getDecayFactor, getPointColor, getPointRadius, getPointAlpha, upperBoundTime } = helpers;
    function draw2d(w, h, exportMode = false, config, targetContext) {
        // Resolve the drawing context per invocation: exports use an off-screen canvas.
        const ctx = targetContext;
        if (!ctx) throw new TypeError("A 2D canvas context is required.");
        const layout = get2DLayout(w, h),
            b = layout.b,
            pad = layout.pad,
            pw = layout.pw,
            ph = layout.ph;
        if (exportMode) appState.exportRendering = true;
        renderAxisLabels2d(w, h, layout, config.ioiMode);
        if (exportMode && config.plotAxisLabels) {
            ctx.save();
            ctx.fillStyle = COLORS.muted;
            ctx.font = '11px system-ui, -apple-system, "Segoe UI", sans-serif';
            ctx.textBaseline = 'middle';
            for (let i = 0; i <= 5; i++) {
                const x = pad.l + pw * i / 5;
                ctx.textAlign = 'center';
                ctx.fillText(formatTempoValue(b.xmin + (b.xmax - b.xmin) * i / 5, config.ioiMode), x, pad.t + ph + 19);
                const y = pad.t + ph - ph * i / 5;
                ctx.textAlign = 'right';
                ctx.fillText((b.ymin + (b.ymax - b.ymin) * i / 5).toFixed(1), pad.l - 10, y);
            }
            ctx.restore();
        }
        if (exportMode) appState.exportRendering = false;

        // Internal grid lines are optional. The plot frame remains visible.
        if (config.plotGridLines) {
            ctx.strokeStyle = COLORS.grid;
            ctx.lineWidth = 1;
            for (let i = 1; i < 5; i++) {
                const x = pad.l + pw * i / 5;
                const y = pad.t + ph - ph * i / 5;
                ctx.beginPath();
                ctx.moveTo(x, pad.t);
                ctx.lineTo(x, pad.t + ph);
                ctx.stroke();
                ctx.beginPath();
                ctx.moveTo(pad.l, y);
                ctx.lineTo(pad.l + pw, y);
                ctx.stroke();
            }
        }
        ctx.save();
        ctx.strokeStyle = COLORS.grid;
        ctx.lineWidth = 1;
        ctx.strokeRect(pad.l, pad.t, pw, ph);
        ctx.restore();

        // Main axis titles are part of the axis-label setting.
        if (config.plotAxisLabels) {
            ctx.font = '12px system-ui, -apple-system, "Segoe UI", sans-serif';
            ctx.textAlign = 'center';
            ctx.fillStyle = axisLabelStyle('tempo');
            ctx.fillText(tempoAxisLabel(config.ioiMode), pad.l + pw / 2, h - 12);
            registerAxisHit('tempo', pad.l + pw / 2, h - 16, 112, 24);
            ctx.save();
            ctx.translate(17, pad.t + ph / 2);
            ctx.rotate(-Math.PI / 2);
            ctx.fillStyle = axisLabelStyle('dynamics');
            ctx.fillText('DYNAMICS', 0, 0);
            ctx.restore();
            registerAxisHit('dynamics', 17, pad.t + ph / 2, 24, 90);
        }
        const sx = x => pad.l + (x - b.xmin) / (b.xmax - b.xmin) * pw,
            sy = y => pad.t + ph - (y - b.ymin) / (b.ymax - b.ymin) * ph;
        const end = upperBoundTime(appState.playhead),
            decay = getDuration() > 0 ? Math.max(0, Math.min(1, appState.playhead / getDuration())) : 0,
            pointStyleBase = getPointStyleBase(config);
        if (config.connectPoints && end > 1) {
            // Clip connections to the plot area. Clamping each endpoint independently
            // can create artificial horizontal/vertical segments along the axes.
            ctx.save();
            ctx.beginPath();
            ctx.rect(pad.l, pad.t, pw, ph);
            ctx.clip();
            ctx.strokeStyle = config.connectionColor;
            ctx.lineWidth = 1;
            for (let i = 1; i < end; i++) {
                const p0 = appState.series[i - 1],
                    p1 = appState.series[i],
                    opacity = config.decayOpacity 
                        ? (getPointAlpha(getDecayFactor(i - 1, end, decay, config), config) +
                           getPointAlpha(getDecayFactor(i, end, decay, config), config)) * 0.75 
                        : 1;
                ctx.globalAlpha = opacity;
                ctx.beginPath();
                ctx.moveTo(sx(p0.bpm), sy(p0.db));
                ctx.lineTo(sx(p1.bpm), sy(p1.db));
                ctx.stroke();
            }
            ctx.restore();
        }
        const showTempoDeviation = config.tempoDeviation,
            showDynamicsDeviation = config.dynamicsDeviation;
        if (showTempoDeviation || showDynamicsDeviation) {
            ctx.save();
            ctx.strokeStyle = 'rgba(130,144,161,.72)';
            ctx.lineWidth = 1;
            for (let i = 0; i < end; i++) {
                const p = appState.series[i];
                if (!Number.isFinite(p.rawBpm) || !Number.isFinite(p.rawDb)) continue;
                const x0 = Math.max(pad.l, Math.min(pad.l + pw, sx(p.bpm))),
                    y0 = Math.max(pad.t, Math.min(pad.t + ph, sy(p.db))),
                    x1 = Math.max(pad.l, Math.min(pad.l + pw, sx(showTempoDeviation ? p.rawBpm : p.bpm))),
                    y1 = Math.max(pad.t, Math.min(pad.t + ph, sy(showDynamicsDeviation ? p.rawDb : p.db)));
                if (Math.hypot(x1 - x0, y1 - y0) < .5) continue;
                const pointAlpha = getPointAlpha(getDecayFactor(i, end, decay, config), config);
                ctx.globalAlpha = .72 * pointAlpha;
                ctx.beginPath();
                ctx.moveTo(x0, y0);
                ctx.lineTo(x1, y1);
                ctx.stroke();
            }
            ctx.restore();
        }
        for (let i = 0; i < end; i++) {
            const p = appState.series[i];
            const factor = getDecayFactor(i, end, decay, config);
            const pointAlpha = getPointAlpha(factor, config);
            ctx.globalAlpha = pointAlpha;
            ctx.beginPath();
            ctx.fillStyle = getPointColor(factor, config, pointStyleBase);
            ctx.arc(Math.max(pad.l, Math.min(pad.l + pw, sx(p.bpm))), Math.max(pad.t, Math.min(pad.t + ph, sy(p
                .db))), getPointRadius(factor, config), 0, Math.PI * 2);
            ctx.fill();
            if (config.dataPointBorders && i < end - 1) {
                ctx.globalAlpha = Math.min(pointAlpha*4, 1.0);
                ctx.strokeStyle = COLORS.pointBorder;
                ctx.lineWidth = .5;
                ctx.stroke();
            }
        }
        ctx.globalAlpha = 1;
        if (end) {
            const p = appState.series[end - 1];
            ctx.beginPath();
            ctx.fillStyle = COLORS.accent;
            ctx.arc(Math.max(pad.l, Math.min(pad.l + pw, sx(p.bpm))), Math.max(pad.t, Math.min(pad.t + ph, sy(p
                .db))), Math.max(6, config.pointSize) + 0.8, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = COLORS.pointBorder;
            ctx.lineWidth = 2;
            ctx.stroke()
        }
    }
 return draw2d;
}
