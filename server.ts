import 'dotenv/config';
import express from 'express';
import { createServer } from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(express.json({ limit: '25mb' }));

const server = createServer(app);
const wss = new WebSocketServer({ server });

interface UserLocation {
  city: string;
  country: string;
  flag: string;
  timezone: string;
  lat: number;
  lng: number;
}

interface User {
  id: string;
  name: string;
  avatar: string;
  status: 'online' | 'away' | 'busy' | 'in-call';
  customStatus?: string;
  location?: UserLocation;
  lastActive: number;
}

interface Message {
  id: string;
  targetId: string; // roomId or userId (for DM)
  isGroup: boolean;
  senderId: string;
  senderName: string;
  senderAvatar: string;
  text: string;
  mediaUrl?: string;
  mediaType?: 'image' | 'file';
  voiceAudio?: string; // base64 data url for voice note
  voiceDuration?: number;
  reactions: Record<string, string[]>; // emoji -> array of userIds
  replyTo?: {
    id: string;
    senderName: string;
    text: string;
  };
  timestamp: number;
}

interface Room {
  id: string;
  name: string;
  description: string;
  type: 'text' | 'voice-video';
  createdById: string;
  createdAt: number;
  activeCall?: {
    callId: string;
    callType: 'audio' | 'video';
    startedAt: number;
    participants: string[]; // userIds
  };
}

interface ActiveCall {
  callId: string;
  type: 'audio' | 'video';
  isGroup: boolean;
  targetId: string; // roomId or recipientId
  initiatorId: string;
  initiatorName: string;
  initiatorAvatar: string;
  startedAt: number;
  participants: Map<string, {
    userId: string;
    name: string;
    avatar: string;
    isMuted: boolean;
    isCameraOff: boolean;
    isScreenSharing: boolean;
    joinedAt: number;
  }>;
}

// In-Memory Database
const clients = new Map<string, { ws: WebSocket; user: User }>();

const defaultRooms: Room[] = [
  {
    id: 'global-connect',
    name: 'Elie Chat Global Hub',
    description: 'Connecting people across all continents. Live chat, culture exchange, and cross-border syncs.',
    type: 'text',
    createdById: 'system',
    createdAt: Date.now() - 3600000 * 24,
  },
  {
    id: 'world-video-stage',
    name: 'World Video Stage 🌍',
    description: '24/7 Live multi-user video stage bridging Kigali, New York, Berlin, Tokyo & worldwide.',
    type: 'voice-video',
    createdById: 'system',
    createdAt: Date.now() - 3600000 * 24,
  },
  {
    id: 'kigali-africa',
    name: 'Kigali & Pan-Africa Hub',
    description: 'Rwanda, East Africa, and pan-African technology & culture connection.',
    type: 'text',
    createdById: 'system',
    createdAt: Date.now() - 3600000 * 20,
  },
  {
    id: 'global-voice-lounge',
    name: 'Global Voice Lounge 🎙️',
    description: 'Drop-in worldwide audio room. Hear voices from different continents in real time.',
    type: 'voice-video',
    createdById: 'system',
    createdAt: Date.now() - 3600000 * 18,
  }
];

const rooms = new Map<string, Room>(defaultRooms.map(r => [r.id, r]));

const messages: Message[] = [
  {
    id: 'm-init-1',
    targetId: 'global-connect',
    isGroup: true,
    senderId: 'user-elie',
    senderName: 'Elie Manirakiza',
    senderAvatar: '/src/assets/images/avatar_elie_1790670827487.jpg',
    text: 'Muraho and welcome to Elie Chat! 🌍 We built this platform to connect people living in different locations across the globe with instant real-time messaging, crisp voice calls, and multi-user video stages.',
    reactions: { '❤️': ['user-elie', 'system-elena'], '🌍': ['user-elie', 'system-marcus'] },
    timestamp: Date.now() - 3600000 * 3,
  },
  {
    id: 'm-init-2',
    targetId: 'global-connect',
    isGroup: true,
    senderId: 'system-elena',
    senderName: 'Elena Rostova',
    senderAvatar: '/src/assets/images/avatar_tech_lead_1790668646558.jpg',
    text: 'Greetings from Berlin, Germany! 🇩🇪 Even across 6,000+ kilometers, the peer-to-peer WebRTC connection is blazing fast with zero lag.',
    reactions: { '⚡': ['user-elie'] },
    timestamp: Date.now() - 3600000 * 2,
  },
  {
    id: 'm-init-3',
    targetId: 'global-connect',
    isGroup: true,
    senderId: 'system-marcus',
    senderName: 'Marcus Vance',
    senderAvatar: '/src/assets/images/avatar_designer_1790668663121.jpg',
    text: 'Good morning from New York, USA! 🇺🇸 Check out the World Map tab at the top to see live pins, local times, and start a call across the globe.',
    reactions: { '🚀': ['user-elie', 'system-elena'] },
    timestamp: Date.now() - 3600000 * 1,
  },
  {
    id: 'm-init-4',
    targetId: 'world-video-stage',
    isGroup: true,
    senderId: 'user-elie',
    senderName: 'Elie Manirakiza',
    senderAvatar: '/src/assets/images/avatar_elie_1790670827487.jpg',
    text: 'Jump into the World Video Stage above to experience live group video conference with participants anywhere in the world!',
    reactions: { '🎥': ['system-marcus'] },
    timestamp: Date.now() - 3600000 * 1,
  }
];

