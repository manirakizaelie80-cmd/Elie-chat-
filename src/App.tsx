import React, { useState, useEffect, useRef, useCallback, useMemo, lazy, Suspense } from 'react';
import { TopNav } from './components/TopNav';
import { Sidebar } from './components/Sidebar';
import { ChatArea } from './components/ChatArea';

const WorldMapView = lazy(() => import('./components/WorldMapView').then((m) => ({ default: m.WorldMapView })));
const ActiveCallModal = lazy(() => import('./components/ActiveCallModal').then((m) => ({ default: m.ActiveCallModal })));
const IncomingCallModal = lazy(() => import('./components/IncomingCallModal').then((m) => ({ default: m.IncomingCallModal })));
const UserProfileModal = lazy(() => import('./components/UserProfileModal').then((m) => ({ default: m.UserProfileModal })));
const CreateChannelModal = lazy(() => import('./components/CreateChannelModal').then((m) => ({ default: m.CreateChannelModal })));
const MultiTabHelperModal = lazy(() => import('./components/MultiTabHelperModal').then((m) => ({ default: m.MultiTabHelperModal })));
const AuthModal = lazy(() => import('./components/AuthModal').then((m) => ({ default: m.AuthModal })));
const GroupManagementModal = lazy(() => import('./components/GroupManagementModal').then((m) => ({ default: m.GroupManagementModal })));
const AddContactModal = lazy(() => import('./components/AddContactModal').then((m) => ({ default: m.AddContactModal })));
const AllContactsModal = lazy(() => import('./components/AllContactsModal').then((m) => ({ default: m.AllContactsModal })));
const MetaAiModal = lazy(() => import('./components/MetaAiModal').then((m) => ({ default: m.MetaAiModal })));

import { 
  User, 
  Room, 
  Message, 
  ActiveCall, 
  ViewTab, 
  CallSession, 
  GroupInvitation, 
  JoinRequest,
  InAppNotification,
  ContactRequest,
  AppLanguage
} from './types';
import { getStoredLanguage, saveStoredLanguage, t } from './utils/i18n';
import { META_AI_ROOM_ID } from './utils/metaAiClient';
import { isLowBandwidthConnection } from './utils/networkSaver';
import { enableNetwork } from 'firebase/firestore';
import { db, subscribeQuotaStatus, QuotaStatus, clearQuotaExhausted, testConnection, isQuotaSaverActive } from './firebase';
import { PeerMeshManager } from './utils/peerMesh';
import { RealtimeWsClient } from './utils/realtimeWs';
import { getUserMediaSafe, buildMediaConstraints, acquireCameraTrack } from './utils/mediaFallback';
import { saveUserRealtime, countOnlineUsers, loadPrivateUserInfo } from './utils/userSync';
import { 
  subscribeUserContactsRealtime,
  subscribeIncomingContactRequests,
  acceptContactRequest,
  rejectContactRequest,
  unblockUser,
  blockUser,
  removeContact
} from './utils/contactSync';
import { saveRoomRealtime, deleteRoomRealtime, subscribeRoomsRealtime } from './utils/roomSync';
import { 
  saveMessageRealtime, 
  updateMessageMediaRealtime,
  subscribeConversationMessages, 
  subscribeAllMessagesRealtime, 
  markMessagesAsDeliveredRealtime,
  markMessagesAsReadRealtime, 
  updateMessageReactionsRealtime, 
  deleteMessageRealtime,
  getConversationId,
  getCachedConversationMessages,
  getCachedRecentMessages,
  getGroupLastReadMap,
  markGroupRoomReadLocally
} from './utils/messageSync';
import {
  startOutgoingCall,
  answerIncomingCall,
  rejectCallSession,
  endCallSession,
  subscribeIncomingCalls,
  updateCallParticipantMediaState,
  attachCallAudioMonitor,
  tunePeerConnectionQuality,
  ActiveWebRTCSession,
  CallConnectionState
} from './utils/firebaseCallSignaling';
import { 
  subscribeUserInvitations, 
  respondToInvitation, 
  sendGroupInvitation,
  createJoinRequest,
  subscribeUserJoinRequests,
  isGroupMember
} from './utils/groupWorkflow';
import { subscribeUserNotifications } from './utils/notificationSync';
import { subscribeAuthState } from './utils/auth';
import {
  getNotificationPermission,
  registerNotificationServiceWorker,
  requestMobileNotificationPermission,
  showDeviceNotification
} from './utils/mobileNotifications';
import { 
  playCallingRing, 
  playCallConnected, 
  playCallEnded, 
  playMessageNotification, 
  stopRingtone 
} from './utils/audioSynth';

const DEFAULT_ROOMS: Room[] = [
  {
    id: 'global-connect',
    name: 'Elie Chat Global Hub',
    description: 'Connecting people across all continents. Live chat, culture exchange, and cross-border syncs.',
    type: 'text',
    createdById: 'user-elie',
    createdAt: Date.now() - 3600000 * 24,
  },
  {
    id: 'world-video-stage',
    name: 'World Video Stage 🌍',
    description: '24/7 Live multi-user video stage bridging Kigali, New York, Berlin, Tokyo & worldwide.',
    type: 'voice-video',
    createdById: 'user-elie',
    createdAt: Date.now() - 3600000 * 24,
  },
  {
    id: 'kigali-africa',
    name: 'Kigali & Pan-Africa Hub',
    description: 'Rwanda, East Africa, and pan-African technology & culture connection.',
    type: 'text',
    createdById: 'user-elie',
    createdAt: Date.now() - 3600000 * 20,
  },
  {
    id: 'global-voice-lounge',
    name: 'Global Voice Lounge 🎙️',
    description: 'Drop-in worldwide audio room. Hear voices from different continents in real time.',
    type: 'voice-video',
    createdById: 'user-elie',
    createdAt: Date.now() - 3600000 * 18,
  },
];

const INITIAL_MESSAGES: Message[] = [
  {
    id: 'm-init-1',
    conversationId: 'room__global-connect',
    targetId: 'global-connect',
    isGroup: true,
    senderId: 'user-elie',
    senderName: 'Elie Manirakiza',
    senderAvatar: '/images/avatar_elie_1790670827487.jpg',
    text: 'Muraho and welcome to Elie Chat! 🌍 We connect people living in different locations across the globe with persistent cloud messaging, crisp WebRTC voice calls, and multi-user video stages.',
    status: 'read',
    reactions: { '❤️': ['user-elie'], '🌍': ['user-elie'] },
    timestamp: Date.now() - 3600000 * 3,
  },
  {
    id: 'm-init-2',
    conversationId: 'room__global-connect',
    targetId: 'global-connect',
    isGroup: true,
    senderId: 'user-elena',
    senderName: 'Elena Rostova',
    senderAvatar: '/images/avatar_tech_lead_1790668646558.jpg',
    text: 'Greetings from Berlin, Germany! 🇩🇪 Direct WebRTC voice and video calls connect instantly with ultra low latency.',
    status: 'read',
    reactions: { '⚡': ['user-elie'] },
    timestamp: Date.now() - 3600000 * 2,
  },
  {
    id: 'm-init-3',
    conversationId: 'room__global-connect',
    targetId: 'global-connect',
    isGroup: true,
    senderId: 'user-marcus',
    senderName: 'Marcus Vance',
    senderAvatar: '/images/avatar_designer_1790668663121.jpg',
    text: 'Good morning from New York, USA! 🇺🇸 Check out the World Map tab or test private 1-on-1 voice & video calling in a second window!',
    status: 'read',
    reactions: { '🚀': ['user-elie'] },
    timestamp: Date.now() - 3600000 * 1,
  },
];

