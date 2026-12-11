import { Message, Room, User } from '../types';

export interface RealtimeWsHandlers {
  onNewMessage?: (message: Message) => void;
  onMessageUpdated?: (messageId: string, updates: Partial<Message>) => void;
  onReactionUpdated?: (messageId: string, reactions: Record<string, string[]>) => void;
  onTyping?: (userId: string, userName: string, targetId: string, isGroup: boolean, isTyping: boolean) => void;
  onRoomCreated?: (room: Room) => void;
}

export class RealtimeWsClient {
  private ws: WebSocket | null = null;
  private user: User;
  private handlers: RealtimeWsHandlers;
  private destroyed = false;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectDelay = 800;
  private pendingPayloads: string[] = [];

  constructor(user: User, handlers: RealtimeWsHandlers) {
    this.user = user;
    this.handlers = handlers;
    this.connect();
  }

  public updateUser(user: User) {
    const changed = this.user.id !== user.id || this.user.name !== user.name;
    this.user = user;
    if (changed && this.ws?.readyState === WebSocket.OPEN) {
      this.sendRaw({ type: 'identify', user: this.sanitizeUser(user) });
    }
  }

  private sanitizeUser(u: User) {
    return {
      id: u.id,
      name: u.name,
      avatar: u.avatar,
      status: u.status,
      customStatus: u.customStatus,
    };
  }

  private connect() {
    if (this.destroyed || typeof window === 'undefined') return;
    try {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${protocol}//${window.location.host}/ws`;
      const socket = new WebSocket(url);
      this.ws = socket;

      socket.onopen = () => {
        if (this.destroyed) {
          socket.close();
          return;
        }
        this.reconnectDelay = 800;
        this.sendRaw({ type: 'identify', user: this.sanitizeUser(this.user) });
        const queued = this.pendingPayloads.splice(0, 20);
        for (const payload of queued) {
          if (socket.readyState === WebSocket.OPEN) {
            socket.send(payload);
          }
        }
      };

      socket.onmessage = (evt) => {
        try {
          const data = JSON.parse(String(evt.data || '{}'));
          switch (data.type) {
            case 'chat:new_message':
              if (data.message && data.message.id) {
                this.handlers.onNewMessage?.(data.message as Message);
              }
              break;
            case 'chat:message_updated':
              if (data.messageId && data.updates) {
                this.handlers.onMessageUpdated?.(data.messageId, data.updates);
              }
              break;
            case 'chat:reaction_updated':
              if (data.messageId && data.reactions) {
                this.handlers.onReactionUpdated?.(data.messageId, data.reactions);
              }
              break;
            case 'chat:user_typing':
              if (data.userId) {
                this.handlers.onTyping?.(
                  data.userId,
                  data.userName || 'User',
                  data.targetId,
                  Boolean(data.isGroup),
                  Boolean(data.isTyping)
                );
              }
              break;
            case 'room:created':
              if (data.room) {
                this.handlers.onRoomCreated?.(data.room as Room);
              }
              break;
          }
        } catch {
          // ignore malformed WS frames
        }
      };

      socket.onerror = () => {
        // handled cleanly in onclose
      };

      socket.onclose = () => {
        if (this.ws === socket) {
          this.ws = null;
        }
        if (!this.destroyed) {
          this.scheduleReconnect();
        }
      };
    } catch {
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect() {
    if (this.destroyed || this.reconnectTimer) return;
    const wait = this.reconnectDelay;
    this.reconnectDelay = Math.min(8000, Math.round(this.reconnectDelay * 1.6));
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, wait);
  }

  private sendRaw(payload: object) {
    if (this.destroyed) return;
    const raw = JSON.stringify(payload);
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(raw);
        return;
      } catch {
        // fall through to queue
      }
    }
    if (this.pendingPayloads.length < 25) {
      this.pendingPayloads.push(raw);
    }
  }

  public sendChatMessage(message: Message) {
    this.sendRaw({ type: 'chat:send', ...message });
  }

  public updateChatMessage(
    messageId: string,
    targetId: string,
    isGroup: boolean,
    senderId: string,
    updates: Partial<Message>
  ) {
    this.sendRaw({
      type: 'chat:update_message',
      messageId,
      targetId,
      isGroup,
      senderId,
      updates,
    });
  }

  public sendTyping(targetId: string, isGroup: boolean, isTyping: boolean) {
    this.sendRaw({
      type: 'chat:typing',
      targetId,
      isGroup,
      isTyping,
      userId: this.user.id,
      userName: this.user.name,
    });
  }

  public sendReaction(messageId: string, emoji: string) {
    this.sendRaw({
      type: 'chat:reaction',
      messageId,
      emoji,
      userId: this.user.id,
    });
  }

  public destroy() {
    this.destroyed = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.pendingPayloads = [];
    try {
      this.ws?.close();
    } catch {
      // ignore close error
    }
    this.ws = null;
  }
}
