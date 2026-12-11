import {
  collection,
  doc,
  setDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  query,
  where,
  limit,
  arrayUnion,
  writeBatch,
} from 'firebase/firestore';
import {
  db,
  handleFirestoreError,
  isFirebaseSessionAuthenticated,
  isQuotaSaverActive,
  OperationType,
} from '../firebase';
import { Message } from '../types';

const PROCESSED_DELIVERY_KEY = 'elie_processed_delivery_ids_v1';
const PROCESSED_READ_KEY = 'elie_processed_read_ids_v1';
const GROUP_LAST_READ_KEY = 'elie_group_last_read_v1';
const CONV_CACHE_PREFIX = 'elie_conv_msgs_v1_';
const RECENT_MSGS_CACHE_KEY = 'elie_recent_msgs_cache_v1';

function loadIdSet(key: string): Set<string> {
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) return new Set(arr.slice(-400));
    }
  } catch {
    // ignore
  }
  return new Set<string>();
}

function persistIdSet(key: string, set: Set<string>) {
  try {
    const arr = Array.from(set).slice(-400);
    localStorage.setItem(key, JSON.stringify(arr));
  } catch {
    // ignore quota/storage errors
  }
}

const processedDeliveryIds = loadIdSet(PROCESSED_DELIVERY_KEY);
const processedReadIds = loadIdSet(PROCESSED_READ_KEY);

export function getGroupLastReadMap(): Record<string, number> {
  try {
    const raw = localStorage.getItem(GROUP_LAST_READ_KEY);
    if (raw) return JSON.parse(raw) || {};
  } catch {
    // ignore
  }
  return {};
}

export function markGroupRoomReadLocally(roomId: string, timestamp: number = Date.now()) {
  if (!roomId) return;
  try {
    const map = getGroupLastReadMap();
    if ((map[roomId] || 0) < timestamp) {
      map[roomId] = timestamp;
      localStorage.setItem(GROUP_LAST_READ_KEY, JSON.stringify(map));
    }
  } catch {
    // ignore
  }
}

