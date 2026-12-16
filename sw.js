// Service worker mínimo: solo sirve para mostrar notificaciones (iOS las exige desde un SW).
// No intercepta peticiones ni guarda caché, así cada despliegue se ve de inmediato.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

// Al tocar la notificación, vuelve a abrir la app en "Registrar".
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (wins.length) return wins[0].focus();
    return self.clients.openWindow('./#/entreno');
  })());
});
