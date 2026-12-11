import { collection, doc, setDoc, deleteDoc, onSnapshot, query, where, limit } from 'firebase/firestore';
import {
  db,
  handleFirestoreError,
  isFirebaseSessionAuthenticated,
  isQuotaSaverActive,
  OperationType,
} from '../firebase';
import { Room } from '../types';

const ROOMS_CACHE_KEY = 'elie_cached_rooms_v1';

function getCachedRooms(): Room[] {
  try {
    const raw = localStorage.getItem(ROOMS_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore
  }
  return [];
}

function setCachedRooms(rooms: Room[]) {
  try {
    localStorage.setItem(ROOMS_CACHE_KEY, JSON.stringify(rooms.slice(0, 30)));
  } catch {
    // ignore
  }
}

function mapDocToRoom(d: Record<string, any>): Room {
  return {
    id: d.id,
    name: d.name,
    description: d.description || '',
    type: d.type as 'text' | 'voice-video',
    createdById: d.createdById || 'system',
    createdByName: d.createdByName,
    category: d.category,
    icon: d.icon,
    isCustomGroup: Boolean(d.isCustomGroup),
    isPrivate: Boolean(d.isPrivate),
    requiresApproval: Boolean(d.requiresApproval),
    memberIds: Array.isArray(d.memberIds) ? d.memberIds : [],
    adminIds: Array.isArray(d.adminIds) ? d.adminIds : [],
    createdAt: typeof d.createdAt === 'number' ? d.createdAt : Date.now(),
    activeCall: d.activeCall,
  };
}

export async function saveRoomRealtime(room: Room): Promise<void> {
  if (!isFirebaseSessionAuthenticated() || isQuotaSaverActive()) return;
  const path = `rooms/${room.id}`;
  try {
    const data: Record<string, any> = {
      id: room.id,
      name: room.name.slice(0, 100),
      type: room.type,
      isPrivate: Boolean(room.isPrivate),
      createdById: room.createdById,
      createdAt: room.createdAt || Date.now(),
    };

    if (room.description) data.description = room.description.slice(0, 500);
    if (room.createdByName) data.createdByName = room.createdByName.slice(0, 100);
    if (room.category) data.category = room.category.slice(0, 50);
    if (room.icon) data.icon = room.icon.slice(0, 16);
    if (room.isCustomGroup !== undefined) data.isCustomGroup = room.isCustomGroup;
    if (room.requiresApproval !== undefined) data.requiresApproval = room.requiresApproval;
    if (room.memberIds && Array.isArray(room.memberIds)) data.memberIds = room.memberIds.slice(0, 100);
    if (room.adminIds && Array.isArray(room.adminIds)) data.adminIds = room.adminIds.slice(0, 20);
    if (room.activeCall !== undefined) {
      data.activeCall = room.activeCall;
    }

    await setDoc(doc(db, 'rooms', room.id), data, { merge: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteRoomRealtime(roomId: string): Promise<void> {
  if (!isFirebaseSessionAuthenticated() || isQuotaSaverActive()) return;
  const path = `rooms/${roomId}`;
  try {
    await deleteDoc(doc(db, 'rooms', roomId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeRoomsRealtime(
  onRoomsUpdate: (rooms: Room[]) => void,
  currentUserId?: string
): () => void {
  const cached = getCachedRooms();
  if (cached.length > 0) {
    onRoomsUpdate(cached);
  }
  if (!currentUserId || !isFirebaseSessionAuthenticated(currentUserId) || isQuotaSaverActive()) {
    return () => {};
  }

  const path = 'rooms';
  const publicRoomsMap = new Map<string, Room>();
  const memberRoomsMap = new Map<string, Room>();

  const emitMerged = () => {
    const merged = new Map<string, Room>([...publicRoomsMap, ...memberRoomsMap]);
    const list = Array.from(merged.values());
    setCachedRooms(list);
    onRoomsUpdate(list);
  };

  try {
    // Scoped Query 1: Public rooms (isPrivate == false)
    const publicQuery = query(
      collection(db, path),
      where('isPrivate', '==', false),
      limit(25)
    );

    // Scoped Query 2: Rooms where current user is an active member
    const memberQuery = query(
      collection(db, path),
      where('memberIds', 'array-contains', currentUserId),
      limit(25)
    );

    const unsub1 = onSnapshot(
      publicQuery,
      (snapshot) => {
        publicRoomsMap.clear();
        snapshot.forEach((docSnap) => {
          const d = docSnap.data();
          if (d && d.id && d.name && d.type) {
            publicRoomsMap.set(d.id, mapDocToRoom(d));
          }
        });
        emitMerged();
      },
      (error) => handleFirestoreError(error, OperationType.LIST, path)
    );

    const unsub2 = onSnapshot(
      memberQuery,
      (snapshot) => {
        memberRoomsMap.clear();
        snapshot.forEach((docSnap) => {
          const d = docSnap.data();
          if (d && d.id && d.name && d.type) {
            memberRoomsMap.set(d.id, mapDocToRoom(d));
          }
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
