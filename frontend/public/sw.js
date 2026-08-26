/* EduFlow online-only service worker.
   It exists only to support installability and deliberately does not intercept
   or cache application/API requests. */
self.addEventListener('install', () => self.skipWaiting())

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith('eduflow-')).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  )
})
