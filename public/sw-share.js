/**
 * VisionAI Web Share Target handler (imported into the Workbox service worker).
 * Receives POST multipart/form-data from Android/desktop OS share sheets,
 * caches the shared file or text briefly in Cache Storage, and redirects to /?shared=1.
 * Shared payloads are deleted as soon as the app consumes them.
 */
const SHARE_CACHE_NAME = 'visionai-share-inbox-v1';

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'POST' || url.pathname !== '/share-target') {
    return;
  }

  event.respondWith(
    (async () => {
      try {
        const formData = await event.request.formData();
        const cache = await caches.open(SHARE_CACHE_NAME);

        // Clear any stale previous share item
        await cache.delete('/__shared_file');
        await cache.delete('/__shared_meta');

        const files = formData.getAll('media');
        const firstFile = files.find((item) => item && typeof item !== 'string' && item.size > 0);
        const title = String(formData.get('title') || '').trim();
        const text = String(formData.get('text') || '').trim();
        const sharedUrl = String(formData.get('url') || '').trim();

        const meta = {
          hasFile: Boolean(firstFile),
          fileName: firstFile ? firstFile.name || 'shared_media' : '',
          mimeType: firstFile ? firstFile.type || 'application/octet-stream' : '',
          title,
          text,
          url: sharedUrl,
          sharedAt: Date.now(),
        };

        await cache.put(
          '/__shared_meta',
          new Response(JSON.stringify(meta), {
            headers: { 'Content-Type': 'application/json; charset=utf-8' },
          })
        );

        if (firstFile) {
          const buf = await firstFile.arrayBuffer();
          await cache.put(
            '/__shared_file',
            new Response(buf, {
              headers: {
                'Content-Type': meta.mimeType,
                'X-VisionAI-Filename': encodeURIComponent(meta.fileName),
              },
            })
          );
        }
      } catch {
        // Fall through cleanly to main app shell
      }

      return Response.redirect('/?shared=1', 303);
    })()
  );
});
