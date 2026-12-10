// Rendering primitives shared by the 2D and 3D plotters.
export function createRenderHelpers(appState) {
    function getPointStyleBase(config) {
        const key = [config.pointColorHex, config.pointSize, config.decayMixFactor,
            config.decaySize, config.decayOpacity, config.decaySaturation].join('|');
        if (appState.pointStyleCache.key === key && appState.pointStyleCache.color) return appState.pointStyleCache.color;

        const hex = config.pointColorHex;
        const r = parseInt(hex.slice(1, 3), 16) / 255;
        const g = parseInt(hex.slice(3, 5), 16) / 255;
        const b = parseInt(hex.slice(5, 7), 16) / 255;
        const max = Math.max(r, g, b), min = Math.min(r, g, b);
        const lightness = (max + min) / 2;
        let hue = 0, saturation = 0;
        if (max !== min) {
            const delta = max - min;
            saturation = lightness > .5 ? delta / (2 - max - min) : delta / (max + min);
            if (max === r) hue = (g - b) / delta + (g < b ? 6 : 0);
            else if (max === g) hue = (b - r) / delta + 2;
            else hue = (r - g) / delta + 4;
            hue /= 6;
        }
        const color = { hue, saturation, lightness };
        color.rgb = getPointColor(1, { decaySaturation: true }, color);
        appState.pointStyleCache = { key, color };
        return color;
    }
    function getDecayFactor(index, end, decay, config) {
        if (!config.decaySize && !config.decayOpacity && !config.decaySaturation) return 1;
        decay *= (end <= 1) ? 0 : (end - 1 - index) / (end - 1);
        return config.decayMixFactor * (Math.pow(0.00000001, decay) - 0.1)
               + (1.0 - config.decayMixFactor) * (Math.pow(0.15, decay) - 0.05);
    }
    function hueToRgb(p, q, t) {
        if (t < 0) t += 1;
        if (t > 1) t -= 1;
        if (t < 1 / 6) return p + (q - p) * 6 * t;
        if (t < 1 / 2) return q;
        if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
        return p;
    }
    function getPointColor(factor, config, baseColor) {
        if (!config.decaySaturation) return baseColor.rgb;
        const saturation = baseColor.saturation * factor;
        const l = baseColor.lightness, h = baseColor.hue;
        let r, g, b;
        if (saturation === 0) r = g = b = l;
        else {
            const q = l < .5 ? l * (1 + saturation) : l + saturation - l * saturation;
            const a = 2 * l - q;
            r = hueToRgb(a, q, h + 1 / 3);
            g = hueToRgb(a, q, h);
            b = hueToRgb(a, q, h - 1 / 3);
        }
        return `rgb(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)})`;
    }
    function getPointRadius(factor, config) {
        return config.decaySize ? 2 + (config.pointSize - 2) * factor : config.pointSize;
    }
    function getPointAlpha(factor, config, is3d = false) {
        return config.decayOpacity ? .1 + .85 * factor : (is3d ? .95 : 1);
    }
    function upperBoundTime(t) {
        let l = 0,
            r = appState.series.length;
        while (l < r) {
            let m = (l + r) >> 1;
            if (appState.series[m].t <= t) l = m + 1;
            else r = m
        }
        return l
    }
 return { getPointStyleBase, getDecayFactor, getPointColor, getPointRadius, getPointAlpha, upperBoundTime };
}
