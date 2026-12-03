// Loaded into the generated service worker (vite.config.ts → workbox.importScripts).
// Shows notifications sent by the server and opens the app when one is tapped.
self.addEventListener('push', event => {
  let message = {};
  try { message = event.data ? event.data.json() : {}; } catch { message = {body: event.data ? event.data.text() : ''}; }
  event.waitUntil(self.registration.showNotification(message.title || 'CashKeeper', {
    body: message.body || '',
    icon: '/icons/app-192.png',
    badge: '/icons/app-192.png',
    tag: message.tag,
    data: {url: message.url || '/'},
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || '/', self.location.origin).href;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({type: 'window', includeUncontrolled: true});
    for (const client of windows) {
      if (new URL(client.url).origin !== self.location.origin) continue;
      await client.focus();
      client.postMessage({type: 'open', url});
      return;
    }
    await self.clients.openWindow(url);
  })());
});
