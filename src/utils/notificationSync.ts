import {
  collection,
  doc,
  setDoc,
  updateDoc,
  onSnapshot,
  query,
  where,
  limit,
  getDocs,
  writeBatch,
} from 'firebase/firestore';
import {
  db,
  handleFirestoreError,
  isFirebaseSessionAuthenticated,
  isQuotaSaverActive,
  OperationType,
} from '../firebase';
import { InAppNotification } from '../types';

const NOTIFS_CACHE_PREFIX = 'elie_cached_notifs_v1_';

function getCachedNotifications(userId: string): InAppNotification[] {
  try {
    const raw = localStorage.getItem(`${NOTIFS_CACHE_PREFIX}${userId}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore
  }
  return [];
}

function setCachedNotifications(userId: string, list: InAppNotification[]) {
  try {
    localStorage.setItem(`${NOTIFS_CACHE_PREFIX}${userId}`, JSON.stringify(list.slice(0, 20)));
  } catch {
    // ignore
  }
}

export async function createInAppNotification(params: {
  recipientId: string;
  type: InAppNotification['type'];
  title: string;
  message: string;
  targetId?: string;
  isGroup?: boolean;
  senderId?: string;
  senderName?: string;
}): Promise<void> {
  if (!isFirebaseSessionAuthenticated() || isQuotaSaverActive()) return;
  const notifId = `notif_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
  const notifRef = doc(db, 'notifications', notifId);

  const notif: Record<string, any> = {
    id: notifId,
    recipientId: params.recipientId,
    type: params.type,
    title: params.title.slice(0, 100),
    message: params.message.slice(0, 300),
    read: false,
    createdAt: Date.now(),
  };
  if (params.targetId) notif.targetId = params.targetId;
  if (params.isGroup !== undefined) notif.isGroup = params.isGroup;
  if (params.senderId) notif.senderId = params.senderId;
  if (params.senderName) notif.senderName = params.senderName.slice(0, 100);

  try {
    await setDoc(notifRef, notif);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `notifications/${notifId}`);
  }
}

export function subscribeUserNotifications(
  userId: string,
  callback: (notifications: InAppNotification[]) => void
): () => void {
  if (!userId) {
    callback([]);
    return () => {};
  }

  const cached = getCachedNotifications(userId);
  if (cached.length > 0) {
    callback(cached);
  }

  if (!isFirebaseSessionAuthenticated(userId) || isQuotaSaverActive()) {
    return () => {};
  }

  const q = query(
    collection(db, 'notifications'),
    where('recipientId', '==', userId),
    limit(20)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const list: InAppNotification[] = [];
      snapshot.forEach((d) => {
        list.push(d.data() as InAppNotification);
      });
      list.sort((a, b) => b.createdAt - a.createdAt);
      setCachedNotifications(userId, list);
      callback(list);
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, 'notifications');
    }
  );
}

export async function markNotificationAsRead(notificationId: string): Promise<void> {
  if (!isFirebaseSessionAuthenticated() || isQuotaSaverActive()) return;
  const ref = doc(db, 'notifications', notificationId);
  try {
    await updateDoc(ref, {
      read: true,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `notifications/${notificationId}`);
  }
}

export async function markAllNotificationsAsRead(userId: string): Promise<void> {
  if (!userId || !isFirebaseSessionAuthenticated(userId) || isQuotaSaverActive()) return;
  try {
    const q = query(
      collection(db, 'notifications'),
      where('recipientId', '==', userId),
      where('read', '==', false),
      limit(20)
    );

    const snap = await getDocs(q);
    if (snap.empty) return;

    const batch = writeBatch(db);
    snap.docs.forEach((d) => {
      batch.update(d.ref, { read: true });
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, 'notifications/batch-read');
  }
}
