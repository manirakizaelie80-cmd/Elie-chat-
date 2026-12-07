import { collection, doc, setDoc, updateDoc, onSnapshot } from 'firebase/firestore';
import { db, handleFirestoreError, isQuotaSaverActive, OperationType } from '../firebase';
import { User } from '../types';

const lastProfileSignatureByUser = new Map<string, string>();
const lastPresenceWriteAtByUser = new Map<string, number>();
const HEARTBEAT_MIN_GAP_MS = 160_000;

function computeProfileSignature(user: User, peerId?: string): string {
  return JSON.stringify({
    name: user.name || '',
    username: user.username || '',
    avatar: user.avatar || '',
    email: user.email || '',
    status: user.status || 'online',
    customStatus: user.customStatus || '',
    peerId: peerId || user.peerId || '',
    contacts: user.contacts || [],
    blockedUserIds: user.blockedUserIds || [],
    privacySettings: user.privacySettings || null,
    readReceiptsEnabled: user.readReceiptsEnabled,
    location: user.location || null,
  });
}

export async function saveUserRealtime(
  user: User,
  peerId?: string,
  options?: { forceFullProfile?: boolean; isHeartbeat?: boolean }
): Promise<void> {
  if (!user || !user.id) return;
  if (isQuotaSaverActive()) return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;

  const now = Date.now();
  const path = `users/${user.id}`;
  const isOffline = user.status === 'offline';
  const profileSig = computeProfileSignature(user, peerId);
  const prevSig = lastProfileSignatureByUser.get(user.id);
  const prevWriteAt = lastPresenceWriteAtByUser.get(user.id) || 0;

  // Throttle repetitive no-op writes when profile fields & status haven't changed
  if (!options?.forceFullProfile && prevSig === profileSig && !isOffline) {
    if (now - prevWriteAt < (options?.isHeartbeat ? HEARTBEAT_MIN_GAP_MS : 45_000)) {
      return;
    }

    // Minimal heartbeat write (2 fields only) avoids rewriting big avatars/arrays & pushes minimal update units
    try {
      lastPresenceWriteAtByUser.set(user.id, now);
      await updateDoc(doc(db, 'users', user.id), {
        status: user.status || 'online',
        lastActive: now,
      });
      return;
    } catch (err: any) {
      // Fall through to full upsert only if the user document does not exist yet
      if (err?.code !== 'not-found') {
        handleFirestoreError(err, OperationType.WRITE, path);
        return;
      }
    }
  }

  try {
    const data: Record<string, any> = {
      id: user.id,
      name: user.name,
      status: user.status || 'online',
      lastActive: now,
    };

    if (isOffline) {
      data.lastSeen = now;
    } else if (user.lastSeen) {
      data.lastSeen = user.lastSeen;
    }

    if (user.avatar) data.avatar = user.avatar;
    if (user.email) data.email = user.email;
    if (user.username) data.username = user.username;
    if (user.customStatus !== undefined) data.customStatus = user.customStatus;
    if (peerId) data.peerId = peerId;
    if (Array.isArray(user.contacts) && user.contacts.length > 0) data.contacts = user.contacts;
    if (Array.isArray(user.blockedUserIds) && user.blockedUserIds.length > 0) data.blockedUserIds = user.blockedUserIds;
    if (user.privacySettings) data.privacySettings = user.privacySettings;
    if (user.readReceiptsEnabled !== undefined) data.readReceiptsEnabled = user.readReceiptsEnabled;
    if (user.createdAt) data.createdAt = user.createdAt;
    if (user.location) {
      data.location = {
        city: user.location.city,
        country: user.location.country,
        flag: user.location.flag,
        timezone: user.location.timezone,
        lat: user.location.lat,
        lng: user.location.lng,
      };
    }

    lastProfileSignatureByUser.set(user.id, profileSig);
    lastPresenceWriteAtByUser.set(user.id, now);

    await setDoc(doc(db, 'users', user.id), data, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

/**
 * Computes a user's live presence status automatically based on their lastActive timestamp.
 * Relaxed 180s heartbeat window minimizes Firestore write units while PeerMesh handles instant updates.
 */
export function computeUserLiveStatus(
  user: User,
  now: number = Date.now()
): { status: User['status']; isOnline: boolean } {
  if (user.privacySettings?.showOnlineStatus === 'nobody') {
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

  // Active within 260 seconds (~4.3 minutes, covering relaxed 180s heartbeat + network jitter)
  if (diffMs < 260_000) {
    if (user.status === 'busy') return { status: 'busy', isOnline: true };
    if (user.status === 'away') return { status: 'away', isOnline: true };
    return { status: 'online', isOnline: true };
  }

  // Idle / backgrounded: between 260s and 420s
  if (diffMs < 420_000) {
    return { status: 'away', isOnline: true };
  }

  // Inactive / disconnected: past 420 seconds
  return { status: 'offline', isOnline: false };
}

export function subscribeUsersRealtime(onUsersUpdate: (users: User[]) => void): () => void {
  const path = 'users';
  try {
    const usersCol = collection(db, path);
    const unsubscribe = onSnapshot(
      usersCol,
      (snapshot) => {
        const usersList: User[] = [];
        const now = Date.now();

        snapshot.forEach((docSnap) => {
          const d = docSnap.data();
          if (d && d.id && d.name) {
            const rawUser: User = {
              id: d.id,
              name: d.name,
              username: d.username,
              avatar: d.avatar || '',
              email: d.email,
              status: d.status || 'online',
              customStatus: d.customStatus,
              location: d.location,
              peerId: d.peerId,
              contacts: Array.isArray(d.contacts) ? d.contacts : [],
              blockedUserIds: Array.isArray(d.blockedUserIds) ? d.blockedUserIds : [],
              privacySettings: d.privacySettings,
              readReceiptsEnabled: d.readReceiptsEnabled,
              createdAt: d.createdAt,
              lastActive: typeof d.lastActive === 'number' ? d.lastActive : 0,
              lastSeen:
                typeof d.lastSeen === 'number'
                  ? d.lastSeen
                  : typeof d.lastActive === 'number'
                  ? d.lastActive
                  : 0,
            };

            const live = computeUserLiveStatus(rawUser, now);

            usersList.push({
              ...rawUser,
              status: live.status,
            });
          }
        });

        onUsersUpdate(usersList);
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, path);
      }
    );
    return unsubscribe;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
    return () => {};
  }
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