const activeCalls = new Map<string, ActiveCall>();

function broadcast(msg: object, filter?: (clientWs: WebSocket, user: User) => boolean) {
  const payload = JSON.stringify(msg);
  for (const [, client] of clients) {
    if (client.ws.readyState === WebSocket.OPEN) {
      if (!filter || filter(client.ws, client.user)) {
        client.ws.send(payload);
      }
    }
  }
}

function sendToUser(userId: string, msg: object) {
  const client = clients.get(userId);
  if (client && client.ws.readyState === WebSocket.OPEN) {
    client.ws.send(JSON.stringify(msg));
  }
}

function getSerializableActiveCalls() {
  const result: any[] = [];
  for (const call of activeCalls.values()) {
    result.push({
      callId: call.callId,
      type: call.type,
      isGroup: call.isGroup,
      targetId: call.targetId,
      initiatorId: call.initiatorId,
      initiatorName: call.initiatorName,
      initiatorAvatar: call.initiatorAvatar,
      startedAt: call.startedAt,
      participants: Array.from(call.participants.values()),
    });
  }
  return result;
}

wss.on('connection', (ws: WebSocket) => {
  let currentUserId: string | null = null;

  ws.on('message', (dataStr: string) => {
    try {
      const data = JSON.parse(dataStr);

      switch (data.type) {
        case 'ping': {
          ws.send(JSON.stringify({ type: 'pong', timestamp: Date.now() }));
          break;
        }

        case 'identify': {
          const userId = data.user?.id;
          if (!userId) return;
          currentUserId = userId;
          const user: User = {
            id: userId,
            name: data.user.name || 'Anonymous User',
            avatar: data.user.avatar || '',
            status: data.user.status || 'online',
            customStatus: data.user.customStatus,
            location: data.user.location,
            lastActive: Date.now(),
          };

          clients.set(userId, { ws, user });

          // Send back initial snapshot to this client
          const userList = Array.from(clients.values()).map(c => c.user);
          ws.send(
            JSON.stringify({
              type: 'init_sync',
              users: userList,
              rooms: Array.from(rooms.values()),
              messages: messages.slice(-150),
              activeCalls: getSerializableActiveCalls(),
            })
          );

          // Broadcast user_joined / presence_update to everyone else
          broadcast(
            {
              type: 'presence:update',
              user,
            },
            clientWs => clientWs !== ws
          );
          break;
        }

        case 'user:update_profile': {
          if (!currentUserId || !clients.has(currentUserId)) return;
          const client = clients.get(currentUserId)!;
          client.user = {
            ...client.user,
            name: data.name ?? client.user.name,
            avatar: data.avatar ?? client.user.avatar,
            status: data.status ?? client.user.status,
            customStatus: data.customStatus ?? client.user.customStatus,
            location: data.location ?? client.user.location,
            lastActive: Date.now(),
          };
          broadcast({
            type: 'presence:update',
            user: client.user,
          });
          break;
        }

        case 'chat:send': {
          const message: Message = {
            id: data.id || `msg-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
            targetId: data.targetId,
            isGroup: Boolean(data.isGroup),
            senderId: data.senderId,
            senderName: data.senderName,
            senderAvatar: data.senderAvatar,
            text: data.text || '',
            mediaUrl: data.mediaUrl,
            mediaType: data.mediaType,
            voiceAudio: data.voiceAudio,
            voiceDuration: data.voiceDuration,
            reactions: {},
            replyTo: data.replyTo,
            timestamp: Date.now(),
          };

          messages.push(message);
          if (messages.length > 500) messages.shift(); // keep last 500 messages

          // If it's a group, broadcast to all
          // If it's a DM, send to sender and receiver
          if (message.isGroup) {
            broadcast({
              type: 'chat:new_message',
              message,
            });
          } else {
            // TargetId is the recipient user ID
            sendToUser(message.targetId, {
              type: 'chat:new_message',
              message,
            });
            // also echo back to sender if not already sent
            sendToUser(message.senderId, {
              type: 'chat:new_message',
              message,
            });
          }
          break;
        }

        case 'chat:reaction': {
          const { messageId, emoji, userId } = data;
          const targetMsg = messages.find(m => m.id === messageId);
          if (targetMsg) {
            if (!targetMsg.reactions[emoji]) {
              targetMsg.reactions[emoji] = [];
            }
            const idx = targetMsg.reactions[emoji].indexOf(userId);
            if (idx > -1) {
              targetMsg.reactions[emoji].splice(idx, 1);
              if (targetMsg.reactions[emoji].length === 0) {
                delete targetMsg.reactions[emoji];
              }
            } else {
              targetMsg.reactions[emoji].push(userId);
            }

            broadcast({
              type: 'chat:reaction_updated',
              messageId,
              targetId: targetMsg.targetId,
              reactions: targetMsg.reactions,
            });
          }
          break;
        }

        case 'chat:typing': {
          const { targetId, isGroup, isTyping, userId, userName } = data;
          if (isGroup) {
            broadcast(
              {
                type: 'chat:user_typing',
                targetId,
                isGroup,
                isTyping,
                userId,
                userName,
              },
              clientWs => clientWs !== ws
            );
          } else {
            sendToUser(targetId, {
              type: 'chat:user_typing',
              targetId: userId, // from recipient's perspective, who is typing
              isGroup,
              isTyping,
              userId,
              userName,
            });
          }
          break;
        }

        case 'room:create': {
          const newRoom: Room = {
            id: (data.name || 'room').toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '') + '-' + Math.random().toString(36).substring(2, 6),
            name: data.name,
            description: data.description || '',
            type: data.isVoiceVideo ? 'voice-video' : 'text',
            createdById: data.userId,
            createdAt: Date.now(),
          };
          rooms.set(newRoom.id, newRoom);
          broadcast({
            type: 'room:created',
            room: newRoom,
          });
          break;
        }

        // ================= WEBRTC & CALL SIGNALING =================
        case 'call:initiate': {
          const { callId, callType, isGroup, targetId, initiator } = data;

          let existing = activeCalls.get(callId);
          if (!existing) {
            existing = {
              callId,
              type: callType,
              isGroup: Boolean(isGroup),
              targetId,
              initiatorId: initiator.id,
              initiatorName: initiator.name,
              initiatorAvatar: initiator.avatar,
              startedAt: Date.now(),
              participants: new Map(),
            };
            activeCalls.set(callId, existing);
          }

          existing.participants.set(initiator.id, {
            userId: initiator.id,
            name: initiator.name,
            avatar: initiator.avatar,
            isMuted: false,
            isCameraOff: callType === 'audio',
            isScreenSharing: false,
            joinedAt: Date.now(),
          });

          // If group call in a room, mark room active call
          if (isGroup) {
            const room = rooms.get(targetId);
            if (room) {
              room.activeCall = {
                callId,
                callType,
                startedAt: Date.now(),
                participants: Array.from(existing.participants.keys()),
              };
            }
          }

          // Broadcast active calls update
          broadcast({
            type: 'calls:updated',
            activeCalls: getSerializableActiveCalls(),
          });

          if (!isGroup) {
            // Send incoming call prompt directly to the recipient
            sendToUser(targetId, {
              type: 'call:incoming',
              callId,
              callType,
              isGroup: false,
              caller: initiator,
            });
          } else {
            // For group call, notify room participants
            broadcast(
              {
                type: 'call:room_call_started',
                callId,
                callType,
                roomId: targetId,
                initiator,
              },
              clientWs => clientWs !== ws
            );
          }
          break;
        }

        case 'call:join': {
          const { callId, user } = data;
          const call = activeCalls.get(callId);
          if (call) {
            call.participants.set(user.id, {
              userId: user.id,
              name: user.name,
              avatar: user.avatar,
              isMuted: false,
              isCameraOff: call.type === 'audio',
              isScreenSharing: false,
              joinedAt: Date.now(),
            });

            // Update room active call if group
            if (call.isGroup) {
              const room = rooms.get(call.targetId);
              if (room && room.activeCall) {
                room.activeCall.participants = Array.from(call.participants.keys());
              }
            }

            // Notify everyone in the call about new participant
            for (const participantId of call.participants.keys()) {
              sendToUser(participantId, {
                type: 'call:participant_joined',
                callId,
                participant: call.participants.get(user.id),
                allParticipants: Array.from(call.participants.values()),
              });
            }

            broadcast({
              type: 'calls:updated',
              activeCalls: getSerializableActiveCalls(),
            });
          }
          break;
        }

        case 'call:decline': {
          const { callId, recipientId, reason } = data;
          const call = activeCalls.get(callId);
          if (call) {
            sendToUser(call.initiatorId, {
              type: 'call:rejected',
              callId,
              recipientId,
              reason: reason || 'declined',
            });
            activeCalls.delete(callId);
            broadcast({
              type: 'calls:updated',
              activeCalls: getSerializableActiveCalls(),
            });
          }
          break;
        }

        case 'call:leave': {
          const { callId, userId } = data;
          const call = activeCalls.get(callId);
          if (call) {
            call.participants.delete(userId);

            // Notify remaining participants
            for (const participantId of call.participants.keys()) {
              sendToUser(participantId, {
                type: 'call:participant_left',
                callId,
                userId,
                remainingParticipants: Array.from(call.participants.values()),
              });
            }

            if (call.participants.size === 0 || (!call.isGroup && call.participants.size <= 1)) {
              // Call ended
              if (call.isGroup) {
                const room = rooms.get(call.targetId);
                if (room) {
                  delete room.activeCall;
                }
              }
              activeCalls.delete(callId);
              broadcast({
                type: 'call:ended',
                callId,
              });
            }

            broadcast({
              type: 'calls:updated',
              activeCalls: getSerializableActiveCalls(),
            });
          }
          break;
        }

        case 'call:participant_status': {
          const { callId, userId, isMuted, isCameraOff, isScreenSharing } = data;
          const call = activeCalls.get(callId);
          if (call) {
            const p = call.participants.get(userId);
            if (p) {
              if (isMuted !== undefined) p.isMuted = isMuted;
              if (isCameraOff !== undefined) p.isCameraOff = isCameraOff;
              if (isScreenSharing !== undefined) p.isScreenSharing = isScreenSharing;

              for (const pid of call.participants.keys()) {
                sendToUser(pid, {
                  type: 'call:participant_status_updated',
                  callId,
                  userId,
                  status: {
                    isMuted: p.isMuted,
                    isCameraOff: p.isCameraOff,
                    isScreenSharing: p.isScreenSharing,
                  },
                });
              }
            }
          }
          break;
        }

        case 'call:signal': {
          // WebRTC SDP offer, answer, or ICE candidate forwarded directly to toPeerId
          const { toPeerId, fromPeerId, callId, signal } = data;
          sendToUser(toPeerId, {
            type: 'call:signal',
            callId,
            fromPeerId,
            signal,
          });
          break;
        }
      }
    } catch (err) {
      console.error('Error handling WS message:', err);
    }
  });

  ws.on('close', () => {
    if (currentUserId && clients.has(currentUserId)) {
      const user = clients.get(currentUserId)!.user;
      clients.delete(currentUserId);

      // Remove from any active calls
      for (const [callId, call] of activeCalls.entries()) {
        if (call.participants.has(currentUserId)) {
          call.participants.delete(currentUserId);
          for (const pid of call.participants.keys()) {
            sendToUser(pid, {
              type: 'call:participant_left',
              callId,
              userId: currentUserId,
              remainingParticipants: Array.from(call.participants.values()),
            });
          }
          if (call.participants.size === 0 || (!call.isGroup && call.participants.size <= 1)) {
            activeCalls.delete(callId);
            if (call.isGroup) {
              const r = rooms.get(call.targetId);
              if (r) delete r.activeCall;
            }
          }
        }
      }

      broadcast({
        type: 'presence:user_left',
        userId: currentUserId,
        user,
      });

      broadcast({
        type: 'calls:updated',
        activeCalls: getSerializableActiveCalls(),
      });
    }
  });
});

// REST Health Check
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    connections: clients.size,
    activeCalls: activeCalls.size,
    rooms: rooms.size,
  });
});

const LANGUAGE_NAMES: Record<string, string> = {
  en: 'English',
  rw: 'Kinyarwanda (Ikinyarwanda)',
  sw: 'Swahili (Kiswahili)',
  fr: 'French (Français)',
};

let cachedAiClient: GoogleGenAI | null = null;
let cachedAiKey = '';
let searchGroundingCooldownUntil = 0;
let hydrogenCooldownUntil = 0;

interface CachedAiResponse {
  answer: string;
  sources: Array<{ title: string; uri: string }>;
  cachedAt: number;
}

const AI_CACHE_TTL_MS = 10 * 60 * 1000;
const AI_CACHE_MAX_ENTRIES = 200;
const aiResponseCache = new Map<string, CachedAiResponse>();

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  if (cachedAiClient && cachedAiKey === apiKey) {
    return cachedAiClient;
  }
  cachedAiKey = apiKey;
  cachedAiClient = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  return cachedAiClient;
}

function makeAiCacheKey(langCode: string, query: string, history: Array<{ role?: string; text?: string }>): string {
  const normalizedQuery = query.trim().toLowerCase().replace(/\s+/g, ' ');
  const lastTurn = history.length > 0 ? String(history[history.length - 1]?.text || '').trim().toLowerCase().slice(0, 120) : '';
  return `${langCode}::${lastTurn}::${normalizedQuery}`;
}

function getCachedAiResponse(key: string): CachedAiResponse | null {
  const entry = aiResponseCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.cachedAt > AI_CACHE_TTL_MS) {
    aiResponseCache.delete(key);
    return null;
  }
  aiResponseCache.delete(key);
  aiResponseCache.set(key, entry);
  return entry;
}

function setCachedAiResponse(key: string, value: Omit<CachedAiResponse, 'cachedAt'>): void {
  if (!value.answer.trim()) return;
  if (aiResponseCache.size >= AI_CACHE_MAX_ENTRIES) {
    const oldestKey = aiResponseCache.keys().next().value;
    if (oldestKey) aiResponseCache.delete(oldestKey);
  }
  aiResponseCache.set(key, {
    ...value,
    cachedAt: Date.now(),
  });
}

function buildMetaAiRequest(
  langCode: string,
  rawQuery: string,
  rawHistory: any[],
  lowBandwidth = false
) {
  const targetLanguageName = LANGUAGE_NAMES[langCode];
  const systemParts = [
    'You are Meta AI inside Elie Chat, a helpful, fast, accurate information assistant designed to help people find reliable facts, explanations, current news, educational guidance, and local or global information.',
    `CRITICAL LANGUAGE RULE: You MUST write your response naturally, clearly, and fluently in ${targetLanguageName}. Only use another language briefly if the user explicitly asks to translate something.`,
    lowBandwidth
      ? 'LOW-DATA MODE: Be concise, direct, and lightweight (2 short paragraphs or 3-5 brief bullet points) so the answer loads quickly on slow mobile internet.'
      : 'Keep answers direct, well-structured with short paragraphs or bullet points, factual, and easy to read on both desktop and mobile screens.',
    'When using search results, synthesize the facts clearly and concisely without fabricating details.',
  ];
  const systemInstruction = systemParts.join(' ');

  const maxTurns = lowBandwidth ? 2 : 6;
  const maxTurnChars = lowBandwidth ? 350 : 1200;
  const boundedHistory = rawHistory
    .slice(-maxTurns)
    .filter((item: any) => item && typeof item.text === 'string' && item.text.trim())
    .map((item: any) => ({
      role: item.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: String(item.text).slice(0, maxTurnChars) }],
    }));

  const contents = [
    ...boundedHistory,
    { role: 'user', parts: [{ text: rawQuery }] },
  ];

  return { systemInstruction, contents };
}

function extractGroundingSources(
  rawChunks: any[] | undefined,
  existingSources: Array<{ title: string; uri: string }> = [],
  seenUris: Set<string> = new Set(existingSources.map((s) => s.uri))
): Array<{ title: string; uri: string }> {
  if (!Array.isArray(rawChunks)) return existingSources;
  for (const chunk of rawChunks) {
    const uri = chunk?.web?.uri;
    const title = chunk?.web?.title;
    if (uri && !seenUris.has(uri)) {
      seenUris.add(uri);
      existingSources.push({
        title: title || uri,
        uri,
      });
      if (existingSources.length >= 6) break;
    }
  }
  return existingSources;
}

function isRetryableModelErr(err: any): boolean {
  const status = Number(err?.status || err?.code);
  const msg = String(err?.message || err?.name || '');
  return (
    status === 429 ||
    status === 503 ||
    status === 504 ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('DEADLINE_EXCEEDED') ||
    msg.includes('MODEL_TIMEOUT') ||
    msg.includes('SEARCH_TIMEOUT') ||
    msg.includes('Abort') ||
    msg.includes('high demand')
  );
}

async function withHardTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error(label)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function mapGeminiError(err: any): { status: number; code?: string; error: string } {
  const status = Number(err?.status || err?.code) || 500;
  const message = String(err?.message || 'Failed to retrieve information from AI.');

  if (
    status === 400 ||
    status === 403 ||
    message.includes('API_KEY_INVALID') ||
    message.includes('PERMISSION_DENIED')
  ) {
    return {
      status: status === 400 ? 400 : 403,
      code: 'API_KEY_INVALID',
      error: 'Please check your Gemini API key in the Settings > Secrets panel.',
    };
  }

  if (status === 429 || message.includes('RESOURCE_EXHAUSTED')) {
    return {
      status: 429,
      code: 'RESOURCE_EXHAUSTED',
      error: 'AI request quota reached temporarily. Please wait a moment and try again, or check Settings > Secrets.',
    };
  }

  if (status === 503 || message.includes('UNAVAILABLE') || message.includes('high demand')) {
    return {
      status: 503,
      code: 'MODEL_BUSY',
      error: 'Meta AI servers are experiencing brief high demand. Please tap Ask again in a second.',
    };
  }

  return {
    status: status >= 400 && status < 600 ? status : 500,
    error: message,
  };
}

// Meta AI Streaming Information Finder Endpoint (SSE + LRU Cache + Fast Model Failover)
app.post('/api/ai/ask-stream', async (req, res) => {
  const rawQuery = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
  const langCode = typeof req.body?.language === 'string' && LANGUAGE_NAMES[req.body.language]
    ? req.body.language
    : 'en';
  const rawHistory = Array.isArray(req.body?.history) ? req.body.history : [];
  const lowBandwidth = Boolean(req.body?.lowBandwidth);

  if (!rawQuery) {
    return res.status(400).json({ error: 'Please enter a question or topic to search.' });
  }
  if (rawQuery.length > 2000) {
    return res.status(400).json({ error: 'Question is too long (maximum 2000 characters).' });
  }

  const ai = getGeminiClient();
  if (!ai) {
    return res.status(503).json({
      error: 'Gemini API key is not configured yet. Please check or set GEMINI_API_KEY in the Settings > Secrets panel.',
      code: 'API_KEY_MISSING',
    });
  }

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();
  res.write(': ok\n\n');

  const sendSse = (payload: Record<string, any>) => {
    if (!res.writableEnded) {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    }
  };

  let clientClosed = false;
  res.on('close', () => {
    if (!res.writableEnded) {
      clientClosed = true;
    }
  });

  const heartbeat = setInterval(() => {
    if (!res.writableEnded && !clientClosed) {
      res.write(': ping\n\n');
    }
  }, 1500);

  try {
    const cacheKey = makeAiCacheKey(langCode, rawQuery, rawHistory);
    const cached = getCachedAiResponse(cacheKey);
    if (cached) {
      sendSse({ type: 'chunk', text: cached.answer });
      sendSse({
        type: 'done',
        answer: cached.answer,
        sources: cached.sources,
        language: langCode,
        cached: true,
      });
      return res.end();
    }

    const { systemInstruction, contents } = buildMetaAiRequest(langCode, rawQuery, rawHistory, lowBandwidth);
    const preferFastLite = lowBandwidth || Date.now() <= hydrogenCooldownUntil;

    let fullAnswer = '';
    const sources: Array<{ title: string; uri: string }> = [];
    const seenUris = new Set<string>();

    const extractChunkText = (chunk: any): string => {
      try {
        if (typeof chunk?.text === 'string' && chunk.text) {
          return chunk.text;
        }
      } catch {
        // ignore getter error
      }
      const parts = chunk?.candidates?.[0]?.content?.parts;
      if (Array.isArray(parts)) {
        return parts
          .filter((p: any) => p && typeof p.text === 'string' && !p.thought)
          .map((p: any) => p.text)
          .join('');
      }
      return '';
    };

    const runModelStream = async (
      model: 'gemini-4-hydrogen' | 'gemini-3.1-flash-lite',
      withSearch: boolean,
      firstChunkTimeoutMs: number
    ) => {
      const abortCtl = new AbortController();
      const thinkingLevel = model === 'gemini-3.1-flash-lite' ? ThinkingLevel.MINIMAL : ThinkingLevel.LOW;
      let gotFirstChunk = false;

      const streamTask = (async () => {
        const stream = await ai.models.generateContentStream({
          model,
          contents,
          config: {
            systemInstruction,
            ...(withSearch ? { tools: [{ googleSearch: {} }] } : {}),
            thinkingConfig: { thinkingLevel },
            abortSignal: abortCtl.signal,
          },
        });

        for await (const chunk of stream) {
          gotFirstChunk = true;
          if (clientClosed) break;
          const deltaText = extractChunkText(chunk);
          if (deltaText) {
            fullAnswer += deltaText;
            sendSse({ type: 'chunk', text: deltaText });
          }
          const rawChunks = chunk.candidates?.[0]?.groundingMetadata?.groundingChunks;
          if (rawChunks) {
            extractGroundingSources(rawChunks, sources, seenUris);
          }
        }
      })();

      if (!gotFirstChunk) {
        let timer: ReturnType<typeof setTimeout> | undefined;
        await new Promise<void>((resolve, reject) => {
          timer = setTimeout(() => {
            if (!gotFirstChunk) {
              abortCtl.abort(new Error('MODEL_TIMEOUT'));
              reject(new Error('MODEL_TIMEOUT'));
            }
          }, firstChunkTimeoutMs);

          streamTask.then(
            () => {
              if (timer) clearTimeout(timer);
              resolve();
            },
            (err) => {
              if (timer) clearTimeout(timer);
              reject(err);
            }
          );
        });
      } else {
        await streamTask;
      }
    };

    const tryPrimaryHydrogen = !preferFastLite;
    if (tryPrimaryHydrogen) {
      const trySearch = Date.now() > searchGroundingCooldownUntil;
      try {
        await runModelStream('gemini-4-hydrogen', trySearch, trySearch ? 2200 : 5500);
      } catch (err: any) {
        if (!fullAnswer && trySearch && isRetryableModelErr(err)) {
          searchGroundingCooldownUntil = Date.now() + 10 * 60 * 1000;
          try {
            await runModelStream('gemini-4-hydrogen', false, 5000);
          } catch (hErr: any) {
            if (!fullAnswer && isRetryableModelErr(hErr)) {
              hydrogenCooldownUntil = Date.now() + 3 * 60 * 1000;
            } else {
              throw hErr;
            }
          }
        } else if (!fullAnswer && isRetryableModelErr(err)) {
          hydrogenCooldownUntil = Date.now() + 3 * 60 * 1000;
        } else {
          throw err;
        }
      }
    }

    // Fast resilient fallback to gemini-3.1-flash-lite if hydrogen cooled down, timed out, or 503'd
    if (!fullAnswer.trim() && !clientClosed) {
      try {
        await runModelStream('gemini-3.1-flash-lite', false, 9000);
      } catch (liteStreamErr: any) {
        if (!fullAnswer.trim()) {
          const fallbackResp = await withHardTimeout(
            ai.models.generateContent({
              model: 'gemini-3.1-flash-lite',
              contents,
              config: {
                systemInstruction,
                thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
              },
            }),
            12000,
            'MODEL_TIMEOUT'
          );
          const fallbackText = fallbackResp.text?.trim() || '';
          if (fallbackText) {
            fullAnswer = fallbackText;
            sendSse({ type: 'chunk', text: fallbackText });
          } else {
            throw liteStreamErr;
          }
        }
      }
    }

    const finalAnswer = fullAnswer.trim();
    if (!finalAnswer) {
      sendSse({
        type: 'error',
        error: 'The AI did not return a text response. Please try rephrasing your question.',
      });
      return res.end();
    }

    setCachedAiResponse(cacheKey, { answer: finalAnswer, sources });
    sendSse({
      type: 'done',
      answer: finalAnswer,
      sources,
      language: langCode,
    });
    return res.end();
  } catch (err: any) {
    console.error('Meta AI stream error:', err);
    const mapped = mapGeminiError(err);
    sendSse({
      type: 'error',
      error: mapped.error,
      code: mapped.code,
    });
    return res.end();
  } finally {
    clearInterval(heartbeat);
  }
});

// Meta AI Information Finder Endpoint (Compact Low-Data JSON Endpoint + Fast Model Failover)
app.post('/api/ai/ask', async (req, res) => {
  try {
    const rawQuery = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
    const langCode = typeof req.body?.language === 'string' && LANGUAGE_NAMES[req.body.language]
      ? req.body.language
      : 'en';
    const rawHistory = Array.isArray(req.body?.history) ? req.body.history : [];
    const lowBandwidth = Boolean(req.body?.lowBandwidth);

    if (!rawQuery) {
      return res.status(400).json({ error: 'Please enter a question or topic to search.' });
    }
    if (rawQuery.length > 2000) {
      return res.status(400).json({ error: 'Question is too long (maximum 2000 characters).' });
    }

    const ai = getGeminiClient();
    if (!ai) {
      return res.status(503).json({
        error: 'Gemini API key is not configured yet. Please check or set GEMINI_API_KEY in the Settings > Secrets panel.',
        code: 'API_KEY_MISSING',
      });
    }

    const cacheKey = makeAiCacheKey(langCode, rawQuery, rawHistory);
    const cached = getCachedAiResponse(cacheKey);
    if (cached) {
      return res.json({
        answer: cached.answer,
        sources: cached.sources,
        language: langCode,
        cached: true,
      });
    }

    const { systemInstruction, contents } = buildMetaAiRequest(langCode, rawQuery, rawHistory, lowBandwidth);
    const preferFastLite = lowBandwidth || Date.now() <= hydrogenCooldownUntil;

    const callModel = async (
      model: 'gemini-4-hydrogen' | 'gemini-3.1-flash-lite',
      withSearch: boolean,
      timeoutMs: number
    ) => {
      const abortCtl = new AbortController();
      const thinkingLevel = model === 'gemini-3.1-flash-lite' ? ThinkingLevel.MINIMAL : ThinkingLevel.LOW;
      return withHardTimeout(
        ai.models.generateContent({
          model,
          contents,
          config: {
            systemInstruction,
            ...(withSearch ? { tools: [{ googleSearch: {} }] } : {}),
            thinkingConfig: { thinkingLevel },
            abortSignal: abortCtl.signal,
          },
        }),
        timeoutMs,
        withSearch ? 'SEARCH_TIMEOUT' : 'MODEL_TIMEOUT'
      ).catch((err) => {
        abortCtl.abort();
        throw err;
      });
    };

    let response;
    if (!preferFastLite) {
      const trySearch = Date.now() > searchGroundingCooldownUntil;
      try {
        response = await callModel('gemini-4-hydrogen', trySearch, trySearch ? 2500 : 5500);
      } catch (err: any) {
        if (trySearch && isRetryableModelErr(err)) {
          searchGroundingCooldownUntil = Date.now() + 10 * 60 * 1000;
          try {
            response = await callModel('gemini-4-hydrogen', false, 5000);
          } catch (hErr: any) {
            if (isRetryableModelErr(hErr)) {
              hydrogenCooldownUntil = Date.now() + 3 * 60 * 1000;
            } else {
              throw hErr;
            }
          }
        } else if (isRetryableModelErr(err)) {
          hydrogenCooldownUntil = Date.now() + 3 * 60 * 1000;
        } else {
          throw err;
        }
      }
    }

    if (!response) {
      response = await callModel('gemini-3.1-flash-lite', false, 12000);
    }

    const answer = response.text?.trim();
    if (!answer) {
      return res.status(502).json({
        error: 'The AI did not return a text response. Please try rephrasing your question.',
      });
    }

    const sources = extractGroundingSources(response.candidates?.[0]?.groundingMetadata?.groundingChunks);
    setCachedAiResponse(cacheKey, { answer, sources });

    return res.json({
      answer,
      sources,
      language: langCode,
    });
  } catch (err: any) {
    console.error('Meta AI endpoint error:', err);
    const mapped = mapGeminiError(err);
    return res.status(mapped.status).json({
      error: mapped.error,
      ...(mapped.code ? { code: mapped.code } : {}),
    });
  }
});

// Vite Middleware for Dev or Static files for Prod
async function startServer() {
  const isProduction = process.env.NODE_ENV === 'production';

  // Ensure service worker and manifest are never cached stale across updates
  app.use((req, res, next) => {
    if (req.path === '/sw.js' || req.path === '/' || req.path === '/index.html') {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
    }
    next();
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(
      express.static(path.resolve(__dirname, 'dist'), {
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('index.html') || filePath.endsWith('sw.js')) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
          }
        },
      })
    );
    app.get('*', (req, res) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
      res.sendFile(path.resolve(__dirname, 'dist', 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT) || 3000;
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`SyncWave Server running at http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
});
