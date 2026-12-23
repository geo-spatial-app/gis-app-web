/* ================================================================
   GIS AOL — ترتيب الواجهة بأسلوب ArcGIS Online (مع js/gis-aol.css)
   ----------------------------------------------------------------
   • شريط أوامر واحد بأسماء تحت الأيقونات
   • زر الطبقات يدخل جوه الشريط، ولوحة واحدة بس مفتوحة في كل مرة
   • الضغط على العنصر المفتوح يقفل اللوحة (زي ArcGIS)
   • عنوان اللوحة = اسم القسم المفتوح
   • زر «تثبيت التطبيق» ينتقل للهيدر
   ================================================================ */
(function () {
    'use strict';
    if (window.GisAOL) { return; }
    document.body.classList.add('aol');

    function T(ar, en) { try { return window.GisLang ? window.GisLang.t(ar, en) : ar; } catch (e) { return ar; } }
    var LABELS = {
        files: ['البيانات', 'Data'],
        layers: ['الطبقات', 'Layers'],
        tools: ['الأدوات', 'Tools'],
        draw: ['الرسم', 'Draw'],
        locations: ['المواقع', 'Locations'],
        dashboard: ['الإحصائيات', 'Statistics'],
        export: ['التصدير', 'Export'],
        cloud: ['السحابة', 'Cloud'],
        settings: ['الإعدادات', 'Settings'],
        table: ['الجدول', 'Table'],
        more: ['المزيد', 'More']
    };
    var ICONS = {
        files: 'fa-folder-open', tools: 'fa-toolbox', draw: 'fa-pen', locations: 'fa-map-pin',
        dashboard: 'fa-chart-line', export: 'fa-file-export', cloud: 'fa-cloud', settings: 'fa-cog'
    };
    function label(side) { var l = LABELS[side]; return l ? T(l[0], l[1]) : side; }

    var dock, sidebar, handle, toc;

    function isOpen() { return sidebar && !sidebar.classList.contains('collapsed'); }
    function tocOpen() { return toc && toc.classList.contains('open'); }
    function activeTab() {
        var p = document.querySelector('.sidebar .tab-pane.active');
        return p ? p.id.replace(/^tab-/, '') : null;
    }
    function closeSidebar() {
        if (typeof window.setSidePanel === 'function') { window.setSidePanel(false); }
        else if (sidebar) { sidebar.classList.add('collapsed'); }
    }
    /* بعد ما الخريطة تصغر/تكبر: نخلي Leaflet يعيد حساب مقاسها ونحافظ على نفس المركز */
    var refitT = null;
    function refitSoon() {
        clearTimeout(refitT);
        var m = window.GIS && GIS.refs && GIS.refs.map;
        var c = null; try { c = m && m.getCenter(); } catch (e) {}
        refitT = setTimeout(function () {
            try { if (m) { m.invalidateSize({ pan: false }); if (c) { m.setView(c, m.getZoom(), { animate: false }); } } } catch (e) {}
        }, 220);
    }
    function tableOpen() { return typeof window.gisTableIsOpen === 'function' && window.gisTableIsOpen(); }
    function closeTable() { if (tableOpen()) { var c = document.getElementById('dtClose'); if (c) { c.click(); } } }
    function closeToc() { try { if (window.AdvancedTOC && tocOpen()) { window.AdvancedTOC.close(); } } catch (e) {} }

    function addLabels() {
        Array.prototype.forEach.call(dock.querySelectorAll('button[data-side]'), function (b) {
            var side = b.getAttribute('data-side');
            if (side === 'expand' || b.querySelector('.aol-lbl')) { return; }
            var s = document.createElement('span');
            s.className = 'aol-lbl';
            s.textContent = label(side);
            b.appendChild(s);
            b.setAttribute('aria-label', label(side));
        });
        if (!dock.querySelector('[data-side="cloud"]') && typeof window.switchTab === 'function' && document.getElementById('tab-cloud')) {
            var c = document.createElement('button');
            c.type = 'button'; c.setAttribute('data-side', 'cloud'); c.title = label('cloud');
            c.innerHTML = '<i class="fas fa-cloud"></i><span class="aol-lbl"></span>';
            c.querySelector('.aol-lbl').textContent = label('cloud');
            c.addEventListener('click', function () { window.setSidePanel(true, 'cloud'); });
            dock.appendChild(c);
        }
    }

    function moveLayersHandle() {
        handle = document.getElementById('advTocHandle');
        toc = document.getElementById('advToc');
        if (!handle || handle.parentNode === dock) { return; }
        dock.appendChild(handle);
        if (!handle.querySelector('.aol-lbl')) {
            var s = document.createElement('span');
            s.className = 'aol-lbl';
            s.textContent = label('layers');
            handle.appendChild(s);
        }
        /* لوحة واحدة بس: فتح الطبقات يقفل اللوحة الجانبية */
        handle.addEventListener('click', function () {
            setTimeout(function () { if (tocOpen()) { closeSidebar(); if (window.innerWidth <= 760) { closeTable(); } } sync(); }, 0);
        });
        var badge = document.getElementById('advTocBadge');
        if (badge) {
            var upd = function () { badge.setAttribute('data-zero', (badge.textContent || '0').trim() === '0' ? '1' : '0'); };
            upd();
            new MutationObserver(upd).observe(badge, { childList: true, characterData: true, subtree: true });
        }
    }

    function bindDock() {
        /* قبل المستمع الأصلي: الضغط على القسم المفتوح يقفل اللوحة */
        dock.addEventListener('click', function (e) {
            var b = e.target.closest && e.target.closest('button[data-side]');
            if (!b) { return; }
            var side = b.getAttribute('data-side');
            if (side !== 'expand' && isOpen() && activeTab() === side) {
                e.stopImmediatePropagation(); e.preventDefault();
                closeSidebar(); sync();
                return;
            }
            closeToc();
            if (window.innerWidth <= 760) { closeTable(); }
        }, true);
    }

    function sync() {
        var open = isOpen(), tab = activeTab(), tocOn = tocOpen(), tblOn = tableOpen();
        document.body.classList.toggle('aol-panel-open', open || tocOn);
        document.body.classList.toggle('aol-side-open', open || tocOn);
        document.body.classList.toggle('aol-table-open', tblOn);
        var key = (tocOn ? 'layers' : (open && tab ? tab : '')) + (tblOn ? '+table' : '');
        if (document.body.getAttribute('data-aol-tab') !== key) {
            document.body.setAttribute('data-aol-tab', key);
            refitSoon();
        }
        var tb = document.getElementById('aolTableBtn');
        if (tb) { tb.classList.toggle('on', tblOn); if (tblOn) { var bd = document.getElementById('aolTableBadge'); if (bd) { bd.textContent = ''; } } }
        Array.prototype.forEach.call(dock.querySelectorAll('button[data-side]'), function (b) {
            b.classList.toggle('on', !tocOn && open && b.getAttribute('data-side') === tab);
        });
        if (handle) { handle.classList.toggle('on', tocOn); }
        var title = sidebar && sidebar.querySelector('.side-head .sh-title');
        if (title && tab) {
            var key = title.getAttribute('data-aol-tab');
            if (key !== tab) {
                title.setAttribute('data-aol-tab', tab);
                /* تبويب التصدير بيحدّث العدد كل 3 ثواني: نحدّثه فورًا لما يتفتح */
                if (tab === 'export') {
                    var src = document.querySelector('#tab-export [data-f="src"]');
                    if (src) { setTimeout(function () { try { src.dispatchEvent(new Event('change')); } catch (e) {} }, 0); }
                }
                title.innerHTML = '<i class="fas ' + (ICONS[tab] || 'fa-layer-group') + '"></i> ';
                title.appendChild(document.createTextNode(label(tab)));
            }
        }
        var col = document.getElementById('sideCollapse');
        if (col && !col.getAttribute('data-aol')) {
            col.setAttribute('data-aol', '1');
            col.innerHTML = '<i class="fas fa-times"></i>';
            col.title = T('إغلاق', 'Close');
        }
    }

    /* الموبايل: 4 أقسام أساسية + الطبقات + «المزيد» للباقي */
    function addMore() {
        if (dock.querySelector('[data-aol-more]')) { return; }
        var m = document.createElement('button');
        m.type = 'button'; m.setAttribute('data-aol-more', '1');
        m.innerHTML = '<i class="fas fa-ellipsis"></i><span class="aol-lbl"></span>';
        m.querySelector('.aol-lbl').textContent = label('more');
        m.addEventListener('click', function (e) {
            e.stopPropagation();
            document.body.classList.toggle('aol-more');
        });
        dock.appendChild(m);
        dock.addEventListener('click', function (e) {
            var b = e.target.closest && e.target.closest('button[data-side]');
            if (b) { document.body.classList.remove('aol-more'); }
        });
        document.addEventListener('click', function (e) {
            if (!e.target.closest || !e.target.closest('#sideDock')) { document.body.classList.remove('aol-more'); }
        });
    }

    /* زرار «الجدول»: يفتح/يقفل جدول البيانات كلوحة جانبية، وعليه عدّاد النتائج الجديدة */
    function addTableButton() {
        if (document.getElementById('aolTableBtn')) { return; }
        var b = document.createElement('button');
        b.type = 'button'; b.id = 'aolTableBtn'; b.title = label('table');
        b.innerHTML = '<i class="fas fa-table"></i><span class="aol-lbl"></span><span id="aolTableBadge"></span>';
        b.querySelector('.aol-lbl').textContent = label('table');
        b.setAttribute('data-aol-key', 'table');
        b.addEventListener('click', function () {
            document.body.classList.remove('aol-more');
            if (!tableOpen() && window.innerWidth <= 760) { closeSidebar(); closeToc(); }
            if (typeof window.gisToggleTable === 'function') { window.gisToggleTable(); }
            setTimeout(sync, 0);
        });
        dock.appendChild(b);
        var modal = document.getElementById('dataTableModal');
        if (modal) {
            new MutationObserver(function () {
                if (tableOpen() && window.innerWidth <= 760) {
                    if (isOpen()) { closeSidebar(); } closeToc();
                    if (window.GIS && GIS.closePanel) { try { GIS.closePanel(); } catch (e) {} }
                }
                sync();
            }).observe(modal, { attributes: true, attributeFilter: ['class'] });
            var panel = modal.querySelector('.bs-panel');
            if (panel && !document.getElementById('aolTblResize')) {
                var r = document.createElement('div'); r.id = 'aolTblResize'; r.title = T('اسحب لتغيير العرض', 'Drag to resize');
                panel.style.position = 'relative';
                panel.appendChild(r);
                try { var w = parseInt(localStorage.getItem('gisAolTableW'), 10); if (w > 300) { document.body.style.setProperty('--aol-table', w + 'px'); } } catch (e) {}
                r.addEventListener('pointerdown', function (e) {
                    e.preventDefault();
                    var left = modal.getBoundingClientRect().left;
                    document.body.classList.add('aol-tbl-drag');
                    function mv(ev) { var w = Math.max(360, Math.min(window.innerWidth - 240, ev.clientX - left)); document.body.style.setProperty('--aol-table', w + 'px'); }
                    function up() {
                        document.body.classList.remove('aol-tbl-drag');
                        refitSoon();
                        window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up);
                        try { localStorage.setItem('gisAolTableW', String(Math.round(modal.getBoundingClientRect().width))); } catch (e) {}
                    }
                    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
                });
            }
        }
        document.addEventListener('gis:result', function () {
            if (tableOpen()) { return; }
            var bd = document.getElementById('aolTableBadge');
            if (bd) { bd.textContent = String((parseInt(bd.textContent, 10) || 0) + 1); }
        });
    }

    function moveInstall() {
        var btn = document.getElementById('installAppBtn');
        var actions = document.querySelector('.header .header-actions');
        if (!btn || !actions || btn.parentNode === actions) { return; }
        actions.insertBefore(btn, actions.firstChild);
        var ic = btn.querySelector('.ipa-ico i');
        if (ic) { ic.className = 'fas fa-download'; }
        Array.prototype.forEach.call(btn.querySelectorAll('span'), function (s) {
            if (/[\u0600-\u06FFa-zA-Z]/.test(s.textContent || '')) { s.classList.add('aol-hide-sm'); }
        });
    }

    function init() {
        dock = document.getElementById('sideDock');
        sidebar = document.getElementById('sidebar');
        if (!dock || !sidebar) { return false; }
        addLabels();
        moveLayersHandle();
        addMore();
        addTableButton();
        bindDock();
        sync();
        new MutationObserver(sync).observe(sidebar, { attributes: true, attributeFilter: ['class'], subtree: true });
        if (toc) { new MutationObserver(sync).observe(toc, { attributes: true, attributeFilter: ['class'] }); }
        new MutationObserver(function () { addLabels(); moveInstall(); }).observe(document.body, { childList: true, subtree: false });
        new MutationObserver(addLabels).observe(dock, { childList: true });
        moveInstall();
        window.addEventListener('gis:lang', function () {
            Array.prototype.forEach.call(dock.querySelectorAll('.aol-lbl'), function (s) {
                var b = s.parentNode, side = b.getAttribute('data-side') || b.getAttribute('data-aol-key') || (b.id === 'advTocHandle' ? 'layers' : (b.hasAttribute('data-aol-more') ? 'more' : ''));
                if (side) { s.textContent = label(side); }
            });
            var t = sidebar.querySelector('.side-head .sh-title');
            if (t) { t.removeAttribute('data-aol-tab'); }
            sync();
        });
        try { if (typeof window.__gisRefitMap === 'function') { window.__gisRefitMap(); } } catch (e) {}
        return true;
    }

    (function wait(n) {
        var ready = document.getElementById('sideDock') && document.querySelector('#sideDock [data-side="tools"]');
        if (ready || n > 80) { init(); return; }
        setTimeout(function () { wait(n + 1); }, 100);
    })(0);

    window.GisAOL = { sync: function () { if (dock) { sync(); } } };
})();
