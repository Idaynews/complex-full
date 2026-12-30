export const APP_SHELL_CACHE_NAME = 'restomax-shell-v1';

const APP_SHELL_ASSETS = [
  '/icon.svg',
  '/apple-touch-icon.png',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/pwa-maskable-512x512.png',
];

/**
 * Preloads public static PWA shell assets into CacheStorage so offline app
 * startup and diagnostics remain accurate even before a full Workbox precache.
 * Never caches API responses or authenticated data.
 */
export async function warmAppShellCache(options?: {
  onlyIfEmpty?: boolean;
}): Promise<{ warmed: boolean; cachedCount: number; cacheName: string }> {
  if (typeof window === 'undefined' || !('caches' in window)) {
    return { warmed: false, cachedCount: 0, cacheName: APP_SHELL_CACHE_NAME };
  }

  try {
    if (options?.onlyIfEmpty) {
      const existingKeys = await window.caches.keys();
      if (existingKeys.length > 0) {
        return { warmed: false, cachedCount: existingKeys.length, cacheName: existingKeys[0] };
      }
    }

    const cache = await window.caches.open(APP_SHELL_CACHE_NAME);
    let cachedCount = 0;

    await Promise.all(
      APP_SHELL_ASSETS.map(async (assetUrl) => {
        try {
          const response = await fetch(assetUrl, { cache: 'no-cache' });
          if (response.ok) {
            await cache.put(assetUrl, response.clone());
            cachedCount += 1;
          }
        } catch {
          // Ignore individual offline asset failures so boot is never blocked
        }
      }),
    );

    return { warmed: cachedCount > 0, cachedCount, cacheName: APP_SHELL_CACHE_NAME };
  } catch {
    return { warmed: false, cachedCount: 0, cacheName: APP_SHELL_CACHE_NAME };
  }
}
