// 3D perspective plot renderer. Axis hit registration is injected.
export function create3DRenderer(deps) {
 const { appState, COLORS, getDuration, bounds, axisLabelStyle, registerAxisHit, tempoAxisLabel, helpers } = deps;
 const { getPointStyleBase, getDecayFactor, getPointColor, getPointRadius, getPointAlpha, upperBoundTime } = helpers;
    function draw3d(w, h, config, targetContext) {
        // Resolve the drawing context per invocation: exports use an off-screen canvas.
        const ctx = targetContext;
        if (!ctx) throw new TypeError("A 2D canvas context is required.");
        const b = bounds(),
            end = upperBoundTime(appState.playhead),
            decay = getDuration() > 0 ? Math.max(0, Math.min(1, appState.playhead / getDuration())) : 0,
            pointStyleBase = getPointStyleBase(config),
            cy = Math.cos(appState.yaw),
            sy = Math.sin(appState.yaw),
            cp = Math.cos(appState.pitch),
            sp = Math.sin(appState.pitch);
        const project = p => {
            const xr = p.x * cy - p.z * sy,
                zr = p.x * sy + p.z * cy,
                yr = p.y * cp - zr * sp,
                z2 = p.y * sp + zr * cp,
                sc = 3 / (3 + z2 * 1.15);
            return {
                x: w / 2 + xr * w * .40 * sc,
                y: h / 2 - yr * h * .40 * sc,
                z: z2,
                scale: sc
            }
        };
        const corners = [];
        for (const x of [-.5, .5])
            for (const y of [-.5, .5])
                for (const z of [-.5, .5]) corners.push({
                    x,
                    y,
                    z
                });
        const edges = [
            [0, 1],
            [0, 2],
            [0, 4],
            [1, 3],
            [1, 5],
            [2, 3],
            [2, 6],
            [3, 7],
            [4, 5],
            [4, 6],
            [5, 7],
            [6, 7]
        ];
        ctx.strokeStyle = COLORS.grid;
        ctx.lineWidth = 1;
        for (const [a, bi] of edges) {
            const p = project(corners[a]),
                q = project(corners[bi]);
            ctx.beginPath();
            ctx.moveTo(p.x, p.y);
            ctx.lineTo(q.x, q.y);
            ctx.stroke()
        }
        // Axis labels are anchored to their respective projected axis endpoints and rotate with them.
        function axisLabel(axis, a, bp, text) {
            const p = project(a),
                q = project(bp),
                dx = q.x - p.x,
                dy = q.y - p.y;
            let angle = Math.atan2(dy, dx);
            if (text === 'TIME' && (angle > Math.PI / 2 || angle < -Math.PI / 2)) angle += Math.PI;
            ctx.save();
            ctx.translate(q.x, q.y);
            ctx.rotate(angle);
            ctx.fillStyle = axisLabelStyle(axis);
            ctx.font = '11px system-ui';
            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';
            ctx.fillText(text, 7, 0);
            ctx.restore();
            registerAxisHit(axis, q.x + Math.cos(angle) * 34, q.y + Math.sin(angle) * 34, Math.max(70, text.length *
                7), 22)
        }
        axisLabel('tempo', {
            x: -.5,
            y: -.5,
            z: .5
        }, {
            x: .5,
            y: -.5,
            z: .5
        }, tempoAxisLabel(config.ioiMode));
        axisLabel('dynamics', {
            x: -.5,
            y: -.5,
            z: .5
        }, {
            x: -.5,
            y: .5,
            z: .5
        }, 'DYNAMICS');
        axisLabel(null, {
            x: .5,
            y: -.5,
            z: .5
        }, {
            x: .5,
            y: -.5,
            z: -.5
        }, 'TIME');
        const n = end;
        // Reuse typed buffers across frames. Each visible point is normalized
        // and projected once, then shared by connections, deviations and dots.
        if (appState.projectionCache.capacity < n) {
            const capacity = Math.max(n, appState.projectionCache.capacity ? appState.projectionCache.capacity * 2 : 256);
            appState.projectionCache = {
                capacity,
                x: new Float64Array(capacity),
                y: new Float64Array(capacity),
                scale: new Float64Array(capacity)
            };
        }
        const projectedX = appState.projectionCache.x;
        const projectedY = appState.projectionCache.y;
        const projectedScale = appState.projectionCache.scale;
        const xRange = b.xmax - b.xmin || 1;
        const yRange = b.ymax - b.ymin || 1;
        const xCenter = (b.xmin + b.xmax) / 2;
        const yCenter = (b.ymin + b.ymax) / 2;
        const timeScale = getDuration() || 1;
        for (let i = 0; i < n; i++) {
            const point = appState.series[i];
            const coordX = Math.max(-.5, Math.min(.5, (point.bpm - xCenter) / xRange));
            const coordY = Math.max(-.5, Math.min(.5, (point.db - yCenter) / yRange));
            const coordZ = (getDuration() / 2 - point.t) / timeScale;
            const xr = coordX * cy - coordZ * sy;
            const zr = coordX * sy + coordZ * cy;
            const yr = coordY * cp - zr * sp;
            const z2 = coordY * sp + zr * cp;
            const scale = 3 / (3 + z2 * 1.15);
            projectedX[i] = w / 2 + xr * w * .40 * scale;
            projectedY[i] = h / 2 - yr * h * .40 * scale;
            projectedScale[i] = scale;
        }
        if (config.connectPoints && n > 1) {
            ctx.save();
            ctx.strokeStyle = config.connectionColor;
            ctx.lineWidth = 1;
            for (let i = 1; i < n; i++) {
                const opacity = config.decayOpacity 
                    ? (getPointAlpha(getDecayFactor(i - 1, end, decay, config), config) +
                       getPointAlpha(getDecayFactor(i, end, decay, config), config)) / 2 
                    : 1;
                ctx.globalAlpha = opacity;
                ctx.beginPath();
                ctx.moveTo(projectedX[i - 1], projectedY[i - 1]);
                ctx.lineTo(projectedX[i], projectedY[i]);
                ctx.stroke()
            }
            ctx.restore();
        }
        const showTempoDeviation = config.tempoDeviation,
            showDynamicsDeviation = config.dynamicsDeviation;
        if (showTempoDeviation || showDynamicsDeviation) {
            ctx.save();
            ctx.strokeStyle = 'rgba(130,144,161,.72)';
            ctx.lineWidth = 1;
            for (let i = 0; i < n; i++) {
                const p = appState.series[i];
                if (!Number.isFinite(p.rawBpm) || !Number.isFinite(p.rawDb)) continue;
                const devX = Math.max(-.5, Math.min(.5, ((showTempoDeviation ? p.rawBpm : p.bpm) - xCenter) / xRange));
                const devY = Math.max(-.5, Math.min(.5, ((showDynamicsDeviation ? p.rawDb : p.db) - yCenter) / yRange));
                const zr = devX * sy + ((getDuration() / 2 - p.t) / timeScale) * cy;
                const xr = devX * cy - ((getDuration() / 2 - p.t) / timeScale) * sy;
                const yr = devY * cp - zr * sp;
                const devZ = devY * sp + zr * cp;
                const devScale = 3 / (3 + devZ * 1.15);
                const devScreenX = w / 2 + xr * w * .40 * devScale;
                const devScreenY = h / 2 - yr * h * .40 * devScale;
                if (Math.hypot(devScreenX - projectedX[i], devScreenY - projectedY[i]) < .5) continue;
                const pointAlpha = getPointAlpha(getDecayFactor(i, end, decay, config), config);
                ctx.globalAlpha = .72 * pointAlpha;
                ctx.beginPath();
                ctx.moveTo(projectedX[i], projectedY[i]);
                ctx.lineTo(devScreenX, devScreenY);
                ctx.stroke();
            }
            ctx.restore();
        }
        for (let i = 0; i < n; i++) {
            const factor = getDecayFactor(i, n, decay, config);
            const r = getPointRadius(factor, config) * projectedScale[i];
            const pointAlpha = getPointAlpha(factor, config, true);
            ctx.globalAlpha = pointAlpha;
            ctx.beginPath();
            ctx.fillStyle = getPointColor(factor, config, pointStyleBase);
            ctx.arc(projectedX[i], projectedY[i], Math.max(1, r), 0, Math.PI * 2);
            ctx.fill();
            if (config.dataPointBorders && i < n - 1) {
                ctx.strokeStyle = COLORS.pointBorder;
                ctx.lineWidth = .5;
                ctx.stroke();
            }
            ctx.globalAlpha = 1;
        }
        if (end) {
            const markerIndex = end - 1;
            ctx.beginPath();
            ctx.fillStyle = COLORS.accent;
            ctx.arc(projectedX[markerIndex], projectedY[markerIndex],
                Math.max(6, config.pointSize + 0.5) * projectedScale[markerIndex], 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = COLORS.pointBorder;
            ctx.lineWidth = 2;
            ctx.stroke()
        }
        ctx.fillStyle = COLORS.muted;
        ctx.font = '11px system-ui';
        ctx.textAlign = 'left';
        ctx.fillText('Drag to rotate', 18, h - 16)
    }
 return draw3d;
}
