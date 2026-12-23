/* ================================================================
   GIS Z — المناسيب والإحداثيات X / Y / Z
   ----------------------------------------------------------------
   1) شريط إحداثيات تحت الخريطة يتحدّث لحظيًا مع حركة الماوس (زي
      ArcGIS Pro و Google Earth):
        • بلاطات الارتفاع للمنظر الحالي تتحمّل مرة واحدة وتتفك لأرقام في الذاكرة
        • حركة الماوس تقرأ من الذاكرة فقط (مفيش طلبات إنترنت مع الحركة)
        • Interpolation من أقرب 4 خلايا فالقيمة تتغير بنعومة
        • تحديث مرة واحدة لكل إطار شاشة (requestAnimationFrame)
        • لو الماوس فوق عنصر فيه منسوب (Z / ELEV / CL / IL) يظهر منسوبه هو
        • زر الماوس اليمين ينسخ X Y Z (جاهزة للصق في Excel)
   2) أداة «إحداثيات X Y Z» تكتب الحقول في جدول البيانات الوصفية:
        نقطة  : X · Y · Z · UTM_ZONE · Z_SRC
        خط    : X_START · Y_START · Z_START · X_END · Y_END · Z_END · Z_MIN · Z_MAX · GRADE_PCT
        مضلع  : X · Y (المركز) · Z_MIN · Z_MAX · Z_MEAN
   مصدر الارتفاع: AWS Terrain Tiles (Terrarium) — أساسها SRTM بدقة ~30 م (تقريبي)
   ================================================================ */
