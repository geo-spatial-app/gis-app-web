/* ================================================================
   Service Worker — لتحويل التطبيق إلى PWA قابل للتثبيت والعمل أوفلاين
   المؤلف: أ / أحمد محسوب
   Strategy: Network-First لملفات التطبيق، Cache-First لمكتبات الـ CDN
   — يضمن أن التطبيق يعمل بأحدث نسخة دائماً عند وجود إنترنت،
      ويعمل بدون إنترنت عند انقطاعه.
   ================================================================ */

const VERSION = 'gis-water-v61';
const CACHE = VERSION + '-cache';

/* ملفات التطبيق الأساسية (نخزّنها عند التثبيت) */
const CORE_ASSETS = [
    './',
    './index.html',
    './landing.html',
    './manifest.json',
    './js/gis-lang.js',
    './js/gis-core.js',
    './js/gis-icons.js',
    './js/gis-ui.js',
    './js/gis-command-center.css',
    './js/gis-system-info.js',
    './js/gis-utils.js',
    './js/gis-buffer.js',
    './js/gis-filter.js',
    './js/gis-heatmap.js',
    './js/gis-spatial-join.js',
    './js/gis-gps.js',
    './js/gis-edit.js',
    './js/gis-topology.js',
    './js/gis-measure.js',
    './js/gis-swipe.js',
    './js/gis-bi.js',
    './js/gis-project.js',
    './js/gis-elevation.js',
    './js/gis-extrude.js',
    './js/gis-print.js',
    './js/gis-geoprocessing.js',
    './js/gis-network.js',
    './js/gis-commands.js',
    './js/gis-voronoi.js',
    './js/gis-timeline.js',
    './js/gis-labels.js',
    './js/gis-config.js',
    './js/gis-pwa-install.js',
    './js/gis-intro.css',
    './js/gis-intro.js',
    './js/gis-theme.css',
    './js/gis-theme.js',
    './js/gis-login.css',
    './js/gis-supabase.js',
    './js/gis-imagery.js',
    './js/gis-export.js',
    './js/gis-osm-extractor.js',
    './js/gis-usage.js',
    './js/gis-dxf.js',
    './js/gis-z.js',
    './js/gis-aol.js',
    './js/gis-aol.css',
    './icons/logo.png',
    './icons/favicon-32.png',
    './icons/icon-192.png',
    './icons/icon-512.png',
    './icons/icon-maskable-512.png',
    './icons/apple-touch-icon.png'
];

/* مكتبات الـ CDN (بإصدارات ثابتة): تتخزّن عند التثبيت وتُقرأ من الكاش أولاً،
   عشان الخريطة والأدوات تشتغل من غير إنترنت فعلاً (البلاطات وتسجيل الدخول محتاجين نت) */
const CDN_HOSTS = ['unpkg.com', 'cdn.jsdelivr.net', 'cdnjs.cloudflare.com', 'fonts.googleapis.com', 'fonts.gstatic.com'];
const CDN_ASSETS = [
    'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css',
    'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js',
    'https://unpkg.com/leaflet-draw@1.0.4/dist/leaflet.draw.css',
    'https://unpkg.com/leaflet-draw@1.0.4/dist/leaflet.draw.js',
    'https://unpkg.com/leaflet.heat@0.2.0/dist/leaflet-heat.js',
    'https://unpkg.com/@turf/turf@6.5.0/turf.min.js',
    'https://unpkg.com/shapefile@0.6.6/dist/shapefile.min.js',
    'https://unpkg.com/shpjs@6.2.0/dist/shp.js',
    'https://unpkg.com/@mapbox/shp-write@0.4.3/shpwrite.js',
    'https://cdnjs.cloudflare.com/ajax/libs/togeojson/0.16.0/togeojson.min.js',
    'https://cdnjs.cloudflare.com/ajax/libs/proj4js/2.15.0/proj4.js',
    'https://cdnjs.cloudflare.com/ajax/libs/maplibre-gl/5.12.0/maplibre-gl.js',
    'https://cdnjs.cloudflare.com/ajax/libs/maplibre-gl/5.12.0/maplibre-gl.css',
    'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js',
    'https://cdnjs.cloudflare.com/ajax/libs/FileSaver.js/2.0.5/FileSaver.min.js',
    'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css',
    'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js',
    'https://cdn.jsdelivr.net/npm/dxf-parser@1.1.2/dist/dxf-parser.js',
    'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.121.0/dist/umd/supabase.js',
    'https://fonts.googleapis.com/css2?family=Tajawal:wght@400;500;700;800&display=swap',
    'https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&display=swap'
];

