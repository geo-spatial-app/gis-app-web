/* ================================================================
   GIS Module 01 — النطاقات العازلة والجوار (Buffer / Proximity)
   ================================================================ */
(function () {
    'use strict';
    if (!window.GIS) { return; }
    var U = window.GIS.util;

    function turfReady(ctx) {
        if (window.turf && typeof window.turf.buffer === 'function') { return true; }
        ctx.notify('مكتبة التحليل المكاني (Turf.js) غير محمّلة', 'error');
        return false;
    }

    window.GIS.registerModule({
        id: 'buffer',
        title: 'النطاقات العازلة',
        icon: 'fa-bullseye',
        group: 'التحليل المكاني',
        order: 10,
        description: 'إنشاء منطقة عازلة حول العناصر وإحصاء المتقاطعات معها',

        mount: function (root, ctx) {
            var html =
                '<div data-f="scope"></div>' +
                '<div data-f="dist"></div>' +
                '<button type="button" data-act="run" style="' + U.btnStyle + '"><i class="fas fa-play"></i> Create Buffer</button>' +
                '<div data-f="out" style="margin-top:12px"></div>';

            root.innerHTML = html;

            var scopeSel = U.el('select', { style: U.selectStyle }, U.options([
                { value: 'active', label: 'Active Layer / Selected Feature (User Drawings)', sel: true },
                { value: 'drawings', label: 'User Drawings Only' },
                { value: 'file', label: 'Current File Layer' },
                { value: 'locations', label: 'Saved Locations' },
                { value: 'all', label: 'All Layers' }
            ]));
            var scopeWrap = root.querySelector('[data-f="scope"]');
            scopeWrap.innerHTML = '<label style="font-size:11.5px;color:var(--txt-dim,#94a3b8);display:block;margin-bottom:4px;">Source Layer</label>';
            scopeWrap.appendChild(scopeSel);

            var distWrap = root.querySelector('[data-f="dist"]');
            var dist = U.el('input', { type: 'number', value: '100', min: '1', step: 'any', style: U.inputStyle });
            var unit = U.el('select', { style: U.selectStyle }, U.options([
                { value: 'm', label: 'Meters', sel: true },
                { value: 'km', label: 'Kilometers' },
                { value: 'ft', label: 'Feet' }
            ]));
            distWrap.innerHTML = '<div style="display:flex;gap:8px;margin-top:8px;">' +
                '<div style="flex:2"><label style="font-size:11.5px;color:var(--txt-dim,#94a3b8)">Distance</label></div>' +
                '<div style="flex:1"><label style="font-size:11.5px;color:var(--txt-dim,#94a3b8)">Unit</label></div></div>';
            var r2 = U.el('div', { style: 'display:flex;gap:8px;margin-top:4px;' });
            r2.appendChild(dist); r2.appendChild(unit);
            distWrap.appendChild(r2);

            var dissWrap = U.el('label', { style: 'display:flex;align-items:center;gap:6px;font-size:12px;margin-top:10px;cursor:pointer' });
            var dissolve = U.el('input', { type: 'checkbox' }); dissolve.checked = true;
            dissWrap.appendChild(dissolve); dissWrap.appendChild(document.createTextNode('دمج النطاقات في مضلع واحد (بدون دمج = نطاق لكل عنصر بحقوله)'));
            distWrap.appendChild(dissWrap);
            var out = root.querySelector('[data-f="out"]');

            function run() {
                if (!turfReady(ctx)) { return; }
                var feats = U.sourceFeatures(scopeSel.value);
                if (!feats.length) {
                    ctx.notify(scopeSel.value === 'active' ? 'Select a feature on the map to analyze' : 'No features found in the selected source', 'warn');
                    return;
                }
                var meters = U.toMeters(dist.value, unit.value);
                if (meters <= 0) { ctx.notify('Enter a valid distance', 'warn'); return; }

                var buffered = [], failed = 0;
                feats.forEach(function (o) {
                    try {
                        var b = window.turf.buffer(o.f, meters, { units: 'meters', steps: 18 });
                        if (b) { b._src = o.f.properties || {}; buffered.push(b); } else { failed++; }
                    } catch (e) { failed++; }
                });
                if (!buffered.length) { ctx.notify('تعذّر إنشاء النطاق العازل', 'error'); return; }

                var dLabel = dist.value + ' ' + unit.options[unit.selectedIndex].text;
                var outFeats = [], area = 0, merged = null;
                if (dissolve.checked) {
                    merged = buffered[0];
                    for (var i = 1; i < buffered.length; i++) {
                        try { merged = window.turf.union(merged, buffered[i]) || merged; } catch (e) {}
                    }
                    try { area = window.turf.area(merged); } catch (e) {}
                    outFeats.push({ type: 'Feature', geometry: merged.geometry,
                        properties: { name: 'نطاق عازل ' + dLabel, BUF_DIST_M: U.round(meters, 2), SRC_COUNT: feats.length, AREA_M2: U.round(area, 2) } });
                } else {
                    buffered.forEach(function (b, k) {
                        var a = 0; try { a = window.turf.area(b); } catch (e) {}
                        area += a;
                        outFeats.push({ type: 'Feature', geometry: b.geometry,
                            properties: U.stamp(b._src || {}, { BUF_DIST_M: U.round(meters, 2), AREA_M2: U.round(a, 2) }) });
                    });
                }

                var hitFeats = [];
                if (merged) {
                    feats.forEach(function (o) {
                        try {
                            var g = o.f.geometry && o.f.geometry.type;
                            var inside = (g === 'Point') ? window.turf.booleanPointInPolygon(o.f, merged) : window.turf.booleanIntersects(o.f, merged);
                            if (inside) { hitFeats.push(o.f); }
                        } catch (e) {}
                    });
                }

                if (merged) {
                    outFeats[0].properties.HIT_COUNT = hitFeats.length;
                    if (window.gisSetSelection) { window.gisSetSelection(hitFeats, 'داخل النطاق العازل'); }
                }
                var srcName = scopeSel.options[scopeSel.selectedIndex].text.replace(/\s*\(\d+\)$/, '');
                var entry = U.addResultLayer('نطاق ' + dLabel + ' — ' + srcName, outFeats, { tool: 'buffer', color: '#f59e0b', fit: true });
                U.resultCard(out, entry, [
                    ['المسافة', dLabel],
                    ['المساحة الكلية', U.fmtArea(area)],
                    ['عناصر المصدر', String(feats.length)]
                ].concat(merged ? [['عناصر داخل النطاق (اتحددت)', String(hitFeats.length)]] : []), { title: 'اتعمل النطاق العازل' + (failed ? ' (فشل ' + failed + ')' : '') });
                ctx.notify('النطاق العازل اتضاف كطبقة في الجدول', 'success');
            }

            root.querySelector('[data-act="run"]').addEventListener('click', run);
        }
    });
})();
