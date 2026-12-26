// The service worker: lets the installed app open at once and work offline.
// Vite copies public/ as is, so this is served at /sw.js and controls the whole site.
//
//   the page ("/", any ?tab=)  saved copy first, refreshed in the background:
//                              the app opens even while Render's free tier wakes up
//   /assets/*                  saved copy first: the file names are content hashes
//   /v1/*                      network first; the saved copy if that fails or is slow
//   anything else              left to the browser (/docs, /health, thumbnails, YouTube)
const SHELL = "techfeed-shell-v1";
const API = "techfeed-api-v1";
const API_WAIT_MS = 4000;      // after this, show the saved feed if there is one
const API_MAX_ENTRIES = 60;    // every "load more" is its own URL: don't grow forever

self.addEventListener("install", (event) => {
  event.waitUntil(refreshShell().then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith("techfeed-") && name !== SHELL && name !== API) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    if (url.pathname === "/") event.respondWith(page(event));
  } else if (url.pathname.startsWith("/assets/")) {
    event.respondWith(asset(request));
  } else if (url.pathname.startsWith("/v1/")) {
    event.respondWith(api(event));
  }
});

// The page found a newer version (src/UpdateBar.jsx): save it now, and say when a reload will show it.
self.addEventListener("message", (event) => {
  if (event.data !== "save-new-version") return;
  const [port] = event.ports;
  event.waitUntil(refreshShell().then(() => port.postMessage(true), () => port.postMessage(false)));
});

/** Save the current page and the hashed files it needs. The page is stored
 *  last, so a saved page always has its files; then older builds' files go. */
async function refreshShell() {
  const response = await fetch("/", { cache: "no-cache" });
  if (!response.ok) throw new Error(`/ answered ${response.status}`);
  const html = await response.clone().text();
  const assets = [...new Set(html.match(/\/assets\/[^"']+/g) ?? [])];
  const cache = await caches.open(SHELL);
  for (const path of assets) {
    if (!(await cache.match(path))) await cache.add(path);
  }
  await cache.put("/", response);
  for (const { url } of await cache.keys()) {
    const { pathname } = new URL(url);
    if (pathname.startsWith("/assets/") && !assets.includes(pathname)) await cache.delete(url);
  }
}

async function page(event) {
  const saved = await caches.match("/", { cacheName: SHELL });
  if (!saved) return fetch(event.request);
  event.waitUntil(refreshShell().catch(() => {}));   // offline or asleep: keep the saved one
  return saved;
}

async function asset(request) {
  return (await caches.match(request, { cacheName: SHELL })) ?? fetch(request);
}

async function api(event) {
  const { request } = event;
  const network = fetch(request).then(async (response) => {
    if (response.ok) await saveApi(request, response.clone()).catch(() => {});
    return response;
  });
  event.waitUntil(network.catch(() => {}));          // let a slow answer still be saved

  const saved = await caches.match(request, { cacheName: API });
  if (!saved) return network;                        // nothing to fall back on
  const slow = new Promise((resolve) => setTimeout(resolve, API_WAIT_MS, saved));
  const fresh = network.then((response) => (response.status >= 500 ? saved : response), () => saved);
  return Promise.race([fresh, slow]);
}

async function saveApi(request, response) {
  const cache = await caches.open(API);
  await cache.delete(request);                       // re-adding moves it to the newest end
  await cache.put(request, response);
  const keys = await cache.keys();
  for (const key of keys.slice(0, Math.max(0, keys.length - API_MAX_ENTRIES))) await cache.delete(key);
}
