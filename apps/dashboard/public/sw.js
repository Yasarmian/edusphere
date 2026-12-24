/* EduSphere service worker: shows browser push notifications and opens the linked page when clicked.
   It does not cache pages or data. */
self.addEventListener('push', (event) => {
  let data = { title: 'EduSphere', body: '', link: '/notifications' };
  try { if (event.data) data = { ...data, ...event.data.json() }; } catch { /* plain text payload */ if (event.data) data.body = event.data.text(); }
  const link = typeof data.link === 'string' && data.link.startsWith('/') ? data.link : '/notifications';
  event.waitUntil(self.registration.showNotification(data.title, { body: data.body, data: { link }, icon: '/icon.svg', badge: '/icon.svg', lang: 'en' }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.link ?? '/notifications', self.location.origin).href;
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const w of wins) if (w.url.startsWith(self.location.origin) && 'focus' in w) { await w.navigate(url).catch(() => undefined); return w.focus(); }
    return self.clients.openWindow(url);
  })());
});
