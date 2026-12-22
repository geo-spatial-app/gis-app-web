/* ================================================================
   GIS DXF — قارئ ملفات أوتوكاد DXF
   ----------------------------------------------------------------
   • البلوكات (INSERT) ← نقاط، ومعها اسم البلوك والـ Attributes
   • النصوص (TEXT / MTEXT) ← تُربط بأقرب عنصر تصفه وتُفك لحقول:
       DIA_MM القطر · MATERIAL الخامة · SLOPE_PCT الميل · LEN_LBL الطول
       IL منسوب القاع · CL منسوب الغطاء · DEPTH العمق · ID_LBL رقم العنصر
     النص اللي مالقاش عنصر قريب بيتحفظ كنقطة لوحده (مفيش نص بيضيع)
   • الأقواس والدواير والقطع الناقص والـ Spline وانحناءات البولي لاين (bulge)
     ← نقاط بانحراف أقصى 1 سم عن المنحنى الحقيقي
   • وحدات الرسمة (مم / سم / متر) تُكتشف وتُحوّل لمتر
   • العناصر الضايعة برا نطاق UTM (زي بلوك عند 0,0) تُستبعد
   • التحويل لـ WGS84 حسب الزون والداتم اللي اختارهم المستخدم (proj4)
   الواجهة: window.GisDXF.read(bufferOrText, { crs: 'wgs84:37' }) → { fc, stats }
   ================================================================ */