/* ---------- التثبيت: تخزين الملفات الأساسية ---------- */
self.addEventListener('install', function (event) {
    event.waitUntil(
        caches.open(CACHE)
            .then(function (cache) {
                // addAll يفشل كلياً إن فشل ملف واحد، لذا نخزّن كل ملف على حدة
                const core = CORE_ASSETS.map(function (url) {
                    return cache.add(new Request(url, { cache: 'reload' }))
                        .catch(function (err) {
                            console.warn('[SW] تعذّر تخزين:', url, err);
                        });
                });
                const libs = CDN_ASSETS.map(function (url) {
                    return fetch(url, { mode: 'cors', credentials: 'omit' })
                        .then(function (res) { if (res && res.ok) { return cache.put(url, res); } })
                        .catch(function (err) { console.warn('[SW] تعذّر تخزين مكتبة:', url, err); });
                });
                return Promise.all(core.concat(libs));
            })
            .then(function () { return self.skipWaiting(); })
    );
});

/* ---------- التفعيل: حذف الكاش القديم ---------- */
self.addEventListener('activate', function (event) {
    event.waitUntil(
        caches.keys().then(function (keys) {
            return Promise.all(keys.map(function (k) {
                if (k !== CACHE) { return caches.delete(k); }
                return null;
            }));
        }).then(function () { return self.clients.claim(); })
    );
});

/* ---------- الطلبات: الشبكة أولاً ثم الكاش ---------- */
self.addEventListener('fetch', function (event) {
    const req = event.request;

    // نتجاهل أي شيء ليس GET
    if (req.method !== 'GET') { return; }

    // نتجاهل موارد Leaflet التفاعلية (نقاط، صور) لأنها مؤقتة
    const url = new URL(req.url);
    if (url.pathname.indexOf('/media/') !== -1) { return; }

    // مكتبات الـ CDN: من الكاش أولاً (إصداراتها ثابتة فمش بتتغير)، ولو مش موجودة من الشبكة وتتخزّن
    if (url.origin !== self.location.origin && CDN_HOSTS.indexOf(url.hostname) !== -1) {
        event.respondWith(
            caches.match(req.url, { ignoreVary: true, ignoreSearch: false }).then(function (hit) {
                if (hit) { return hit; }
                return fetch(req).then(function (res) {
                    if (res && (res.ok || res.type === 'opaque')) {
                        const copy = res.clone();
                        caches.open(CACHE).then(function (cache) { cache.put(req.url, copy).catch(function () {}); });
                    }
                    return res;
                });
            })
        );
        return;
    }

    // باقي الطلبات العابرة للنطاقات (Google OAuth / Supabase / بلاطات الخرائط) — نتركها للمتصفح
    if (url.origin !== self.location.origin) { return; }

    // طلبات التنقّل (فتح الصفحة / العودة من OAuth): نجلب دائماً من الشبكة
    // بدون كاش HTTP لضمان عدم حبس المستخدم في نسخة HTML قديمة.
    if (req.mode === 'navigate') {
        event.respondWith(
            fetch(req, { cache: 'no-store' })
                .then(function (res) { return res; })
                .catch(function () {
                    return caches.match('./index.html').then(function (page) {
                        return page || new Response('', { status: 504, statusText: 'Offline' });
                    });
                })
        );
        return;
    }

    event.respondWith(
        fetch(req)
            .then(function (res) {
                // نخزّن نسخة من كل استجابة ناجحة
                if (res && res.status === 200 && (res.type === 'basic' || res.type === 'cors' || res.type === 'default')) {
                    const copy = res.clone();
                    caches.open(CACHE).then(function (cache) {
                        cache.put(req, copy).catch(function () { /* تجاهل */ });
                    });
                }
                return res;
            })
            .catch(function () {
                // لا يوجد إنترنت — نرجع من الكاش
                return caches.match(req).then(function (cached) {
                    if (cached) { return cached; }
                    return new Response('', { status: 504, statusText: 'Offline' });
                });
            })
    );
});

/* ---------- رسالة من الصفحة: تفعيل التحديث فوراً ---------- */
self.addEventListener('message', function (event) {
    if (event.data === 'SKIP_WAITING') { self.skipWaiting(); }
});
