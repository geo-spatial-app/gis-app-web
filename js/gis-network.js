/* ================================================================
   GIS Module 14 — تحليل الشبكة والجوار (Network Analysis)
   تتبّع الشبكة المتصلة من عنصر خطّي + أقرب جار (Nearest Neighbor).
   ================================================================ */
(function () {
    'use strict';
    if (!window.GIS) { return; }
    var U = window.GIS.util;

    function fastDist(a, b) {
        var R = 6371008.8, toR = Math.PI / 180;
        var dLat = (b[1] - a[1]) * toR, dLng = (b[0] - a[0]) * toR * Math.cos((a[1] + b[1]) / 2 * toR);
        return R * Math.sqrt(dLat * dLat + dLng * dLng);
    }

    function linesOf(feature) {
        var g = feature && feature.geometry;
        if (!g) { return []; }
        if (g.type === 'LineString') { return [g.coordinates]; }
        if (g.type === 'MultiLineString') { return g.coordinates; }
        return [];
    }
    function nodeKey(c) { return c[0].toFixed(6) + ',' + c[1].toFixed(6); }
    function repr(feature) {
        if (!feature || !feature.geometry) { return null; }
        if (feature.geometry.type === 'Point') { return feature.geometry.coordinates; }
        try { return window.turf.centroid(feature).geometry.coordinates; } catch (e) { return null; }
    }

    window.GIS.registerModule({
        id: 'network',
        title: 'تحليل الشبكة',
        icon: 'fa-share-nodes',
        group: 'التحليل المكاني',
        order: 160,
        description: 'تتبّع الشبكة المتصلة من عنصر خطّي + إيجاد أقرب جار',

        mount: function (root, ctx) {
            if (!window.turf) { root.innerHTML = '<div style="color:#fca5a5">مكتبة Turf غير محمّلة.</div>'; return; }

            root.innerHTML =
                U.field('نوع التحليل', '<select data-f="mode" style="' + U.selectStyle + '">' +
                    '<option value="trace">تتبّع الشبكة المتصلة</option>' +
                    '<option value="nearest">أقرب عنصر (Near) — حقول NEAR_* لكل عنصر</option>' +
                '</select>') +
                '<div data-f="scopeWrap">' + U.field('المصدر', '<select data-f="scope" style="' + U.selectStyle + '">' +
                    U.options([
                        { value: 'file', label: 'عناصر الملف الحالي', sel: true },
                        { value: 'custom', label: 'العناصر المخصصة' },
                        { value: 'all', label: 'كل العناصر' }
                    ]) + '</select>') + '</div>' +
                '<div data-f="nearWrap">' + U.field('أقرب عنصر من طبقة', '<select data-f="near" style="' + U.selectStyle + '">' +
                    U.options([
                        { value: 'same', label: 'نفس الطبقة', sel: true },
                        { value: 'file', label: 'الملف الحالي' },
                        { value: 'custom', label: 'العناصر المخصصة' }
                    ]) + '</select>') + '</div>' +
                '<div data-f="traceWrap">' + U.field('عنصر البدء (خطّي)', '<select data-f="start" style="' + U.selectStyle + '"></select>') + '</div>' +
                '<button type="button" data-act="run" style="' + U.btnStyle + '"><i class="fas fa-diagram-project"></i> تنفيذ</button>' +
                '<div data-f="out" style="margin-top:12px"></div>';

            var modeSel = root.querySelector('[data-f="mode"]');
            var scopeSel = root.querySelector('[data-f="scope"]');
            var startSel = root.querySelector('[data-f="start"]');
            var nearSel = root.querySelector('[data-f="near"]');
            var out = root.querySelector('[data-f="out"]');

            function lineScope() { return U.sourceFeatures(scopeSel.value).filter(function (o) { return U.geomType(o.f) === 'line'; }); }

            function refreshStart() {
                var ls = lineScope();
                startSel.innerHTML = ls.length
                    ? U.options(ls.map(function (o, i) { return { value: String(i), label: (i + 1) + '. ' + (o.name || 'خط') }; }))
                    : '<option value="">لا توجد عناصر خطّية</option>';
                startSel._list = ls;
            }
            function sync() {
                var isTrace = modeSel.value === 'trace';
                root.querySelector('[data-f="traceWrap"]').style.display = isTrace ? '' : 'none';
                root.querySelector('[data-f="nearWrap"]').style.display = isTrace ? 'none' : '';
                if (isTrace) { refreshStart(); }
            }
            modeSel.addEventListener('change', sync);
            scopeSel.addEventListener('change', sync);
            sync();

            function trace() {
                var ls = lineScope();
                if (ls.length < 1) { ctx.notify('لا توجد عناصر خطّية', 'warn'); return; }
                var startIdx = parseInt(startSel.value, 10);
                if (isNaN(startIdx) || startIdx < 0 || startIdx >= ls.length) { ctx.notify('اختر عنصر بدء صحيح', 'warn'); return; }

                var nodeToFeat = Object.create(null), featNodes = [];
                ls.forEach(function (o, i) {
                    var keys = [];
                    linesOf(o.f).forEach(function (coords) {
                        if (coords.length) {
                            var a = nodeKey(coords[0]), b = nodeKey(coords[coords.length - 1]);
                            (nodeToFeat[a] = nodeToFeat[a] || []).push(i);
                            (nodeToFeat[b] = nodeToFeat[b] || []).push(i);
                            keys.push(a, b);
                        }
                    });
                    featNodes[i] = keys;
                });

                var visited = Object.create(null), stack = [startIdx];
                visited[startIdx] = true;
                while (stack.length) {
                    var fi = stack.pop();
                    (featNodes[fi] || []).forEach(function (k) {
                        (nodeToFeat[k] || []).forEach(function (j) {
                            if (!visited[j]) { visited[j] = true; stack.push(j); }
                        });
                    });
                }

                var comp = Object.keys(visited).map(function (i) { return ls[Number(i)]; });
                var totalLen = 0;
                var feats = comp.map(function (o, k) {
                    var len = 0; try { len = window.turf.length(o.f, { units: 'meters' }); } catch (e) {}
                    totalLen += len;
                    return { type: 'Feature', geometry: o.f.geometry, properties: U.stamp(o.f.properties, { TRACE_ORDER: k + 1, LEN_M: U.round(len, 2) }) };
                });
                if (window.gisSetSelection) { window.gisSetSelection(comp.map(function (o) { return o.f; }), 'الشبكة المتصلة'); }
                var startName = (ls[startIdx] && ls[startIdx].name) || 'خط';
                var entry = U.addResultLayer('شبكة متصلة من ' + startName, feats, { tool: 'trace', color: '#0891b2' });
                U.resultCard(out, entry, [
                    ['عناصر متصلة', comp.length + ' من ' + ls.length],
                    ['الطول الكلي', U.fmtLen(totalLen)]
                ], { title: 'تتبّع الشبكة' });
                ctx.notify('شبكة متصلة: ' + comp.length + ' عنصر في الجدول', 'success');
            }

            function nearest() {
                var list = U.sourceFeatures(scopeSel.value).filter(function (o) { return o.f.geometry; });
                var same = nearSel.value === 'same';
                var targets = same ? list : U.sourceFeatures(nearSel.value).filter(function (o) { return o.f.geometry; });
                if (!list.length || targets.length < (same ? 2 : 1)) { ctx.notify(same ? 'يلزم عنصران على الأقل' : 'الطبقة الهدف فاضية', 'warn'); return; }
                if (list.length * targets.length > 25e6) { ctx.notify('البيانات كبيرة جداً لهذا التحليل (قلّل المصدر أو حدّد عناصر)', 'warn'); return; }
                var rp = list.map(function (o) { return repr(o.f); });
                var tp = same ? rp : targets.map(function (o) { return repr(o.f); });
                var sum = 0, n = 0, minD = Infinity;
                for (var i = 0; i < list.length; i++) {
                    if (!rp[i]) { continue; }
                    var best = -1, bd = Infinity;
                    for (var j = 0; j < targets.length; j++) {
                        if (!tp[j] || (same && j === i) || targets[j].f === list[i].f) { continue; }
                        var d = fastDist(rp[i], tp[j]);
                        if (d < bd) { bd = d; best = j; }
                    }
                    var p = list[i].f.properties = list[i].f.properties || {};
                    if (best < 0) { p.NEAR_DIST_M = null; p.NEAR_NAME = ''; continue; }
                    p.NEAR_DIST_M = U.round(bd, 2);
                    p.NEAR_NAME = targets[best].name || ((targets[best].f.properties || {}).name) || ('#' + (best + 1));
                    sum += bd; n++; if (bd < minD) { minD = bd; }
                }
                var tf = U.fileOfScope(scopeSel.value);
                U.fieldsWritten(tf || scopeSel.value, ['NEAR_DIST_M', 'NEAR_NAME']);
                U.resultCard(out, null, [
                    ['عناصر اتحسبت', String(n)],
                    ['أقل مسافة', isFinite(minD) ? U.fmtLen(minD) : '—'],
                    ['متوسط المسافة', n ? U.fmtLen(sum / n) : '—']
                ], { title: 'أقرب عنصر (Near)', fields: ['NEAR_DIST_M', 'NEAR_NAME'], target: tf ? tf.name : 'الرسومات', targetFile: tf });
                ctx.notify('اتكتبت NEAR_DIST_M و NEAR_NAME في الجدول', 'success');
            }

            root.querySelector('[data-act="run"]').addEventListener('click', function () {
                if (modeSel.value === 'trace') { trace(); } else { nearest(); }
            });

        },

        destroy: function () {}
    });
})();
