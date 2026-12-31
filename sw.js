// Service worker that keeps the map tiles in a local cache.
// All other requests go to the network as usual.
const TILE_CACHE = "gemeindeguessr-tiles-v1";
const TILE_HOST = "wmts.geo.admin.ch";
// Closer tiles are too many and too rarely seen again to be worth storing
const MAX_CACHED_ZOOM = 17;
const MAX_TILES = 3000; // roughly 80 MB
const MAX_AGE = 90 * 24 * 60 * 60 * 1000; // 90 days, in ms
const TRIM_INTERVAL = 100;

let storedTiles = 0;

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("fetch", (event) => {
    const request = event.request;
    if (request.method === "GET" && isCacheableTile(new URL(request.url))) {
        event.respondWith(getTile(event));
    }
});

// Tile addresses end in /{zoom}/{x}/{y}.jpeg
function isCacheableTile(url) {
    const match = url.pathname.match(/\/(\d+)\/\d+\/\d+\.jpeg$/);
    return url.hostname === TILE_HOST && match !== null && Number(match[1]) <= MAX_CACHED_ZOOM;
}

async function getTile(event) {
    // The game must keep working when storage is unavailable
    const cache = await caches.open(TILE_CACHE).catch(() => null);
    const cached = cache && await cache.match(event.request.url).catch(() => null);
    if (cached && Date.now() - Number(cached.headers.get("x-cached-at")) < MAX_AGE) {
        return cached;
    }

    try {
        const response = await fetch(event.request);
        if (cache && response.ok && (response.headers.get("content-type") || "").startsWith("image/")) {
            event.waitUntil(storeTile(cache, event.request.url, response.clone()).catch(() => {}));
        }
        return response;
    } catch (error) {
        // An outdated tile is better than none
        if (cached) return cached;
        throw error;
    }
}

async function storeTile(cache, url, response) {
    await cache.put(url, new Response(await response.blob(), {
        headers: {
            "content-type": response.headers.get("content-type"),
            "x-cached-at": String(Date.now())
        }
    }));
    if (storedTiles++ % TRIM_INTERVAL === 0) {
        await trimCache(cache);
    }
}

// Remove the tiles that were stored first
async function trimCache(cache) {
    const keys = await cache.keys();
    await Promise.all(keys.slice(0, Math.max(0, keys.length - MAX_TILES)).map((key) => cache.delete(key)));
}
