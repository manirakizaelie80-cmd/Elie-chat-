import { doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';
import {
  db,
  handleFirestoreError,
  isFirebaseSessionAuthenticated,
  isQuotaSaverActive,
  OperationType,
} from '../firebase';
import { User } from '../types';

const lastPublicSigByUser = new Map<string, string>();
const lastPrivateSigByUser = new Map<string, string>();
const lastPresenceWriteAtByUser = new Map<string, number>();
const HEARTBEAT_MIN_GAP_MS = 900_000; // 15 minutes between Firestore heartbeats to maximize daily write quota

function getStoredSig(cache: Map<string, string>, storagePrefix: string, userId: string): string | undefined {
  const mem = cache.get(userId);
  if (mem !== undefined) return mem;
  try {
    const raw = localStorage.getItem(`${storagePrefix}${userId}`);
    if (raw) {
      cache.set(userId, raw);
      return raw;
    }
  } catch {
    // ignore
  }
  return undefined;
}

function getStoredWriteAt(userId: string): number {
  const mem = lastPresenceWriteAtByUser.get(userId);
  if (mem !== undefined) return mem;
  try {
    const raw = Number(localStorage.getItem(`elie_user_write_ts_v2_${userId}`) || 0);
    if (Number.isFinite(raw) && raw > 0) {
      lastPresenceWriteAtByUser.set(userId, raw);
      return raw;
    }
  } catch {
    // ignore
  }
  return 0;
}

function recordPublicWrite(userId: string, sig: string, now: number) {
  lastPublicSigByUser.set(userId, sig);
  lastPresenceWriteAtByUser.set(userId, now);
  try {
    localStorage.setItem(`elie_user_pub_sig_v2_${userId}`, sig);
    localStorage.setItem(`elie_user_write_ts_v2_${userId}`, String(now));
  } catch {
    // ignore
  }
}

function recordPrivateWrite(userId: string, sig: string) {
  lastPrivateSigByUser.set(userId, sig);
  try {
    localStorage.setItem(`elie_user_priv_sig_v2_${userId}`, sig);
  } catch {
    // ignore
  }
}

function sanitizeAvatarForUserDoc(avatar?: string): string | undefined {
  if (!avatar) return undefined;
  // Never store giant base64 avatar copies in users/{id}; Storage CDN URLs stay small
  if (avatar.startsWith('data:') && avatar.length > 8192) {
    return undefined;
  }
  return avatar.slice(0, 500000);
}

function computePublicSignature(user: User, peerId?: string): string {
  return JSON.stringify({
    name: user.name || '',
    username: user.username || '',
    avatar: sanitizeAvatarForUserDoc(user.avatar) || '',
    status: user.status || 'online',
    customStatus: user.customStatus || '',
    peerId: peerId || user.peerId || '',
  });
}

function computePrivateSignature(user: User): string {
  return JSON.stringify({
    email: user.email || '',
    contacts: (user.contacts || []).slice(0, 200),
    blockedUserIds: (user.blockedUserIds || []).slice(0, 200),
    privacySettings: user.privacySettings || null,
    readReceiptsEnabled: user.readReceiptsEnabled ?? true,
    location: user.location || null,
  });
}

export async function loadPrivateUserInfo(userId: string): Promise<Partial<User> | null> {
  if (!isFirebaseSessionAuthenticated(userId) || isQuotaSaverActive()) return null;
  const path = `users/${userId}/private/info`;
  try {
    const snap = await getDoc(doc(db, 'users', userId, 'private', 'info'));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      email: typeof d.email === 'string' ? d.email : undefined,
      readReceiptsEnabled: typeof d.readReceiptsEnabled === 'boolean' ? d.readReceiptsEnabled : undefined,
      contacts: Array.isArray(d.contacts) ? d.contacts : undefined,
      blockedUserIds: Array.isArray(d.blockedUserIds) ? d.blockedUserIds : undefined,
      privacySettings: d.privacySettings || undefined,
      location: d.location || undefined,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
    return null;
  }
}

export async function saveUserRealtime(
  user: User,
  peerId?: string,
  options?: { forceFullProfile?: boolean; isHeartbeat?: boolean }
): Promise<void> {
  if (!user || !user.id) return;
  if (!isFirebaseSessionAuthenticated(user.id)) return;
  if (isQuotaSaverActive()) return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;

  const now = Date.now();
  const pubPath = `users/${user.id}`;
  const privPath = `users/${user.id}/private/info`;
  const isOffline = user.status === 'offline';
  const pubSig = computePublicSignature(user, peerId);
  const privSig = computePrivateSignature(user);
  const prevPubSig = getStoredSig(lastPublicSigByUser, 'elie_user_pub_sig_v2_', user.id);
  const prevPrivSig = getStoredSig(lastPrivateSigByUser, 'elie_user_priv_sig_v2_', user.id);
  const prevWriteAt = getStoredWriteAt(user.id);

  // Skip Firestore offline write when closing tab if a recent presence write exists
  if (isOffline && !options?.forceFullProfile) {
    if (now - prevWriteAt < HEARTBEAT_MIN_GAP_MS) {
      return;
    }
    try {
      recordPublicWrite(user.id, pubSig, now);
      await updateDoc(doc(db, 'users', user.id), {
        status: 'offline',
        lastSeen: now,
      });
    } catch {
      // ignore unload failure
    }
    return;
  }

  // Throttle repetitive no-op heartbeats (every 15 minutes, 2 fields only)
  if (!options?.forceFullProfile && prevPubSig === pubSig) {
    if (now - prevWriteAt >= HEARTBEAT_MIN_GAP_MS) {
      try {
        recordPublicWrite(user.id, pubSig, now);
        await updateDoc(doc(db, 'users', user.id), {
          status: user.status || 'online',
          lastActive: now,
        });
      } catch (err: any) {
        if (err?.code !== 'not-found') {
          handleFirestoreError(err, OperationType.WRITE, pubPath);
        }
      }
    }
  } else {
    // Public non-PII profile document ONLY (strictly no email/location/contacts/privacySettings)
    try {
      const publicData: Record<string, any> = {
        id: user.id,
        name: user.name.slice(0, 100),
        status: user.status || 'online',
        lastActive: now,
      };
      if (isOffline) {
        publicData.lastSeen = now;
      } else if (user.lastSeen) {
        publicData.lastSeen = user.lastSeen;
      }
      const compactAvatar = sanitizeAvatarForUserDoc(user.avatar);
      if (compactAvatar) publicData.avatar = compactAvatar;
      if (user.username) publicData.username = user.username.slice(0, 50);
      if (user.customStatus !== undefined) publicData.customStatus = user.customStatus.slice(0, 150);
      if (peerId) publicData.peerId = peerId.slice(0, 150);
      if (!prevPubSig && user.createdAt) {
        publicData.createdAt = user.createdAt;
      }

      recordPublicWrite(user.id, pubSig, now);
      await setDoc(doc(db, 'users', user.id), publicData, { merge: true });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, pubPath);
    }
  }

  // Owner-only PII subcollection (email, location, contacts, blockedUserIds, privacySettings)
  if (options?.forceFullProfile || prevPrivSig !== privSig) {
    try {
      const privateData: Record<string, any> = {
        id: 'info',
        updatedAt: now,
      };
      if (user.email) privateData.email = user.email.slice(0, 150);
      if (Array.isArray(user.contacts)) privateData.contacts = user.contacts.slice(0, 200);
      if (Array.isArray(user.blockedUserIds)) privateData.blockedUserIds = user.blockedUserIds.slice(0, 200);
      if (user.privacySettings) privateData.privacySettings = user.privacySettings;
      if (user.readReceiptsEnabled !== undefined) privateData.readReceiptsEnabled = user.readReceiptsEnabled;
      if (user.location) {
        privateData.location = {
          city: user.location.city,
          country: user.location.country,
          flag: user.location.flag,
          timezone: user.location.timezone,
          lat: user.location.lat,
          lng: user.location.lng,
        };
      }

      recordPrivateWrite(user.id, privSig);
      await setDoc(doc(db, 'users', user.id, 'private', 'info'), privateData, { merge: true });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, privPath);
    }
  }
}

