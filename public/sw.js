// NexGen Council Background Push & Notification Service Worker (No cache interference)

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      try {
        await self.clients.claim();
        // Purge any legacy precache buckets from prior builds without touching push state
        if ('caches' in self) {
          const names = await caches.keys();
          await Promise.all(names.map((name) => caches.delete(name).catch(() => false)));
        }
      } catch {
        // Ignore cleanup errors
      }
    })()
  );
});

self.addEventListener('push', (event) => {
  event.waitUntil(
    (async () => {
      let payload = {
        title: 'NexGen Council Alert',
        body: 'You have a new real-time update.',
        url: '/admin',
        adminTab: 'dashboard',
        roomId: '',
        kind: 'system',
        tag: 'nexgen-alert-' + Date.now(),
        icon: '/pwa-192x192.png',
        badge: '/pwa-192x192.png'
      };

      try {
        if (event.data) {
          const raw = event.data.json();
          if (raw && typeof raw === 'object') {
            payload = { ...payload, ...raw };
          }
        }
      } catch {
        try {
          const txt = event.data ? event.data.text() : '';
          if (txt) payload.body = txt;
        } catch {}
      }

      // Avoid double OS popup only when user has a focused visible tab directly inside that exact chat room
      try {
        const windowClients = await self.clients.matchAll({
          type: 'window',
          includeUncontrolled: true
        });
        for (const client of windowClients) {
          if (client.visibilityState === 'visible' && client.focused) {
            const clientUrl = String(client.url || '');
            const viewingTeamChat = clientUrl.includes('/admin/team-chat');
            if (payload.kind === 'team-chat' && viewingTeamChat) {
              // Forward to foreground client in case it wants to refresh, skip redundant OS banner
              client.postMessage({ type: 'NEXGEN_PUSH_FOREGROUND', payload });
              return;
            }
          }
        }
      } catch {
        // Continue to show notification
      }

      await self.registration.showNotification(payload.title || 'NexGen Council Alert', {
        body: payload.body || 'New update received.',
        icon: payload.icon || '/pwa-192x192.png',
        badge: payload.badge || '/pwa-192x192.png',
        tag: payload.tag || 'nexgen-alert',
        renotify: true,
        requireInteraction: false,
        vibrate: [180, 70, 180],
        data: {
          url: payload.url || '/admin',
          adminTab: payload.adminTab || 'dashboard',
          roomId: payload.roomId || '',
          kind: payload.kind || 'system'
        }
      });
    })()
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = (event.notification && event.notification.data) || {};
  const targetUrl = String(data.url || '/admin');

  event.waitUntil(
    (async () => {
      const windowClients = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true
      });

      // Focus existing admin/app window if open and tell React router to switch directly to the tab/room
      for (const client of windowClients) {
        if ('focus' in client) {
          try {
            await client.focus();
            client.postMessage({
              type: 'NEXGEN_NOTIFICATION_CLICK',
              url: targetUrl,
              adminTab: data.adminTab || 'dashboard',
              roomId: data.roomId || '',
              kind: data.kind || 'system'
            });
            return;
          } catch {
            // Try next client or openWindow
          }
        }
      }

      if (self.clients.openWindow) {
        await self.clients.openWindow(targetUrl);
      }
    })()
  );
});

self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(
    (async () => {
      const windowClients = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true
      });
      for (const client of windowClients) {
        client.postMessage({ type: 'NEXGEN_PUSH_RESUBSCRIBE' });
      }
    })()
  );
});
