/* Life OS Service Worker — Zero-polling Web Push & Deep-Link Router */

self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let payload = {
    title: 'Life OS',
    body: 'New update in your Personal Command workspace.',
    deepLink: '/daily',
    category: 'custom',
    sound: 'gemini-ping',
    tag: 'life-os-notification',
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      payload = {
        title: parsed.title || payload.title,
        body: parsed.body || parsed.message || payload.body,
        deepLink: parsed.deepLink || payload.deepLink,
        category: parsed.category || payload.category,
        sound: parsed.sound || payload.sound,
        tag: parsed.id || parsed.tag || payload.tag,
      };
    } catch {
      payload.body = event.data.text() || payload.body;
    }
  }

  const options = {
    body: payload.body,
    icon: '/icon.svg',
    badge: '/icon.svg',
    tag: payload.tag,
    renotify: true,
    requireInteraction: payload.category === 'orders' || payload.category === 'daily',
    vibrate: payload.category === 'orders' ? [200, 100, 200, 100, 300] : [120, 60, 120],
    actions:
      payload.category === 'daily'
        ? [{ action: 'open-daily', title: 'Choose Mood & Log Note' }]
        : payload.category === 'orders'
          ? [{ action: 'open-order', title: 'View Order' }]
          : [],
    data: {
      deepLink: payload.deepLink,
      category: payload.category,
      sound: payload.sound,
    },
  };

  event.waitUntil(self.registration.showNotification(payload.title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const deepLink = (event.notification.data && event.notification.data.deepLink) || '/daily';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windowClients) => {
      for (const client of windowClients) {
        if ('focus' in client) {
          client.focus();
          client.postMessage({ type: 'NAVIGATE', deepLink });
          if ('navigate' in client) {
            return client.navigate(deepLink);
          }
          return client;
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(deepLink);
      }
      return undefined;
    })
  );
});
