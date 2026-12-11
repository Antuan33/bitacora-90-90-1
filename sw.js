// Service worker de la Bitácora 90-90-1: solo recibe y muestra recordatorios.
// (No guarda copias de la app, así siempre se ve la versión más nueva.)

const BASE = new URL('./', self.location).href;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (evento) => {
  evento.waitUntil((async () => {
    let aviso = { titulo: 'Bitácora 90-90-1', cuerpo: 'Tienes un recordatorio de tu bitácora.', url: BASE };
    try {
      const r = await fetch(BASE + 'api/?accion=avisoPendiente', { credentials: 'include', cache: 'no-store' });
      if (r.ok) aviso = { ...aviso, ...(await r.json()) };
    } catch { /* se muestra el aviso genérico */ }
    await self.registration.showNotification('🍅 ' + aviso.titulo, {
      body: aviso.cuerpo,
      icon: BASE + 'iconos/icono-192.png',
      badge: BASE + 'iconos/icono-192.png',
      tag: 'bitacora-' + (aviso.pid || '') + '-' + (aviso.fecha || ''),
      renotify: true,
      data: aviso,
      actions: [
        { action: 'abrir', title: 'Abrir bitácora' },
        { action: 'posponer', title: 'Posponer 1 hora' },
      ],
    });
  })());
});

self.addEventListener('notificationclick', (evento) => {
  const aviso = evento.notification.data || {};
  evento.notification.close();
  evento.waitUntil((async () => {
    if (evento.action === 'posponer' && aviso.pid) {
      try {
        await fetch(BASE + 'api/?accion=posponer', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json', 'X-Bitacora': '1' },
          body: JSON.stringify({ pid: aviso.pid, fecha: aviso.fecha, minutos: 60 }),
        });
        return;
      } catch { /* si falla, se abre la app para posponer ahí */ }
      return abrir(aviso.urlPosponer || BASE);
    }
    return abrir(aviso.url || BASE);
  })());
});

async function abrir(url) {
  const ventanas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  for (const v of ventanas) {
    if (v.url.startsWith(BASE)) { await v.focus(); return v.navigate(url); }
  }
  return self.clients.openWindow(url);
}
