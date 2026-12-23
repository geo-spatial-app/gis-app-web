/* ================================================================
   GIS Module 18 — تغطية الخدمات (Thiessen / Voronoi + Convex Hull)
   إنشاء مضلعات ثيسن (فورونوي) من النقاط + المغلّف المحدّب.
   ================================================================ */
(function () {
    'use strict';
    if (!window.GIS) { return; }
    var U = window.GIS.util;

    window.GIS.registerModule({
        id: 'voronoi',
        title: 'تغطية الخدمات (ثيسن)',
        icon: 'fa-diagram-cells',
        group: 'التحليل المكاني',
        order: 180,
        description: 'مضلعات ثيسن (فورونوي) لخدمة النقاط + المغلّف المحدّب',

        mount: function (root, ctx) {
            if (!window.turf) { root.innerHTML = '<div style="color:#fca5a5">مكتبة Turf غير محمّلة.</div>'; return; }

            root.innerHTML =
                U.field('المصدر (نقاط)', '<select data-f="scope" style="' + U.selectStyle + '">' +
                    U.options([
                        { value: 'file', label: 'نقاط الملف الحالي', sel: true },
                        { value: 'all', label: 'كل النقاط' },
                        { value: 'custom', label: 'النقاط المخصصة' },
                        { value: 'selected', label: 'العناصر المحدّدة' }
                    ]) + '</select>') +
                U.field('حدود التغطية', '<select data-f="ext" style="' + U.selectStyle + '">' +
                    '<option value="data">حول البيانات (هامش 20%)</option>' +
                    '<option value="view" selected>نطاق العرض الحالي للخريطة</option>' +
                '</select>') +
                U.field('تسميات الخلايا', '<label style="display:flex;gap:8px;align-items:center;font-size:12.5px"><input data-f="named" type="checkbox"> إظهار أسماء النقاط في لوحة الطبقات</label>') +
                '<div style="display:flex;gap:8px">' +
                '<button type="button" data-act="vor" style="' + U.btnStyle + ';flex:1"><i class="fas fa-table-cells"></i> ثيسن</button>' +
                '<button type="button" data-act="hull" style="' + U.btnStyle + ';flex:1;background:#8b5cf6"><i class="fas fa-draw-polygon"></i> مغلّف محدّب</button>' +
                '</div>' +
                '<div data-f="out" style="margin-top:12px"></div>';

            var scopeSel = root.querySelector('[data-f="scope"]');
            var extSel = root.querySelector('[data-f="ext"]');
            var out = root.querySelector('[data-f="out"]');

            function points(scope) {
                return U.sourceFeatures(scope).filter(function (o) { return o.f.geometry && o.f.geometry.type === 'Point'; });
            }
            function bboxOf(coords) {
                if (extSel.value === 'view') {
                    var b = ctx.map.getBounds();
                    return [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
                }
                var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
                coords.forEach(function (c) {
                    if (c[0] < minX) { minX = c[0]; } if (c[1] < minY) { minY = c[1]; }
                    if (c[0] > maxX) { maxX = c[0]; } if (c[1] > maxY) { maxY = c[1]; }
                });
                var dx = (maxX - minX) * 0.2 || 0.01, dy = (maxY - minY) * 0.2 || 0.01;
                return [minX - dx, minY - dy, maxX + dx, maxY + dy];
            }

            function runVoronoi() {
                var pts = points(scopeSel.value);
                if (pts.length < 3) { ctx.notify('يلزم 3 نقاط على الأقل', 'warn'); return; }
                var fc = { type: 'FeatureCollection', features: pts.map(function (o) {
                    var f = JSON.parse(JSON.stringify(o.f));
                    f.properties = f.properties || {};
                    if (!f.properties.name) { f.properties.name = o.name; }
                    return f;
                }) };
                var cells;
                try { cells = window.turf.voronoi(fc, { bbox: bboxOf(pts.map(function (o) { return o.f.geometry.coordinates; })) }); }
                catch (e) { ctx.notify('فشل توليد ثيسن: ' + e.message, 'error'); return; }
                if (!cells || !cells.features || !cells.features.length) { ctx.notify('تعذّر توليد الخلايا', 'warn'); return; }
                var feats = [], tot = 0;
                cells.features.forEach(function (c, k) {
                    if (!c || !c.geometry) { return; }
                    var a = 0; try { a = window.turf.area(c); } catch (e) {}
                    tot += a;
                    feats.push({ type: 'Feature', geometry: c.geometry, properties: U.stamp(fc.features[k] && fc.features[k].properties, { AREA_M2: U.round(a, 2) }) });
                });
                var entry = U.addResultLayer('ثيسن — ' + srcName(), feats, { tool: 'voronoi', color: '#0ea5e9' });
                U.resultCard(out, entry, [['عدد الخلايا', String(feats.length)], ['المساحة الكلية', U.fmtArea(tot)]], { title: 'مضلعات ثيسن (كل خلية بحقول نقطتها)' });
                ctx.notify('تم توليد ' + feats.length + ' خلية في الجدول', 'success');
            }

            function runHull() {
                var pts = points(scopeSel.value);
                if (pts.length < 3) { ctx.notify('يلزم 3 نقاط على الأقل', 'warn'); return; }
                var hull;
                try { hull = window.turf.convex({ type: 'FeatureCollection', features: pts.map(function (o) { return o.f; }) }); }
                catch (e) { ctx.notify('فشل المغلّف: ' + e.message, 'error'); return; }
                if (!hull) { ctx.notify('تعذّر توليد المغلّف المحدّب', 'warn'); return; }
                var area = 0; try { area = window.turf.area(hull); } catch (e) {}
                var entry = U.addResultLayer('مغلّف محدّب — ' + srcName(), [{ type: 'Feature', geometry: hull.geometry,
                    properties: { name: 'مغلّف محدّب', PT_COUNT: pts.length, AREA_M2: U.round(area, 2) } }], { tool: 'hull', color: '#8b5cf6' });
                U.resultCard(out, entry, [['عدد النقاط', String(pts.length)], ['المساحة', U.fmtArea(area)]], { title: 'المغلّف المحدّب' });
                ctx.notify('تم توليد المغلّف المحدّب', 'success');
            }

            function srcName() { return scopeSel.options[scopeSel.selectedIndex].text.replace(/\s*\(\d+\)$/, ''); }

            root.querySelector('[data-act="vor"]').addEventListener('click', runVoronoi);
            root.querySelector('[data-act="hull"]').addEventListener('click', runHull);
        }
    });
})();
