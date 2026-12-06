// Lightweight Service Worker for Elie Chat Mobile Notifications & Fresh Asset Delivery
const SW_VERSION = 'elie-chat-v3';

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      if ('caches' in self) {
        const cacheNames = await caches.keys();
        await Promise.all(
          cacheNames
            .filter((name) => name !== SW_VERSION)
            .map((name) => caches.delete(name))
        );
      }
      await self.clients.claim();
    })()
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetData = event.notification.data || {};

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          client.focus();
          client.postMessage({
            type: 'ELIE_NOTIFICATION_CLICK',
            payload: targetData,
          });
          return;
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow('/');
      }
    })
  );
});