export function getCachedConversationMessages(conversationId: string): Message[] {
  try {
    const raw = localStorage.getItem(`${CONV_CACHE_PREFIX}${conversationId}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore
  }
  return [];
}

function cacheConversationMessages(conversationId: string, msgs: Message[]) {
  try {
    const compact = msgs.slice(-30).map((m) => ({
      ...m,
      senderAvatar: m.senderAvatar?.startsWith('data:') && m.senderAvatar.length > 2048 ? '' : m.senderAvatar,
      voiceAudio: m.voiceAudio?.startsWith('data:') && m.voiceAudio.length > 60000 ? undefined : m.voiceAudio,
      mediaUrl: m.mediaUrl?.startsWith('data:') && m.mediaUrl.length > 60000 ? undefined : m.mediaUrl,
    }));
    localStorage.setItem(`${CONV_CACHE_PREFIX}${conversationId}`, JSON.stringify(compact));
  } catch {
    // ignore
  }
}

export function getCachedRecentMessages(): Message[] {
  try {
    const raw = localStorage.getItem(RECENT_MSGS_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore
  }
  return [];
}

function cacheRecentMessages(msgs: Message[]) {
  try {
    const compact = msgs.slice(-25).map((m) => ({
      ...m,
      senderAvatar: m.senderAvatar?.startsWith('data:') && m.senderAvatar.length > 2048 ? '' : m.senderAvatar,
      voiceAudio: m.voiceAudio?.startsWith('data:') ? undefined : m.voiceAudio,
      mediaUrl: m.mediaUrl?.startsWith('data:') ? undefined : m.mediaUrl,
    }));
    localStorage.setItem(RECENT_MSGS_CACHE_KEY, JSON.stringify(compact));
  } catch {
    // ignore
  }
}

export function getConversationId(currentUserId: string, targetId: string, isGroup: boolean): string {
  if (isGroup) {
    return `room__${targetId}`;
  }
  return [currentUserId, targetId].sort().join('__');
}

function sanitizeAvatarForMessageDoc(avatar?: string): string | undefined {
  if (!avatar) return undefined;
  if (avatar.startsWith('data:') && avatar.length > 2048) {
    return undefined;
  }
  return avatar.slice(0, 1000);
}

function mapDocToMessage(d: Record<string, any>): Message {
  return {
    id: d.id,
    conversationId: d.conversationId || '',
    targetId: d.targetId || '',
    isGroup: Boolean(d.isGroup),
    senderId: d.senderId,
    senderName: d.senderName,
    senderAvatar: d.senderAvatar || '',
    text: d.text || '',
    mediaUrl: d.mediaUrl,
    mediaType: d.mediaType,
    fileName: d.fileName,
    fileSize: typeof d.fileSize === 'number' ? d.fileSize : undefined,
    storagePath: d.storagePath,
    mimeType: d.mimeType,
    voiceAudio: d.voiceAudio,
    voiceDuration: d.voiceDuration,
    reactions: d.reactions || {},
    replyTo: d.replyTo,
    status: d.status || 'sent',
    readBy: Array.isArray(d.readBy) ? d.readBy : [],
    readAt: typeof d.readAt === 'number' ? d.readAt : undefined,
    timestamp: typeof d.timestamp === 'number' ? d.timestamp : Date.now(),
  };
}

export async function saveMessageRealtime(
  message: Message,
  options?: { isPrivateRoom?: boolean; roomMemberIds?: string[] }
): Promise<void> {
  if (!isFirebaseSessionAuthenticated(message.senderId)) return;
  if (isQuotaSaverActive()) return;
  const path = `messages/${message.id}`;
  try {
    const isPrivateRoom = Boolean(options?.isPrivateRoom);
    const participantIds = message.isGroup
      ? isPrivateRoom
        ? Array.from(new Set([message.senderId, ...(options?.roomMemberIds || [])])).slice(0, 100)
        : []
      : Array.from(new Set([message.senderId, message.targetId]));

    const data: Record<string, any> = {
      id: message.id,
      conversationId: message.conversationId.slice(0, 150),
      targetId: message.targetId,
      isGroup: Boolean(message.isGroup),
      isPrivateRoom,
      participantIds,
      senderId: message.senderId,
      senderName: message.senderName.slice(0, 100),
      status: (message.status === 'sending' ? 'sent' : message.status) || 'sent',
      timestamp: message.timestamp || Date.now(),
    };

    const compactAvatar = sanitizeAvatarForMessageDoc(message.senderAvatar);
    if (compactAvatar) data.senderAvatar = compactAvatar;
    if (message.text !== undefined) data.text = message.text.slice(0, 5000);

    const hasVoiceDataUrl = Boolean(message.voiceAudio?.startsWith('data:'));
    if (message.mediaUrl && !(hasVoiceDataUrl && message.mediaUrl === message.voiceAudio)) {
      if (!message.mediaUrl.startsWith('blob:')) {
        data.mediaUrl = message.mediaUrl.slice(0, 1000000);
      }
    }
    if (message.mediaType) data.mediaType = message.mediaType;
    if (message.fileName) data.fileName = message.fileName.slice(0, 256);
    if (message.fileSize !== undefined) data.fileSize = Math.max(0, Number(message.fileSize) || 0);
    if (message.storagePath) data.storagePath = message.storagePath.slice(0, 500);
    if (message.mimeType) data.mimeType = message.mimeType.slice(0, 150);
    if (message.voiceAudio && !message.voiceAudio.startsWith('blob:')) {
      data.voiceAudio = message.voiceAudio.slice(0, 1000000);
    }
    if (message.voiceDuration !== undefined) data.voiceDuration = Math.max(0, Number(message.voiceDuration) || 0);
    if (message.replyTo) data.replyTo = message.replyTo;
    if (message.reactions) data.reactions = message.reactions;
    if (message.readBy) data.readBy = message.readBy.slice(0, 100);
    if (message.readAt) data.readAt = message.readAt;

    await setDoc(doc(db, 'messages', message.id), data, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeConversationMessages(
  conversationId: string,
  onMessagesUpdate: (messages: Message[]) => void,
  messageLimit: number = 20,
  options?: { isGroup?: boolean; isPrivateRoom?: boolean; currentUserId?: string }
): () => void {
  const cached = getCachedConversationMessages(conversationId);
  if (cached.length > 0) {
    onMessagesUpdate(cached);
  }

  const uid = options?.currentUserId;
  if (!isFirebaseSessionAuthenticated(uid) || isQuotaSaverActive()) {
    return () => {};
  }

  const path = 'messages';
  try {
    // Scoped queries satisfying allow list security constraints
    const q = options?.isGroup && !options?.isPrivateRoom
      ? query(
          collection(db, path),
          where('conversationId', '==', conversationId),
          where('isGroup', '==', true),
          where('isPrivateRoom', '==', false),
          limit(messageLimit)
        )
      : query(
          collection(db, path),
          where('conversationId', '==', conversationId),
          where('participantIds', 'array-contains', uid || ''),
          limit(messageLimit)
        );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const list: Message[] = [];
        snapshot.forEach((docSnap) => {
          const d = docSnap.data();
          if (d && d.id && d.conversationId) {
            list.push(mapDocToMessage(d));
          }
        });

        list.sort((a, b) => a.timestamp - b.timestamp);
        cacheConversationMessages(conversationId, list);
        onMessagesUpdate(list);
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

export function subscribeAllMessagesRealtime(
  onMessagesUpdate: (messages: Message[]) => void,
  messageLimit: number = 15,
  currentUserId?: string
): () => void {
  const cached = getCachedRecentMessages();
  if (cached.length > 0) {
    onMessagesUpdate(cached);
  }
  if (!currentUserId || !isFirebaseSessionAuthenticated(currentUserId) || isQuotaSaverActive()) {
    return () => {};
  }

  const path = 'messages';
  const participantMsgs = new Map<string, Message>();
  const publicRoomMsgs = new Map<string, Message>();

  const emitMerged = () => {
    const merged = new Map<string, Message>([...publicRoomMsgs, ...participantMsgs]);
    const list = Array.from(merged.values()).sort((a, b) => a.timestamp - b.timestamp);
    cacheRecentMessages(list);
    onMessagesUpdate(list);
  };

  try {
    // Scoped Query 1: 1-on-1 DMs and private group chats involving current user
    const qParticipant = query(
      collection(db, path),
      where('participantIds', 'array-contains', currentUserId),
      limit(messageLimit)
    );

    // Scoped Query 2: Public community room messages only
    const qPublic = query(
      collection(db, path),
      where('isGroup', '==', true),
      where('isPrivateRoom', '==', false),
      limit(messageLimit)
    );

    const unsub1 = onSnapshot(
      qParticipant,
      (snapshot) => {
        participantMsgs.clear();
        snapshot.forEach((docSnap) => {
          const d = docSnap.data();
          if (d && d.id) participantMsgs.set(d.id, mapDocToMessage(d));
        });
        emitMerged();
      },
      (error) => handleFirestoreError(error, OperationType.LIST, path)
    );

    const unsub2 = onSnapshot(
      qPublic,
      (snapshot) => {
        publicRoomMsgs.clear();
        snapshot.forEach((docSnap) => {
          const d = docSnap.data();
          if (d && d.id) publicRoomMsgs.set(d.id, mapDocToMessage(d));
        });
        emitMerged();
      },
      (error) => handleFirestoreError(error, OperationType.LIST, path)
    );

    return () => {
      unsub1();
      unsub2();
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
    return () => {};
  }
}

export async function markMessagesAsDeliveredRealtime(
  messages: Message[],
  currentUserId: string
): Promise<void> {
  if (!isFirebaseSessionAuthenticated(currentUserId)) return;
  if (isQuotaSaverActive()) return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;

  const undelivered = messages.filter(
    (m) =>
      !m.isGroup &&
      m.targetId === currentUserId &&
      m.senderId !== currentUserId &&
      m.status === 'sent' &&
      !processedDeliveryIds.has(m.id)
  );
  if (undelivered.length === 0) return;

  const toUpdate = undelivered.slice(0, 20);
  toUpdate.forEach((m) => processedDeliveryIds.add(m.id));
  persistIdSet(PROCESSED_DELIVERY_KEY, processedDeliveryIds);

  const batch = writeBatch(db);
  toUpdate.forEach((m) => {
    batch.update(doc(db, 'messages', m.id), { status: 'delivered' });
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'messages/batch-delivered');
  }
}

export async function markMessagesAsReadRealtime(
  messages: Message[],
  currentUserId: string,
  readReceiptsEnabled: boolean = true
): Promise<void> {
  for (const m of messages) {
    if (m.isGroup && m.targetId) {
      markGroupRoomReadLocally(m.targetId, m.timestamp);
    }
  }

  if (!isFirebaseSessionAuthenticated(currentUserId)) return;
  if (isQuotaSaverActive()) return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;

  const unreadDirectMessages = messages.filter(
    (m) =>
      !m.isGroup &&
      m.targetId === currentUserId &&
      m.senderId !== currentUserId &&
      (!m.readBy || !m.readBy.includes(currentUserId)) &&
      !processedReadIds.has(m.id)
  );
  if (unreadDirectMessages.length === 0) return;

  const toUpdate = unreadDirectMessages.slice(0, 20);
  toUpdate.forEach((m) => processedReadIds.add(m.id));
  persistIdSet(PROCESSED_READ_KEY, processedReadIds);

  const batch = writeBatch(db);
  toUpdate.forEach((m) => {
    const updates: Record<string, any> = {
      readBy: arrayUnion(currentUserId),
    };

    if (readReceiptsEnabled) {
      updates.status = 'read';
      updates.readAt = Date.now();
    } else if (m.status === 'sent') {
      updates.status = 'delivered';
    }

    batch.update(doc(db, 'messages', m.id), updates);
  });

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'messages/batch-read');
  }
}

export async function updateMessageReactionsRealtime(
  messageId: string,
  reactions: Record<string, string[]>
): Promise<void> {
  if (!isFirebaseSessionAuthenticated() || isQuotaSaverActive()) return;
  const path = `messages/${messageId}`;
  try {
    await updateDoc(doc(db, 'messages', messageId), {
      reactions,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateMessageMediaRealtime(
  messageId: string,
  updates: {
    mediaUrl?: string;
    mediaType?: 'image' | 'video' | 'file' | 'audio';
    fileName?: string;
    fileSize?: number;
    storagePath?: string;
    mimeType?: string;
    voiceAudio?: string;
    voiceDuration?: number;
    status?: 'sending' | 'sent' | 'delivered' | 'read';
  }
): Promise<void> {
  if (!isFirebaseSessionAuthenticated() || isQuotaSaverActive()) return;
  const path = `messages/${messageId}`;
  try {
    const clean: Record<string, any> = {};
    if (updates.mediaUrl && !updates.mediaUrl.startsWith('blob:')) {
      clean.mediaUrl = updates.mediaUrl.slice(0, 1000000);
    }
    if (updates.mediaType) clean.mediaType = updates.mediaType;
    if (updates.fileName) clean.fileName = updates.fileName.slice(0, 256);
    if (updates.fileSize !== undefined) clean.fileSize = Math.max(0, Number(updates.fileSize) || 0);
    if (updates.storagePath) clean.storagePath = updates.storagePath.slice(0, 500);
    if (updates.mimeType) clean.mimeType = updates.mimeType.slice(0, 150);
    if (updates.voiceAudio && !updates.voiceAudio.startsWith('blob:')) {
      clean.voiceAudio = updates.voiceAudio.slice(0, 1000000);
    }
    if (updates.voiceDuration !== undefined) clean.voiceDuration = Math.max(0, Number(updates.voiceDuration) || 0);
    clean.status = updates.status === 'sending' ? 'sent' : updates.status || 'sent';

    await updateDoc(doc(db, 'messages', messageId), clean);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteMessageRealtime(messageId: string): Promise<void> {
  if (!isFirebaseSessionAuthenticated() || isQuotaSaverActive()) return;
  const path = `messages/${messageId}`;
  try {
    await deleteDoc(doc(db, 'messages', messageId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