/**
 * Computes a user's live presence status automatically based on their lastActive timestamp.
 */
export function computeUserLiveStatus(
  user: User,
  now: number = Date.now()
): { status: User['status']; isOnline: boolean } {
  if (user.privacySettings?.showOnlineStatus === 'nobody' || user.privacySettings?.showOnlineStatus === false) {
    return { status: 'offline', isOnline: false };
  }

  if (user.status === 'in-call') {
    return { status: 'in-call', isOnline: true };
  }

  if (user.status === 'offline') {
    return { status: 'offline', isOnline: false };
  }

  const lastActive =
    typeof user.lastActive === 'number'
      ? user.lastActive
      : typeof user.lastSeen === 'number'
      ? user.lastSeen
      : 0;
  if (!lastActive) {
    return { status: 'offline', isOnline: false };
  }

  const diffMs = now - lastActive;

  // Active within 18 minutes (covering 15-min heartbeat + jitter)
  if (diffMs < 1_080_000) {
    if (user.status === 'busy') return { status: 'busy', isOnline: true };
    if (user.status === 'away') return { status: 'away', isOnline: true };
    return { status: 'online', isOnline: true };
  }

  if (diffMs < 1_500_000) {
    return { status: 'away', isOnline: true };
  }

  return { status: 'offline', isOnline: false };
}

export function subscribeUsersRealtime(_onUsersUpdate: (users: User[]) => void): () => void {
  // Blanket directory listing disabled for Zero-Trust privacy; approved contacts load via contactSync
  return () => {};
}

export function countOnlineUsers(users: User[], now: number = Date.now()): number {
  const onlineUserIds = new Set<string>();
  for (const u of users) {
    const live = computeUserLiveStatus(u, now);
    if (live.isOnline) {
      onlineUserIds.add(u.id);
    }
  }
  return onlineUserIds.size;
}

export function formatLastSeen(lastActiveOrSeen?: number, now: number = Date.now()): string {
  if (!lastActiveOrSeen) return 'Offline';
  const diffSec = Math.max(0, Math.floor((now - lastActiveOrSeen) / 1000));
  if (diffSec < 40) return 'Active just now';
  if (diffSec < 90) return 'Active now';
  if (diffSec < 180) return 'Last seen just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `Last seen ${diffMin}m ago`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `Last seen ${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return 'Last seen yesterday';
  if (diffDays < 7) return `Last seen ${diffDays}d ago`;
  return new Date(lastActiveOrSeen).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function formatRelativeTime(timestamp?: number, now: number = Date.now()): string {
  if (!timestamp) return '';
  const diff = Math.max(0, now - timestamp);
  if (diff < 30000) return 'Just now';
  if (diff < 60000) return '1m';
  if (diff < 3600000) return `${Math.floor(diff / 60000)}m`;
  if (diff < 86400000) return `${Math.floor(diff / 3600000)}h`;
  if (diff < 172800000) return '1d';
  return new Date(timestamp).toLocaleDateString(undefined, { month: 'numeric', day: 'numeric' });
}
