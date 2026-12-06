export interface UserLocation {
  city: string;
  country: string;
  flag: string;
  timezone: string;
  lat: number;
  lng: number;
}

export interface UserPrivacySettings {
  whoCanContactMe: 'everyone_with_username' | 'anyone' | 'contacts_only' | 'nobody';
  showOnlineStatus: boolean | 'everyone' | 'contacts_only' | 'nobody';
  showLastSeen: boolean | 'everyone' | 'contacts_only' | 'nobody';
  profileVisibility?: 'public' | 'contacts';
}

export interface User {
  id: string;
  name: string;
  username?: string;
  avatar: string;
  email?: string;
  status: 'online' | 'away' | 'busy' | 'in-call' | 'offline';
  customStatus?: string;
  location?: UserLocation;
  peerId?: string;
  readReceiptsEnabled?: boolean;
  contacts?: string[]; // IDs of users with accepted contact status
  blockedUserIds?: string[]; // IDs of users blocked by this user
  privacySettings?: UserPrivacySettings;
  lastActive: number;
  lastSeen?: number;
  createdAt?: number;
}

export interface ContactRequest {
  id: string; // req_senderId_receiverId
  senderId: string;
  senderName: string;
  senderUsername?: string;
  senderAvatar?: string;
  receiverId: string;
  receiverUsername?: string;
  status: 'pending' | 'accepted' | 'rejected';
  createdAt: number;
  respondedAt?: number;
}

export interface Contact {
  id: string; // userId_contactId
  userId: string;
  contactId: string;
  contactName?: string;
  contactUsername?: string;
  contactAvatar?: string;
  status: 'active' | 'blocked';
  createdAt: number;
  updatedAt?: number;
}

export interface PublicUserProfile {
  id: string;
  name: string;
  username: string;
  avatar: string;
  customStatus?: string;
}

export interface Message {
  id: string;
  conversationId: string; // for 1-on-1: userA__userB (sorted), for rooms: room__roomId
  targetId: string; // roomId or recipient userId
  isGroup: boolean;
  senderId: string;
  senderName: string;
  senderAvatar: string;
  text: string;
  mediaUrl?: string;
  mediaType?: 'image' | 'video' | 'file' | 'audio';
  fileName?: string;
  fileSize?: number;
  storagePath?: string;
  mimeType?: string;
  voiceAudio?: string;
  voiceDuration?: number;
  reactions: Record<string, string[]>;
  replyTo?: {
    id: string;
    senderName: string;
    text: string;
  };
  status?: 'sending' | 'sent' | 'delivered' | 'read';
  readBy?: string[];
  readAt?: number;
  timestamp: number;
}

export interface Room {
  id: string;
  name: string;
  description: string;
  type: 'text' | 'voice-video';
  createdById: string;
  createdByName?: string;
  createdAt: number;
  category?: string;
  icon?: string;
  isCustomGroup?: boolean;
  isPrivate?: boolean;
  requiresApproval?: boolean;
  memberIds?: string[];
  adminIds?: string[];
  activeCall?: {
    callId: string;
    callType: 'audio' | 'video';
    startedAt: number;
    participants: string[];
  } | null;
}

export interface GroupInvitation {
  id: string;
  groupId: string;
  groupName: string;
  groupIcon?: string;
  inviterId: string;
  inviterName: string;
  inviteeId: string;
  inviteeName?: string;
  status: 'pending' | 'accepted' | 'declined' | 'revoked';
  createdAt: number;
  respondedAt?: number;
  revokedBy?: string;
  revokedAt?: number;
}

export interface JoinRequest {
  id: string;
  groupId: string;
  groupName: string;
  requesterId: string;
  requesterName: string;
  requesterAvatar?: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: number;
  reviewedBy?: string;
  reviewedAt?: number;
}

export interface InAppNotification {
  id: string;
  recipientId: string;
  type: 'message' | 'invitation' | 'join_request' | 'request_approved' | 'request_rejected' | 'contact_request' | 'contact_accepted';
  title: string;
  message: string;
  targetId?: string;
  isGroup?: boolean;
  senderId?: string;
  senderName?: string;
  read: boolean;
  createdAt: number;
}

export interface CallParticipant {
  userId: string;
  name: string;
  avatar: string;
  isMuted: boolean;
  isCameraOff: boolean;
  isScreenSharing: boolean;
  joinedAt: number;
}

export interface ActiveCall {
  callId: string;
  type: 'audio' | 'video';
  isGroup: boolean;
  targetId: string;
  initiatorId: string;
  initiatorName: string;
  initiatorAvatar: string;
  startedAt: number;
  participants: CallParticipant[];
}

export interface CallSession {
  id: string;
  callerId: string;
  callerName: string;
  callerAvatar?: string;
  receiverId: string;
  isGroup: boolean;
  type: 'audio' | 'video';
  status: 'calling' | 'ringing' | 'accepted' | 'rejected' | 'busy' | 'ended';
  offer?: any;
  answer?: any;
  createdAt: number;
  endedAt?: number;
}

export type ViewTab = 'chats' | 'rooms' | 'direct' | 'world-map' | 'active-calls';

export type AppLanguage = 'en' | 'rw' | 'sw' | 'fr';
