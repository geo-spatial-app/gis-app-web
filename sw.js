/* ================================================================
   Service Worker — لتحويل التطبيق إلى PWA قابل للتثبيت والعمل أوفلاين
   المؤلف: أ / أحمد محسوب
   Strategy: Network-First  (الشبكة أولاً ثم الكاش)
   — يضمن أن التطبيق يعمل بأحدث نسخة دائماً عند وجود إنترنت،
      ويعمل بدون إنترنت عند انقطاعه.
   ================================================================ */

const VERSION = 'gis-water-v59';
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
    './icons/logo.png',
    './icons/favicon-32.png',
    './icons/icon-192.png',
    './icons/icon-512.png',
    './icons/icon-maskable-512.png',
    './icons/apple-touch-icon.png'
];

/* ---------- التثبيت: تخزين الملفات الأساسية ---------- */
self.addEventListener('install', function (event) {
    event.waitUntil(
        caches.open(CACHE)
            .then(function (cache) {
                // addAll يفشل كلياً إن فشل ملف واحد، لذا نخزّن كل ملف على حدة
                return Promise.all(CORE_ASSETS.map(function (url) {
                    return cache.add(new Request(url, { cache: 'reload' }))
                        .catch(function (err) {
                            console.warn('[SW] تعذّر تخزين:', url, err);
                        });
                }));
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

    // نتجاهل الطلبات العابرة للنطاقات (Google OAuth / Supabase / CDN) — نتركها للمتصفح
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
