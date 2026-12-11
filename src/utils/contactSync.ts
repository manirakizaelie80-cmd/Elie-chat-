import {
  collection,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  onSnapshot,
  query,
  where,
  limit,
  arrayUnion,
  arrayRemove,
  deleteDoc,
} from 'firebase/firestore';
import {
  db,
  handleFirestoreError,
  isFirebaseSessionAuthenticated,
  isQuotaSaverActive,
  OperationType,
} from '../firebase';
import { User, ContactRequest, PublicUserProfile, UserPrivacySettings, Contact } from '../types';
import { normalizeUsername } from './auth';
import { computeUserLiveStatus } from './userSync';

const VERIFIED_BACKFILLS_KEY = 'elie_verified_contact_backfills_v1';
const verifiedBackfillIds: Set<string> = (() => {
  try {
    const raw = localStorage.getItem(VERIFIED_BACKFILLS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return new Set(parsed.slice(-200));
    }
  } catch {
    // ignore
  }
  return new Set<string>();
})();

function persistVerifiedBackfills() {
  try {
    localStorage.setItem(VERIFIED_BACKFILLS_KEY, JSON.stringify(Array.from(verifiedBackfillIds).slice(-200)));
  } catch {
    // ignore
  }
}

export async function searchUserByExactUsername(rawUsername: string): Promise<PublicUserProfile | null> {
  if (!isFirebaseSessionAuthenticated()) return null;
  const normalized = normalizeUsername(rawUsername);
  if (!normalized || normalized.length < 3) return null;

  try {
    const usernameDoc = await getDoc(doc(db, 'usernames', normalized));
    if (!usernameDoc.exists()) {
      return null;
    }

    const { uid } = usernameDoc.data() as { uid: string; username: string };
    if (!uid) return null;

    const userDoc = await getDoc(doc(db, 'users', uid));
    if (!userDoc.exists()) {
      return null;
    }

    const userData = userDoc.data() as User;

    return {
      id: userData.id,
      name: userData.name || normalized,
      username: userData.username || normalized,
      avatar: userData.avatar || '',
      customStatus: userData.customStatus,
    };
  } catch (error) {
    console.error('Error searching user by exact username:', error);
    return null;
  }
}

