/* CHECKPOINT 360 Service Worker — Background Web Push Notifications */
self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let payload = {
    title: 'CHECKPOINT 360 — Command Alert',
    body: 'A new district alert requires your review.',
    url: '/',
    tag: 'cp360-alert',
    priority: 'INFO',
    check_post_id: '',
    event_id: '',
    entity_type: '',
    entity_id: '',
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      payload = { ...payload, ...parsed };
    } catch {
      payload.body = event.data.text() || payload.body;
    }
  }

  const priority = String(payload.priority || 'INFO').toUpperCase();
  const isCritical = priority === 'CRITICAL';
  const title = payload.title.startsWith('CHECKPOINT 360')
    ? payload.title
    : `CHECKPOINT 360 — ${payload.title}`;

  const options = {
    body: payload.body,
    icon: '/logo.png',
    badge: '/logo.png',
    tag: payload.tag || payload.event_id || 'cp360-alert',
    renotify: true,
    requireInteraction: isCritical || priority === 'HIGH',
    vibrate: isCritical ? [200, 100, 200, 100, 200] : [150, 75, 150],
    data: {
      url: payload.url || '/',
      event_id: payload.event_id || '',
      check_post_id: payload.check_post_id || '',
      entity_type: payload.entity_type || '',
      entity_id: payload.entity_id || '',
      priority,
    },
    actions: [
      { action: 'open', title: 'Open Record' },
      { action: 'dismiss', title: 'Dismiss' },
    ],
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  if (event.action === 'dismiss') return;

  const data = event.notification.data || {};
  let targetUrl = data.url || '/';
  if (targetUrl === '/' && data.entity_type && data.entity_id) {
    targetUrl = `/?entity_type=${encodeURIComponent(data.entity_type)}&entity_id=${encodeURIComponent(data.entity_id)}`;
  }

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          client.focus();
          client.postMessage({
            type: 'CP360_NOTIFICATION_CLICK',
            url: targetUrl,
            data,
          });
          return;
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    })
  );
});
