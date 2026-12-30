/**
 * Web Push Notification helper for CHECKPOINT 360:
 * - Registers /sw.js Service Worker
 * - Converts base64url VAPID public key
 * - Subscribes / unsubscribes browser PushManager (works even when dashboard tab is closed)
 * - Syncs subscriptions securely with the FastAPI backend
 */
import { apiUrl, getStoredToken } from '../api/client';

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i++) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function isPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export async function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator)) return null;
  try {
    const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    await navigator.serviceWorker.ready;
    return reg;
  } catch (err) {
    console.warn('Service worker registration failed:', err);
    return null;
  }
}

export async function subscribeToWebPush(checkPostId?: string): Promise<{
  ok: boolean;
  permission: NotificationPermission;
  message: string;
}> {
  if (!isPushSupported()) {
    return {
      ok: false,
      permission: 'denied',
      message: 'This browser or context does not support Web Push notifications.',
    };
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    return {
      ok: false,
      permission,
      message:
        permission === 'denied'
          ? 'Notification permission was blocked by browser settings. Enable notifications in site settings.'
          : 'Notification permission prompt was dismissed.',
    };
  }

  const token = getStoredToken();
  if (!token) {
    return { ok: false, permission, message: 'Please log in before enabling push notifications.' };
  }

  const keyRes = await fetch(apiUrl('/api/push/vapid-public-key'), {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!keyRes.ok) {
    return { ok: false, permission, message: 'Push VAPID public key is not configured on backend.' };
  }
  const { public_key } = await keyRes.json();
  if (!public_key) {
    return { ok: false, permission, message: 'Backend VAPID key is empty.' };
  }

  const reg = await registerServiceWorker();
  if (!reg) {
    return { ok: false, permission, message: 'Failed to register Service Worker (/sw.js).' };
  }

  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(public_key) as BufferSource,
    });
  }

  const jsonSub = sub.toJSON();
  const saveRes = await fetch(apiUrl('/api/push/subscribe'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      endpoint: jsonSub.endpoint,
      keys: jsonSub.keys || {},
      check_post_id: checkPostId || '',
      user_agent: navigator.userAgent.slice(0, 180),
    }),
  });
  if (!saveRes.ok) {
    const errTxt = await saveRes.text().catch(() => '');
    return { ok: false, permission, message: `Failed to save subscription: ${errTxt}` };
  }

  return {
    ok: true,
    permission,
    message: 'Background Web Push notifications enabled for this device.',
  };
}

export async function unsubscribeFromWebPush(): Promise<boolean> {
  if (!isPushSupported()) return false;
  const reg = await navigator.serviceWorker.getRegistration('/sw.js');
  const sub = reg ? await reg.pushManager.getSubscription() : null;
  if (!sub) return true;

  const endpoint = sub.endpoint;
  await sub.unsubscribe();
  const token = getStoredToken();
  if (token) {
    await fetch(apiUrl('/api/push/unsubscribe'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ endpoint }),
    }).catch(() => {});
  }
  return true;
}

export async function getLocalSubscriptionState(): Promise<{
  supported: boolean;
  permission: NotificationPermission | 'unsupported';
  subscribed: boolean;
  endpoint: string;
}> {
  if (!isPushSupported()) {
    return { supported: false, permission: 'unsupported', subscribed: false, endpoint: '' };
  }
  const reg = await navigator.serviceWorker.getRegistration('/sw.js');
  const sub = reg ? await reg.pushManager.getSubscription() : null;
  return {
    supported: true,
    permission: Notification.permission,
    subscribed: Boolean(sub),
    endpoint: sub?.endpoint || '',
  };
}
