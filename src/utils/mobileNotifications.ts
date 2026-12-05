// Mobile & Desktop Browser Notification Helper for Elie Chat
// Uses ServiceWorkerRegistration.showNotification when available (required on Android Chrome)
// with graceful fallback to the standard Notification API.

let swRegistration: ServiceWorkerRegistration | null = null;
let swRegisterAttempted = false;

export function isNotificationSupported(): boolean {
  return typeof window !== 'undefined' && 'Notification' in window;
}

export function getNotificationPermission(): NotificationPermission | 'unsupported' {
  if (!isNotificationSupported()) return 'unsupported';
  return Notification.permission;
}

export async function registerNotificationServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return null;
  }
  if (swRegistration) return swRegistration;
  if (swRegisterAttempted) return swRegistration;
  swRegisterAttempted = true;

  try {
    const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    swRegistration = reg;
    return reg;
  } catch {
    return null;
  }
}

export async function requestMobileNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (!isNotificationSupported()) return 'unsupported';
  await registerNotificationServiceWorker();

  if (Notification.permission === 'granted') {
    return 'granted';
  }
  if (Notification.permission === 'denied') {
    return 'denied';
  }
  try {
    const result = await Notification.requestPermission();
    return result;
  } catch {
    return Notification.permission;
  }
}

export async function showDeviceNotification(options: {
  title: string;
  body: string;
  tag?: string;
  data?: Record<string, any>;
  requireInteraction?: boolean;
}): Promise<boolean> {
  if (!isNotificationSupported() || Notification.permission !== 'granted') {
    return false;
  }

  const reg = swRegistration || (await registerNotificationServiceWorker());
  const notifOptions: NotificationOptions = {
    body: options.body,
    tag: options.tag || `elie-chat-${Date.now()}`,
    data: options.data || {},
    requireInteraction: Boolean(options.requireInteraction),
  };

  if (reg && 'showNotification' in reg) {
    try {
      await reg.showNotification(options.title, notifOptions);
      return true;
    } catch {
      // Fall through to standard Notification constructor
    }
  }

  try {
    const notif = new Notification(options.title, notifOptions);
    notif.onclick = () => {
      window.focus();
      notif.close();
    };
    return true;
  } catch {
    return false;
  }
}
