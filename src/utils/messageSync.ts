import { 
  collection, 
  doc, 
  setDoc, 
  updateDoc, 
  deleteDoc, 
  onSnapshot, 
  query, 
  where, 
  orderBy,
  limit, 
  arrayUnion,
  writeBatch
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import { Message } from '../types';

export function getConversationId(currentUserId: string, targetId: string, isGroup: boolean): string {
  if (isGroup) {
    return `room__${targetId}`;
  }
  return [currentUserId, targetId].sort().join('__');
}

export async function saveMessageRealtime(message: Message): Promise<void> {
  const path = `messages/${message.id}`;
  try {
    const data: Record<string, any> = {
      id: message.id,
      conversationId: message.conversationId,
      targetId: message.targetId,
      isGroup: Boolean(message.isGroup),
      senderId: message.senderId,
      senderName: message.senderName,
      status: (message.status === 'sending' ? 'sent' : message.status) || 'sent',
      timestamp: message.timestamp || Date.now(),
    };

    if (message.senderAvatar) data.senderAvatar = message.senderAvatar.slice(0, 500000);
    if (message.text !== undefined) data.text = message.text.slice(0, 5000);
    if (message.mediaUrl) data.mediaUrl = message.mediaUrl.slice(0, 1000000);
    if (message.mediaType) data.mediaType = message.mediaType;
    if (message.fileName) data.fileName = message.fileName.slice(0, 256);
    if (message.fileSize !== undefined) data.fileSize = Math.max(0, Number(message.fileSize) || 0);
    if (message.storagePath) data.storagePath = message.storagePath.slice(0, 500);
    if (message.mimeType) data.mimeType = message.mimeType.slice(0, 150);
    if (message.voiceAudio) data.voiceAudio = message.voiceAudio;
    if (message.voiceDuration !== undefined) data.voiceDuration = message.voiceDuration;
    if (message.replyTo) data.replyTo = message.replyTo;
    if (message.reactions) data.reactions = message.reactions;
    if (message.readBy) data.readBy = message.readBy;
    if (message.readAt) data.readAt = message.readAt;

    await setDoc(doc(db, 'messages', message.id), data, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeConversationMessages(
  conversationId: string,
  onMessagesUpdate: (messages: Message[]) => void,
  messageLimit: number = 30
): () => void {
  const path = 'messages';
  try {
    const q = query(
      collection(db, path),
      where('conversationId', '==', conversationId),
      limit(messageLimit)
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const list: Message[] = [];
        snapshot.forEach((docSnap) => {
          const d = docSnap.data();
          if (d && d.id && d.conversationId) {
            list.push({
              id: d.id,
              conversationId: d.conversationId,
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
            });
          }
        });

        // Chronological sort
        list.sort((a, b) => a.timestamp - b.timestamp);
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
  messageLimit: number = 25
): () => void {
  const path = 'messages';
  try {
    const q = query(
      collection(db, path),
      orderBy('timestamp', 'desc'),
      limit(messageLimit)
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const list: Message[] = [];
        snapshot.forEach((docSnap) => {
          const d = docSnap.data();
          if (d && d.id) {
            list.push({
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
            });
          }
        });

        list.sort((a, b) => a.timestamp - b.timestamp);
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

// In-memory sets to prevent redundant repeated writes in the same session and save write quota
const processedDeliveryIds = new Set<string>();
const processedReadIds = new Set<string>();

// Mark messages as delivered in a single batch without duplicate writes
export async function markMessagesAsDeliveredRealtime(
  messages: Message[],
  currentUserId: string
): Promise<void> {
  const undelivered = messages.filter(
    (m) => m.senderId !== currentUserId && m.status === 'sent' && !processedDeliveryIds.has(m.id)
  );
  if (undelivered.length === 0) return;

  undelivered.forEach((m) => processedDeliveryIds.add(m.id));

  // Batch commit up to 20 to preserve quota in one network write
  const batch = writeBatch(db);
  const toUpdate = undelivered.slice(0, 20);
  toUpdate.forEach((m) => {
    batch.update(doc(db, 'messages', m.id), { status: 'delivered' });
  });

  try {
    await batch.commit();
  } catch {
    // ignore concurrent update
  }
}

// Mark messages as read in a single batch without duplicate writes
export async function markMessagesAsReadRealtime(
  messages: Message[],
  currentUserId: string,
  readReceiptsEnabled: boolean = true
): Promise<void> {
  const unreadMessages = messages.filter(
    (m) =>
      m.senderId !== currentUserId &&
      (!m.readBy || !m.readBy.includes(currentUserId)) &&
      !processedReadIds.has(m.id)
  );
  if (unreadMessages.length === 0) return;

  unreadMessages.forEach((m) => processedReadIds.add(m.id));

  const batch = writeBatch(db);
  const toUpdate = unreadMessages.slice(0, 20);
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
  } catch {
    // ignore concurrent update
  }
}

export async function updateMessageReactionsRealtime(
  messageId: string, 
  reactions: Record<string, string[]>
): Promise<void> {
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
  const path = `messages/${messageId}`;
  try {
    const clean: Record<string, any> = {};
    if (updates.mediaUrl) clean.mediaUrl = updates.mediaUrl.slice(0, 1000000);
    if (updates.mediaType) clean.mediaType = updates.mediaType;
    if (updates.fileName) clean.fileName = updates.fileName.slice(0, 256);
    if (updates.fileSize !== undefined) clean.fileSize = Math.max(0, Number(updates.fileSize) || 0);
    if (updates.storagePath) clean.storagePath = updates.storagePath.slice(0, 500);
    if (updates.mimeType) clean.mimeType = updates.mimeType.slice(0, 150);
    if (updates.voiceAudio) clean.voiceAudio = updates.voiceAudio;
    if (updates.voiceDuration !== undefined) clean.voiceDuration = updates.voiceDuration;
    clean.status = updates.status === 'sending' ? 'sent' : (updates.status || 'sent');

    await setDoc(doc(db, 'messages', messageId), clean, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteMessageRealtime(messageId: string): Promise<void> {
  const path = `messages/${messageId}`;
  try {
    await deleteDoc(doc(db, 'messages', messageId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
