import { authFetch } from './api.ts';

export function isRunningInIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function isBrowserNotificationSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function isBackgroundPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

let swRegisterPromise: Promise<ServiceWorkerRegistration | null> | null = null;

export async function registerPushServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return null;
  }
  if (swRegisterPromise) return swRegisterPromise;

  swRegisterPromise = (async () => {
    try {
      const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
      try {
        await reg.update();
      } catch {}
      const readyReg = await navigator.serviceWorker.ready;
      return readyReg || reg;
    } catch (err) {
      swRegisterPromise = null;
      console.warn('[Push] Service worker registration skipped:', err);
      return null;
    }
  })();

  return swRegisterPromise;
}

export async function subscribeBrowserToWebPush(opts: {
  notifyMode: 'all' | 'mentions' | 'muted';
  notifyApplications: boolean;
}): Promise<{ ok: boolean; subscriptionCount?: number; reason?: string }> {
  if (!isBackgroundPushSupported()) {
    return { ok: false, reason: 'Background Web Push is not supported in this browser.' };
  }
  if (Notification.permission !== 'granted') {
    return { ok: false, reason: 'Notification permission has not been granted yet.' };
  }

  const reg = await registerPushServiceWorker();
  if (!reg || !reg.pushManager) {
    return { ok: false, reason: 'Service worker could not initialize on this origin.' };
  }

  try {
    const keyRes = await authFetch('/api/push/vapid-public-key');
    if (!keyRes.ok) {
      return { ok: false, reason: 'Could not retrieve server VAPID public key.' };
    }
    const { publicKey } = await keyRes.json();
    if (!publicKey) {
      return { ok: false, reason: 'Server VAPID public key is missing.' };
    }

    const convertedKey = urlBase64ToUint8Array(publicKey);
    let sub = await reg.pushManager.getSubscription();

    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: convertedKey as BufferSource
      });
    }

    const sendSubscribe = async (pushSub: PushSubscription) => {
      const res = await authFetch('/api/push/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subscription: pushSub.toJSON(),
          notifyMode: opts.notifyMode,
          notifyApplications: opts.notifyApplications
        })
      });
      return res;
    };

    let subRes = await sendSubscribe(sub);
    if (!subRes.ok) {
      // Re-create subscription once in case VAPID key rotated
      try {
        await sub.unsubscribe();
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: convertedKey as BufferSource
        });
        subRes = await sendSubscribe(sub);
      } catch {}
    }

    if (!subRes.ok) {
      const errJson = await subRes.json().catch(() => ({}));
      return { ok: false, reason: errJson.error || 'Failed to save browser push subscription.' };
    }

    const data = await subRes.json();
    return {
      ok: true,
      subscriptionCount: typeof data.subscriptionCount === 'number' ? data.subscriptionCount : 1
    };
  } catch (err: any) {
    return {
      ok: false,
      reason: err?.message || 'Push subscription failed (this browser or preview frame may restrict push services).'
    };
  }
}

export async function syncPushPreferencesOnServer(patch: {
  notifyMode?: 'all' | 'mentions' | 'muted';
  notifyApplications?: boolean;
}): Promise<void> {
  try {
    await authFetch('/api/push/preferences', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch)
    });
  } catch {}
}

export async function sendServerTestPush(): Promise<{
  ok: boolean;
  sent?: number;
  failed?: number;
  reason?: string;
}> {
  try {
    const res = await authFetch('/api/push/test', { method: 'POST' });
    const data = await res.json();
    return data;
  } catch (err: any) {
    return { ok: false, reason: err?.message || 'Test push request failed.' };
  }
}

export async function showOsNotificationViaSwOrFallback(opts: {
  title: string;
  body: string;
  url?: string;
  adminTab?: string;
  roomId?: string;
  kind?: string;
  tag?: string;
  onClickNavigate?: () => void;
}): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window) || Notification.permission !== 'granted') {
    return false;
  }

  try {
    if ('serviceWorker' in navigator) {
      const reg = (await navigator.serviceWorker.getRegistration('/')) || (await registerPushServiceWorker());
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(opts.title, {
          body: opts.body,
          icon: '/pwa-192x192.png',
          badge: '/pwa-192x192.png',
          tag: opts.tag || `nx_${Date.now()}`,
          data: {
            url: opts.url || '/admin',
            adminTab: opts.adminTab || 'dashboard',
            roomId: opts.roomId || '',
            kind: opts.kind || 'system'
          }
        });
        return true;
      }
    }
  } catch {
    // Fallback to Notification constructor below
  }

  try {
    const n = new Notification(opts.title, {
      body: opts.body,
      icon: '/pwa-192x192.png',
      tag: opts.tag || `nx_${Date.now()}`
    });
    n.onclick = () => {
      try {
        window.focus();
      } catch {}
      if (opts.onClickNavigate) opts.onClickNavigate();
      n.close();
    };
    return true;
  } catch {
    return false;
  }
}