(function () {
    'use strict';
    if (!window.GIS || window.GisZ) { return; }
    var U = window.GIS.util;

    var TILE_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
    var ZL = 12;                 // ~35 م للبكسل في السعودية ≈ دقة SRTM الحقيقية
    var MAX_CACHE = 400;         // عدد البلاطات المحفوظة في الذاكرة
    var MAX_VIEW_TILES = 48;     // أقصى عدد بلاطات يتحمّل للمنظر الواحد
    var SRC_DEM = 'SRTM ~30m';
    var LS_BAR = 'gisCoordBar';
    var LS_MODE = 'gisCoordMode';

    function T(ar, en) { try { return window.GisLang ? window.GisLang.t(ar, en) : ar; } catch (e) { return ar; } }

    /* ================= ذاكرة بلاطات الارتفاع ================= */
    var cache = new Map();       // 'x/y' -> { st: 'loading'|'ok'|'err', d: Float32Array, p: Promise }
    var listeners = [];

    function touch(key, rec) { cache.delete(key); cache.set(key, rec); }
    function trim() {
        while (cache.size > MAX_CACHE) {
            var k = cache.keys().next().value;
            if (cache.get(k).st === 'loading') { break; }
            cache.delete(k);
        }
    }
    function loadTile(x, y) {
        var n = 1 << ZL;
        x = ((x % n) + n) % n;
        if (y < 0 || y >= n) { return Promise.resolve(null); }
        var key = x + '/' + y, rec = cache.get(key);
        if (rec) { touch(key, rec); return rec.p; }
        rec = { st: 'loading', d: null };
        rec.p = new Promise(function (resolve) {
            var img = new Image();
            img.crossOrigin = 'anonymous';
            img.onload = function () {
                try {
                    var cv = document.createElement('canvas');
                    cv.width = 256; cv.height = 256;
                    var cx = cv.getContext('2d', { willReadFrequently: true });
                    cx.drawImage(img, 0, 0);
                    var px = cx.getImageData(0, 0, 256, 256).data, d = new Float32Array(65536);
                    for (var i = 0, j = 0; i < 65536; i++, j += 4) { d[i] = (px[j] * 256 + px[j + 1] + px[j + 2] / 256) - 32768; }
                    rec.d = d; rec.st = 'ok';
                } catch (e) { rec.st = 'err'; }
                resolve(rec.d);
                listeners.forEach(function (fn) { try { fn(); } catch (e) {} });
            };
            img.onerror = function () { rec.st = 'err'; resolve(null); };
            img.src = TILE_URL.replace('{z}', ZL).replace('{x}', x).replace('{y}', y);
        });
        cache.set(key, rec);
        trim();
        return rec.p;
    }
    function pixelOf(lat, lng) {
        var n = 1 << ZL, s = Math.sin(lat * Math.PI / 180);
        return [(lng + 180) / 360 * n * 256, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n * 256];
    }
    function valueAt(gx, gy) {                       // قيمة بكسل واحد (إحداثيات بكسل عالمية)
        var n = 1 << ZL, tx = Math.floor(gx / 256), ty = Math.floor(gy / 256);
        tx = ((tx % n) + n) % n;
        var rec = cache.get(tx + '/' + ty);
        if (!rec || rec.st !== 'ok') { return null; }
        return rec.d[(((gy % 256) + 256) % 256) * 256 + (((gx % 256) + 256) % 256)];
    }
    /* منسوب نقطة من الذاكرة فقط (متزامن). null = البلاطة لسه مش محمّلة */
    function demZ(lat, lng) {
        var p = pixelOf(lat, lng), fx = p[0] - 0.5, fy = p[1] - 0.5;
        var x0 = Math.floor(fx), y0 = Math.floor(fy), ax = fx - x0, ay = fy - y0;
        var a = valueAt(x0, y0), b = valueAt(x0 + 1, y0), c = valueAt(x0, y0 + 1), d = valueAt(x0 + 1, y0 + 1);
        if (a === null || b === null || c === null || d === null) {
            var v = valueAt(Math.round(fx), Math.round(fy));
            return v === null ? null : v;
        }
        return (a * (1 - ax) + b * ax) * (1 - ay) + (c * (1 - ax) + d * ax) * ay;
    }
    function tileOf(lat, lng) { var p = pixelOf(lat, lng); return [Math.floor(p[0] / 256), Math.floor(p[1] / 256)]; }
    function ensurePoints(latlngs) {               // يحمّل كل البلاطات المطلوبة لمجموعة نقاط
        var need = {};
        latlngs.forEach(function (ll) { var t = tileOf(ll[0], ll[1]); need[t[0] + '/' + t[1]] = t; });
        var keys = Object.keys(need);
        return { count: keys.length, done: Promise.all(keys.map(function (k) { return loadTile(need[k][0], need[k][1]); })) };
    }
    function ensureView(map) {
        if (!map || map.getZoom() < 8) { return; }
        var b = map.getBounds(), a = tileOf(b.getNorth(), b.getWest()), c = tileOf(b.getSouth(), b.getEast());
        var cnt = (c[0] - a[0] + 1) * (c[1] - a[1] + 1);
        if (cnt > MAX_VIEW_TILES) { return; }
        var cx = (a[0] + c[0]) / 2, cy = (a[1] + c[1]) / 2, list = [];
        for (var x = a[0]; x <= c[0]; x++) { for (var y = a[1]; y <= c[1]; y++) { list.push([x, y]); } }
        list.sort(function (p, q) { return Math.hypot(p[0] - cx, p[1] - cy) - Math.hypot(q[0] - cx, q[1] - cy); });  // الوسط الأول
        list.forEach(function (t) { loadTile(t[0], t[1]); });
    }

    /* ================= الإحداثيات المترية ================= */
    function utmZoneOf(lng) { return Math.max(1, Math.min(60, Math.floor((lng + 180) / 6) + 1)); }
    var projCache = {};
    function toUtm(lat, lng, zone) {
        zone = zone || utmZoneOf(lng);
        var key = zone + (lat < 0 ? 'S' : 'N');
        if (!projCache[key] && window.proj4) {
            projCache[key] = window.proj4('EPSG:4326', '+proj=utm +zone=' + zone + (lat < 0 ? ' +south' : '') + ' +datum=WGS84 +units=m +no_defs');
        }
        var r = projCache[key] ? projCache[key].forward([lng, lat]) : [NaN, NaN];
        return { x: r[0], y: r[1], zone: zone, hemi: lat < 0 ? 'S' : 'N' };
    }

    /* ================= منسوب العنصر نفسه ================= */
    var Z_KEYS = ['Z', 'z', 'ELEV', 'ELEVATION', 'Elevation', 'elevation', 'ele', 'ELE', 'Z_VALUE', 'CL', 'GL', 'IL'];
    function featureZ(f) {
        if (!f) { return null; }
        var p = f.properties || {};
        for (var i = 0; i < Z_KEYS.length; i++) {
            var v = p[Z_KEYS[i]];
            if (v !== undefined && v !== null && String(v).trim() !== '' && isFinite(parseFloat(v))) {
                return { z: parseFloat(v), src: T('من الملف', 'from file') + ' (' + Z_KEYS[i] + ')' };
            }
        }
        var g = f.geometry;
        if (g && g.type === 'Point' && g.coordinates && g.coordinates.length > 2 && isFinite(g.coordinates[2]) && g.coordinates[2] !== 0) {
            return { z: +g.coordinates[2], src: T('من الملف (3D)', 'from file (3D)') };
        }
        return null;
    }
    function layerUnder(map, target) {
        if (!map || !map._targets || !target || !window.L) { return null; }
        for (var i = 0, el = target; el && i < 5; i++, el = el.parentNode) {
            var id = el._leaflet_id;
            if (id && map._targets[id] && map._targets[id] !== map) { return map._targets[id]; }
        }
        return null;
    }

    /* ================= شريط الإحداثيات ================= */
    var bar = null, map = null, mode = 'utm', last = null, pending = null, frame = 0;
    function fmt(n, d) { return Number(n).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }); }

    function buildBar() {
        var host = document.querySelector('.map-wrapper') || (map && map.getContainer());
        if (!host || document.getElementById('gisCoordBar')) { return; }
        var st = document.createElement('style');
        st.textContent =
            '#gisCoordBar{position:absolute;left:50%;bottom:10px;transform:translateX(-50%);z-index:850;display:flex;align-items:center;gap:10px;' +
            'padding:5px 8px 5px 12px;border-radius:10px;background:rgba(2,12,27,.82);border:1px solid rgba(45,212,191,.25);color:#e2e8f0;' +
            'font:600 12.5px/1.4 Tajawal,system-ui,sans-serif;direction:ltr;white-space:nowrap;backdrop-filter:blur(6px);box-shadow:0 4px 18px rgba(0,0,0,.35);user-select:none}' +
            '#gisCoordBar b{color:#5eead4;font-weight:800;margin-right:3px}' +
            '#gisCoordBar .v{font-variant-numeric:tabular-nums;display:inline-block;text-align:right}' +
            '#gisCoordBar .zs{color:#94a3b8;font-weight:600;font-size:11px}' +
            '#gisCoordBar .sep{width:1px;height:14px;background:rgba(148,163,184,.35)}' +
            '#gisCoordBar button{background:transparent;border:1px solid rgba(148,163,184,.3);color:#cbd5e1;border-radius:7px;padding:2px 7px;font:inherit;font-size:11px;cursor:pointer}' +
            '#gisCoordBar button:hover{border-color:#5eead4;color:#5eead4}' +
            'html[data-theme="light"] #gisCoordBar,body.light #gisCoordBar,.theme-light #gisCoordBar{background:rgba(255,255,255,.9);color:#0f172a;border-color:rgba(13,148,136,.3)}' +
            'html[data-theme="light"] #gisCoordBar b,body.light #gisCoordBar b,.theme-light #gisCoordBar b{color:#0f766e}' +
            '@media (max-width:640px){#gisCoordBar{bottom:64px;font-size:11px;gap:6px}#gisCoordBar .zs{display:none}}';
        document.head.appendChild(st);
        bar = document.createElement('div');
        bar.id = 'gisCoordBar';
        bar.innerHTML =
            '<span><b data-k="xl">X</b><span class="v" data-k="x" style="min-width:86px">—</span></span>' +
            '<span><b data-k="yl">Y</b><span class="v" data-k="y" style="min-width:96px">—</span></span>' +
            '<span><b>Z</b><span class="v" data-k="z" style="min-width:52px">—</span> <span class="zs" data-k="zs"></span></span>' +
            '<span class="sep"></span><button type="button" data-k="mode"></button>' +
            '<button type="button" data-k="hide" title="' + T('إخفاء', 'Hide') + '">×</button>';
        host.appendChild(bar);
        ['mousedown', 'dblclick', 'wheel', 'click', 'touchstart'].forEach(function (ev) {
            bar.addEventListener(ev, function (e) { e.stopPropagation(); });
        });
        bar.querySelector('[data-k="mode"]').addEventListener('click', function () {
            mode = mode === 'utm' ? 'geo' : 'utm';
            try { localStorage.setItem(LS_MODE, mode); } catch (e) {}
            paint();
        });
        bar.querySelector('[data-k="hide"]').addEventListener('click', function () { setBarVisible(false); });
        paint();
    }
    function setBarVisible(on) {
        try { localStorage.setItem(LS_BAR, on ? '1' : '0'); } catch (e) {}
        if (on && !bar) { buildBar(); }
        if (bar) { bar.style.display = on ? 'flex' : 'none'; }
        if (!on && window.GIS && window.GIS.notify) { window.GIS.notify(T('تم إخفاء شريط الإحداثيات — ترجّعه من أداة «إحداثيات X Y Z»', 'Coordinates bar hidden — show it again from the XYZ Coordinates tool'), 'info'); }
    }
    function barVisible() { try { return localStorage.getItem(LS_BAR) !== '0'; } catch (e) { return true; } }

    function sample(latlng, target) {
        var own = featureZ((layerUnder(map, target) || {}).feature);
        var z = own ? own.z : demZ(latlng.lat, latlng.lng);
        var src = own ? own.src : (z === null ? '' : SRC_DEM);
        if (z === null && map && map.getZoom() < 8) { src = T('قرّب الخريطة', 'zoom in'); }
        return { lat: latlng.lat, lng: latlng.lng, utm: toUtm(latlng.lat, latlng.lng), z: z, src: src, own: !!own };
    }
    function paint() {
        if (!bar) { return; }
        var q = function (k) { return bar.querySelector('[data-k="' + k + '"]'); };
        q('mode').textContent = mode === 'utm' ? (last ? 'UTM ' + last.utm.zone + last.utm.hemi : 'UTM') : 'WGS84';
        q('mode').title = T('تبديل بين UTM وخطوط الطول والعرض', 'Switch between UTM and longitude / latitude');
        q('xl').textContent = mode === 'utm' ? 'X' : 'Lon';
        q('yl').textContent = mode === 'utm' ? 'Y' : 'Lat';
        if (!last) { return; }
        if (mode === 'utm') { q('x').textContent = fmt(last.utm.x, 2); q('y').textContent = fmt(last.utm.y, 2); }
        else { q('x').textContent = last.lng.toFixed(7); q('y').textContent = last.lat.toFixed(7); }
        q('z').textContent = last.z === null ? '…' : fmt(last.z, last.own ? 2 : 1) + ' m';
        q('zs').textContent = last.src ? (last.own ? last.src : '~ ' + last.src) : '';
    }
    function onMove(e) {
        pending = { ll: e.latlng, t: e.originalEvent && e.originalEvent.target };
        if (!frame) {
            frame = requestAnimationFrame(function () {
                frame = 0;
                if (!pending || !bar || bar.style.display === 'none') { return; }
                last = sample(pending.ll, pending.t);
                paint();
            });
        }
    }
    function copyText(txt) {
        if (navigator.clipboard && navigator.clipboard.writeText) { return navigator.clipboard.writeText(txt); }
        var ta = document.createElement('textarea'); ta.value = txt; document.body.appendChild(ta); ta.select();
        try { document.execCommand('copy'); } catch (e) {}
        ta.remove();
        return Promise.resolve();
    }
    function onContext(e) {
        var s = sample(e.latlng, e.originalEvent && e.originalEvent.target);
        var zt = s.z === null ? '' : (Math.round(s.z * 100) / 100);
        var txt = s.utm.x.toFixed(3) + '\t' + s.utm.y.toFixed(3) + '\t' + zt;
        copyText(txt).then(function () {
            if (window.GIS && window.GIS.notify) {
                window.GIS.notify(T('تم نسخ الإحداثيات', 'Coordinates copied') + ' — X ' + fmt(s.utm.x, 2) + '  Y ' + fmt(s.utm.y, 2) + (zt === '' ? '' : '  Z ' + zt) + '  (UTM ' + s.utm.zone + s.utm.hemi + ')', 'success');
            }
        });
    }

    function attach(m) {
        map = m;
        try { mode = localStorage.getItem(LS_MODE) === 'geo' ? 'geo' : 'utm'; } catch (e) {}
        if (barVisible()) { buildBar(); }
        map.on('mousemove', onMove);
        map.on('click', onMove);                         // على الموبايل: اللمس يحدّث الشريط
        map.on('contextmenu', onContext);
        map.on('moveend zoomend', function () { ensureView(map); });
        listeners.push(function () { if (pending && bar && bar.style.display !== 'none') { last = sample(pending.ll, pending.t); paint(); } });
        ensureView(map);
    }
    (function waitMap(n) {
        var m = window.GIS && window.GIS.refs && window.GIS.refs.map;   // (window.map = عنصر <div id="map">، مش الخريطة)
        if (m && m.on && m.getBounds) { attach(m); return; }
        if (n < 200) { setTimeout(function () { waitMap(n + 1); }, 150); }
    })(0);

    /* ================= حساب الحقول ================= */
    function round(v, d) { var k = Math.pow(10, d); return Math.round(v * k) / k; }
    function lineCoords(g) {
        if (g.type === 'LineString') { return [g.coordinates]; }
        if (g.type === 'MultiLineString') { return g.coordinates; }
        return [];
    }
    function polyRings(g) {
        if (g.type === 'Polygon') { return [g.coordinates]; }
        if (g.type === 'MultiPolygon') { return g.coordinates; }
        return [];
    }
    function densify(coords, step) {              // نقاط كل ~step متر على الخط (للمناسيب)
        var out = [coords[0]];
        for (var i = 1; i < coords.length; i++) {
            var a = coords[i - 1], b = coords[i];
            var d = window.turf ? window.turf.distance(a, b, { units: 'meters' }) : 0;
            var n = Math.max(1, Math.min(200, Math.ceil(d / step)));
            for (var k = 1; k <= n; k++) { out.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]); }
        }
        return out;
    }
    function polySamples(f) {
        var bb = window.turf.bbox(f), area = window.turf.area(f);
        var step = Math.max(30, Math.sqrt(area / 1500));
        var pts = [], lat0 = (bb[1] + bb[3]) / 2;
        var dLat = step / 111320, dLng = step / (111320 * Math.cos(lat0 * Math.PI / 180));
        for (var y = bb[1] + dLat / 2; y < bb[3]; y += dLat) {
            for (var x = bb[0] + dLng / 2; x < bb[2]; x += dLng) {
                if (window.turf.booleanPointInPolygon([x, y], f)) { pts.push([x, y]); }
            }
        }
        if (!pts.length) { var c = window.turf.centroid(f).geometry.coordinates; pts.push(c); }
        polyRings(f.geometry).forEach(function (r) { (r[0] || []).forEach(function (c) { pts.push(c); }); });
        return pts;
    }
    function zStats(pts) {
        var zs = pts.map(function (c) { return demZ(c[1], c[0]); }).filter(function (v) { return v !== null; });
        if (!zs.length) { return null; }
        var mn = Infinity, mx = -Infinity, s = 0;
        zs.forEach(function (v) { if (v < mn) mn = v; if (v > mx) mx = v; s += v; });
        return { min: mn, max: mx, mean: s / zs.length };
    }

    function computeFor(f, zone, withGeo) {
        var g = f.geometry, out = {};
        var gt = U.geomType(f);
        if (gt === 'point') {
            var c = g.type === 'MultiPoint' ? g.coordinates[0] : g.coordinates;
            var u = toUtm(c[1], c[0], zone), own = featureZ(f);
            out.X = round(u.x, 3); out.Y = round(u.y, 3);
            var z = own ? own.z : demZ(c[1], c[0]);
            out.Z = z === null ? null : round(z, 2);
            out.Z_SRC = own ? 'FILE' : (z === null ? 'NONE' : 'SRTM');
            if (withGeo) { out.LON = round(c[0], 8); out.LAT = round(c[1], 8); }
        } else if (gt === 'line') {
            var parts = lineCoords(g); if (!parts.length) { return null; }
            var first = parts[0][0], lastP = parts[parts.length - 1][parts[parts.length - 1].length - 1];
            var us = toUtm(first[1], first[0], zone), ue = toUtm(lastP[1], lastP[0], zone);
            out.X_START = round(us.x, 3); out.Y_START = round(us.y, 3);
            out.X_END = round(ue.x, 3); out.Y_END = round(ue.y, 3);
            var zsP = demZ(first[1], first[0]), zeP = demZ(lastP[1], lastP[0]);
            out.Z_START = zsP === null ? null : round(zsP, 2);
            out.Z_END = zeP === null ? null : round(zeP, 2);
            var all = [];
            parts.forEach(function (p) { Array.prototype.push.apply(all, densify(p, 30)); });
            var st = zStats(all);
            out.Z_MIN = st ? round(st.min, 2) : null; out.Z_MAX = st ? round(st.max, 2) : null;
            var len = 0;
            try { len = window.turf.length(f, { units: 'kilometers' }) * 1000; } catch (e) {}
            out.GRADE_PCT = (len > 0 && out.Z_START !== null && out.Z_END !== null) ? round((out.Z_END - out.Z_START) / len * 100, 3) : null;
            out.Z_SRC = st ? 'SRTM' : 'NONE';
        } else if (gt === 'polygon') {
            var cc = window.turf.centroid(f).geometry.coordinates, uc = toUtm(cc[1], cc[0], zone);
            out.X = round(uc.x, 3); out.Y = round(uc.y, 3);
            var sp = zStats(polySamples(f));
            out.Z_MIN = sp ? round(sp.min, 2) : null; out.Z_MAX = sp ? round(sp.max, 2) : null; out.Z_MEAN = sp ? round(sp.mean, 2) : null;
            out.Z_SRC = sp ? 'SRTM' : 'NONE';
            if (withGeo) { out.LON = round(cc[0], 8); out.LAT = round(cc[1], 8); }
        } else { return null; }
        out.UTM_ZONE = zone + 'N';
        return out;
    }
    function samplePointsFor(f) {
        var g = f.geometry, gt = U.geomType(f), pts = [];
        if (gt === 'point') { pts.push(g.type === 'MultiPoint' ? g.coordinates[0] : g.coordinates); }
        else if (gt === 'line') { lineCoords(g).forEach(function (p) { Array.prototype.push.apply(pts, densify(p, 30)); }); }
        else if (gt === 'polygon') { try { pts = polySamples(f); } catch (e) {} }
        return pts.map(function (c) { return [c[1], c[0]]; });
    }

    /* تسجيل الحقول الجديدة كأعمدة رقمية في جدول البيانات الوصفية */
    function registerColumns(source, names) {
        try {
            var list = null;
            if (source === 'file') {
                var file = (typeof uploadedFiles !== 'undefined' ? uploadedFiles : []).find(function (fl) { return fl.data === currentData; });
                if (!file || typeof fileColumns === 'undefined') { return; }
                fileColumns[file.id] = fileColumns[file.id] || [];
                list = fileColumns[file.id];
            } else if (source === 'custom' && typeof customColumns !== 'undefined') {
                list = customColumns;
            }
            if (!list) { return; }
            names.forEach(function (nm) {
                if (!list.some(function (c) { return String(c.name).toLowerCase() === nm.toLowerCase(); })) {
                    list.push({ name: nm, type: /SRC|ZONE/.test(nm) ? 'text' : 'number', options: [], def: '' });
                }
            });
        } catch (e) {}
    }
    function refreshAfterWrite(sources) {
        try {
            if (sources.file && typeof geoLayer !== 'undefined' && geoLayer) {
                geoLayer.eachLayer(function (l) {
                    if (l.feature && l.getPopup && l.getPopup()) {
                        l.setPopupContent(window.buildFeaturePopup(l.feature, { fileName: (typeof currentFileName !== 'undefined' ? currentFileName : '') }));
                    }
                });
            }
            if (sources.custom && typeof customFeaturesData !== 'undefined' && typeof bindCustomPopup === 'function') {
                customFeaturesData.forEach(function (cf) { try { bindCustomPopup(cf); } catch (e) {} });
            }
        } catch (e) {}
        try { if (typeof renderAttrTable === 'function') { renderAttrTable(); } } catch (e) {}
        try { if (typeof updateTOC === 'function') { updateTOC(); } } catch (e) {}
        try { if (typeof scheduleAutosave === 'function') { scheduleAutosave(); } } catch (e) {}
    }

    /* ================= الأداة ================= */
    window.GIS.registerModule({
        id: 'xyz',
        title: 'إحداثيات X Y Z',
        icon: 'fa-mountain-sun',
        group: 'Measurements',
        order: 35,
        description: 'إضافة الإحداثيات والمناسيب كحقول في جدول البيانات الوصفية',

        mount: function (root, ctx) {
            root.innerHTML =
                '<div data-f="scope"></div>' +
                '<label style="display:flex;gap:8px;align-items:center;margin-top:10px;font-size:12.5px"><input type="checkbox" data-f="geo"> ' +
                T('إضافة خط الطول والعرض (LON / LAT) كمان', 'Also add longitude / latitude (LON / LAT)') + '</label>' +
                '<label style="display:flex;gap:8px;align-items:center;margin-top:6px;font-size:12.5px"><input type="checkbox" data-f="bar"> ' +
                T('إظهار شريط الإحداثيات تحت الخريطة', 'Show the coordinates bar under the map') + '</label>' +
                '<button type="button" data-act="run" style="' + U.btnStyle + '"><i class="fas fa-table-columns"></i> ' + T('إضافة الحقول للجدول', 'Add fields to table') + '</button>' +
                '<div data-f="out" style="margin-top:12px;font-size:12px;line-height:1.8"></div>' +
                '<div style="margin-top:10px;font-size:11px;color:var(--txt-dim,#94a3b8);line-height:1.8">' +
                T('نقطة: X · Y · Z — خط: البداية والنهاية + Z_MIN · Z_MAX · GRADE_PCT — مضلع: المركز + Z_MIN · Z_MAX · Z_MEAN. ' +
                  'Z_SRC بيوضح مصدر المنسوب: FILE من الملف نفسه، SRTM تقريبي (~30 م، خطأ رأسي ممكن يوصل لعدة أمتار). ' +
                  'زر الماوس اليمين على الخريطة بينسخ X Y Z.',
                  'Point: X · Y · Z — Line: start and end + Z_MIN · Z_MAX · GRADE_PCT — Polygon: centroid + Z_MIN · Z_MAX · Z_MEAN. ' +
                  'Z_SRC tells where the elevation came from: FILE from the data itself, SRTM approximate (~30 m, vertical error can reach several metres). ' +
                  'Right-click on the map copies X Y Z.') + '</div>';

            var scopeSel = U.el('select', { style: U.selectStyle }, U.options([
                { value: 'file', label: T('طبقة الملف الحالي', 'Current file layer'), sel: true },
                { value: 'custom', label: T('رسوماتي', 'My drawings') },
                { value: 'selected', label: T('العناصر المحددة', 'Selected features') }
            ]));
            var sw = root.querySelector('[data-f="scope"]');
            sw.innerHTML = '<label style="font-size:11.5px;color:var(--txt-dim,#94a3b8);display:block;margin-bottom:4px;">' + T('الطبقة', 'Layer') + '</label>';
            sw.appendChild(scopeSel);
            var barCb = root.querySelector('[data-f="bar"]');
            barCb.checked = barVisible();
            barCb.addEventListener('change', function () { setBarVisible(this.checked); });
            var out = root.querySelector('[data-f="out"]');
            var btn = root.querySelector('[data-act="run"]');

            btn.addEventListener('click', function () {
                if (!window.turf || !window.proj4) { ctx.notify(T('مكتبات التحليل لم تُحمّل', 'Analysis libraries not loaded'), 'error'); return; }
                var scope = scopeSel.value;
                var items = U.sourceFeatures(scope).filter(function (r) { return r.f && r.f.geometry && r.source !== 'location'; });
                if (!items.length) { ctx.notify(T('مفيش عناصر في الطبقة دي', 'No features in this layer'), 'error'); return; }
                var withGeo = root.querySelector('[data-f="geo"]').checked;

                /* زون واحد للطبقة كلها (زون مركزها) عشان X/Y يبقوا متسقين */
                var cen;
                try { cen = window.turf.center({ type: 'FeatureCollection', features: items.map(function (r) { return r.f; }) }).geometry.coordinates; }
                catch (e) { cen = [39, 21.5]; }
                var zone = utmZoneOf(cen[0]);

                var pts = [];
                items.forEach(function (r) { Array.prototype.push.apply(pts, samplePointsFor(r.f)); });
                var need = ensurePoints(pts);
                if (need.count > 1500) { ctx.notify(T('الطبقة كبيرة جدًا على بيانات الارتفاع (' + need.count + ' بلاطة)', 'Layer too large for elevation data (' + need.count + ' tiles)'), 'error'); return; }
                btn.disabled = true;
                out.innerHTML = '<i class="fas fa-spinner fa-spin"></i> ' + T('جاري تحميل بيانات الارتفاع…', 'Loading elevation data…') + ' (' + need.count + ')';

                need.done.then(function () {
                    var n = 0, noZ = 0, fileZ = 0, names = {}, sources = {};
                    items.forEach(function (r) {
                        var vals = computeFor(r.f, zone, withGeo);
                        if (!vals) { return; }
                        r.f.properties = r.f.properties || {};
                        Object.keys(vals).forEach(function (k) { r.f.properties[k] = vals[k]; names[k] = 1; });
                        if (vals.Z_SRC === 'NONE') { noZ++; } else if (vals.Z_SRC === 'FILE') { fileZ++; }
                        sources[r.source] = 1;
                        n++;
                    });
                    var order = ['X', 'Y', 'Z', 'X_START', 'Y_START', 'Z_START', 'X_END', 'Y_END', 'Z_END', 'Z_MIN', 'Z_MAX', 'Z_MEAN', 'GRADE_PCT', 'LON', 'LAT', 'UTM_ZONE', 'Z_SRC'];
                    var fields = order.filter(function (k) { return names[k]; });
                    btn.disabled = false;
                    out.innerHTML = '';
                    var tFile = U.fileOfScope ? U.fileOfScope(scope) : null;
                    if (U.fieldsWritten) {
                        if (!tFile && scope === 'selected') {
                            var fs = U.files().filter(function (fl) { return items.some(function (r) { return fl.data && fl.data.features.indexOf(r.f) >= 0; }); });
                            fs.forEach(function (fl) { U.fieldsWritten(fl, fields, { open: false }); });
                            tFile = fs[0] || null;
                            if (tFile) { U.showTable(tFile); } else { U.fieldsWritten('custom', fields); }
                        } else {
                            U.fieldsWritten(tFile || scope, fields);
                        }
                    } else {
                        if (sources.file || sources.selected) { registerColumns('file', fields); }
                        if (sources.custom) { registerColumns('custom', fields); }
                        refreshAfterWrite({ file: 1, custom: 1 });
                    }
                    var tb = U.el('button', { type: 'button', style: U.btnStyle + ';margin-top:8px' }, '<i class="fas fa-table"></i> ' + T('جدول البيانات', 'Attribute table'));
                    tb.addEventListener('click', function () { U.showTable(tFile); });
                    var head = U.el('div', { style: 'color:#5eead4;font-weight:800' });
                    head.textContent = T('تمت الإضافة لـ ', 'Added to ') + n + T(' عنصر', ' features') + ' — UTM ' + zone + 'N';
                    var flds = U.el('div', { dir: 'ltr', style: 'text-align:left' });
                    flds.textContent = fields.join(' · ');
                    out.appendChild(head); out.appendChild(flds);
                    if (fileZ) { out.appendChild(U.el('div', {}, T(fileZ + ' منسوب اتاخد من الملف نفسه', fileZ + ' elevations taken from the data itself'))); }
                    if (noZ) { out.appendChild(U.el('div', { style: 'color:#fbbf24' }, T(noZ + ' عنصر من غير منسوب (بيانات الارتفاع مش متاحة)', noZ + ' features without elevation (data unavailable)'))); }
                    out.appendChild(tb);
                    ctx.notify(T('تمت إضافة الإحداثيات والمناسيب لـ ', 'Coordinates and elevations added to ') + n + T(' عنصر', ' features'), 'success');
                });
            });
        }
    });

    window.GisZ = { demZ: demZ, ensurePoints: ensurePoints, toUtm: toUtm, featureZ: featureZ, setBarVisible: setBarVisible, _cache: cache };
})();