export default function App() {
  // 1. Identify User Session (Persona or Saved Profile)
  const [currentUser, setCurrentUser] = useState<User>(() => {
    const params = new URLSearchParams(window.location.search);
    const persona = params.get('persona');

    if (persona === 'designer') {
      return {
        id: 'user-marcus',
        name: 'Marcus Vance',
        username: 'marcus_design',
        avatar: '/images/avatar_designer_1790668663121.jpg',
        status: 'online',
        customStatus: '🎨 Product Designer · New York, USA',
        readReceiptsEnabled: true,
        location: {
          city: 'New York',
          country: 'United States',
          flag: '🇺🇸',
          timezone: 'America/New_York',
          lat: 40.7128,
          lng: -74.0060,
        },
        lastActive: Date.now(),
      };
    } else if (persona === 'lead') {
      return {
        id: 'user-elena',
        name: 'Elena Rostova',
        username: 'elena_lead',
        avatar: '/images/avatar_tech_lead_1790668646558.jpg',
        status: 'online',
        customStatus: '⚡ Tech Lead · Berlin, Germany',
        readReceiptsEnabled: true,
        location: {
          city: 'Berlin',
          country: 'Germany',
          flag: '🇩🇪',
          timezone: 'Europe/Berlin',
          lat: 52.5200,
          lng: 13.4050,
        },
        lastActive: Date.now(),
      };
    } else if (persona === 'tokyo') {
      return {
        id: 'user-kenji',
        name: 'Kenji Sato',
        username: 'kenji_tokyo',
        avatar: '/images/avatar_developer_1790668686679.jpg',
        status: 'online',
        customStatus: '🗼 Software Architect · Tokyo, Japan',
        readReceiptsEnabled: true,
        location: {
          city: 'Tokyo',
          country: 'Japan',
          flag: '🇯🇵',
          timezone: 'Asia/Tokyo',
          lat: 35.6762,
          lng: 139.6503,
        },
        lastActive: Date.now(),
      };
    }

    const saved = localStorage.getItem('syncwave_current_user');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (parsed.id) {
          if (typeof parsed.avatar === 'string' && parsed.avatar.startsWith('/src/assets/images/')) {
            parsed.avatar = parsed.avatar.replace('/src/assets/images/', '/images/');
          }
          return parsed;
        }
      } catch (e) {
        // ignore
      }
    }

    // Default Host: Elie Manirakiza in Kigali, Rwanda
    return {
      id: 'user-elie',
      name: 'Elie Manirakiza',
      username: 'elie_founder',
      avatar: '/images/avatar_elie_1790670827487.jpg',
      status: 'online',
      customStatus: '🌍 Founder & Host · Kigali, Rwanda',
      readReceiptsEnabled: true,
      location: {
        city: 'Kigali',
        country: 'Rwanda',
        flag: '🇷🇼',
        timezone: 'Africa/Kigali',
        lat: -1.9441,
        lng: 30.0619,
      },
      lastActive: Date.now(),
    };
  });

  // Save profile changes to local storage
  useEffect(() => {
    localStorage.setItem('syncwave_current_user', JSON.stringify(currentUser));
  }, [currentUser]);

  // App State
  const [isConnected, setIsConnected] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [selfPeerId, setSelfPeerId] = useState<string>('');
  const [users, setUsers] = useState<User[]>(() => [currentUser]);
  const [rooms, setRooms] = useState<Room[]>(DEFAULT_ROOMS);
  const [messages, setMessages] = useState<Message[]>(INITIAL_MESSAGES);
  const [unreadCounts, setUnreadCounts] = useState<Record<string, number>>({});
  const [activeCalls, setActiveCalls] = useState<ActiveCall[]>([]);
  const [messagePageSize, setMessagePageSize] = useState<number>(() =>
    isLowBandwidthConnection() ? 12 : 20
  );
  const [isLoadingEarlierMessages, setIsLoadingEarlierMessages] = useState<boolean>(false);
  const [quotaStatus, setQuotaStatus] = useState<QuotaStatus>({ isQuotaExhausted: false, message: '' });
  const [quotaSyncVersion, setQuotaSyncVersion] = useState<number>(0);
  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState<boolean>(false);

  useEffect(() => {
    const onGmpQuota = () => setGmpQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onGmpQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onGmpQuota);
  }, []);
  const [notificationPermission, setNotificationPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    getNotificationPermission()
  );
  const [reconnectSummary, setReconnectSummary] = useState<{
    unreadMessagesCount: number;
    pendingContactRequestsCount: number;
    pendingInvitationsCount: number;
    firstUnreadTarget?: { id: string; isGroup: boolean; label: string };
    firstContactRequestSender?: string;
  } | null>(null);

  // Live Real-Time Timestamp & Presence Ticker (every 2.5s)
  const [liveNow, setLiveNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => {
      setLiveNow(Date.now());
    }, 2500);
    return () => clearInterval(timer);
  }, []);

  // Navigation State & Mobile Separate Views State (Requirement 2)
  const [activeTab, setActiveTab] = useState<ViewTab>('chats');
  const [activeRoomId, setActiveRoomId] = useState<string | null>('global-connect');
  const [activeDirectUserId, setActiveDirectUserId] = useState<string | null>(null);
  const [mobileScreen, setMobileScreen] = useState<'sidebar' | 'chat'>('sidebar');

  // Typing State
  const [typingUsers, setTypingUsers] = useState<{ userId: string; userName: string; targetId: string }[]>([]);

  // Modals & Popovers
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [isProfileModalOpen, setIsProfileModalOpen] = useState(false);
  const [isCreateChannelOpen, setIsCreateChannelOpen] = useState(false);
  const [isMultiTabOpen, setIsMultiTabOpen] = useState(false);
  const [isAddContactOpen, setIsAddContactOpen] = useState(false);
  const [isAllContactsOpen, setIsAllContactsOpen] = useState(false);
  const [isMetaAiOpen, setIsMetaAiOpen] = useState(false);
  const [language, setLanguage] = useState<AppLanguage>(() => getStoredLanguage());
  const [managingGroup, setManagingGroup] = useState<{ room: Room; initialTab?: 'details' | 'invite' | 'requests' | 'invitations' } | null>(null);

  const handleChangeLanguage = useCallback((nextLang: AppLanguage) => {
    setLanguage(nextLang);
    saveStoredLanguage(nextLang);
  }, []);

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  const strings = t(language);

  // Group Workflow & Notifications
  const [pendingInvitations, setPendingInvitations] = useState<GroupInvitation[]>([]);
  const [userSubmittedRequests, setUserSubmittedRequests] = useState<JoinRequest[]>([]);
  const [notifications, setNotifications] = useState<InAppNotification[]>([]);
  const [incomingContactRequests, setIncomingContactRequests] = useState<ContactRequest[]>([]);
  const [allRecentMessages, setAllRecentMessages] = useState<Message[]>(() => getCachedRecentMessages());

  // Incoming Call State
  const [incomingCallData, setIncomingCallData] = useState<{
    callId: string;
    callType: 'audio' | 'video';
    caller: { id: string; name: string; avatar?: string };
    isGroup: boolean;
    targetId: string;
  } | null>(null);

  // Active Call State
  const [currentCall, setCurrentCall] = useState<ActiveCall | null>(null);
  const [callConnectionState, setCallConnectionState] = useState<CallConnectionState>('connecting');
  const [isMuted, setIsMuted] = useState(false);
  const [isCameraOff, setIsCameraOff] = useState(false);
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [remoteStreams, setRemoteStreams] = useState<Map<string, MediaStream>>(new Map());
  const [speakingPeers, setSpeakingPeers] = useState<Record<string, boolean>>({});
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [mediaWarning, setMediaWarning] = useState<string | null>(null);

  // Media & WebRTC references
  const localStreamRef = useRef<MediaStream | null>(null);
  const [localStreamState, setLocalStreamState] = useState<MediaStream | null>(null);
  const activeWebRTCSessionRef = useRef<ActiveWebRTCSession | null>(null);
  const peerMeshRef = useRef<PeerMeshManager | null>(null);
  const callRoleRef = useRef<'caller' | 'receiver' | null>(null);
  const audioMonitorsRef = useRef<(() => void)[]>([]);
  const hasSeededRoomsRef = useRef(false);
  const currentCallRef = useRef<ActiveCall | null>(null);
  const incomingCallDataRef = useRef(incomingCallData);
  const roomsRef = useRef<Room[]>(rooms);
  const unreadCountsRef = useRef<Record<string, number>>(unreadCounts);
  const incomingContactRequestsRef = useRef<ContactRequest[]>(incomingContactRequests);
  const pendingInvitationsRef = useRef<GroupInvitation[]>(pendingInvitations);
  const activeDirectUserIdRef = useRef<string | null>(activeDirectUserId);
  const activeRoomIdRef = useRef<string | null>(activeRoomId);
  const messagesRef = useRef<Message[]>(messages);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    activeDirectUserIdRef.current = activeDirectUserId;
  }, [activeDirectUserId]);

  useEffect(() => {
    activeRoomIdRef.current = activeRoomId;
  }, [activeRoomId]);

  useEffect(() => {
    currentCallRef.current = currentCall;
  }, [currentCall]);

  useEffect(() => {
    incomingCallDataRef.current = incomingCallData;
  }, [incomingCallData]);

  useEffect(() => {
    roomsRef.current = rooms;
  }, [rooms]);

  useEffect(() => {
    unreadCountsRef.current = unreadCounts;
  }, [unreadCounts]);

  useEffect(() => {
    incomingContactRequestsRef.current = incomingContactRequests;
  }, [incomingContactRequests]);

  useEffect(() => {
    pendingInvitationsRef.current = pendingInvitations;
  }, [pendingInvitations]);

  // Handlers for Contact Requests & Blocking
  const handleAcceptContactRequest = async (request: ContactRequest) => {
    try {
      await acceptContactRequest(request);
      setCurrentUser((prev) => {
        const currentContacts = prev.contacts || [];
        if (currentContacts.includes(request.senderId)) return prev;
        const updated = {
          ...prev,
          contacts: [...currentContacts, request.senderId],
        };
        saveUserRealtime(updated, selfPeerId).catch(console.error);
        return updated;
      });
      setIncomingContactRequests((prev) => prev.filter((r) => r.id !== request.id));
    } catch (err) {
      console.error('Failed to accept contact request:', err);
    }
  };

  const handleRejectContactRequest = async (requestId: string) => {
    try {
      await rejectContactRequest(requestId);
      setIncomingContactRequests((prev) => prev.filter((r) => r.id !== requestId));
    } catch (err) {
      console.error('Failed to reject contact request:', err);
    }
  };

  const handleUnblockUser = async (targetId: string) => {
    try {
      await unblockUser(currentUser.id, targetId);
      setCurrentUser((prev) => {
        const updated = {
          ...prev,
          blockedUserIds: (prev.blockedUserIds || []).filter((id) => id !== targetId),
        };
        saveUserRealtime(updated, selfPeerId).catch(console.error);
        return updated;
      });
    } catch (err) {
      console.error('Failed to unblock user:', err);
    }
  };

  const handleRemoveContact = async (contactId: string) => {
    try {
      await removeContact(currentUser.id, contactId);
      setCurrentUser((prev) => {
        const updated = {
          ...prev,
          contacts: (prev.contacts || []).filter((id) => id !== contactId),
        };
        saveUserRealtime(updated, selfPeerId).catch(console.error);
        return updated;
      });
      if (activeDirectUserId === contactId) {
        setActiveDirectUserId(null);
        setActiveRoomId('global-connect');
      }
    } catch (err) {
      console.error('Failed to remove contact:', err);
    }
  };

  // Firebase Auth sync listener (hydrates owner-only PII from /users/{uid}/private/info)
  useEffect(() => {
    const unsubscribe = subscribeAuthState((fbUser) => {
      if (fbUser) {
        loadPrivateUserInfo(fbUser.uid)
          .then((priv) => {
            setCurrentUser((prev) => {
              const updated: User = {
                ...prev,
                ...(priv || {}),
                id: fbUser.uid,
                name: fbUser.displayName || prev.name,
                email: priv?.email || fbUser.email || prev.email,
                avatar: fbUser.photoURL || prev.avatar,
                lastActive: Date.now(),
              };
              saveUserRealtime(updated, selfPeerId).catch(console.error);
              return updated;
            });
          })
          .catch(() => {
            setCurrentUser((prev) => {
              if (prev.id === fbUser.uid) return prev;
              const updated: User = {
                ...prev,
                id: fbUser.uid,
                name: fbUser.displayName || prev.name,
                email: fbUser.email || undefined,
                avatar: fbUser.photoURL || prev.avatar,
                lastActive: Date.now(),
              };
              saveUserRealtime(updated, selfPeerId).catch(console.error);
              return updated;
            });
          });
      }
    });
    return () => unsubscribe();
  }, [selfPeerId]);

  // Clean up call media and session
  const endCallCleanup = useCallback(() => {
    stopRingtone();
    audioMonitorsRef.current.forEach((stopMonitor) => stopMonitor());
    audioMonitorsRef.current = [];
    callRoleRef.current = null;
    setMediaWarning(null);

    if (activeWebRTCSessionRef.current) {
      activeWebRTCSessionRef.current.cleanup();
      activeWebRTCSessionRef.current = null;
    }
    const endingCall = currentCallRef.current || currentCall;
    if (endingCall) {
      endCallSession(endingCall.callId).catch(() => {});
      if (endingCall.isGroup && endingCall.targetId) {
        const room = roomsRef.current.find((r) => r.id === endingCall.targetId);
        if (room && room.activeCall?.callId === endingCall.callId) {
          const remaining = (room.activeCall.participants || []).filter((id) => id !== currentUserRef.current.id);
          saveRoomRealtime({
            ...room,
            activeCall:
              remaining.length > 0
                ? { ...room.activeCall, participants: remaining }
                : null,
          }).catch(() => {});
        }
      }
      if (peerMeshRef.current) {
        peerMeshRef.current.endCall(endingCall.callId);
      }
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    setLocalStreamState(null);
    setRemoteStreams(new Map());
    setSpeakingPeers({});
    setCurrentCall(null);
    setCallConnectionState('connecting');
    setIsScreenSharing(false);
    setIsMuted(false);
    setIsCameraOff(false);
  }, [currentCall]);

  const currentUserRef = useRef<User>(currentUser);
  useEffect(() => {
    currentUserRef.current = currentUser;
    peerMeshRef.current?.updateCurrentUser(currentUser);
  }, [currentUser]);

  const realtimeWsRef = useRef<RealtimeWsClient | null>(null);

  const upsertIncomingMessageFast = useCallback((incoming: Message) => {
    const me = currentUserRef.current.id;
    const belongsToActive = incoming.isGroup
      ? activeDirectUserIdRef.current === null && activeRoomIdRef.current === incoming.targetId
      : (incoming.senderId === me && incoming.targetId === activeDirectUserIdRef.current) ||
        (incoming.senderId === activeDirectUserIdRef.current && incoming.targetId === me);

    if (belongsToActive) {
      setMessages((prev) => {
        const idx = prev.findIndex((m) => m.id === incoming.id);
        if (idx >= 0) {
          const next = [...prev];
          next[idx] = { ...next[idx], ...incoming };
          messagesRef.current = next;
          return next;
        }
        const next = [...prev, incoming];
        messagesRef.current = next;
        return next;
      });
    }

    setAllRecentMessages((prev) => {
      const idx = prev.findIndex((m) => m.id === incoming.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], ...incoming };
        return next;
      }
      return [...prev, incoming];
    });
  }, []);

  // Direct WebSocket for <1s instant message & voice-note delivery on both sides
  useEffect(() => {
    const wsClient = new RealtimeWsClient(currentUserRef.current, {
      onNewMessage: (msg) => {
        upsertIncomingMessageFast(msg);
      },
      onMessageUpdated: (messageId, updates) => {
        setMessages((prev) => {
          const next = prev.map((m) => (m.id === messageId ? { ...m, ...updates } : m));
          messagesRef.current = next;
          return next;
        });
        setAllRecentMessages((prev) =>
          prev.map((m) => (m.id === messageId ? { ...m, ...updates } : m))
        );
      },
      onReactionUpdated: (messageId, reactions) => {
        setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, reactions } : m)));
      },
      onTyping: (userId, userName, targetId, _isGroup, isTyping) => {
        setTypingUsers((prev) => {
          const filtered = prev.filter((t) => !(t.userId === userId && t.targetId === targetId));
          return isTyping ? [...filtered, { userId, userName, targetId }] : filtered;
        });
      },
      onRoomCreated: (room) => {
        setRooms((prev) => (prev.some((r) => r.id === room.id) ? prev : [...prev, room]));
      },
    });
    realtimeWsRef.current = wsClient;
    return () => {
      wsClient.destroy();
      if (realtimeWsRef.current === wsClient) {
        realtimeWsRef.current = null;
      }
    };
  }, [currentUser.id, upsertIncomingMessageFast]);

  // Initialize PeerMesh for instant zero-latency typing, peer messages, reactions & group calls
  useEffect(() => {
    const mesh = new PeerMeshManager(currentUserRef.current, {
      onSelfPeerId: (id) => {
        setSelfPeerId(id);
      },
      onUserJoined: () => {},
      onUserLeft: () => {},
      onUsersSync: () => {},
      onNewMessage: (msg) => {
        upsertIncomingMessageFast(msg);
      },
      onReactionUpdated: (messageId, reactions) => {
        setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, reactions } : m)));
      },
      onTyping: (userId, userName, targetId, isTyping) => {
        setTypingUsers((prev) => {
          const filtered = prev.filter((t) => !(t.userId === userId && t.targetId === targetId));
          return isTyping ? [...filtered, { userId, userName, targetId }] : filtered;
        });
      },
      onIncomingCall: () => {},
      onCallAccepted: () => {},
      onCallRejected: () => {},
      onCallParticipantJoined: (callId, participant) => {
        setCurrentCall((prev) => {
          if (!prev || prev.callId !== callId) return prev;
          if (prev.participants.some((p) => p.userId === participant.userId)) return prev;
          return { ...prev, participants: [...prev.participants, participant] };
        });
      },
      onCallParticipantLeft: (callId, userId) => {
        setCurrentCall((prev) => {
          if (!prev || prev.callId !== callId) return prev;
          return {
            ...prev,
            participants: prev.participants.filter((p) => p.userId !== userId),
          };
        });
      },
      onCallParticipantStatus: (callId, userId, status) => {
        setCurrentCall((prev) => {
          if (!prev || prev.callId !== callId) return prev;
          return {
            ...prev,
            participants: prev.participants.map((p) =>
              p.userId === userId ? { ...p, ...status } : p
            ),
          };
        });
      },
      onCallEnded: () => {},
      onRemoteStream: (peerId, stream) => {
        setRemoteStreams((prev) => new Map(prev).set(peerId, stream));
        setCallConnectionState('connected');
      },
      onRemoteStreamRemoved: (peerId) => {
        setRemoteStreams((prev) => {
          const next = new Map(prev);
          next.delete(peerId);
          return next;
        });
      },
      onPeerSpeaking: (peerId, isSpeaking) => {
        setSpeakingPeers((prev) => ({ ...prev, [peerId]: isSpeaking }));
      },
      onRoomCreated: (room) => {
        setRooms((prev) => (prev.some((r) => r.id === room.id) ? prev : [...prev, room]));
      },
    });

    peerMeshRef.current = mesh;
    return () => {
      mesh.destroy();
      if (peerMeshRef.current === mesh) {
        peerMeshRef.current = null;
      }
    };
  }, [currentUser.id, upsertIncomingMessageFast]);

  const lastUserInteractionRef = useRef<number>(Date.now());
  const lastPresenceSavedRef = useRef<number>(0);

  // Track active user interactions to pause heartbeats when idle (> 2.5 min)
  useEffect(() => {
    const markActive = () => {
      lastUserInteractionRef.current = Date.now();
    };
    window.addEventListener('mousemove', markActive, { passive: true });
    window.addEventListener('keydown', markActive, { passive: true });
    window.addEventListener('touchstart', markActive, { passive: true });
    window.addEventListener('click', markActive, { passive: true });
    return () => {
      window.removeEventListener('mousemove', markActive);
      window.removeEventListener('keydown', markActive);
      window.removeEventListener('touchstart', markActive);
      window.removeEventListener('click', markActive);
    };
  }, []);

  // Real-Time Firestore Presence: Lightweight heartbeat throttled to 10m with Idle, Hidden & Quota Sleep
  useEffect(() => {
    saveUserRealtime(currentUserRef.current, selfPeerId).catch(console.error);
    lastPresenceSavedRef.current = Date.now();

    const interval = setInterval(() => {
      if (document.hidden || isQuotaSaverActive()) return;
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      // Pause Firestore heartbeats if user is idle (> 10 minutes); PeerMesh keeps local peers instant
      if (Date.now() - lastUserInteractionRef.current > 600000) return;
      if (Date.now() - lastPresenceSavedRef.current < 580000) return;

      lastPresenceSavedRef.current = Date.now();
      saveUserRealtime(currentUserRef.current, selfPeerId, { isHeartbeat: true }).catch(console.error);
    }, 600000);

    const handleBeforeUnload = () => {
      if (!isQuotaSaverActive() && (typeof navigator === 'undefined' || navigator.onLine)) {
        saveUserRealtime({ ...currentUserRef.current, status: 'offline' }, selfPeerId).catch(() => {});
      }
    };
    window.addEventListener('beforeunload', handleBeforeUnload);

    return () => {
      clearInterval(interval);
      window.removeEventListener('beforeunload', handleBeforeUnload);
    };
  }, [currentUser.id, selfPeerId, quotaSyncVersion]);

  const sortedContactsKey = useMemo(
    () => [...(currentUser.contacts || [])].sort().join(','),
    [currentUser.contacts]
  );

  // Real-Time Firestore Presence & Contacts Subscription: Only approved contacts are loaded (Zero-Public-Discovery)
  useEffect(() => {
    const contactIds = currentUserRef.current.contacts || [];
    const unsubscribe = subscribeUserContactsRealtime(currentUser.id, contactIds, (approvedContacts: User[]) => {
      setUsers(() => {
        const map = new Map<string, User>();
        map.set(currentUser.id, currentUserRef.current);

        for (const u of approvedContacts) {
          if (u.id === currentUser.id) continue;
          map.set(u.id, u);
        }
        return Array.from(map.values());
      });
    });

    return () => {
      unsubscribe();
    };
  }, [currentUser.id, sortedContactsKey, quotaSyncVersion]);

  // Enable mobile device notifications handler
  const handleEnableDeviceAlerts = useCallback(async () => {
    const res = await requestMobileNotificationPermission();
    setNotificationPermission(res);
    if (res === 'granted') {
      showDeviceNotification({
        title: 'Elie Chat Alerts Active',
        body: 'You will be notified of new messages, contact requests, and calls when mobile data reconnects.',
        tag: 'elie-alerts-enabled',
      }).catch(() => {});
    }
  }, []);

  // Register lightweight service worker & handle notification click jumps
  useEffect(() => {
    registerNotificationServiceWorker().catch(() => {});

    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      const handleSwMessage = (event: MessageEvent) => {
        if (event.data?.type === 'ELIE_NOTIFICATION_CLICK') {
          const payload = event.data.payload || {};
          if (payload.kind === 'contact_request') {
            setMobileScreen('sidebar');
          } else if (payload.targetId) {
            if (payload.isGroup) {
              setActiveRoomId(payload.targetId);
              setActiveDirectUserId(null);
            } else {
              setActiveDirectUserId(payload.targetId);
              setActiveRoomId(null);
            }
            setMobileScreen('chat');
          }
        }
      };
      navigator.serviceWorker.addEventListener('message', handleSwMessage);
      return () => {
        navigator.serviceWorker.removeEventListener('message', handleSwMessage);
      };
    }
  }, []);

  // Mobile Data / Network Offline-to-Online Detection & Missed Messages / Contact Requests Alert
  const wasOfflineRef = useRef<boolean>(false);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastHiddenAtRef = useRef<number>(0);
  const startupSummaryShownForUserRef = useRef<string | null>(null);

  const evaluateMissedItemsAfterReconnect = useCallback(() => {
    const counts = unreadCountsRef.current;
    const totalUnreadMsgs = Object.values(counts).reduce((sum, c) => sum + c, 0);
    const pendingReqs = incomingContactRequestsRef.current;
    const pendingInvs = pendingInvitationsRef.current;

    if (totalUnreadMsgs === 0 && pendingReqs.length === 0 && pendingInvs.length === 0) {
      return;
    }

    let firstUnreadTarget: { id: string; isGroup: boolean; label: string } | undefined;
    for (const [convKey, cnt] of Object.entries(counts)) {
      if (cnt <= 0) continue;
      if (convKey.startsWith('room__')) {
        const rId = convKey.replace('room__', '');
        const room = roomsRef.current.find((r) => r.id === rId);
        firstUnreadTarget = { id: rId, isGroup: true, label: room?.name || 'Group Chat' };
      } else {
        const parts = convKey.split('__');
        const otherId = parts.find((id) => id !== currentUserRef.current.id);
        if (otherId) {
          firstUnreadTarget = { id: otherId, isGroup: false, label: 'Direct Message' };
        }
      }
      if (firstUnreadTarget) break;
    }

    setReconnectSummary({
      unreadMessagesCount: totalUnreadMsgs,
      pendingContactRequestsCount: pendingReqs.length,
      pendingInvitationsCount: pendingInvs.length,
      firstUnreadTarget,
      firstContactRequestSender: pendingReqs[0]?.senderName,
    });

    playMessageNotification();

    const parts: string[] = [];
    if (totalUnreadMsgs > 0) {
      parts.push(`${totalUnreadMsgs} unread message${totalUnreadMsgs > 1 ? 's' : ''}`);
    }
    if (pendingReqs.length > 0) {
      parts.push(`${pendingReqs.length} new contact request${pendingReqs.length > 1 ? 's' : ''}`);
    }
    if (pendingInvs.length > 0) {
      parts.push(`${pendingInvs.length} group invitation${pendingInvs.length > 1 ? 's' : ''}`);
    }

    showDeviceNotification({
      title: 'Elie Chat · Mobile Data Connected',
      body: `You have ${parts.join(' and ')}.`,
      tag: 'elie-reconnect-summary',
      data: firstUnreadTarget
        ? { kind: 'message', targetId: firstUnreadTarget.id, isGroup: firstUnreadTarget.isGroup }
        : { kind: 'contact_request' },
    }).catch(() => {});
  }, []);

  // Run a one-time post-sync check once initial unread messages or contact requests load over mobile data
  useEffect(() => {
    if (startupSummaryShownForUserRef.current === currentUser.id) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;

    const totalUnread = Object.values(unreadCounts).reduce((sum, c) => sum + c, 0);
    const hasPendingItems =
      totalUnread > 0 || incomingContactRequests.length > 0 || pendingInvitations.length > 0;

    if (!hasPendingItems) return;

    const startupTimer = setTimeout(() => {
      startupSummaryShownForUserRef.current = currentUser.id;
      evaluateMissedItemsAfterReconnect();
    }, 600);

    return () => clearTimeout(startupTimer);
  }, [
    currentUser.id,
    unreadCounts,
    incomingContactRequests.length,
    pendingInvitations.length,
    evaluateMissedItemsAfterReconnect,
  ]);

  useEffect(() => {
    const handleOffline = () => {
      wasOfflineRef.current = true;
      setIsConnected(false);
    };

    const handleOnline = () => {
      setIsConnected(true);
      if (!isQuotaSaverActive()) {
        enableNetwork(db).catch(() => {});
      }

      if (wasOfflineRef.current) {
        wasOfflineRef.current = false;
        if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
        // Allow 1.1s for Firestore onSnapshot to pull missed messages & contact requests
        reconnectTimerRef.current = setTimeout(() => {
          evaluateMissedItemsAfterReconnect();
        }, 1100);
      }
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        lastHiddenAtRef.current = Date.now();
        return;
      }

      if (navigator.onLine) {
        setIsConnected(true);
        if (!isQuotaSaverActive()) {
          enableNetwork(db).catch(() => {});
        }
        const wasBackgroundedLong =
          lastHiddenAtRef.current > 0 && Date.now() - lastHiddenAtRef.current > 15000;
        lastHiddenAtRef.current = 0;

        if (wasOfflineRef.current || wasBackgroundedLong) {
          wasOfflineRef.current = false;
          if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
          reconnectTimerRef.current = setTimeout(() => {
            evaluateMissedItemsAfterReconnect();
          }, 1100);
        }
      }
    };

    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      if (reconnectTimerRef.current) clearTimeout(reconnectTimerRef.current);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [evaluateMissedItemsAfterReconnect]);

  // Real-Time Contact Requests Subscription (Incoming requests + live device alert)
  const seenContactReqIdsRef = useRef<Set<string>>(new Set());
  const hasLoadedInitialContactReqsRef = useRef<boolean>(false);

  useEffect(() => {
    hasLoadedInitialContactReqsRef.current = false;
    seenContactReqIdsRef.current.clear();

    const unsub = subscribeIncomingContactRequests(currentUser.id, (reqs) => {
      setIncomingContactRequests(reqs);

      if (!hasLoadedInitialContactReqsRef.current) {
        hasLoadedInitialContactReqsRef.current = true;
        reqs.forEach((r) => seenContactReqIdsRef.current.add(r.id));
        return;
      }

      reqs.forEach((r) => {
        if (!seenContactReqIdsRef.current.has(r.id)) {
          seenContactReqIdsRef.current.add(r.id);
          playMessageNotification();
          showDeviceNotification({
            title: 'New Contact Request · Elie Chat',
            body: `${r.senderName} (@${r.senderUsername || 'user'}) wants to connect with you.`,
            tag: `contact-req-${r.id}`,
            data: { kind: 'contact_request' },
          }).catch(() => {});
        }
      });
    });
    return () => {
      unsub();
    };
  }, [currentUser.id, quotaSyncVersion]);

  // Real-Time Firestore Subscription: Channels & Groups (scoped public + member rooms)
  useEffect(() => {
    const unsubscribe = subscribeRoomsRealtime((firestoreRooms) => {
      // Seed missing default rooms at most once across sessions to avoid repeat writes
      if (!hasSeededRoomsRef.current && firestoreRooms.length > 0) {
        hasSeededRoomsRef.current = true;
        const alreadySeededLocally = localStorage.getItem('elie_default_rooms_seeded_v1') === '1';
        if (!alreadySeededLocally) {
          const existingIds = new Set(firestoreRooms.map((r) => r.id));
          let missingCount = 0;
          DEFAULT_ROOMS.forEach((r) => {
            if (!existingIds.has(r.id)) {
              missingCount++;
              saveRoomRealtime(r).catch(console.error);
            }
          });
          if (missingCount === 0) {
            try {
              localStorage.setItem('elie_default_rooms_seeded_v1', '1');
            } catch {
              // ignore
            }
          }
        }
      }

      setRooms(() => {
        const map = new Map<string, Room>();
        DEFAULT_ROOMS.forEach((r) => map.set(r.id, r));
        firestoreRooms.forEach((r) => map.set(r.id, r));
        return Array.from(map.values());
      });
    }, currentUser.id);

    return () => {
      unsubscribe();
    };
  }, [currentUser.id, quotaSyncVersion]);

  // Real-Time Firestore Subscriptions: Group Invitations, Join Requests & In-App Notifications
  useEffect(() => {
    const unsubInvitations = subscribeUserInvitations(currentUser.id, (invs) => {
      setPendingInvitations(invs);
    });

    const unsubUserRequests = subscribeUserJoinRequests(currentUser.id, (reqs) => {
      setUserSubmittedRequests(reqs);
    });

    const unsubNotifs = subscribeUserNotifications(currentUser.id, (notifs) => {
      setNotifications(notifs);
    });

    return () => {
      unsubInvitations();
      unsubUserRequests();
      unsubNotifs();
    };
  }, [currentUser.id, quotaSyncVersion]);

  // Reset message pagination when switching rooms or peers
  useEffect(() => {
    setMessagePageSize(isLowBandwidthConnection() ? 12 : 20);
  }, [activeRoomId, activeDirectUserId]);

  // Subscribe to Firestore Quota status
  useEffect(() => {
    const unsub = subscribeQuotaStatus((status) => {
      setQuotaStatus(status);
    });
    return () => unsub();
  }, []);

  const handleLoadEarlierMessages = useCallback(() => {
    setMessagePageSize((prev) => prev + (isLowBandwidthConnection() ? 12 : 20));
    setIsLoadingEarlierMessages(false);
  }, []);

  const canAccessActiveConversation = useMemo(() => {
    if (activeDirectUserId !== null) return true;
    if (!activeRoomId || activeRoomId === META_AI_ROOM_ID) return false;
    const room = rooms.find((r) => r.id === activeRoomId);
    if (!room?.isPrivate) return true;
    const isInvited = pendingInvitations.some((inv) => inv.groupId === activeRoomId);
    return isGroupMember(room, currentUser.id) || isInvited;
  }, [activeDirectUserId, activeRoomId, rooms, pendingInvitations, currentUser.id]);

  // Real-Time Firestore Subscription: Messages for currently open conversation
  useEffect(() => {
    const isGroup = activeDirectUserId === null;
    const targetId = isGroup ? activeRoomId : activeDirectUserId;
    if (!targetId || targetId === META_AI_ROOM_ID || !canAccessActiveConversation) {
      setMessages([]);
      return;
    }

    if (isGroup) {
      // Track group room read timestamp locally (zero Firestore writes)
      markGroupRoomReadLocally(targetId);
      setUnreadCounts((prev) => {
        const key = `room__${targetId}`;
        if (!prev[key]) return prev;
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }

    const conversationId = getConversationId(currentUser.id, targetId, isGroup);

    // Hydrate cached messages immediately for instant render & offline resilience
    const cachedMsgs = getCachedConversationMessages(conversationId);
    if (cachedMsgs.length > 0) {
      setMessages(cachedMsgs);
    }

    const activeRoomObj = isGroup ? rooms.find((r) => r.id === targetId) : undefined;
    const unsubscribe = subscribeConversationMessages(
      conversationId,
      (cloudMessages: Message[]) => {
        setMessages((prev) => {
          const pendingSending = prev.filter((m) => m.status === 'sending');
          if (cloudMessages.length === 0) {
            const initialForRoom = INITIAL_MESSAGES.filter((m) => m.targetId === targetId);
            const base = initialForRoom.length > 0 ? initialForRoom : [];
            return [...base, ...pendingSending];
          }
          const cloudIds = new Set(cloudMessages.map((m) => m.id));
          const stillPending = pendingSending.filter((m) => !cloudIds.has(m.id));
          return [...cloudMessages, ...stillPending];
        });

        // Mark 1-on-1 DM messages delivered & read in Firestore; groups are tracked locally
        markMessagesAsDeliveredRealtime(cloudMessages, currentUser.id).catch(console.error);
        markMessagesAsReadRealtime(
          cloudMessages,
          currentUser.id,
          currentUser.readReceiptsEnabled !== false
        ).catch(console.error);
      },
      messagePageSize,
      {
        isGroup,
        isPrivateRoom: Boolean(activeRoomObj?.isPrivate),
        currentUserId: currentUser.id,
      }
    );

    return () => {
      unsubscribe();
    };
  }, [activeRoomId, activeDirectUserId, currentUser.id, currentUser.readReceiptsEnabled, canAccessActiveConversation, messagePageSize, quotaSyncVersion]);

  // Real-Time Firestore Subscription: Track recent messages, DM & local group unread counts, and new-message alerts
  const seenMessageIdsRef = useRef<Set<string>>(new Set());
  const hasLoadedInitialMessagesRef = useRef<boolean>(false);

  useEffect(() => {
    hasLoadedInitialMessagesRef.current = false;
    seenMessageIdsRef.current.clear();

    const unsubscribe = subscribeAllMessagesRealtime((allMessages: Message[]) => {
      setAllRecentMessages(allMessages);
      const counts: Record<string, number> = {};
      const groupLastReadMap = getGroupLastReadMap();

      allMessages.forEach((msg: Message) => {
        if (msg.senderId === currentUser.id) return;
        // Scoped DM check: only count 1-on-1 DMs where currentUser is the recipient
        if (!msg.isGroup && msg.targetId !== currentUser.id) return;
        // Private group check: only count unread for private groups where user is an active member
        if (msg.isGroup) {
          const room = roomsRef.current.find((r) => r.id === msg.targetId);
          if (room?.isPrivate && !isGroupMember(room, currentUser.id)) return;
        }

        if (msg.isGroup) {
          const currentlyViewingRoom =
            activeDirectUserIdRef.current === null && activeRoomIdRef.current === msg.targetId;
          const lastReadTs = groupLastReadMap[msg.targetId] || 0;
          if (!currentlyViewingRoom && msg.timestamp > lastReadTs) {
            const key = `room__${msg.targetId}`;
            counts[key] = (counts[key] || 0) + 1;
          }
        } else {
          const isRead = msg.readBy && msg.readBy.includes(currentUser.id);
          if (!isRead) {
            const key = [currentUser.id, msg.senderId].sort().join('__');
            counts[key] = (counts[key] || 0) + 1;
          }
        }
      });

      setUnreadCounts(counts);

      if (!hasLoadedInitialMessagesRef.current) {
        hasLoadedInitialMessagesRef.current = true;
        allMessages.forEach((m) => seenMessageIdsRef.current.add(m.id));
        return;
      }

      // Notify on genuinely new incoming messages addressed to this user
      allMessages.forEach((msg: Message) => {
        if (seenMessageIdsRef.current.has(msg.id)) return;
        seenMessageIdsRef.current.add(msg.id);
        if (msg.senderId === currentUser.id) return;
        if (!msg.isGroup && msg.targetId !== currentUser.id) return;
        if (msg.isGroup) {
          const room = roomsRef.current.find((r) => r.id === msg.targetId);
          if (room?.isPrivate && !isGroupMember(room, currentUser.id)) return;
        }

        const isRead = msg.readBy && msg.readBy.includes(currentUser.id);
        if (isRead) return;

        // Notify if app is backgrounded or message belongs to a different thread
        const viewingSender =
          (!msg.isGroup && activeDirectUserIdRef.current === msg.senderId && !document.hidden) ||
          (msg.isGroup && activeDirectUserIdRef.current === null && activeRoomIdRef.current === msg.targetId && !document.hidden);

        if (!viewingSender) {
          playMessageNotification();
          const previewText = msg.voiceAudio
            ? 'Sent a voice message'
            : msg.mediaType === 'video'
            ? `Sent a video${msg.fileName ? `: ${msg.fileName}` : ''}`
            : msg.mediaType === 'file'
            ? `Sent a document: ${msg.fileName || 'Attachment'}`
            : msg.mediaType === 'image'
            ? 'Sent a photo'
            : msg.text || 'New message';

          showDeviceNotification({
            title: `${msg.senderName} · Elie Chat`,
            body: previewText.slice(0, 140),
            tag: `msg-${msg.conversationId}`,
            data: {
              kind: 'message',
              targetId: msg.isGroup ? msg.targetId : msg.senderId,
              isGroup: msg.isGroup,
            },
          }).catch(() => {});
        }
      });
    }, 15, currentUser.id);

    return () => {
      unsubscribe();
    };
  }, [currentUser.id, quotaSyncVersion]);

  // Derive Recent Chatted Contacts (active conversations with known contacts)
  const recentChattedContacts = useMemo(() => {
    const otherContacts = users.filter((u) => u.id !== currentUser.id);
    const list: { user: User; lastMessage?: Message; unreadCount: number }[] = [];

    otherContacts.forEach((contact) => {
      const contactMsgs = allRecentMessages.filter(
        (m) =>
          !m.isGroup &&
          ((m.senderId === currentUser.id && m.targetId === contact.id) ||
            (m.senderId === contact.id && m.targetId === currentUser.id))
      );

      const convId = [currentUser.id, contact.id].sort().join('__');
      const unread = unreadCounts[convId] || 0;

      if (contactMsgs.length > 0) {
        const sorted = [...contactMsgs].sort((a, b) => b.timestamp - a.timestamp);
        list.push({
          user: contact,
          lastMessage: sorted[0],
          unreadCount: unread,
        });
      }
    });

    list.sort((a, b) => (b.lastMessage?.timestamp || 0) - (a.lastMessage?.timestamp || 0));
    return list;
  }, [users, allRecentMessages, currentUser.id, unreadCounts]);

  // Real-Time Firestore Subscription: Incoming WebRTC Call Signaling (stable ref avoids listener churn)
  useEffect(() => {
    const unsubscribe = subscribeIncomingCalls(
      currentUser.id,
      (call: CallSession) => {
        if (currentCallRef.current) {
          rejectCallSession(call.id).catch(() => {});
          return;
        }

        playCallingRing();
        setIncomingCallData({
          callId: call.id,
          callType: call.type,
          caller: {
            id: call.callerId,
            name: call.callerName,
            avatar: call.callerAvatar,
          },
          isGroup: call.isGroup,
          targetId: call.callerId,
        });

        if (document.hidden) {
          showDeviceNotification({
            title: `Incoming ${call.type === 'video' ? 'Video' : 'Voice'} Call`,
            body: `${call.callerName} is calling you on Elie Chat`,
            tag: `call-${call.id}`,
            requireInteraction: true,
          }).catch(() => {});
        }
      },
      (cancelledCallId: string) => {
        if (incomingCallDataRef.current?.callId === cancelledCallId) {
          stopRingtone();
          setIncomingCallData(null);
        }
      }
    );

    return () => {
      unsubscribe();
    };
  }, [currentUser.id, quotaSyncVersion]);

  // Handle Starting a Call (Real WebRTC with HD Audio & Video + Firestore Signaling)
  const handleStartCall = async (type: 'audio' | 'video', targetUser?: User, room?: Room) => {
    const isGroup = Boolean(room);
    const callId = `call-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
    const targetId = isGroup ? room!.id : (targetUser?.id || activeDirectUserId!);

    try {
      const { stream, hasRealVideo, warningMessage } = await getUserMediaSafe(
        buildMediaConstraints({ audio: true, video: type === 'video', facingMode }),
        currentUser.name
      );

      localStreamRef.current = stream;
      setLocalStreamState(stream);
      setMediaWarning(warningMessage || null);
      const initialCameraOff = type === 'audio' || !hasRealVideo;
      setIsCameraOff(initialCameraOff);
      setIsMuted(false);
      setCallConnectionState('connecting');

      const stopLocalMonitor = attachCallAudioMonitor('local', stream, (pId, isSpk) => {
        setSpeakingPeers((prev) => ({ ...prev, [pId]: isSpk }));
      });
      audioMonitorsRef.current.push(stopLocalMonitor);

      if (!isGroup && targetUser) {
        callRoleRef.current = 'caller';
        playCallingRing();

        let remoteMonitorStop: (() => void) | null = null;

        const session = await startOutgoingCall({
          callId,
          caller: currentUser,
          receiverId: targetUser.id,
          isGroup: false,
          type,
          localStream: stream,
          onRemoteStream: (remStream) => {
            setRemoteStreams((prev) => new Map(prev).set(targetUser.id, remStream));
            if (remoteMonitorStop) remoteMonitorStop();
            remoteMonitorStop = attachCallAudioMonitor(targetUser.id, remStream, (pId, isSpk) => {
              setSpeakingPeers((prev) => ({ ...prev, [pId]: isSpk }));
            });
            audioMonitorsRef.current.push(remoteMonitorStop);
          },
          onCallStateChange: (status) => {
            if (status === 'accepted') {
              stopRingtone();
              playCallConnected();
            } else if (status === 'rejected' || status === 'ended') {
              stopRingtone();
              playCallEnded();
              endCallCleanup();
            }
          },
          onConnectionStateChange: (connState) => {
            setCallConnectionState(connState);
          },
          onRemoteMediaStateChange: (state) => {
            setCurrentCall((prev) => {
              if (!prev) return prev;
              return {
                ...prev,
                participants: prev.participants.map((p) =>
                  p.userId === targetUser.id
                    ? {
                        ...p,
                        ...(typeof state.isMuted === 'boolean' ? { isMuted: state.isMuted } : {}),
                        ...(typeof state.isCameraOff === 'boolean' ? { isCameraOff: state.isCameraOff } : {}),
                      }
                    : p
                ),
              };
            });
          },
          onCallEnded: () => {
            playCallEnded();
            endCallCleanup();
          },
        });

        activeWebRTCSessionRef.current = session;
      } else {
        callRoleRef.current = null;
        if (peerMeshRef.current) {
          peerMeshRef.current.startCall(
            callId,
            type,
            targetId,
            isGroup,
            stream,
            room?.memberIds || []
          );
        }
        if (isGroup && room) {
          saveRoomRealtime({
            ...room,
            activeCall: {
              callId,
              callType: type,
              startedAt: Date.now(),
              participants: [currentUser.id],
            },
          }).catch(() => {});
        }
        setCallConnectionState('connected');
      }

      const initialCall: ActiveCall = {
        callId,
        type,
        isGroup,
        targetId,
        initiatorId: currentUser.id,
        initiatorName: currentUser.name,
        initiatorAvatar: currentUser.avatar,
        startedAt: Date.now(),
        participants: [
          {
            userId: currentUser.id,
            name: currentUser.name,
            avatar: currentUser.avatar,
            isMuted: false,
            isCameraOff: initialCameraOff,
            isScreenSharing: false,
            joinedAt: Date.now(),
          },
          ...(targetUser
            ? [
                {
                  userId: targetUser.id,
                  name: targetUser.name,
                  avatar: targetUser.avatar,
                  isMuted: false,
                  isCameraOff: type === 'audio',
                  isScreenSharing: false,
                  joinedAt: Date.now(),
                },
              ]
            : []),
        ],
      };

      setCurrentCall(initialCall);
    } catch (err) {
      console.error('Failed to initiate call:', err);
      stopRingtone();
    }
  };

  // Accept Incoming WebRTC Call
  const handleAcceptIncomingCall = async () => {
    if (!incomingCallData) return;
    stopRingtone();
    const { callId, callType, caller, isGroup } = incomingCallData;

    try {
      const { stream, hasRealVideo, warningMessage } = await getUserMediaSafe(
        buildMediaConstraints({ audio: true, video: callType === 'video', facingMode }),
        currentUser.name
      );

      localStreamRef.current = stream;
      setLocalStreamState(stream);
      setMediaWarning(warningMessage || null);
      const initialCameraOff = callType === 'audio' || !hasRealVideo;
      setIsCameraOff(initialCameraOff);
      setIsMuted(false);
      setCallConnectionState('connecting');

      const stopLocalMonitor = attachCallAudioMonitor('local', stream, (pId, isSpk) => {
        setSpeakingPeers((prev) => ({ ...prev, [pId]: isSpk }));
      });
      audioMonitorsRef.current.push(stopLocalMonitor);

      if (!isGroup) {
        callRoleRef.current = 'receiver';
        let remoteMonitorStop: (() => void) | null = null;

        const session = await answerIncomingCall({
          callId,
          answeringUser: currentUser,
          localStream: stream,
          onRemoteStream: (remStream) => {
            setRemoteStreams((prev) => new Map(prev).set(caller.id, remStream));
            if (remoteMonitorStop) remoteMonitorStop();
            remoteMonitorStop = attachCallAudioMonitor(caller.id, remStream, (pId, isSpk) => {
              setSpeakingPeers((prev) => ({ ...prev, [pId]: isSpk }));
            });
            audioMonitorsRef.current.push(remoteMonitorStop);
          },
          onCallStateChange: (status) => {
            if (status === 'ended') {
              playCallEnded();
              endCallCleanup();
            }
          },
          onConnectionStateChange: (connState) => {
            setCallConnectionState(connState);
          },
          onRemoteMediaStateChange: (state) => {
            setCurrentCall((prev) => {
              if (!prev) return prev;
              return {
                ...prev,
                participants: prev.participants.map((p) =>
                  p.userId === caller.id
                    ? {
                        ...p,
                        ...(typeof state.isMuted === 'boolean' ? { isMuted: state.isMuted } : {}),
                        ...(typeof state.isCameraOff === 'boolean' ? { isCameraOff: state.isCameraOff } : {}),
                      }
                    : p
                ),
              };
            });
          },
          onCallEnded: () => {
            playCallEnded();
            endCallCleanup();
          },
        });

        activeWebRTCSessionRef.current = session;
      }

      const callObj: ActiveCall = {
        callId,
        type: callType,
        isGroup,
        targetId: caller.id,
        initiatorId: caller.id,
        initiatorName: caller.name,
        initiatorAvatar: caller.avatar || '',
        startedAt: Date.now(),
        participants: [
          {
            userId: caller.id,
            name: caller.name,
            avatar: caller.avatar || '',
            isMuted: false,
            isCameraOff: callType === 'audio',
            isScreenSharing: false,
            joinedAt: Date.now(),
          },
          {
            userId: currentUser.id,
            name: currentUser.name,
            avatar: currentUser.avatar,
            isMuted: false,
            isCameraOff: initialCameraOff,
            isScreenSharing: false,
            joinedAt: Date.now(),
          },
        ],
      };

      setCurrentCall(callObj);
      setIncomingCallData(null);
      playCallConnected();
    } catch (err) {
      console.error('Failed to answer call:', err);
      setIncomingCallData(null);
    }
  };

  // Decline Incoming Call
  const handleDeclineIncomingCall = () => {
    if (!incomingCallData) return;
    stopRingtone();
    rejectCallSession(incomingCallData.callId).catch(() => {});
    setIncomingCallData(null);
  };

  // Join Existing Group Room Call
  const handleJoinRoomCall = async (room: Room) => {
    const callId = room.activeCall?.callId || `call-${room.id}-${Date.now()}`;
    const callType = room.activeCall?.callType || 'video';
    const existingParticipantIds = room.activeCall?.participants || [];

    const { stream, hasRealVideo, warningMessage } = await getUserMediaSafe(
      buildMediaConstraints({ audio: true, video: callType === 'video', facingMode }),
      currentUser.name
    );

    localStreamRef.current = stream;
    setLocalStreamState(stream);
    setMediaWarning(warningMessage || null);
    const initialCameraOff = callType === 'audio' || !hasRealVideo;
    setIsCameraOff(initialCameraOff);
    setIsMuted(false);

    const stopLocalMonitor = attachCallAudioMonitor('local', stream, (pId, isSpk) => {
      setSpeakingPeers((prev) => ({ ...prev, [pId]: isSpk }));
    });
    audioMonitorsRef.current.push(stopLocalMonitor);

    if (peerMeshRef.current) {
      peerMeshRef.current.joinGroupRoomCall(callId, room.id, stream, existingParticipantIds);
    }

    const updatedParticipantIds = Array.from(new Set([...existingParticipantIds, currentUser.id]));
    saveRoomRealtime({
      ...room,
      activeCall: {
        callId,
        callType,
        startedAt: room.activeCall?.startedAt || Date.now(),
        participants: updatedParticipantIds,
      },
    }).catch(() => {});

    const participantEntries = updatedParticipantIds.map((uid) => {
      const matched = users.find((u) => u.id === uid);
      return {
        userId: uid,
        name: uid === currentUser.id ? currentUser.name : matched?.name || 'Member',
        avatar: uid === currentUser.id ? currentUser.avatar : matched?.avatar || '',
        isMuted: false,
        isCameraOff: uid === currentUser.id ? initialCameraOff : callType === 'audio',
        isScreenSharing: false,
        joinedAt: Date.now(),
      };
    });

    const callObj: ActiveCall = {
      callId,
      type: callType,
      isGroup: true,
      targetId: room.id,
      initiatorId: room.createdById,
      initiatorName: room.name,
      initiatorAvatar: '',
      startedAt: Date.now(),
      participants: participantEntries,
    };

    setCurrentCall(callObj);
    setCallConnectionState('connected');
    playCallConnected();
  };

  // End / Leave Call
  const handleEndCall = () => {
    playCallEnded();
    endCallCleanup();
  };

  // Toggle Microphone & sync state to remote peer
  const handleToggleMic = (muted: boolean) => {
    setIsMuted(muted);
    if (localStreamRef.current) {
      localStreamRef.current.getAudioTracks().forEach((track) => {
        track.enabled = !muted;
      });
    }
    const call = currentCallRef.current;
    if (call) {
      if (!call.isGroup && callRoleRef.current) {
        updateCallParticipantMediaState(call.callId, callRoleRef.current, { isMuted: muted });
      } else {
        peerMeshRef.current?.broadcastCallParticipantStatus(call.callId, { isMuted: muted });
      }
      setCurrentCall((prev) =>
        prev
          ? {
              ...prev,
              participants: prev.participants.map((p) =>
                p.userId === currentUser.id ? { ...p, isMuted: muted } : p
              ),
            }
          : prev
      );
    }
  };

  // Toggle Video Camera (supports turning camera ON mid-call during voice calls!)
  const handleToggleVideo = async (cameraOff: boolean) => {
    let resolvedCameraOff = cameraOff;
    const stream = localStreamRef.current;

    if (!cameraOff && stream) {
      const existingVideoTracks = stream.getVideoTracks().filter((t) => t.readyState === 'live');
      if (existingVideoTracks.length > 0) {
        existingVideoTracks.forEach((t) => {
          t.enabled = true;
        });
      } else {
        // Dynamically acquire HD camera when upgrading from voice-only to video
        const newVideoTrack = await acquireCameraTrack(facingMode);
        if (newVideoTrack) {
          stream.addTrack(newVideoTrack);
          setLocalStreamState(new MediaStream(stream.getTracks()));
          setMediaWarning(null);

          if (activeWebRTCSessionRef.current) {
            const pc = activeWebRTCSessionRef.current.peerConnection;
            const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
            if (sender) {
              await sender.replaceTrack(newVideoTrack).catch(() => {});
            } else {
              pc.addTrack(newVideoTrack, stream);
            }
            tunePeerConnectionQuality(pc);
          }
          peerMeshRef.current?.replaceVideoTrack(newVideoTrack);
        } else {
          resolvedCameraOff = true;
          setMediaWarning('Camera permission unavailable — staying on HD voice audio.');
        }
      }
    } else if (stream) {
      stream.getVideoTracks().forEach((track) => {
        track.enabled = false;
      });
    }

    setIsCameraOff(resolvedCameraOff);

    const call = currentCallRef.current;
    if (call) {
      if (!call.isGroup && callRoleRef.current) {
        updateCallParticipantMediaState(call.callId, callRoleRef.current, {
          isCameraOff: resolvedCameraOff,
        });
      } else {
        peerMeshRef.current?.broadcastCallParticipantStatus(call.callId, {
          isCameraOff: resolvedCameraOff,
        });
      }
      setCurrentCall((prev) =>
        prev
          ? {
              ...prev,
              participants: prev.participants.map((p) =>
                p.userId === currentUser.id ? { ...p, isCameraOff: resolvedCameraOff } : p
              ),
            }
          : prev
      );
    }
  };

  // Switch Front / Back Camera (Mobile Support)
  const handleSwitchCamera = async () => {
    const nextMode = facingMode === 'user' ? 'environment' : 'user';
    setFacingMode(nextMode);

    try {
      const newVideoTrack = await acquireCameraTrack(nextMode);

      if (localStreamRef.current && newVideoTrack) {
        const oldTrack = localStreamRef.current.getVideoTracks()[0];
        if (oldTrack) {
          localStreamRef.current.removeTrack(oldTrack);
          oldTrack.stop();
        }
        localStreamRef.current.addTrack(newVideoTrack);
        setLocalStreamState(new MediaStream(localStreamRef.current.getTracks()));

        if (activeWebRTCSessionRef.current) {
          const pc = activeWebRTCSessionRef.current.peerConnection;
          const sender = pc.getSenders().find((s) => s.track && s.track.kind === 'video');
          if (sender) {
            sender.replaceTrack(newVideoTrack).catch(console.error);
          } else {
            pc.addTrack(newVideoTrack, localStreamRef.current);
          }
          tunePeerConnectionQuality(pc);
        }
        peerMeshRef.current?.replaceVideoTrack(newVideoTrack);
      }
    } catch (err) {
      console.warn('Could not flip camera to mode:', nextMode, err);
    }
  };

  // Toggle Screen Sharing
  const handleToggleScreenShare = async (): Promise<boolean> => {
    const restoreCameraAfterShare = async () => {
      setIsScreenSharing(false);
      if (!localStreamRef.current) return;
      const oldScreenTrack = localStreamRef.current.getVideoTracks()[0];
      if (oldScreenTrack) {
        localStreamRef.current.removeTrack(oldScreenTrack);
        oldScreenTrack.stop();
      }
      if (!isCameraOff) {
        const camTrack = await acquireCameraTrack(facingMode);
        if (camTrack && localStreamRef.current) {
          localStreamRef.current.addTrack(camTrack);
          setLocalStreamState(new MediaStream(localStreamRef.current.getTracks()));
          if (activeWebRTCSessionRef.current) {
            const pc = activeWebRTCSessionRef.current.peerConnection;
            const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
            if (sender) {
              sender.replaceTrack(camTrack).catch(() => {});
            } else {
              pc.addTrack(camTrack, localStreamRef.current);
            }
            tunePeerConnectionQuality(pc);
          }
          peerMeshRef.current?.replaceVideoTrack(camTrack);
          return;
        }
      }
      setLocalStreamState(new MediaStream(localStreamRef.current.getTracks()));
    };

    if (isScreenSharing) {
      await restoreCameraAfterShare();
      return false;
    } else {
      try {
        const displayStream = await navigator.mediaDevices.getDisplayMedia({ video: true });
        const screenTrack = displayStream.getVideoTracks()[0];

        if (localStreamRef.current && screenTrack) {
          const oldTrack = localStreamRef.current.getVideoTracks()[0];
          if (oldTrack) {
            localStreamRef.current.removeTrack(oldTrack);
            oldTrack.stop();
          }
          localStreamRef.current.addTrack(screenTrack);
          setLocalStreamState(new MediaStream(localStreamRef.current.getTracks()));

          if (activeWebRTCSessionRef.current) {
            const pc = activeWebRTCSessionRef.current.peerConnection;
            const sender = pc.getSenders().find((s) => s.track && s.track.kind === 'video');
            if (sender) {
              sender.replaceTrack(screenTrack).catch(console.error);
            } else {
              pc.addTrack(screenTrack, localStreamRef.current);
            }
            tunePeerConnectionQuality(pc);
          }
          peerMeshRef.current?.replaceVideoTrack(screenTrack);

          screenTrack.onended = () => {
            restoreCameraAfterShare();
          };
          setIsScreenSharing(true);
          return true;
        }
      } catch (err) {
        console.warn('Screen share canceled or failed', err);
      }
      return false;
    }
  };

  // Create Channel / Group
  const handleCreateRoom = async (roomData: {
    name: string;
    description: string;
    type: 'text' | 'voice-video';
    isCustomGroup: boolean;
    isPrivate?: boolean;
    requiresApproval?: boolean;
    icon?: string;
    category?: string;
    memberIds?: string[];
  }) => {
    const isCustom = roomData.isCustomGroup;
    const isPrivate = isCustom ? (roomData.isPrivate ?? true) : false;
    const requiresApproval = isCustom ? (roomData.requiresApproval ?? true) : false;

    const newRoom: Room = {
      id: `room-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      name: roomData.name,
      description: roomData.description,
      type: roomData.type,
      isCustomGroup: isCustom,
      isPrivate,
      requiresApproval,
      icon: roomData.icon || (isCustom ? '👥' : '💬'),
      category: roomData.category || 'Community',
      memberIds: [currentUser.id], // Creator is the initial confirmed member; others must accept invitations
      adminIds: [currentUser.id],
      createdById: currentUser.id,
      createdByName: currentUser.name,
      createdAt: Date.now(),
    };

    setRooms((prev) => [...prev.filter((r) => r.id !== newRoom.id), newRoom]);
    setActiveRoomId(newRoom.id);
    setActiveDirectUserId(null);
    setMobileScreen('chat');

    await saveRoomRealtime(newRoom).catch(console.error);

    // If other peers were selected in the creation modal, send formal invitations to them
    if (isCustom && roomData.memberIds && roomData.memberIds.length > 0) {
      const inviteeIds = roomData.memberIds.filter((id) => id !== currentUser.id);
      for (const inviteeId of inviteeIds) {
        const inviteeUser = users.find((u) => u.id === inviteeId);
        if (inviteeUser) {
          sendGroupInvitation({
            group: newRoom,
            inviter: currentUser,
            invitee: inviteeUser,
          }).catch(console.error);
        }
      }
    }
  };

  // Delete Room
  const handleDeleteRoom = async (roomId: string) => {
    setRooms((prev) => prev.filter((r) => r.id !== roomId));
    if (activeRoomId === roomId) {
      setActiveRoomId('global-connect');
    }
    await deleteRoomRealtime(roomId).catch(console.error);
  };

  // Respond to Group Invitation
  const handleRespondInvitation = async (invitation: GroupInvitation, accept: boolean) => {
    try {
      await respondToInvitation(invitation, currentUser, accept);
      setPendingInvitations((prev) => prev.filter((i) => i.id !== invitation.id));
      if (accept) {
        setActiveRoomId(invitation.groupId);
        setActiveDirectUserId(null);
        setMobileScreen('chat');
      }
    } catch (err) {
      console.error('Failed to respond to invitation:', err);
    }
  };

  // Request to Join Group
  const handleRequestJoinGroup = async (group: Room) => {
    try {
      await createJoinRequest(group, currentUser);
      alert(`Join request sent for "${group.name}". A group administrator has been notified.`);
    } catch (err: any) {
      alert(err.message || 'Failed to submit join request.');
    }
  };

  // Select Notification
  const handleSelectNotification = (notif: InAppNotification) => {
    if (notif.type === 'join_request' && notif.targetId) {
      const room = rooms.find((r) => r.id === notif.targetId);
      if (room) {
        setManagingGroup({ room, initialTab: 'requests' });
        return;
      }
    }
    if (notif.isGroup && notif.targetId) {
      setActiveRoomId(notif.targetId);
      setActiveDirectUserId(null);
      setMobileScreen('chat');
    } else if (notif.targetId) {
      setActiveDirectUserId(notif.targetId);
      setActiveRoomId(null);
      setMobileScreen('chat');
    }
  };

  // Send Message (Instant Optimistic Local Render in Microseconds + Real Firestore Cloud Persistence)
  const handleSendMessage = async (payload: {
    id?: string;
    text: string;
    mediaUrl?: string;
    mediaType?: 'image' | 'video' | 'file' | 'audio';
    fileName?: string;
    fileSize?: number;
    storagePath?: string;
    mimeType?: string;
    voiceAudio?: string;
    voiceDuration?: number;
    replyTo?: { id: string; senderName: string; text: string };
    status?: 'sending' | 'sent';
  }): Promise<string> => {
    const isGroup = activeDirectUserId === null;
    const targetId = isGroup ? activeRoomId! : activeDirectUserId!;

    // Enforce private group message protection: non-members cannot send
    if (isGroup) {
      const room = rooms.find((r) => r.id === targetId);
      if (room?.isPrivate && !isGroupMember(room, currentUser.id)) {
        alert('Access denied: You must be an approved active member to send messages to this private group.');
        return '';
      }
    }

    const conversationId = getConversationId(currentUser.id, targetId, isGroup);
    const msgId = payload.id || `msg-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;

    const newMsg: Message = {
      id: msgId,
      conversationId,
      targetId,
      isGroup,
      senderId: currentUser.id,
      senderName: currentUser.name,
      senderAvatar: currentUser.avatar,
      text: payload.text,
      mediaUrl: payload.mediaUrl,
      mediaType: payload.mediaType,
      fileName: payload.fileName,
      fileSize: payload.fileSize,
      storagePath: payload.storagePath,
      mimeType: payload.mimeType,
      voiceAudio: payload.voiceAudio,
      voiceDuration: payload.voiceDuration,
      replyTo: payload.replyTo,
      status: payload.status || 'sent',
      readBy: [currentUser.id],
      reactions: {},
      timestamp: Date.now(),
    };

    // Instant local state update (< 0.1ms) + instant WebSocket/WebRTC delivery
    messagesRef.current = [...messagesRef.current, newMsg];
    setMessages((prev) => [...prev, newMsg]);

    if (payload.status !== 'sending') {
      realtimeWsRef.current?.sendChatMessage(newMsg);
      peerMeshRef.current?.sendMessage(newMsg);
      const room = isGroup ? rooms.find((r) => r.id === targetId) : undefined;
      await saveMessageRealtime(newMsg, {
        isPrivateRoom: Boolean(room?.isPrivate),
        roomMemberIds: room?.memberIds,
      }).catch(console.error);
    }

    return msgId;
  };

  // Update existing message with uploaded permanent media URL and save to Firestore
  const handleUpdateMessage = async (messageId: string, updates: Partial<Message>) => {
    const existing = messagesRef.current.find((m) => m.id === messageId);
    const merged = existing ? { ...existing, ...updates } : null;

    // 1. Update local state synchronously
    if (merged) {
      messagesRef.current = messagesRef.current.map((m) => (m.id === messageId ? merged : m));
    }
    setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, ...updates } : m)));

    // 2. Broadcast update over WebSocket immediately + persist to Firestore
    if (merged) {
      realtimeWsRef.current?.updateChatMessage(
        messageId,
        merged.targetId,
        merged.isGroup,
        merged.senderId,
        updates
      );
    }
    if (existing?.status === 'sending' && merged && merged.status !== 'sending') {
      realtimeWsRef.current?.sendChatMessage(merged);
      peerMeshRef.current?.sendMessage(merged);
      const room = merged.isGroup ? rooms.find((r) => r.id === merged.targetId) : undefined;
      await saveMessageRealtime(merged, {
        isPrivateRoom: Boolean(room?.isPrivate),
        roomMemberIds: room?.memberIds,
      }).catch(console.error);
    } else {
      await updateMessageMediaRealtime(messageId, updates).catch(console.error);
    }
  };

  // Send Reaction
  const handleSendReaction = (messageId: string, emoji: string) => {
    realtimeWsRef.current?.sendReaction(messageId, emoji);
    const targetMsg = messagesRef.current.find((m) => m.id === messageId);
    if (targetMsg) {
      const currentUsers = targetMsg.reactions[emoji] || [];
      const hasReacted = currentUsers.includes(currentUser.id);
      const nextUsers = hasReacted
        ? currentUsers.filter((id) => id !== currentUser.id)
        : [...currentUsers, currentUser.id];
      const nextReactions = { ...targetMsg.reactions, [emoji]: nextUsers };
      if (nextUsers.length === 0) {
        delete nextReactions[emoji];
      }
      peerMeshRef.current?.sendReaction(messageId, nextReactions);
      updateMessageReactionsRealtime(messageId, nextReactions).catch(console.error);
    }
    setMessages((prev) =>
      prev.map((m) => {
        if (m.id !== messageId) return m;
        const currentUsers = m.reactions[emoji] || [];
        const hasReacted = currentUsers.includes(currentUser.id);
        const nextUsers = hasReacted
          ? currentUsers.filter((id) => id !== currentUser.id)
          : [...currentUsers, currentUser.id];
        const nextReactions = { ...m.reactions, [emoji]: nextUsers };
        if (nextUsers.length === 0) {
          delete nextReactions[emoji];
        }
        return { ...m, reactions: nextReactions };
      })
    );
  };

  // Send Typing Indicator
  const handleSendTyping = (isTyping: boolean) => {
    const isGroup = activeDirectUserId === null;
    const targetId = isGroup ? activeRoomId! : activeDirectUserId!;
    if (!targetId || targetId === META_AI_ROOM_ID) return;
    realtimeWsRef.current?.sendTyping(targetId, isGroup, isTyping);
    if (peerMeshRef.current) {
      peerMeshRef.current.sendTyping(targetId, isGroup, isTyping);
    }
  };

  // Send in-call chat message
  const handleSendInCallMessage = async (text: string) => {
    if (!currentCall) return;
    const isGroup = currentCall.isGroup;
    const targetId = currentCall.targetId;
    const conversationId = getConversationId(currentUser.id, targetId, isGroup);

    const newMsg: Message = {
      id: `msg-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
      conversationId,
      targetId,
      isGroup,
      senderId: currentUser.id,
      senderName: currentUser.name,
      senderAvatar: currentUser.avatar,
      text,
      status: 'sent',
      readBy: [currentUser.id],
      reactions: {},
      timestamp: Date.now(),
    };

    setMessages((prev) => [...prev, newMsg]);
    const room = isGroup ? rooms.find((r) => r.id === targetId) : undefined;
    await saveMessageRealtime(newMsg, {
      isPrivateRoom: Boolean(room?.isPrivate),
      roomMemberIds: room?.memberIds,
    }).catch(console.error);
  };

  // Filter messages for current active room or direct user
  const currentRoom: Room | null = useMemo(() => {
    if (activeRoomId === META_AI_ROOM_ID) {
      return {
        id: META_AI_ROOM_ID,
        name: strings.metaAiTitle,
        description: strings.metaAiSubtitle,
        type: 'text',
        isPrivate: true,
        createdById: 'system',
        createdAt: 0,
      };
    }
    return rooms.find((r) => r.id === activeRoomId) || null;
  }, [activeRoomId, rooms, strings.metaAiTitle, strings.metaAiSubtitle]);
  const directUser = users.find((u) => u.id === activeDirectUserId) || null;

  const filteredMessages = messages.filter((m) => {
    if (activeDirectUserId) {
      return (
        !m.isGroup &&
        ((m.senderId === currentUser.id && m.targetId === activeDirectUserId) ||
          (m.senderId === activeDirectUserId && m.targetId === currentUser.id))
      );
    } else {
      return m.isGroup && m.targetId === activeRoomId;
    }
  });

  const activeTyping = typingUsers.filter(
    (t) => t.targetId === (activeDirectUserId || activeRoomId)
  );

  const realOnlineCount = useMemo(() => countOnlineUsers(users, liveNow), [users, liveNow]);

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden bg-slate-950 font-sans text-slate-100 antialiased">
      {/* 3-Zone Top Navigation */}
      <TopNav
        currentUser={currentUser}
        activeTab={activeTab}
        setActiveTab={(tab) => {
          setActiveTab(tab);
          if (tab === 'chats') setMobileScreen('sidebar');
        }}
        activeCalls={activeCalls}
        onOpenProfile={() => setIsProfileModalOpen(true)}
        onOpenMultiTab={() => setIsMultiTabOpen(true)}
        onOpenAuthModal={() => setIsAuthModalOpen(true)}
        isConnected={isConnected}
        onlineCount={realOnlineCount}
        onToggleMobileSidebar={() => setMobileScreen((prev) => prev === 'sidebar' ? 'chat' : 'sidebar')}
        isMobileSidebarOpen={mobileScreen === 'sidebar'}
        notifications={notifications}
        onSelectNotification={handleSelectNotification}
        onOpenAllContacts={() => setIsAllContactsOpen(true)}
        contactsCount={users.filter((u) => u.id !== currentUser.id).length}
        notificationPermission={notificationPermission}
        onEnableDeviceAlerts={handleEnableDeviceAlerts}
        language={language}
        onChangeLanguage={handleChangeLanguage}
        onOpenMetaAi={() => setIsMetaAiOpen((prev) => !prev)}
        isMetaAiOpen={isMetaAiOpen}
      />

      {/* Google Maps Platform Quota Exceeded Top-Level Sticky Banner */}
      {gmpQuotaExceeded && (
        <div
          role="alert"
          className="sticky top-0 z-50 bg-amber-950/95 border-b border-amber-500/50 px-4 py-2 text-xs text-amber-100 flex flex-wrap items-center justify-between gap-2 shrink-0"
        >
          <span>
            Google Maps API key quota reached — interactive maps temporarily paused.{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-300 hover:text-white"
            >
              See AI Studio documentation
            </a>
          </span>
          <button
            type="button"
            onClick={() => setGmpQuotaExceeded(false)}
            className="text-amber-300 hover:text-white px-2 py-0.5 rounded bg-amber-900/60 hover:bg-amber-800 text-[11px] font-medium"
          >
            {strings.dismiss}
          </button>
        </div>
      )}

      {/* Offline / Mobile Data Off Banner */}
      {!isConnected && (
        <div className="bg-slate-900 border-b border-amber-500/40 px-4 py-2 text-xs text-amber-200 flex items-center justify-between gap-3 shrink-0 z-30">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-amber-400 shrink-0" />
            <span>
              <strong>{strings.offlineMode}</strong> {strings.offlineModeDesc}
            </span>
          </div>
        </div>
      )}

      {/* Mobile Data Reconnect Summary Banner (Unread Messages + New Contact Requests) */}
      {isConnected && reconnectSummary && (
        <div className="bg-emerald-950/90 border-b border-emerald-500/40 px-4 py-2.5 text-xs text-emerald-100 flex flex-wrap items-center justify-between gap-2.5 shrink-0 z-30">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse shrink-0" />
            <span className="truncate">
              <strong>{strings.dataReconnected}</strong>{' '}
              {reconnectSummary.unreadMessagesCount > 0 && (
                <span>
                  {reconnectSummary.unreadMessagesCount} {strings.newMessagesCount}
                </span>
              )}
              {reconnectSummary.unreadMessagesCount > 0 && reconnectSummary.pendingContactRequestsCount > 0 && ' · '}
              {reconnectSummary.pendingContactRequestsCount > 0 && (
                <span>
                  {reconnectSummary.pendingContactRequestsCount} {strings.newContactRequestsCount}
                  {reconnectSummary.firstContactRequestSender ? ` (${strings.from} ${reconnectSummary.firstContactRequestSender})` : ''}
                </span>
              )}
              {reconnectSummary.pendingInvitationsCount > 0 && (
                <span>
                  {(reconnectSummary.unreadMessagesCount > 0 || reconnectSummary.pendingContactRequestsCount > 0) ? ' · ' : ''}
                  {reconnectSummary.pendingInvitationsCount} {strings.groupInvitesCount}
                </span>
              )}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {reconnectSummary.firstUnreadTarget && (
              <button
                type="button"
                onClick={() => {
                  const t = reconnectSummary.firstUnreadTarget!;
                  if (t.isGroup) {
                    setActiveRoomId(t.id);
                    setActiveDirectUserId(null);
                  } else {
                    setActiveDirectUserId(t.id);
                    setActiveRoomId(null);
                  }
                  setActiveTab('chats');
                  setMobileScreen('chat');
                  setReconnectSummary(null);
                }}
                className="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-[11px] font-semibold transition-colors"
              >
                {strings.viewMessage}
              </button>
            )}
            {reconnectSummary.pendingContactRequestsCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  setActiveTab('chats');
                  setMobileScreen('sidebar');
                  setReconnectSummary(null);
                }}
                className="px-2.5 py-1 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-[11px] font-semibold transition-colors"
              >
                {strings.viewRequests}
              </button>
            )}
            {notificationPermission === 'default' && (
              <button
                type="button"
                onClick={handleEnableDeviceAlerts}
                className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-[11px] font-medium border border-slate-700 transition-colors"
              >
                {strings.enableMobileAlerts}
              </button>
            )}
            <button
              type="button"
              onClick={() => setReconnectSummary(null)}
              className="text-emerald-300 hover:text-white px-2 py-1 rounded text-[11px] font-medium"
            >
              {strings.dismiss}
            </button>
          </div>
        </div>
      )}

      {/* Firestore Spark Free Quota Status Notification */}
      {quotaStatus.isQuotaExhausted && (
        <div className="bg-amber-950/90 border-b border-amber-500/40 px-4 py-2 text-xs text-amber-200 flex items-center justify-between gap-3 shrink-0 z-30 animate-fadeIn">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse shrink-0" />
            <span className="truncate">
              <strong>{strings.quotaSaver}</strong> {strings.quotaSaverDesc}
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <a
              href="https://console.firebase.google.com/project/academic-technique-v6tvw/firestore/databases/ai-studio-eliechat-1c9606e2-c4ee-4dae-8600-237ae51d164a/data?openUpgradeDialog=true"
              target="_blank"
              rel="noopener noreferrer"
              className="text-amber-950 hover:text-black px-2.5 py-0.5 rounded text-[11px] font-semibold bg-amber-300 hover:bg-amber-200 transition-colors"
            >
              Upgrade Plan
            </a>
            <button
              type="button"
              onClick={() => {
                clearQuotaExhausted();
                enableNetwork(db).catch(() => {});
                testConnection(true).catch(() => {});
                setQuotaSyncVersion((v) => v + 1);
              }}
              className="text-amber-100 hover:text-white px-2.5 py-0.5 rounded text-[11px] font-semibold bg-amber-700/70 hover:bg-amber-600 transition-colors"
            >
              {strings.retrySync}
            </button>
            <button
              type="button"
              onClick={() => setQuotaStatus({ isQuotaExhausted: false, message: '' })}
              className="text-amber-400 hover:text-white px-2.5 py-0.5 rounded text-[11px] font-medium bg-amber-900/50 hover:bg-amber-800 transition-colors"
            >
              {strings.dismiss}
            </button>
          </div>
        </div>
      )}

      {/* Main App Workspace */}
      <div className="flex-1 flex overflow-hidden relative">
        {/* Real-time Sidebar with Channels, Direct Peers, and Unread Counts */}
        <Sidebar
          currentUser={currentUser}
          rooms={rooms}
          activeRoomId={activeRoomId}
          onSelectRoom={(roomId) => {
            setActiveRoomId(roomId);
            setActiveDirectUserId(null);
            setMobileScreen('chat');
          }}
          users={users}
          currentUserId={currentUser.id}
          activeDirectUserId={activeDirectUserId}
          onSelectDirectUser={(userId) => {
            setActiveDirectUserId(userId);
            setMobileScreen('chat');
          }}
          activeCalls={activeCalls}
          onStart1on1Call={(targetUser, type) => {
            setActiveDirectUserId(targetUser.id);
            setMobileScreen('chat');
            handleStartCall(type, targetUser);
          }}
          onJoinRoomCall={handleJoinRoomCall}
          onCreateChannelClick={() => setIsCreateChannelOpen(true)}
          onDeleteRoom={handleDeleteRoom}
          unreadCounts={unreadCounts}
          onlineCount={realOnlineCount}
          isMobileChatActive={mobileScreen === 'chat'}
          onCloseMobile={() => setMobileScreen('chat')}
          pendingInvitations={pendingInvitations}
          onRespondInvitation={handleRespondInvitation}
          onOpenGroupManagement={(g, tab) => setManagingGroup({ room: g, initialTab: tab })}
          onRequestJoinGroup={handleRequestJoinGroup}
          incomingContactRequests={incomingContactRequests}
          onAcceptContactRequest={handleAcceptContactRequest}
          onRejectContactRequest={handleRejectContactRequest}
          onOpenAddContact={() => setIsAddContactOpen(true)}
          recentChattedContacts={recentChattedContacts}
          onOpenAllContacts={() => setIsAllContactsOpen(true)}
          onOpenProfile={() => setIsProfileModalOpen(true)}
          language={language}
        />

        {/* Main Workspace: World Map or Live Conversation */}
        {activeTab === 'world-map' ? (
          <div className="flex-1 flex flex-col overflow-hidden">
            <Suspense fallback={<div className="flex-1 flex items-center justify-center text-xs text-slate-400">Loading World Map...</div>}>
              <WorldMapView
                currentUser={currentUser}
                users={users}
                onStartCall={(targetUser, type) => {
                  setActiveDirectUserId(targetUser.id);
                  setMobileScreen('chat');
                  handleStartCall(type, targetUser);
                }}
                onSelectDirectUser={(userId) => {
                  setActiveDirectUserId(userId);
                  setActiveTab('chats');
                  setMobileScreen('chat');
                }}
                onJoinRoomCall={handleJoinRoomCall}
                worldStageRoom={rooms.find((r) => r.id === 'world-video-stage') || rooms[1]}
              />
            </Suspense>
          </div>
        ) : (
          <div className={`flex-1 flex flex-col overflow-hidden ${mobileScreen === 'sidebar' ? 'hidden md:flex' : 'flex'}`}>
            <ChatArea
              currentUser={currentUser}
              currentRoom={activeDirectUserId ? null : currentRoom}
              directUser={directUser}
              messages={filteredMessages}
              typingUsers={activeTyping}
              onSendMessage={handleSendMessage}
              onUpdateMessage={handleUpdateMessage}
              onSendReaction={handleSendReaction}
              onSendTyping={handleSendTyping}
              onStartCall={(type) => {
                if (activeDirectUserId && directUser) {
                  handleStartCall(type, directUser);
                } else if (currentRoom) {
                  handleStartCall(type, undefined, currentRoom);
                }
              }}
              onJoinRoomCall={() => {
                if (currentRoom) handleJoinRoomCall(currentRoom);
              }}
              onDeleteRoom={handleDeleteRoom}
              onDeleteMessage={(msgId) => {
                deleteMessageRealtime(msgId).catch(console.error);
                setMessages((prev) => prev.filter((m) => m.id !== msgId));
              }}
              onBackToSidebar={() => setMobileScreen('sidebar')}
              onOpenGroupManagement={(room, tab) => setManagingGroup({ room, initialTab: tab })}
              onRequestJoinGroup={handleRequestJoinGroup}
              hasPendingJoinRequest={
                currentRoom
                  ? userSubmittedRequests.some(
                      (r) => r.groupId === currentRoom.id && r.status === 'pending'
                    )
                  : false
              }
              pendingInvitation={activeRoomId ? pendingInvitations.find((inv) => inv.groupId === activeRoomId) : undefined}
              onRespondInvitation={handleRespondInvitation}
              hasMoreMessages={filteredMessages.length >= messagePageSize}
              onLoadEarlierMessages={handleLoadEarlierMessages}
              isLoadingEarlier={isLoadingEarlierMessages}
              language={language}
            />
          </div>
        )}
      </div>

      <Suspense fallback={null}>
        {/* Active Voice / Video Call Modal Interface */}
        {currentCall && (
          <ActiveCallModal
            call={currentCall}
            currentUser={currentUser}
            webrtcManager={peerMeshRef.current}
            localStream={localStreamState}
            remoteStreams={remoteStreams}
            speakingPeers={speakingPeers}
            callConnectionState={callConnectionState}
            facingMode={facingMode}
            mediaWarning={mediaWarning}
            onEndCall={handleEndCall}
            onToggleMic={handleToggleMic}
            onToggleVideo={handleToggleVideo}
            onSwitchCamera={handleSwitchCamera}
            onToggleScreenShare={handleToggleScreenShare}
            isScreenSharing={isScreenSharing}
            isMuted={isMuted}
            isCameraOff={isCameraOff}
            inCallMessages={filteredMessages.slice(-25)}
            onSendInCallMessage={handleSendInCallMessage}
          />
        )}

        {/* Incoming Call Ringing Dialog */}
        {incomingCallData && (
          <IncomingCallModal
            caller={incomingCallData.caller}
            callType={incomingCallData.callType}
            onAccept={handleAcceptIncomingCall}
            onDecline={handleDeclineIncomingCall}
          />
        )}

        {/* Simple Registration & Login Modal */}
        {isAuthModalOpen && (
          <AuthModal
            isOpen={isAuthModalOpen}
            onClose={() => setIsAuthModalOpen(false)}
            onAuthSuccess={(authenticatedUser) => {
              setCurrentUser(authenticatedUser);
              saveUserRealtime(authenticatedUser, selfPeerId).catch(console.error);
            }}
          />
        )}

        {/* Profile & Presence Modal */}
        {isProfileModalOpen && (
          <UserProfileModal
            currentUser={currentUser}
            onClose={() => setIsProfileModalOpen(false)}
            onOpenAuthModal={() => setIsAuthModalOpen(true)}
            onUnblockUser={handleUnblockUser}
            onOpenAllContacts={() => setIsAllContactsOpen(true)}
            contactsCount={users.filter((u) => u.id !== currentUser.id).length}
            rooms={rooms}
            pendingInvitations={pendingInvitations}
            onSelectRoom={(roomId) => {
              setActiveRoomId(roomId);
              setActiveDirectUserId(null);
              setMobileScreen('chat');
              setIsProfileModalOpen(false);
            }}
            onSave={(updates) => {
              const updated = {
                ...currentUser,
                ...updates,
              };
              setCurrentUser(updated);
              saveUserRealtime(updated, selfPeerId).catch(console.error);
            }}
          />
        )}

        {/* Find and Add Contact by Exact @Username Modal */}
        {isAddContactOpen && (
          <AddContactModal
            isOpen={isAddContactOpen}
            onClose={() => setIsAddContactOpen(false)}
            currentUser={currentUser}
            onContactRequestSent={() => {}}
          />
        )}

        {/* All My Known Contacts Directory Modal */}
        {isAllContactsOpen && (
          <AllContactsModal
            isOpen={isAllContactsOpen}
            onClose={() => setIsAllContactsOpen(false)}
            currentUser={currentUser}
            contacts={users}
            unreadCounts={unreadCounts}
            rooms={rooms}
            pendingInvitations={pendingInvitations}
            onSelectRoom={(roomId) => {
              setActiveRoomId(roomId);
              setActiveDirectUserId(null);
              setMobileScreen('chat');
            }}
            onRespondInvitation={handleRespondInvitation}
            onSelectDirectUser={(userId) => {
              setActiveDirectUserId(userId);
              setActiveRoomId(null);
              setMobileScreen('chat');
            }}
            onStartCall={(targetUser, type) => {
              setActiveDirectUserId(targetUser.id);
              setMobileScreen('chat');
              handleStartCall(type, targetUser);
            }}
            onRemoveContact={handleRemoveContact}
            onOpenAddContact={() => setIsAddContactOpen(true)}
          />
        )}

        {/* Create Channel / Group Modal */}
        {isCreateChannelOpen && (
          <CreateChannelModal
            onClose={() => setIsCreateChannelOpen(false)}
            onCreate={handleCreateRoom}
            availableUsers={users}
            currentUserId={currentUser.id}
          />
        )}

        {/* Group Management Modal */}
        {managingGroup && (
          <GroupManagementModal
            group={managingGroup.room}
            currentUser={currentUser}
            allUsers={users}
            onClose={() => setManagingGroup(null)}
            initialTab={managingGroup.initialTab}
            onGroupUpdated={() => {
              // Updated group re-syncs through onSnapshot
            }}
          />
        )}

        {/* Multi-Tab Testing Helper Modal */}
        {isMultiTabOpen && (
          <MultiTabHelperModal
            onClose={() => setIsMultiTabOpen(false)}
            selfPeerId={selfPeerId}
            onSwitchPersona={(personaKey) => {
              const url = new URL(window.location.href);
              url.searchParams.set('persona', personaKey);
              window.location.href = url.toString();
            }}
          />
        )}

        {/* Meta AI Information Assistant Drawer (Private per User) */}
        {isMetaAiOpen && (
          <MetaAiModal
            isOpen={isMetaAiOpen}
            onClose={() => setIsMetaAiOpen(false)}
            userId={currentUser.id}
            language={language}
            onChangeLanguage={handleChangeLanguage}
          />
        )}
      </Suspense>
    </div>
  );
}