(function () {
    'use strict';
    if (window.GisDXF) { return; }

    var CHORD_TOL = 0.01;          // أقصى انحراف عن المنحنى (متر)
    var MAX_SEG = 720;             // حد أقصى لعدد القطع في المنحنى الواحد
    var UNIT_FACTORS = { 1: 0.0254, 2: 0.3048, 4: 0.001, 5: 0.01, 6: 1 };

    /* ---------------- أنظمة الإحداثيات ---------------- */
    var CRS_LIST = [
        { id: 'wgs84:37', zone: 37, datum: 'wgs84', label: 'WGS 84 / UTM 37N — الغربية (جدة، مكة، المدينة)' },
        { id: 'wgs84:38', zone: 38, datum: 'wgs84', label: 'WGS 84 / UTM 38N — الوسطى (الرياض، القصيم، حائل)' },
        { id: 'wgs84:39', zone: 39, datum: 'wgs84', label: 'WGS 84 / UTM 39N — الشرقية (الدمام، الأحساء)' },
        { id: 'wgs84:36', zone: 36, datum: 'wgs84', label: 'WGS 84 / UTM 36N — الشمال الغربي (تبوك، نيوم)' },
        { id: 'wgs84:40', zone: 40, datum: 'wgs84', label: 'WGS 84 / UTM 40N — أقصى الشرق' },
        { id: 'ainelabd:37', zone: 37, datum: 'ainelabd', label: 'Ain el Abd 1970 / UTM 37N' },
        { id: 'ainelabd:38', zone: 38, datum: 'ainelabd', label: 'Ain el Abd 1970 / UTM 38N' },
        { id: 'ainelabd:39', zone: 39, datum: 'ainelabd', label: 'Ain el Abd 1970 / UTM 39N' },
        { id: 'geo', zone: 0, datum: 'geo', label: 'إحداثيات جغرافية (خط طول / خط عرض)' }
    ];
    function crsById(id) {
        for (var i = 0; i < CRS_LIST.length; i++) { if (CRS_LIST[i].id === id) { return CRS_LIST[i]; } }
        return CRS_LIST[0];
    }
    function proj4Def(c) {
        if (c.datum === 'ainelabd') {
            return '+proj=utm +zone=' + c.zone + ' +ellps=intl +towgs84=-143,-236,7,0,0,0,0 +units=m +no_defs';
        }
        return '+proj=utm +zone=' + c.zone + ' +datum=WGS84 +units=m +no_defs';
    }

    /* ---------------- قراءة الملف بالترميز الصحيح ---------------- */
    function decode(input) {
        if (typeof input === 'string') { return unescapeUnicode(input); }
        var u8 = new Uint8Array(input);
        var txt = new TextDecoder('utf-8').decode(u8);
        var ver = (/\$ACADVER\s*\r?\n\s*1\s*\r?\n\s*AC(\d+)/.exec(txt) || [])[1];
        var cp = (/\$DWGCODEPAGE\s*\r?\n\s*3\s*\r?\n\s*(\S+)/.exec(txt) || [])[1] || '';
        var verN = parseInt(ver, 10) || 0;
        var enc = null;
        if (verN && verN < 1021) {                       // قبل أوتوكاد 2007: الملف بترميز Windows
            var m = /ANSI_(\d+)/i.exec(cp);
            enc = m ? 'windows-' + m[1] : 'windows-1256';
        } else if (txt.indexOf('\uFFFD') !== -1) {       // حروف بايظة: غالبًا عربي Windows
            enc = 'windows-1256';
        }
        if (enc) { try { txt = new TextDecoder(enc).decode(u8); } catch (e) { /* يفضل UTF-8 */ } }
        return unescapeUnicode(txt);
    }
    function unescapeUnicode(t) {
        return t.replace(/\\U\+([0-9A-Fa-f]{4})/g, function (_, h) { return String.fromCharCode(parseInt(h, 16)); });
    }

    /* ---------------- قيم الـ Attributes (المكتبة مش بتقراها) ---------------- */
    function readAttribs(text) {
        var map = {};
        var lines = text.split(/\r?\n/);
        var ent = null, ins = null, attr = null;
        function flush() {
            if (attr && ins && attr.tag) { (map[ins] = map[ins] || {})[attr.tag] = attr.val; }
            attr = null;
        }
        for (var i = 0; i + 1 < lines.length; i += 2) {
            var code = lines[i].trim(), val = lines[i + 1];
            if (code === '0') {
                flush();
                ent = val.trim();
                if (ent === 'ATTRIB') { attr = { tag: null, val: '' }; }
                else if (ent !== 'INSERT') { ins = null; }
                continue;
            }
            if (ent === 'INSERT' && code === '5') { ins = val.trim(); }
            else if (ent === 'ATTRIB' && attr) {
                if (code === '2') { attr.tag = val.trim(); }
                else if (code === '1') { attr.val = val; }
            }
        }
        flush();
        return map;
    }

    /* ---------------- تنظيف النصوص ---------------- */
    function cleanText(t) {
        if (!t) { return ''; }
        return String(t)
            .replace(/%%[cC]/g, 'Ø').replace(/%%[dD]/g, '°').replace(/%%[pP]/g, '±').replace(/%%[uUoOkK]/g, '')
            .replace(/\\P/g, ' ').replace(/\\~/g, ' ')
            .replace(/\\[ACcFfHhQqTtWwp][^;\\{}]*;/g, '')
            .replace(/\\[LlOoKkNn]/g, '')
            .replace(/\\S([^;]*);/g, function (_, s) { return s.replace(/[\^#\/]/g, '/'); })
            .replace(/[{}]/g, '')
            .replace(/\s+/g, ' ').trim();
    }

    /* ---------------- فك النص لحقول (نفس منطق CAD2GIS) ---------------- */
    function rx(src, flags, fallback) {
        try { return new RegExp(src, flags); } catch (e) { return new RegExp(fallback || src.replace(/\(\?<![^)]*\)/g, ''), flags); }
    }
    var NUM = '[+-]?\\d+(?:[.,]\\d+)?';
    var MATERIALS = [
        ['UPVC', 'U\\.?P\\.?V\\.?C'], ['CPVC', 'CPVC'], ['PVC', 'PVC'],
        ['HDPE', 'H\\.?D\\.?P\\.?E'], ['PE100', 'PE\\s?100'], ['PE80', 'PE\\s?80'],
        ['MDPE', 'MDPE'], ['PE', 'PE'], ['PP', 'PP'],
        ['DI', 'D\\.?I\\.?P?|DUCTILE(?:\\s+IRON)?'], ['CI', 'C\\.?I\\.?|CAST\\s+IRON'],
        ['GRP', 'GRP|FRP'], ['GRE', 'GRE'], ['RCP', 'R\\.?C\\.?P|R\\.?C\\.?C\\.?P?'],
        ['PCCP', 'PCCP'], ['VC', 'V\\.?C\\.?P?|VITRIFIED\\s+CLAY'], ['AC', 'A\\.?C\\.?P?|ASBESTOS'],
        ['STEEL', 'STEEL|M\\.?S\\.?|C\\.?S\\.?|GALV\\w*|G\\.?I\\.?'], ['CONC', 'CONC\\w*']
    ].map(function (m) { return [m[0], rx('(?<![A-Z0-9])(?:' + m[1] + ')(?![A-Z0-9])', 'i', '\\b(?:' + m[1] + ')\\b')]; });
    var DIA_RES = [
        rx('(?<![A-Z])(?:Ø|ø|⌀|∅|DIA\\.?|DIAM(?:ETER)?|D\\s*=|DN|ND|NB|قطر)\\s*[=:]?\\s*(\\d{2,4}(?:\\.\\d+)?)\\s*(MM|مم|م\\.م|CM|سم|"|\'\'|IN(?:CH)?(?![A-Z])|بوصة)?', 'i'),
        rx('(?<![\\d.])(\\d{2,4})\\s*(MM|مم|م\\.م)(?![A-Z])', 'i'),
        rx('(?<![\\d.])(\\d{1,2}(?:\\.\\d+)?)\\s*("|\'\'|IN(?:CH)?(?![A-Z])|بوصة)', 'i')
    ];
    var SLOPE_RES = [
        [rx('(?:S|SL|SLOPE|GRAD(?:IENT)?|ميل)\\s*[=:]\\s*(' + NUM + ')\\s*(%|‰|PERCENT)?', 'i'), 'v'],
        [rx('(?:S|SLOPE|ميل)?\\s*[=:]?\\s*1\\s*[:/]\\s*(\\d+(?:\\.\\d+)?)(?!\\d)', 'i'), 'ratio'],
        [rx('(?<![\\d.])(\\d{1,2}(?:\\.\\d+)?)\\s*(%|‰)', 'i'), 'v']
    ];
    var LEN_RE = rx('(?<![A-Z])(?:L|LEN|LENGTH|طول|ط)\\s*[=:]\\s*(' + NUM + ')\\s*(?:M|م)?(?![A-Z])', 'i');
    var IL_RE = rx('(?<![A-Z])(?:I\\.?\\s?L\\.?|INV(?:ERT)?\\.?(?:\\s*LEVEL)?|IV|منسوب\\s*القاع|م\\.?ق)\\s*[=:]?\\s*(' + NUM + ')', 'i');
    var CL_RE = rx('(?<![A-Z])(?:C\\.?\\s?L\\.?|G\\.?\\s?L\\.?|T\\.?\\s?L\\.?|R\\.?\\s?L\\.?|COVER(?:\\s*LEVEL)?|RIM|TOP|GROUND|منسوب\\s*الغطاء|م\\.?غ)\\s*[=:]?\\s*(' + NUM + ')', 'i');
    var DEPTH_RE = rx('(?<![A-Z])(?:DEPTH|DPT|H|عمق)\\s*[=:]\\s*(' + NUM + ')', 'i');
    var ID_RE = rx('(?<![A-Z0-9])((?:MH|M\\.H|SMH|WMH|IC|CH|VC|VCH|AV|ARV|ACV|WO|SO|FH|HY|HYD|GV|SV|BV|CV|PRV|' +
        'TB|TH|IP|NODE|N|P|PIPE|L|J|JN|MW|WM|SC|HC|PS|LS|TK|CO|بالوعة|غرفة|م\\.?ت)' +
        '\\s?[-_./]?\\s?\\d+[A-Z]?(?:[-_/]\\d+[A-Z]?)*)(?![A-Z0-9])', 'i');

    function num(s) { var v = parseFloat(String(s).replace(',', '.')); return isFinite(v) ? v : null; }
    function arDigits(t) {
        return t.replace(/[٠-٩]/g, function (d) { return String(d.charCodeAt(0) - 0x0660); }).replace(/٫/g, '.').replace(/\u00a0/g, ' ');
    }
    function parseLabel(text) {
        var out = {};
        if (!text) { return out; }
        var t = arDigits(text), m, i, v;
        for (i = 0; i < DIA_RES.length; i++) {
            m = DIA_RES[i].exec(t);
            if (!m) { continue; }
            v = num(m[1]);
            var unit = (m[2] || '').toUpperCase();
            if (v === null) { continue; }
            if (unit === '"' || unit === "''" || unit === 'IN' || unit === 'INCH' || unit === 'بوصة') { v = Math.round(v * 25.4); }
            else if (unit === 'CM' || unit === 'سم') { v = v * 10; }
            if (v >= 10 && v <= 4000) { out.DIA_MM = v; break; }
        }
        for (i = 0; i < MATERIALS.length; i++) { if (MATERIALS[i][1].test(t)) { out.MATERIAL = MATERIALS[i][0]; break; } }
        for (i = 0; i < SLOPE_RES.length; i++) {
            m = SLOPE_RES[i][0].exec(t);
            if (!m) { continue; }
            v = num(m[1]);
            if (v === null) { continue; }
            if (SLOPE_RES[i][1] === 'ratio') {
                if (v > 0) { out.SLOPE_PCT = Math.round(100000 / v) / 1000; break; }
            } else {
                var u = m[2] || '';
                if (u === '‰') { v = v / 10; } else if (!u && v < 0.05) { v = v * 100; }
                if (v > 0 && v <= 100) { out.SLOPE_PCT = Math.round(v * 10000) / 10000; break; }
            }
        }
        if ((m = LEN_RE.exec(t))) { out.LEN_LBL = num(m[1]); }
        if ((m = IL_RE.exec(t))) { out.IL = num(m[1]); }
        if ((m = CL_RE.exec(t))) { out.CL = num(m[1]); }
        if ((m = DEPTH_RE.exec(t))) { out.DEPTH = num(m[1]); }
        if ((m = ID_RE.exec(t))) { out.ID_LBL = m[1].replace(/\s+/g, '').toUpperCase(); }
        return out;
    }

    /* ---------------- هندسة المنحنيات ---------------- */
    function segCount(r, sweep) {
        r = Math.abs(r); sweep = Math.abs(sweep);
        if (!(r > 0) || !(sweep > 0)) { return 1; }
        var step = r > CHORD_TOL ? 2 * Math.acos(1 - CHORD_TOL / r) : sweep;
        return Math.max(2, Math.min(MAX_SEG, Math.ceil(sweep / step)));
    }
    function arcPoints(cx, cy, r, a0, sweep, includeStart) {
        var n = segCount(r, sweep), pts = [];
        for (var k = includeStart ? 0 : 1; k <= n; k++) {
            var a = a0 + sweep * k / n;
            pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
        }
        return pts;
    }
    function bulgePoints(p1, p2, b) {             // النقاط الداخلية لقوس بين نقطتين
        var th = 4 * Math.atan(b);
        var dx = p2[0] - p1[0], dy = p2[1] - p1[1], c = Math.hypot(dx, dy);
        if (!c || !b) { return []; }
        var r = c / (2 * Math.sin(th / 2));
        var d = r * Math.cos(th / 2);
        var cx = (p1[0] + p2[0]) / 2 - dy / c * d, cy = (p1[1] + p2[1]) / 2 + dx / c * d;
        var a1 = Math.atan2(p1[1] - cy, p1[0] - cx);
        var pts = arcPoints(cx, cy, Math.abs(r), a1, th, false);
        pts.pop();                                  // آخر نقطة = p2 وهتتضاف لوحدها
        return pts;
    }
    function bspline(ctrl, deg, knots) {
        var n = ctrl.length;
        if (n < 2) { return ctrl; }
        deg = Math.max(1, Math.min(deg || 3, n - 1));
        if (!knots || knots.length !== n + deg + 1) {
            knots = [];
            for (var i = 0; i < n + deg + 1; i++) { knots.push(i <= deg ? 0 : (i >= n ? n - deg : i - deg)); }
        }
        var lo = knots[deg], hi = knots[n], samples = Math.min(MAX_SEG, n * 12), out = [];
        for (var s = 0; s <= samples; s++) {
            var t = lo + (hi - lo) * s / samples;
            if (s === samples) { t = hi - 1e-9 * (hi - lo || 1); }
            var k = deg;
            while (k < n - 1 && !(t >= knots[k] && t < knots[k + 1])) { k++; }
            var d = [];
            for (var j = 0; j <= deg; j++) { d.push(ctrl[k - deg + j].slice()); }
            for (var r = 1; r <= deg; r++) {
                for (j = deg; j >= r; j--) {
                    var ii = j + k - deg, den = knots[ii + deg - r + 1] - knots[ii];
                    var al = den ? (t - knots[ii]) / den : 0;
                    d[j] = [(1 - al) * d[j - 1][0] + al * d[j][0], (1 - al) * d[j - 1][1] + al * d[j][1]];
                }
            }
            out.push(d[deg]);
        }
        return out;
    }

    /* ---------------- مسافات وفهرس مكاني بسيط ---------------- */
    function segDist(px, py, ax, ay, bx, by) {
        var dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
        var t = L2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L2)) : 0;
        return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
    }
    function lineDist(px, py, pts) {              // [المسافة، زاوية أقرب قطعة]
        var best = Infinity, ang = 0;
        for (var i = 0; i + 1 < pts.length; i++) {
            var d = segDist(px, py, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
            if (d < best) { best = d; ang = Math.atan2(pts[i + 1][1] - pts[i][1], pts[i + 1][0] - pts[i][0]); }
        }
        return [best, ang];
    }
    function inRing(x, y, r) {
        var inside = false;
        for (var i = 0, j = r.length - 1; i < r.length; j = i++) {
            if (((r[i][1] > y) !== (r[j][1] > y)) && (x < (r[j][0] - r[i][0]) * (y - r[i][1]) / (r[j][1] - r[i][1]) + r[i][0])) { inside = !inside; }
        }
        return inside;
    }
    function bboxOf(pts) {
        var b = [Infinity, Infinity, -Infinity, -Infinity];
        pts.forEach(function (p) { if (p[0] < b[0]) b[0] = p[0]; if (p[1] < b[1]) b[1] = p[1]; if (p[0] > b[2]) b[2] = p[0]; if (p[1] > b[3]) b[3] = p[1]; });
        return b;
    }
    function Grid(cell) { this.cell = cell; this.cells = {}; }
    Grid.prototype.insert = function (item, b) {
        var c = this.cell;
        for (var i = Math.floor(b[0] / c); i <= Math.floor(b[2] / c); i++) {
            for (var j = Math.floor(b[1] / c); j <= Math.floor(b[3] / c); j++) {
                var k = i + ':' + j; (this.cells[k] = this.cells[k] || []).push(item);
            }
        }
    };
    Grid.prototype.near = function (x, y, R) {
        var c = this.cell, seen = new Set(), out = [];
        for (var i = Math.floor((x - R) / c); i <= Math.floor((x + R) / c); i++) {
            for (var j = Math.floor((y - R) / c); j <= Math.floor((y + R) / c); j++) {
                (this.cells[i + ':' + j] || []).forEach(function (it) { if (!seen.has(it)) { seen.add(it); out.push(it); } });
            }
        }
        return out;
    };

    /* ---------------- الوحدات والنطاق ---------------- */
    function validUtm(x, y) { return x >= 100000 && x <= 900000 && y >= -10000 && y <= 10000000; }
    function median(a) { if (!a.length) { return 0; } a = a.slice().sort(function (p, q) { return p - q; }); return a[a.length >> 1]; }

    function samplePoints(entities) {
        var pts = [];
        for (var i = 0; i < entities.length && pts.length < 4000; i++) {
            var e = entities[i];
            var p = e.position || e.center || e.startPoint || (e.vertices && e.vertices[0]) ||
                (e.fitPoints && e.fitPoints[0]) || (e.controlPoints && e.controlPoints[0]);
            if (p && isFinite(p.x) && isFinite(p.y)) { pts.push([+p.x, +p.y]); }
        }
        return pts;
    }
    function detectScale(entities, insunits, crs) {
        var pts = samplePoints(entities);
        if (!pts.length) { return { scale: 1, mode: 'empty' }; }
        var mx = median(pts.map(function (p) { return p[0]; })), my = median(pts.map(function (p) { return p[1]; }));
        if (Math.abs(mx) <= 180 && Math.abs(my) <= 90) { return { scale: 1, mode: 'geographic' }; }
        if (crs.datum === 'geo') { return { scale: 1, mode: 'projected-but-geo-chosen' }; }
        var hdr = UNIT_FACTORS[insunits] || 1;
        var tries = [hdr, 1, 0.001, 0.01, 0.0254, 0.3048];
        for (var i = 0; i < tries.length; i++) {
            if (validUtm(mx * tries[i], my * tries[i])) { return { scale: tries[i], mode: 'utm', headerScale: hdr }; }
        }
        return { scale: 1, mode: 'local' };
    }

    /* ---------------- القراءة الرئيسية ---------------- */
    function read(input, opts) {
        opts = opts || {};
        if (typeof DxfParser === 'undefined') { throw new Error('مكتبة قراءة DXF لم يتم تحميلها.'); }
        var crs = crsById(opts.crs || 'wgs84:37');
        var text = decode(input);
        var dxf = new DxfParser().parseSync(text);
        var entities = dxf.entities || [];
        var insunits = dxf.header ? dxf.header.$INSUNITS : 0;
        var attribs = readAttribs(text);

        var sc = detectScale(entities, insunits, crs);
        if (sc.mode === 'local') {
            throw new Error('إحداثيات الرسمة محلية وليست UTM (مثلاً تبدأ من 0,0)، فمينفعش تتحط على الخريطة. ' +
                'افتح الرسمة في أوتوكاد وتأكد إنها مربوطة بإحداثيات حقيقية، وبعدين ارفعها تاني.');
        }
        if (sc.mode === 'projected-but-geo-chosen') {
            throw new Error('الرسمة بإحداثيات مترية (UTM) وإنت اخترت «إحداثيات جغرافية». اختار الزون الصحيح من القائمة.');
        }
        var S = sc.scale, isUtm = sc.mode === 'utm';
        var P = function (p) { return [+p.x * S, +p.y * S]; };

        var stats = { blocks: 0, lines: 0, polygons: 0, points: 0, curves: 0, texts: 0, matched: 0, unmatched: 0, dropped: 0, skipped: {} };
        var feats = [], labels = [];

        function add(geom, props, kind) { feats.push({ geom: geom, props: props, kind: kind }); }
        function polyFromVerts(e) {
            var v = (e.vertices || []).filter(function (q) { return isFinite(q.x) && isFinite(q.y); });
            if (v.length < 2) { return null; }
            var closed = !!(e.shape || e.closed);
            var pts = [], hasArc = false;
            for (var i = 0; i < v.length; i++) {
                var a = P(v[i]);
                pts.push(a);
                var nxt = i + 1 < v.length ? v[i + 1] : (closed ? v[0] : null);
                if (nxt && v[i].bulge) { hasArc = true; Array.prototype.push.apply(pts, bulgePoints(a, P(nxt), v[i].bulge)); }
            }
            if (hasArc) { stats.curves++; }
            var first = pts[0], last = pts[pts.length - 1];
            if (!closed && pts.length > 2 && first[0] === last[0] && first[1] === last[1]) { closed = true; pts.pop(); }
            return { pts: pts, closed: closed };
        }

        entities.forEach(function (e) {
            var props = { type: e.type, layer: e.layer || '' };
            var t = e.type, g;
            try {
                if (t === 'POINT' && e.position) {
                    add({ type: 'Point', coordinates: P(e.position) }, props, 'point'); stats.points++;
                } else if (t === 'LINE' && e.vertices && e.vertices.length >= 2) {
                    add({ type: 'LineString', coordinates: [P(e.vertices[0]), P(e.vertices[1])] }, props, 'line'); stats.lines++;
                } else if (t === 'LWPOLYLINE' || t === 'POLYLINE') {
                    g = polyFromVerts(e);
                    if (!g) { return; }
                    if (g.closed && g.pts.length >= 3) {
                        add({ type: 'Polygon', coordinates: [g.pts.concat([g.pts[0]])] }, props, 'polygon'); stats.polygons++;
                    } else { add({ type: 'LineString', coordinates: g.pts }, props, 'line'); stats.lines++; }
                } else if (t === 'ARC' && e.center) {
                    var a0 = e.startAngle || 0, a1 = e.endAngle || 0, sw = a1 - a0;
                    if (sw <= 0) { sw += 2 * Math.PI; }
                    var c = P(e.center);
                    add({ type: 'LineString', coordinates: arcPoints(c[0], c[1], e.radius * S, a0, sw, true) }, props, 'line');
                    stats.lines++; stats.curves++;
                } else if (t === 'CIRCLE' && e.center) {
                    var cc = P(e.center), ring = arcPoints(cc[0], cc[1], Math.abs(e.radius) * S, 0, 2 * Math.PI, true);
                    ring[ring.length - 1] = ring[0];
                    add({ type: 'Polygon', coordinates: [ring] }, props, 'polygon'); stats.polygons++; stats.curves++;
                } else if (t === 'ELLIPSE' && e.center && e.majorAxisEndPoint) {
                    var ce = P(e.center), Mx = e.majorAxisEndPoint.x * S, My = e.majorAxisEndPoint.y * S, k = e.axisRatio || 1;
                    var s0 = e.startAngle || 0, s1 = e.endAngle || 2 * Math.PI, sws = s1 - s0;
                    if (sws <= 0) { sws += 2 * Math.PI; }
                    var full = Math.abs(sws - 2 * Math.PI) < 1e-6, n = segCount(Math.hypot(Mx, My), sws), ep = [];
                    for (var i = 0; i <= n; i++) {
                        var u = s0 + sws * i / n;
                        ep.push([ce[0] + Math.cos(u) * Mx - Math.sin(u) * k * My, ce[1] + Math.cos(u) * My + Math.sin(u) * k * Mx]);
                    }
                    if (full) { ep[ep.length - 1] = ep[0]; add({ type: 'Polygon', coordinates: [ep] }, props, 'polygon'); stats.polygons++; }
                    else { add({ type: 'LineString', coordinates: ep }, props, 'line'); stats.lines++; }
                    stats.curves++;
                } else if (t === 'SPLINE') {
                    var sp;
                    if (e.fitPoints && e.fitPoints.length >= 2) { sp = e.fitPoints.map(P); }
                    else if (e.controlPoints && e.controlPoints.length >= 2) { sp = bspline(e.controlPoints.map(P), e.degreeOfSplineCurve, e.knotValues); }
                    if (sp && sp.length >= 2) {
                        if (e.closed && sp.length >= 3) { add({ type: 'Polygon', coordinates: [sp.concat([sp[0]])] }, props, 'polygon'); stats.polygons++; }
                        else { add({ type: 'LineString', coordinates: sp }, props, 'line'); stats.lines++; }
                        stats.curves++;
                    }
                } else if (t === 'INSERT' && e.position) {
                    props.BLOCK = e.name || '';
                    if (e.rotation) { props.ROTATION = Math.round(e.rotation * 100) / 100; }
                    var at = attribs[e.handle];
                    if (at) {
                        Object.keys(at).forEach(function (tag) {
                            var v = cleanText(at[tag]);
                            if (v !== '') { props[tag] = v; }
                        });
                        var parsed = parseLabel(Object.keys(at).map(function (tag) { return at[tag]; }).join(' '));
                        Object.keys(parsed).forEach(function (f) { if (props[f] === undefined) { props[f] = parsed[f]; } });
                    }
                    add({ type: 'Point', coordinates: P(e.position) }, props, 'point'); stats.blocks++;
                } else if (t === 'TEXT' || t === 'MTEXT') {
                    var txt = cleanText(e.text);
                    if (!txt) { return; }
                    var anchor = t === 'TEXT'
                        ? ((e.halign || e.valign) && e.endPoint ? e.endPoint : e.startPoint)
                        : e.position;
                    if (!anchor) { return; }
                    var h = (t === 'TEXT' ? e.textHeight : e.height) || 1;
                    var rot = (e.rotation || 0) * Math.PI / 180;
                    var w = txt.length * 0.6 * h;
                    var ax = +anchor.x, ay = +anchor.y, cx2 = ax, cy2 = ay;
                    if (t === 'TEXT' && !(e.halign || e.valign)) {           // من أول السطر: نحسب منتصف النص
                        cx2 = ax + Math.cos(rot) * w / 2 - Math.sin(rot) * h / 2;
                        cy2 = ay + Math.sin(rot) * w / 2 + Math.cos(rot) * h / 2;
                    } else if (t === 'MTEXT' && (e.attachmentPoint || 1) === 1) {   // أعلى الشمال
                        cx2 = ax + Math.cos(rot) * w / 2 + Math.sin(rot) * h / 2;
                        cy2 = ay + Math.sin(rot) * w / 2 - Math.cos(rot) * h / 2;
                    }
                    labels.push({ text: txt, layer: e.layer || '', at: [ax * S, ay * S], c: [cx2 * S, cy2 * S], h: h * S, rot: rot, parsed: parseLabel(txt) });
                    stats.texts++;
                } else {
                    stats.skipped[t] = (stats.skipped[t] || 0) + 1;
                }
            } catch (err) {
                stats.skipped[t + ' (خطأ)'] = (stats.skipped[t + ' (خطأ)'] || 0) + 1;
            }
        });

        /* استبعاد العناصر الضايعة برا نطاق UTM */
        function allCoords(geom) {
            if (geom.type === 'Point') { return [geom.coordinates]; }
            if (geom.type === 'LineString') { return geom.coordinates; }
            return geom.coordinates[0];
        }
        if (isUtm) {
            feats = feats.filter(function (f) {
                var ok = allCoords(f.geom).every(function (p) { return validUtm(p[0], p[1]); });
                if (!ok) { stats.dropped++; }
                return ok;
            });
            labels = labels.filter(function (l) {
                var ok = validUtm(l.at[0], l.at[1]);
                if (!ok) { stats.dropped++; }
                return ok;
            });
        }

        /* ربط النصوص بالعناصر */
        if (labels.length) {
            var hs = labels.map(function (l) { return l.h; }).filter(function (v) { return v > 0; });
            var medH = median(hs) || 1;
            var cell = Math.max(medH * 12, isUtm ? 5 : medH * 12);
            var grid = new Grid(cell);
            feats.forEach(function (f) {
                f.pts = allCoords(f.geom);
                f.bb = bboxOf(f.pts);
                grid.insert(f, f.bb);
            });
            labels.forEach(function (l) {
                var R = Math.min(Math.max((l.h || medH) * 6, isUtm ? 1 : 0), isUtm ? 25 : Infinity);
                var p = l.parsed;
                var wantsLine = !!(p.DIA_MM || p.MATERIAL || p.SLOPE_PCT || p.LEN_LBL);
                var wantsNode = !!(p.IL !== undefined || p.CL !== undefined || p.DEPTH !== undefined || (p.ID_LBL && !wantsLine));
                var best = null, bestScore = Infinity;
                grid.near(l.c[0], l.c[1], R).forEach(function (f) {
                    var d, score;
                    if (f.kind === 'point') {
                        var q = f.geom.coordinates;
                        d = Math.min(Math.hypot(l.c[0] - q[0], l.c[1] - q[1]), Math.hypot(l.at[0] - q[0], l.at[1] - q[1]));
                        score = d * (wantsNode ? 0.5 : 1) * (wantsLine ? 1.6 : 1);
                    } else if (f.kind === 'line') {
                        var ld = lineDist(l.c[0], l.c[1], f.pts);
                        d = ld[0];
                        var diff = Math.abs(((l.rot - ld[1]) * 180 / Math.PI % 180 + 270) % 180 - 90);
                        score = d * (diff < 12 ? 0.6 : 1) * (wantsLine ? 0.6 : 1) * (wantsNode ? 1.6 : 1);
                    } else {
                        if (!inRing(l.c[0], l.c[1], f.pts)) { return; }
                        d = 0;
                        score = R * 0.3 * ((wantsLine || wantsNode) ? 3 : 1);
                    }
                    if (d <= R && score < bestScore) { bestScore = score; best = f; }
                });
                if (best) {
                    var pr = best.props;
                    pr.TEXT = pr.TEXT ? pr.TEXT + ' | ' + l.text : l.text;
                    Object.keys(p).forEach(function (k) { if (pr[k] === undefined) { pr[k] = p[k]; } });
                    stats.matched++;
                } else {
                    var props = { type: 'TEXT', layer: l.layer, TEXT: l.text };
                    Object.keys(p).forEach(function (k) { props[k] = p[k]; });
                    feats.push({ geom: { type: 'Point', coordinates: l.at }, props: props, kind: 'point' });
                    stats.unmatched++;
                }
            });
        }

        if (!feats.length) { throw new Error('لم يتم العثور على عناصر يمكن قراءتها في ملف DXF.'); }

        /* التحويل إلى WGS84 */
        var toWgs = null;
        if (isUtm) {
            if (!window.proj4) { throw new Error('مكتبة تحويل الإحداثيات (proj4) لم يتم تحميلها.'); }
            var conv = window.proj4(proj4Def(crs), 'EPSG:4326');
            toWgs = function (p) { var r = conv.forward([p[0], p[1]]); return [Math.round(r[0] * 1e9) / 1e9, Math.round(r[1] * 1e9) / 1e9]; };
        }
        function mapGeom(g) {
            if (!toWgs) { return g; }
            if (g.type === 'Point') { return { type: 'Point', coordinates: toWgs(g.coordinates) }; }
            if (g.type === 'LineString') { return { type: 'LineString', coordinates: g.coordinates.map(toWgs) }; }
            return { type: 'Polygon', coordinates: g.coordinates.map(function (r) { return r.map(toWgs); }) };
        }

        var fc = {
            type: 'FeatureCollection',
            features: feats.map(function (f) { return { type: 'Feature', properties: f.props, geometry: mapGeom(f.geom) }; })
        };
        stats.scale = S;
        stats.unitsNote = !isUtm ? '' : (S === 1 ? 'متر' : S === 0.001 ? 'مم ← متر' : S === 0.01 ? 'سم ← متر' : S === 0.3048 ? 'قدم ← متر' : S === 0.0254 ? 'بوصة ← متر' : String(S));
        stats.crs = isUtm ? crs.label : 'إحداثيات جغرافية';
        stats.crsId = crs.id;
        return { fc: fc, stats: stats };
    }

    function summary(st) {
        var parts = [];
        if (st.blocks) { parts.push(st.blocks + ' بلوك'); }
        if (st.lines) { parts.push(st.lines + ' خط'); }
        if (st.polygons) { parts.push(st.polygons + ' مضلع'); }
        if (st.points) { parts.push(st.points + ' نقطة'); }
        if (st.texts) { parts.push(st.texts + ' نص (' + st.matched + ' اتربط بعنصر)'); }
        var msg = 'DXF: ' + parts.join(' · ') + ' — ' + st.crs;
        if (st.unitsNote && st.unitsNote !== 'متر') { msg += ' · الوحدات: ' + st.unitsNote; }
        if (st.dropped) { msg += ' · استُبعد ' + st.dropped + ' عنصر برا نطاق الرسمة'; }
        return msg;
    }

    window.GisDXF = {
        read: read,
        summary: summary,
        parseLabel: parseLabel,
        cleanText: cleanText,
        crsList: function () { return CRS_LIST.slice(); },
        _bulgePoints: bulgePoints
    };
})();
