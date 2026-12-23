/* ================================================================
   GIS Module 15 — الربط المكاني (Spatial Join)
   إحصاء النقاط داخل كل مضلع (Point-in-Polygon)
   ================================================================ */
(function () {
    'use strict';
    if (!window.GIS) { return; }
    var U = window.GIS.util;

    function polygons(scope) {
        return U.sourceFeatures(scope).filter(function (o) { return U.geomType(o.f) === 'polygon'; })
            .map(function (o) { return { f: o.f, name: o.name && o.source !== 'file' ? o.name : ((o.f.properties && (o.f.properties.name || o.f.properties.NAME)) || 'مضلع') }; });
    }
    function points(scope) {
        return U.sourceFeatures(scope).filter(function (o) { return U.geomType(o.f) === 'point'; });
    }

    function ringsOf(f) {
        var g = f && f.geometry, out = [];
        if (!g) { return out; }
        if (g.type === 'Polygon') { g.coordinates.forEach(function (r) { out.push(r.map(function (c) { return [c[0], c[1]]; })); }); }
        else if (g.type === 'MultiPolygon') { g.coordinates.forEach(function (poly) { poly.forEach(function (r) { out.push(r.map(function (c) { return [c[0], c[1]]; })); }); }); }
        return out;
    }
    function insidePoly(polyRings, pt) {
        for (var i = 0; i < polyRings.length; i++) { if (window.pointInPolygon(pt, polyRings[i])) { return true; } }
        return false;
    }

    window.GIS.registerModule({
        id: 'spatial-join',
        title: 'الربط المكاني',
        icon: 'fa-diagram-project',
        group: 'التحليل المكاني',
        order: 40,
        description: 'إحصاء النقاط داخل المضلعات وكتابة النتائج كحقول',

        mount: function (root, ctx) {
            root.innerHTML =
                '<div data-f="poly" style="margin-bottom:8px"></div>' +
                '<div data-f="pt" style="margin-bottom:8px"></div>' +
                '<button type="button" data-act="run" style="' + U.btnStyle + '"><i class="fas fa-calculator"></i> تنفيذ الربط المكاني</button>' +
                '<div data-f="out" style="margin-top:12px"></div>';

            var polyScope = U.el('select', { style: U.selectStyle }, U.options([
                { value: 'file', label: 'مضلعات الملف الحالي', sel: true },
                { value: 'custom', label: 'المضلعات المخصصة' },
                { value: 'all', label: 'كل المضلعات' }
            ]));
            var pw = root.querySelector('[data-f="poly"]');
            pw.innerHTML = '<label style="font-size:11.5px;color:var(--txt-dim,#94a3b8);display:block;margin-bottom:4px;">طبقة المضلعات (الهدف)</label>';
            pw.appendChild(polyScope);

            var ptScope = U.el('select', { style: U.selectStyle }, U.options([
                { value: 'file', label: 'نقاط الملف الحالي', sel: true },
                { value: 'all', label: 'كل النقاط' },
                { value: 'custom', label: 'النقاط المخصصة' },
                { value: 'locations', label: 'المواقع المحفوظة' }
            ]));
            var tw = root.querySelector('[data-f="pt"]');
            tw.innerHTML = '<label style="font-size:11.5px;color:var(--txt-dim,#94a3b8);display:block;margin-bottom:4px;">طبقة النقاط (المصدر)</label>';
            tw.appendChild(ptScope);

            var sumWrap = U.el('div', { style: 'margin-bottom:8px' });
            sumWrap.innerHTML = '<label style="font-size:11.5px;color:var(--txt-dim,#94a3b8);display:block;margin-bottom:4px;">جمع حقل رقمي من النقاط (اختياري)</label>';
            var sumSel = U.el('select', { style: U.selectStyle });
            sumWrap.appendChild(sumSel);
            tw.parentNode.insertBefore(sumWrap, tw.nextSibling);
            function refreshSum() {
                var f = U.numericFields(points(ptScope.value).map(function (o) { return o.f; }));
                sumSel.innerHTML = '<option value="">— بدون —</option>' + U.options(f);
            }
            ptScope.addEventListener('change', refreshSum);
            refreshSum();

            var out = root.querySelector('[data-f="out"]');

            function run() {
                var polys = polygons(polyScope.value);
                if (!polys.length) { ctx.notify('لا توجد مضلعات في الطبقة المحدّدة', 'warn'); return; }
                var pts = points(ptScope.value);
                if (!pts.length) { ctx.notify('لا توجد نقاط في المصدر المحدّد', 'warn'); return; }

                var sumF = sumSel.value;
                var sumKey = sumF ? ('SUM_' + sumF).slice(0, 30) : '';
                var hit = 0;
                var boxes = polys.map(function (p) {
                    var rings = ringsOf(p.f), bb = [Infinity, Infinity, -Infinity, -Infinity];
                    rings.forEach(function (r) { r.forEach(function (c) { if (c[0] < bb[0]) bb[0] = c[0]; if (c[1] < bb[1]) bb[1] = c[1]; if (c[0] > bb[2]) bb[2] = c[0]; if (c[1] > bb[3]) bb[3] = c[1]; }); });
                    var pp = p.f.properties = p.f.properties || {};
                    pp.PT_COUNT = 0; if (sumKey) { pp[sumKey] = 0; }
                    return { p: p, rings: rings, bb: bb };
                });
                pts.forEach(function (o) {
                    var c = o.f.geometry.coordinates, op = o.f.properties = o.f.properties || {};
                    op.IN_POLY = '';
                    for (var k = 0; k < boxes.length; k++) {
                        var b = boxes[k];
                        if (c[0] < b.bb[0] || c[0] > b.bb[2] || c[1] < b.bb[1] || c[1] > b.bb[3]) { continue; }
                        if (insidePoly(b.rings, [c[0], c[1]])) {
                            var pp = b.p.f.properties;
                            pp.PT_COUNT++;
                            if (sumKey) { var v = Number(op[sumF]); if (isFinite(v)) { pp[sumKey] = U.round(pp[sumKey] + v, 4); } }
                            op.IN_POLY = b.p.name;
                            hit++;
                            break;
                        }
                    }
                });
                var ptFile = U.fileOfScope(ptScope.value), polyFile = U.fileOfScope(polyScope.value);
                if (ptFile && ptFile !== polyFile) { U.fieldsWritten(ptFile, ['IN_POLY'], { open: false }); }
                U.fieldsWritten(polyFile || polyScope.value, ['PT_COUNT'].concat(sumKey ? [sumKey] : []));
                var withPts = boxes.filter(function (b) { return b.p.f.properties.PT_COUNT > 0; }).length;
                U.resultCard(out, null, [
                    ['مضلعات فيها نقاط', withPts + ' من ' + polys.length],
                    ['نقاط داخل المضلعات', hit + ' من ' + pts.length]
                ], { title: 'الربط المكاني', fields: ['PT_COUNT'].concat(sumKey ? [sumKey] : []).concat(['IN_POLY (في النقاط)']),
                     target: polyFile ? polyFile.name : 'الرسومات', targetFile: polyFile });
                ctx.notify('اتكتب PT_COUNT في المضلعات و IN_POLY في النقاط', 'success');
            }

            root.querySelector('[data-act="run"]').addEventListener('click', run);
        },

        destroy: function () {}
    });
})();