export async function sendContactRequest(params: {
  sender: User;
  targetUser: PublicUserProfile;
}): Promise<{ success: boolean; message: string }> {
  const { sender, targetUser } = params;

  if (!isFirebaseSessionAuthenticated(sender.id)) {
    return { success: false, message: 'Please sign in first to send contact requests.' };
  }

  if (sender.id === targetUser.id) {
    return { success: false, message: 'You cannot add yourself as a contact.' };
  }

  if (sender.contacts && sender.contacts.includes(targetUser.id)) {
    return { success: false, message: `${targetUser.name} is already in your contacts.` };
  }

  if (sender.blockedUserIds && sender.blockedUserIds.includes(targetUser.id)) {
    return { success: false, message: 'You have blocked this user. Unblock them first to send a request.' };
  }

  const requestId = `req_${sender.id}_${targetUser.id}`;
  const requestRef = doc(db, 'contact_requests', requestId);

  try {
    const existing = await getDoc(requestRef);
    if (existing.exists()) {
      const data = existing.data() as ContactRequest;
      if (data.status === 'pending') {
        return { success: false, message: 'Contact request already pending.' };
      }
    }

    const contactReq: ContactRequest = {
      id: requestId,
      senderId: sender.id,
      senderName: sender.name.slice(0, 100),
      senderUsername: (sender.username || '').slice(0, 50),
      senderAvatar: (sender.avatar || '').slice(0, 500000),
      receiverId: targetUser.id,
      receiverUsername: (targetUser.username || '').slice(0, 50),
      status: 'pending',
      createdAt: Date.now(),
    };

    await setDoc(requestRef, contactReq);

    const notifId = `notif_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    await setDoc(doc(db, 'notifications', notifId), {
      id: notifId,
      recipientId: targetUser.id,
      type: 'contact_request',
      title: 'New Contact Request',
      message: `@${sender.username || sender.name} wants to connect with you.`.slice(0, 300),
      targetId: sender.id,
      isGroup: false,
      senderId: sender.id,
      senderName: sender.name.slice(0, 100),
      read: false,
      createdAt: Date.now(),
    });

    return { success: true, message: `Contact request sent to @${targetUser.username}!` };
  } catch (error) {
    console.error('Failed to send contact request:', error);
    return { success: false, message: 'Failed to send contact request. Please try again.' };
  }
}

export function subscribeIncomingContactRequests(
  userId: string,
  onUpdate: (requests: ContactRequest[]) => void
): () => void {
  if (!userId || !isFirebaseSessionAuthenticated(userId) || isQuotaSaverActive()) {
    onUpdate([]);
    return () => {};
  }

  const q = query(
    collection(db, 'contact_requests'),
    where('receiverId', '==', userId),
    where('status', '==', 'pending'),
    limit(20)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const list: ContactRequest[] = [];
      snapshot.forEach((snap) => {
        list.push(snap.data() as ContactRequest);
      });
      onUpdate(list);
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, 'contact_requests');
    }
  );
}

export function subscribeSentContactRequests(
  userId: string,
  onUpdate: (requests: ContactRequest[]) => void
): () => void {
  if (!userId || !isFirebaseSessionAuthenticated(userId) || isQuotaSaverActive()) {
    onUpdate([]);
    return () => {};
  }

  const q = query(
    collection(db, 'contact_requests'),
    where('senderId', '==', userId),
    where('status', '==', 'pending'),
    limit(20)
  );

  return onSnapshot(
    q,
    (snapshot) => {
      const list: ContactRequest[] = [];
      snapshot.forEach((snap) => {
        list.push(snap.data() as ContactRequest);
      });
      onUpdate(list);
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, 'contact_requests');
    }
  );
}

export async function acceptContactRequest(request: ContactRequest): Promise<void> {
  if (!isFirebaseSessionAuthenticated(request.receiverId)) return;
  const requestRef = doc(db, 'contact_requests', request.id);
  const now = Date.now();

  try {
    await updateDoc(requestRef, {
      status: 'accepted',
      respondedAt: now,
    });

    // 1. Permanent contact document for receiver
    const receiverContactId = `${request.receiverId}_${request.senderId}`;
    await setDoc(doc(db, 'contacts', receiverContactId), {
      id: receiverContactId,
      userId: request.receiverId,
      contactId: request.senderId,
      contactName: (request.senderName || 'User').slice(0, 100),
      contactUsername: (request.senderUsername || '').slice(0, 50),
      contactAvatar: (request.senderAvatar || '').slice(0, 500000),
      status: 'active',
      createdAt: now,
      updatedAt: now,
    });

    // 2. Permanent bilateral contact document for sender
    const senderContactId = `${request.senderId}_${request.receiverId}`;
    await setDoc(doc(db, 'contacts', senderContactId), {
      id: senderContactId,
      userId: request.senderId,
      contactId: request.receiverId,
      contactName: (request.receiverUsername || 'User').slice(0, 100),
      contactUsername: (request.receiverUsername || '').slice(0, 50),
      status: 'active',
      createdAt: now,
      updatedAt: now,
    });

    // 3. Update ONLY current receiver's own private info doc (never write cross-user private PII)
    await setDoc(
      doc(db, 'users', request.receiverId, 'private', 'info'),
      {
        id: 'info',
        contacts: arrayUnion(request.senderId),
        updatedAt: now,
      },
      { merge: true }
    ).catch(() => {});

    // 4. Notify sender
    const notifId = `notif_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    await setDoc(doc(db, 'notifications', notifId), {
      id: notifId,
      recipientId: request.senderId,
      type: 'contact_accepted',
      title: 'Contact Request Accepted',
      message: `${request.receiverUsername ? `@${request.receiverUsername}` : 'Your contact'} accepted your connection request. You can now chat!`.slice(0, 300),
      targetId: request.receiverId,
      isGroup: false,
      senderId: request.receiverId,
      read: false,
      createdAt: Date.now(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `contact_requests/${request.id}`);
  }
}

export async function rejectContactRequest(requestId: string): Promise<void> {
  if (!isFirebaseSessionAuthenticated()) return;
  const requestRef = doc(db, 'contact_requests', requestId);
  try {
    await updateDoc(requestRef, {
      status: 'rejected',
      respondedAt: Date.now(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `contact_requests/${requestId}`);
  }
}

export async function removeContact(currentUserId: string, contactId: string): Promise<void> {
  if (!isFirebaseSessionAuthenticated(currentUserId)) return;
  try {
    await deleteDoc(doc(db, 'contacts', `${currentUserId}_${contactId}`)).catch(() => {});
    await deleteDoc(doc(db, 'contacts', `${contactId}_${currentUserId}`)).catch(() => {});

    await setDoc(
      doc(db, 'users', currentUserId, 'private', 'info'),
      {
        id: 'info',
        contacts: arrayRemove(contactId),
        updatedAt: Date.now(),
      },
      { merge: true }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${currentUserId}/private/info`);
  }
}

export async function blockUser(currentUserId: string, targetUserId: string): Promise<void> {
  if (!isFirebaseSessionAuthenticated(currentUserId)) return;
  try {
    await deleteDoc(doc(db, 'contacts', `${currentUserId}_${targetUserId}`)).catch(() => {});
    await deleteDoc(doc(db, 'contacts', `${targetUserId}_${currentUserId}`)).catch(() => {});

    await setDoc(
      doc(db, 'users', currentUserId, 'private', 'info'),
      {
        id: 'info',
        blockedUserIds: arrayUnion(targetUserId),
        contacts: arrayRemove(targetUserId),
        updatedAt: Date.now(),
      },
      { merge: true }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${currentUserId}/private/info`);
  }
}

export async function unblockUser(currentUserId: string, targetUserId: string): Promise<void> {
  if (!isFirebaseSessionAuthenticated(currentUserId)) return;
  try {
    await setDoc(
      doc(db, 'users', currentUserId, 'private', 'info'),
      {
        id: 'info',
        blockedUserIds: arrayRemove(targetUserId),
        updatedAt: Date.now(),
      },
      { merge: true }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${currentUserId}/private/info`);
  }
}

export async function updatePrivacySettings(
  userId: string,
  settings: UserPrivacySettings
): Promise<void> {
  if (!isFirebaseSessionAuthenticated(userId)) return;
  try {
    await setDoc(
      doc(db, 'users', userId, 'private', 'info'),
      {
        id: 'info',
        privacySettings: settings,
        updatedAt: Date.now(),
      },
      { merge: true }
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${userId}/private/info`);
  }
}

const CACHED_CONTACTS_PREFIX = 'elie_cached_contacts_v1_';
const CONTACT_REFRESH_TTL_MS = 10 * 60 * 1000; // Refresh approved contact profiles at most every 10 minutes

function getCachedContacts(userId: string): { users: User[]; fetchedAt: number } {
  try {
    const raw = localStorage.getItem(`${CACHED_CONTACTS_PREFIX}${userId}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.users)) {
        return { users: parsed.users, fetchedAt: Number(parsed.fetchedAt || 0) };
      }
    }
  } catch {
    // ignore
  }
  return { users: [], fetchedAt: 0 };
}

function setCachedContacts(userId: string, users: User[], fetchedAt: number) {
  try {
    const compact = users.slice(0, 60).map((u) => ({
      ...u,
      avatar: u.avatar?.startsWith('data:') && u.avatar.length > 4096 ? '' : u.avatar,
    }));
    localStorage.setItem(
      `${CACHED_CONTACTS_PREFIX}${userId}`,
      JSON.stringify({ users: compact, fetchedAt })
    );
  } catch {
    // ignore
  }
}

export function subscribeUserContactsRealtime(
  currentUserId: string,
  callback: (contacts: User[]) => void
): () => void;
export function subscribeUserContactsRealtime(
  currentUserId: string,
  legacyContactIds: string[],
  callback: (contacts: User[]) => void
): () => void;
export function subscribeUserContactsRealtime(
  currentUserId: string,
  arg2: string[] | ((contacts: User[]) => void),
  arg3?: (contacts: User[]) => void
): () => void {
  const onUpdate: (contacts: User[]) => void =
    typeof arg3 === 'function' ? arg3 : typeof arg2 === 'function' ? arg2 : () => {};
  const legacyContactIds: string[] = Array.isArray(arg2) ? arg2 : [];

  if (!currentUserId) {
    onUpdate([]);
    return () => {};
  }

  let cancelled = false;
  const cached = getCachedContacts(currentUserId);
  const contactsMap = new Map<string, User>();
  for (const u of cached.users) {
    if (u?.id && u.id !== currentUserId) {
      contactsMap.set(u.id, u);
    }
  }
  if (contactsMap.size > 0) {
    onUpdate(Array.from(contactsMap.values()));
  }

  if (!isFirebaseSessionAuthenticated(currentUserId) || isQuotaSaverActive()) {
    return () => {
      cancelled = true;
    };
  }

  const emitContacts = (fetchedAt?: number) => {
    if (cancelled) return;
    const list = Array.from(contactsMap.values());
    if (fetchedAt) {
      setCachedContacts(currentUserId, list, fetchedAt);
    }
    onUpdate(list);
  };

  let lastBatchFetchAt = cached.fetchedAt;
  const fetchApprovedContactProfiles = async (ids: string[], forceIds: string[] = []) => {
    if (cancelled || ids.length === 0 || isQuotaSaverActive()) return;
    const now = Date.now();
    const isFresh = now - lastBatchFetchAt < CONTACT_REFRESH_TTL_MS;
    const targetIds = isFresh ? forceIds : ids;
    if (targetIds.length === 0) return;

    lastBatchFetchAt = now;
    try {
      // Fetch individual approved user docs by ID (strictly obeys allow list: if false on /users)
      await Promise.all(
        targetIds.slice(0, 40).map(async (uid) => {
          if (cancelled || !uid || uid === currentUserId) return;
          const docSnap = await getDoc(doc(db, 'users', uid));
          if (!docSnap.exists()) return;
          const d = docSnap.data() as User;
          if (!d?.id) return;
          const lastActiveTime = typeof d.lastActive === 'number' ? d.lastActive : 0;
          const lastSeenTime = typeof d.lastSeen === 'number' ? d.lastSeen : lastActiveTime;
          const rawUser: User = {
            ...d,
            lastActive: lastActiveTime,
            lastSeen: lastSeenTime,
          };
          const live = computeUserLiveStatus(rawUser, now);
          contactsMap.set(d.id, {
            ...rawUser,
            status: live.status,
          });
        })
      );
      emitContacts(now);
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, 'users');
    }
  };

  const contactsQuery = query(
    collection(db, 'contacts'),
    where('userId', '==', currentUserId),
    where('status', '==', 'active'),
    limit(40)
  );

  let backfillExecuted = false;

  const unsubContactsColl = onSnapshot(
    contactsQuery,
    (snapshot) => {
      const currentIds = new Set<string>();
      const missingProfiles: string[] = [];

      snapshot.forEach((snap) => {
        const c = snap.data() as Contact;
        if (c.contactId && c.contactId !== currentUserId) {
          currentIds.add(c.contactId);
          verifiedBackfillIds.add(`${currentUserId}_${c.contactId}`);
          if (!contactsMap.has(c.contactId)) {
            missingProfiles.push(c.contactId);
            contactsMap.set(c.contactId, {
              id: c.contactId,
              name: c.contactName || c.contactUsername || 'Contact',
              username: c.contactUsername || '',
              avatar: c.contactAvatar || '',
              status: 'offline',
              lastActive: 0,
            });
          }
        }
      });

      for (const legacyId of legacyContactIds) {
        if (legacyId && legacyId !== currentUserId) {
          currentIds.add(legacyId);
          if (!contactsMap.has(legacyId)) {
            missingProfiles.push(legacyId);
          }
        }
      }

      for (const existingId of Array.from(contactsMap.keys())) {
        if (!currentIds.has(existingId)) {
          contactsMap.delete(existingId);
        }
      }

      if (!backfillExecuted && legacyContactIds.length > 0 && !isQuotaSaverActive()) {
        backfillExecuted = true;
        legacyContactIds.forEach((contactId) => {
          if (!contactId || contactId === currentUserId) return;
          const permanentId = `${currentUserId}_${contactId}`;
          if (!verifiedBackfillIds.has(permanentId)) {
            verifiedBackfillIds.add(permanentId);
            persistVerifiedBackfills();
            getDoc(doc(db, 'contacts', permanentId))
              .then((permSnap) => {
                if (!permSnap.exists()) {
                  setDoc(doc(db, 'contacts', permanentId), {
                    id: permanentId,
                    userId: currentUserId,
                    contactId,
                    status: 'active',
                    createdAt: Date.now(),
                    updatedAt: Date.now(),
                  }).catch(() => {});
                }
              })
              .catch(() => {});
          }
        });
      }

      emitContacts();
      fetchApprovedContactProfiles(Array.from(currentIds), missingProfiles).catch(() => {});
    },
    (err) => {
      handleFirestoreError(err, OperationType.LIST, 'contacts');
    }
  );

  return () => {
    cancelled = true;
    unsubContactsColl();
  };
}
