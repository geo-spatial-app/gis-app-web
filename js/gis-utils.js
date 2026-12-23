/* ================================================================
   GIS Utils — أدوات مشتركة لوحدات Phase 1
   (تُحمَّل بعد سكربت التطبيق الرئيسي، فتصل إلى المتغيّرات العامة مباشرةً)
   ================================================================ */
(function () {
    'use strict';
    if (!window.GIS) { return; }
    if (window.GIS.util) { return; }

    var G = window.GIS;

    function el(tag, attrs, html) {
        var n = document.createElement(tag);
        if (attrs) {
            for (var k in attrs) {
                if (k === 'class') { n.className = attrs[k]; }
                else if (k === 'style') { n.setAttribute('style', attrs[k]); }
                else if (k === 'html') { n.innerHTML = attrs[k]; }
                else if (k.indexOf('on') === 0 && typeof attrs[k] === 'function') { n.addEventListener(k.slice(2), attrs[k]); }
                else { n.setAttribute(k, attrs[k]); }
            }
        }
        if (html != null) { n.innerHTML = html; }
        return n;
    }

    function geomType(f) {
        var t = (f && f.geometry && f.geometry.type) || '';
        if (t === 'Point' || t === 'MultiPoint') { return 'point'; }
        if (t === 'LineString' || t === 'MultiLineString') { return 'line'; }
        if (t === 'Polygon' || t === 'MultiPolygon') { return 'polygon'; }
        return 'other';
    }

    function locationFeature(loc) {
        return {
            type: 'Feature',
            geometry: { type: 'Point', coordinates: [Number(loc.lng), Number(loc.lat)] },
            properties: { name: loc.name || '', description: loc.desc || '', category: 'موقع', color: loc.color || '#e63946' }
        };
    }

    /* العناصر المرسومة يدوياً (User Drawings / Active Layer) */
    function drawingsList() {
        var arr = (typeof customFeaturesData !== 'undefined' ? customFeaturesData : null) || [];
        return arr.filter(function (cf) { return cf && cf.geojson && cf.geojson.geometry; }).map(function (cf) {
            return { f: cf.geojson, layer: cf.layer, source: 'custom', id: cf.id, name: cf.name || 'User Drawing' };
        });
    }

    /* العناصر النشطة: التحديد الحالي، وإلا العنصر المرسوم النشط، وإلا كل العناصر المرسومة */
    function activeFeatures() {
        var sel = window.__selectedFeatures;
        if (sel && Array.isArray(sel.features) && sel.features.length) {
            return sel.features.map(function (f) {
                return { f: f, source: 'selected', name: (f.properties && (f.properties.name || f.properties.id)) || 'Selected Feature' };
            });
        }
        var drawings = drawingsList();
        var activeId = window.__activeDrawingId;
        if (activeId != null) {
            var hit = drawings.filter(function (o) { return o.id === activeId; });
            if (hit.length) { return hit; }
        }
        return drawings;
    }

    /* إرجاع عناصر النطاق المختار مع مصدرها واسمها */
    function featName(f, fileName, i) {
        var p = (f && f.properties) || {};
        var v = p.name || p.NAME || p.Name || p.id || p.ID;
        return (v != null && v !== '') ? String(v) : (fileName + ' #' + (i + 1));
    }
    function sourceFeatures(scope) {
        var out = [];
        scope = scope || 'all';
        if (scope === 'active') {
            return activeFeatures();
        }
        if (scope === 'drawings') {
            return drawingsList();
        }
        if (scope === 'selected') {
            var sel = window.__selectedFeatures;
            if (sel && Array.isArray(sel.features)) {
                sel.features.forEach(function (f) { out.push({ f: f, source: 'selected', name: (f.properties && f.properties.name) || 'محدّد' }); });
            }
            return out;
        }
        if (typeof scope === 'string' && scope.indexOf('file:') === 0) {
            var fe = fileById(scope.slice(5));
            if (fe && fe.data && Array.isArray(fe.data.features)) {
                fe.data.features.forEach(function (f, i) { out.push({ f: f, source: 'file', name: featName(f, fe.name, i), fileId: fe.id }); });
            }
            return out;
        }
        if (scope === 'allfiles') {
            files().forEach(function (fe) {
                if (fe.visible === false) { return; }
                ((fe.data && fe.data.features) || []).forEach(function (f, i) { out.push({ f: f, source: 'file', name: featName(f, fe.name, i), fileId: fe.id }); });
            });
            return out;
        }
        if (scope === 'file' || scope === 'all') {
            var cd = (typeof currentData !== 'undefined' ? currentData : null);
            if (cd && Array.isArray(cd.features)) {
                var nm = (typeof currentFileName !== 'undefined' && currentFileName) || 'الملف الحالي';
                cd.features.forEach(function (f, i) { out.push({ f: f, source: 'file', name: featName(f, nm, i) }); });
            }
        }
        if (scope === 'custom' || scope === 'all') {
            ((typeof customFeaturesData !== 'undefined' ? customFeaturesData : null) || []).forEach(function (cf) {
                if (cf && cf.geojson && cf.geojson.geometry) { out.push({ f: cf.geojson, source: 'custom', name: cf.name || 'عنصر' }); }
            });
        }
        if (scope === 'locations' || scope === 'all') {
            (typeof locations !== 'undefined' ? locations : []).forEach(function (loc) {
                if (loc && !isNaN(loc.lat) && !isNaN(loc.lng)) { out.push({ f: locationFeature(loc), source: 'location', name: loc.name || 'موقع' }); }
            });
        }
        return out;
    }

    function files() { return (typeof uploadedFiles !== 'undefined' && Array.isArray(uploadedFiles)) ? uploadedFiles : []; }
    function fileById(id) { var n = Number(id); return files().filter(function (f) { return f.id === n; })[0] || null; }
    function activeFile() {
        var nm = (typeof currentFileName !== 'undefined') ? currentFileName : null;
        return files().filter(function (f) { return f.name === nm; })[0] || null;
    }
    function kindCounts(feats) {
        var c = { point: 0, line: 0, polygon: 0 };
        (feats || []).forEach(function (f) { var k = geomType(f); if (c[k] != null) { c[k]++; } });
        return c;
    }
    // قائمة طبقات موحّدة لكل الأدوات: كل ملف باسمه + الرسومات + التحديد
    function layerOptions(opts) {
        opts = opts || {};
        var out = [];
        var af = activeFile();
        files().forEach(function (f) {
            var c = kindCounts(f.data && f.data.features);
            if (opts.kind && !c[opts.kind]) { return; }
            out.push({ value: 'file:' + f.id, label: f.name + ' (' + ((f.data && f.data.features) || []).length + ')', selected: af && af.id === f.id });
        });
        var dr = drawingsList();
        if (!opts.noDrawings && dr.length) { out.push({ value: 'custom', label: 'الرسومات (' + dr.length + ')' }); }
        var sel = window.__selectedFeatures;
        if (!opts.noSelection && sel && sel.features && sel.features.length) { out.push({ value: 'selected', label: 'العناصر المحددة (' + sel.features.length + ')' }); }
        if (opts.all) { out.push({ value: 'all', label: 'كل الطبقات' }); }
        return out;
    }
    // ملف الهدف لكتابة الحقول (لو المصدر ملف)
    function fileOfScope(scope) {
        if (typeof scope === 'string' && scope.indexOf('file:') === 0) { return fileById(scope.slice(5)); }
        if (scope === 'file') { return activeFile(); }
        return null;
    }
    // ناتج الأداة = طبقة جديدة بجدولها، وتفتح في جدول البيانات
    function addResultLayer(name, fcOrFeatures, opts) {
        opts = opts || {};
        if (typeof window.gisAddLayer !== 'function') { return null; }
        var entry = window.gisAddLayer(name, fcOrFeatures, opts);
        if (entry) { showIfOpen(entry, opts); }
        try { document.dispatchEvent(new CustomEvent('gis:result', { detail: { fileId: entry && entry.id, name: entry && entry.name, tool: opts.tool || '' } })); } catch (e) {}
        return entry;
    }
    // بعد ما أداة كتبت حقول على طبقة: إعادة رسم + فتح الجدول عليها
    function fieldsWritten(target, fieldNames, opts) {
        opts = opts || {};
        var fe = (target && typeof target === 'object' && target.data) ? target : fileOfScope(target);
        if (!fe && (target === 'all' || target === 'allfiles') && typeof window.gisRerenderFile === 'function') {
            files().forEach(function (f) { window.gisRerenderFile(f); });
            fe = activeFile();
            if (fe) { showIfOpen(fe, opts); }
            try { document.dispatchEvent(new CustomEvent('gis:result', { detail: { fileId: fe && fe.id, fields: fieldNames || [] } })); } catch (e) {}
            return;
        }
        if (fe) {
            if (typeof window.gisRerenderFile === 'function') { window.gisRerenderFile(fe); }
            showIfOpen(fe, opts);
        } else {
            try { if (typeof customFeaturesData !== 'undefined') { customFeaturesData.forEach(function (cf) { if (typeof bindCustomPopup === 'function') { bindCustomPopup(cf); } }); } } catch (e) {}
            try { if (typeof scheduleAutosave === 'function') { scheduleAutosave(); } } catch (e) {}
            showIfOpen(null, opts);
        }
        try { document.dispatchEvent(new CustomEvent('gis:result', { detail: { fileId: fe && fe.id, fields: fieldNames || [] } })); } catch (e) {}
    }
    // الجدول ما بيفتحش لوحده: لو مفتوح بيتنقل للنتيجة، ولو مقفول زرار «الجدول» بياخد علامة
    function showIfOpen(fe, opts) {
        if (opts && opts.open === false) { return; }
        if (opts && opts.open === true) { showTable(fe); return; }
        window.__lastAttrSource = fe && fe.id != null ? { type: 'file', id: fe.id } : { type: 'custom' };
        if (typeof window.gisTableIsOpen === 'function' && window.gisTableIsOpen()) { showTable(fe); }
    }
    function showTable(fileEntry) {
        if (typeof window.gisOpenTable !== 'function') { return; }
        if (fileEntry && fileEntry.id != null) { window.gisOpenTable({ type: 'file', id: fileEntry.id }); }
        else { window.gisOpenTable({ type: 'custom' }); }
    }
    // يحوّل أي <select> فيه خيار "file" لقائمة كل الملفات بأسمائها
    function upgradeSourceSelects(root) {
        if (!root || !root.querySelectorAll) { return; }
        root.querySelectorAll('select').forEach(function (sel) {
            var fileOpt = sel.querySelector('option[value="file"]');
            if (!fileOpt) { return; }
            var keepVal = sel.value;
            var af = activeFile();
            var list = files();
            list.slice().reverse().forEach(function (f) {
                var o = document.createElement('option');
                o.value = 'file:' + f.id;
                o.textContent = f.name + ' (' + ((f.data && f.data.features) || []).length + ')';
                fileOpt.parentNode.insertBefore(o, fileOpt.nextSibling);
            });
            fileOpt.remove();
            if (keepVal === 'file') { sel.value = af ? 'file:' + af.id : (list[0] ? 'file:' + list[0].id : sel.options[0] && sel.options[0].value); }
            if (!sel.querySelector('option[value="selected"]')) {
                var s2 = window.__selectedFeatures;
                if (s2 && s2.features && s2.features.length && sel.querySelector('option[value="custom"]')) {
                    var o2 = document.createElement('option'); o2.value = 'selected';
                    o2.textContent = 'العناصر المحددة (' + s2.features.length + ')';
                    sel.appendChild(o2);
                }
            }
            sel.dispatchEvent(new Event('change', { bubbles: true }));
        });
    }

    function escH(t) { return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
    // بطاقة نتيجة موحّدة: اسم الطبقة الناتجة + أرقام قليلة + (الجدول / تكبير / حذف)
    function resultCard(out, entry, lines, opts) {
        opts = opts || {};
        if (!out) { return; }
        var rows = (lines || []).map(function (l) {
            return '<div style="display:flex;justify-content:space-between;gap:8px;font-size:12px;padding:2px 0"><span style="color:var(--txt-dim,#64748b)">' + escH(l[0]) + '</span><b>' + escH(l[1]) + '</b></div>';
        }).join('');
        var where = entry
            ? '<div style="font-size:12px;margin:2px 0 6px">الناتج في طبقة <b>«' + escH(entry.name) + '»</b> — ' + ((entry.data && entry.data.features) || []).length + ' سجل</div>'
            : (opts.fields && opts.fields.length
                ? '<div style="font-size:12px;margin:2px 0 6px">اتكتبت الحقول: <b dir="ltr">' + escH(opts.fields.join(', ')) + '</b>' + (opts.target ? ' في «' + escH(opts.target) + '»' : '') + '</div>'
                : '');
        out.innerHTML =
            '<div class="gis-result-card" style="background:var(--card-bg,#fff);border:1px solid var(--card-brd,#d1d5db);border-inline-start:3px solid #007ac2;border-radius:6px;padding:10px;">' +
              '<div style="font-weight:700;margin-bottom:2px"><i class="fas fa-circle-check" style="color:#22c55e"></i> ' + escH(opts.title || 'تم') + '</div>' +
              where + rows +
              '<div style="display:flex;gap:6px;margin-top:8px;flex-wrap:wrap">' +
                '<button type="button" data-rc="table" style="' + btnStyle + ';flex:1;margin:0"><i class="fas fa-table"></i> جدول البيانات</button>' +
                (entry ? '<button type="button" data-rc="zoom" style="' + btn2Style + ';flex:0 0 auto;margin:0" title="تكبير"><i class="fas fa-magnifying-glass-plus"></i></button>' +
                         '<button type="button" data-rc="del" style="' + btn2Style + ';flex:0 0 auto;margin:0;color:#dc2626" title="حذف الطبقة"><i class="fas fa-trash"></i></button>' : '') +
              '</div>' + (opts.extraHtml || '') +
            '</div>';
        var tgt = entry || opts.targetFile || null;
        out.querySelector('[data-rc="table"]').addEventListener('click', function () { showTable(tgt); });
        if (entry) {
            out.querySelector('[data-rc="zoom"]').addEventListener('click', function () {
                try { var l = window.__fileLayers && window.__fileLayers[entry.name]; var bb = l && l.getBounds && l.getBounds(); var m = window.GIS && GIS.refs && GIS.refs.map; if (m && bb && bb.isValid()) { m.fitBounds(bb, { padding: [40, 40], maxZoom: 18 }); } } catch (e) {}
            });
            out.querySelector('[data-rc="del"]').addEventListener('click', function () {
                if (typeof window.deleteUploadedFile === 'function' && window.deleteUploadedFile(entry.id)) {
                    out.innerHTML = '<div style="color:var(--txt-dim,#64748b);font-size:12px">اتحذفت الطبقة.</div>';
                }
            });
        }
    }
    function stamp(props, extra) { var p = Object.assign({}, props || {}); Object.keys(extra || {}).forEach(function (k) { p[k] = extra[k]; }); return p; }
    function round(v, d) { var m = Math.pow(10, d == null ? 2 : d); return Math.round(v * m) / m; }

    function toFeatureCollection(features) {
        return { type: 'FeatureCollection', features: features || [] };
    }

    function fcFromScope(scope) {
        return toFeatureCollection(sourceFeatures(scope).map(function (r) { return r.f; }));
    }

    function numericFields(features) {
        var seen = Object.create(null);
        features.forEach(function (f) {
            var p = (f && f.properties) || {};
            for (var k in p) {
                if (p[k] !== '' && p[k] != null && isFinite(Number(p[k]))) { seen[k] = true; }
            }
        });
        return Object.keys(seen);
    }

    function allFields(features) {
        var seen = Object.create(null), order = [];
        features.forEach(function (f) {
            var p = (f && f.properties) || {};
            for (var k in p) { if (!seen[k]) { seen[k] = true; order.push(k); } }
        });
        return order;
    }

    function center(f) {
        try {
            var b = window.L.geoJSON(f).getBounds();
            if (b && b.isValid()) { var c = b.getCenter(); return [c.lat, c.lng]; }
        } catch (e) {}
        return null;
    }

    function toMeters(value, unit) {
        value = Number(value) || 0;
        if (unit === 'km') { return value * 1000; }
        if (unit === 'ft') { return value * 0.3048; }
        return value;
    }

    function fmtArea(m2) { try { return window.fmtArea ? window.fmtArea(m2) : (Math.round(m2) + ' م²'); } catch (e) { return Math.round(m2) + ' م²'; } }
    function fmtLen(m) { try { return window.fmtLen ? window.fmtLen(m) : (Math.round(m) + ' م'); } catch (e) { return Math.round(m) + ' م'; } }

    /* إنشاء طبقة نتيجة وتُسجَّل كعنصر مخصّص لتظهر في لوحة الطبقات وتدعم الحذف/التكبير */
    function addResultPolygon(name, desc, feature, opts) {
        opts = opts || {};
        var L = window.L;
        var saved = { stroke: drawStyle.stroke, fill: drawStyle.fill, weight: drawStyle.weight, fillOpacity: drawStyle.fillOpacity };
        drawStyle.stroke = opts.color || '#7c3aed';
        drawStyle.fill = opts.fill || opts.color || '#7c3aed';
        drawStyle.weight = opts.weight != null ? opts.weight : 2.5;
        drawStyle.fillOpacity = opts.fillOpacity != null ? opts.fillOpacity : 0.18;
        var layer = L.geoJSON(feature, { pane: 'gisPolyPane' });
        try {
            addCustomFeature('مضلع', name, desc, layer, feature);
        } finally {
            drawStyle.stroke = saved.stroke; drawStyle.fill = saved.fill; drawStyle.weight = saved.weight; drawStyle.fillOpacity = saved.fillOpacity;
        }
        // العنصر المُضاف هو الأخير في customFeaturesData
        var cf = ((typeof customFeaturesData !== 'undefined' ? customFeaturesData : null) || [])[(typeof customFeaturesData !== 'undefined' ? customFeaturesData : null).length - 1];
        if (cf) {
            cf.color = opts.color || '#7c3aed';
            cf.fillColor = opts.fill || opts.color || '#7c3aed';
            cf.moduleResult = true;
            try { applyCustomFeatureStyle(cf); updateTOC(); } catch (e) {}
        }
        return cf;
    }

    function removeCustomById(id) {
        var arr = (typeof customFeaturesData !== 'undefined' ? customFeaturesData : null) || [];
        var i = arr.findIndex(function (c) { return c.id === id; });
        if (i < 0) { return false; }
        var cf = arr[i];
        try { window.customItems.removeLayer(cf.layer); } catch (e) {}
        arr.splice(i, 1);
        try { renderCustomFeatures(); updateTOC(); } catch (e) {}
        return true;
    }

    /* إعادة بناء طبقة عنصر مخصّص من الـ geojson بعد تعديل هندسته ثم إعادة التنسيق */
    function refreshCustomLayer(cf) {
        var L = window.L;
        if (!cf || !cf.geojson || !cf.layer) { return; }
        var gt = geomType(cf.geojson);
        var pane = gt === 'polygon' ? 'gisPolyPane' : (gt === 'line' ? 'gisLinePane' : 'gisPointPane');
        try { window.customItems.removeLayer(cf.layer); } catch (e) {}
        var layer;
        if (gt === 'point') {
            layer = L.geoJSON(cf.geojson, {
                pane: pane,
                pointToLayer: function (f, ll) { return L.circleMarker(ll, { radius: 8, color: cf.color, weight: 2, fillColor: cf.color, fillOpacity: 0.85, pane: pane }); }
            });
        } else {
            layer = L.geoJSON(cf.geojson, { pane: pane });
        }
        cf.layer = layer;
        try { window.customItems.addLayer(layer); } catch (e) {}
        try { if (layer.bindPopup) { layer.bindPopup(window.buildFeaturePopup ? window.buildFeaturePopup(cf.geojson) : (cf.name || ''), { maxWidth: 360, className: 'gis-popup' }); } } catch (e) {}
        try { applyCustomFeatureStyle(cf); } catch (e) {}
        try { renderCustomFeatures(); updateTOC(); } catch (e) {}
    }

    /* صفّ نموذج: label + control */
    function field(label, controlHtml, hint) {
        return '<label style="display:block;font-size:12px;font-weight:700;margin:8px 0 3px;color:var(--txt,#e2e8f0);">' +
            G.escapeHtml(label) + '</label>' + controlHtml +
            (hint ? '<div style="font-size:10.5px;color:var(--txt-dim,#94a3b8);margin-top:3px;">' + hint + '</div>' : '');
    }

    var selectStyle = 'width:100%;padding:8px 10px;border-radius:9px;border:1px solid var(--card-brd,#334155);background:var(--card-bg,#1e293b);color:var(--txt,#e2e8f0);font-family:inherit;font-size:12.5px;';
    var inputStyle = selectStyle;
    var btnStyle = 'margin-top:12px;width:100%;padding:10px;border:none;border-radius:10px;background:var(--accent,#0284c7);color:#fff;font-family:inherit;font-weight:700;font-size:13px;cursor:pointer;';
    var btn2Style = 'padding:8px 12px;border:1px solid var(--card-brd,#334155);border-radius:9px;background:transparent;color:var(--txt,#e2e8f0);font-family:inherit;font-size:12px;cursor:pointer;';

    G.util = {
        el: el,
        geomType: geomType,
        sourceFeatures: sourceFeatures,
        drawingsList: drawingsList,
        activeFeatures: activeFeatures,
        fcFromScope: fcFromScope,
        toFeatureCollection: toFeatureCollection,
        numericFields: numericFields,
        allFields: allFields,
        locationFeature: locationFeature,
        center: center,
        toMeters: toMeters,
        fmtArea: fmtArea,
        fmtLen: fmtLen,
        addResultPolygon: addResultPolygon,
        files: files,
        fileById: fileById,
        activeFile: activeFile,
        fileOfScope: fileOfScope,
        layerOptions: layerOptions,
        addResultLayer: addResultLayer,
        fieldsWritten: fieldsWritten,
        showTable: showTable,
        upgradeSourceSelects: upgradeSourceSelects,
        resultCard: resultCard,
        stamp: stamp,
        round: round,
        removeCustomById: removeCustomById,
        refreshCustomLayer: refreshCustomLayer,
        field: field,
        selectStyle: selectStyle,
        inputStyle: inputStyle,
        btnStyle: btnStyle,
        btn2Style: btn2Style,
        options: function (arr) {
            return (arr || []).map(function (o) {
                if (typeof o === 'string') { return '<option value="' + G.escapeHtml(o) + '">' + G.escapeHtml(o) + '</option>'; }
                return '<option value="' + G.escapeHtml(o.value) + '"' + (o.sel ? ' selected' : '') + '>' + G.escapeHtml(o.label) + '</option>';
            }).join('');
        }
    };
})();
