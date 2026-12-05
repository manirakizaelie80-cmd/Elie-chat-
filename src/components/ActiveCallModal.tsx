import React, { useState, useEffect, useRef } from 'react';
import {
  Mic,
  MicOff,
  Video,
  VideoOff,
  ScreenShare,
  PhoneOff,
  Maximize2,
  Minimize2,
  Users,
  MessageSquare,
  LayoutGrid,
  Radio,
  Volume2,
  VolumeX,
  Sparkles,
  Send,
  X,
  SwitchCamera
} from 'lucide-react';
import { ActiveCall, CallParticipant, User, Message } from '../types';
import { WebRTCManager } from '../utils/webrtcManager';
import { PeerMeshManager } from '../utils/peerMesh';
import { CallConnectionState } from '../utils/firebaseCallSignaling';
import { DEFAULT_AVATAR } from '../utils/photoUpload';

interface ActiveCallModalProps {
  call: ActiveCall;
  currentUser: User;
  webrtcManager: WebRTCManager | PeerMeshManager | null;
  remoteStreams: Map<string, MediaStream>;
  speakingPeers: Record<string, boolean>;
  callConnectionState?: CallConnectionState;
  onEndCall: () => void;
  onToggleMic: (muted: boolean) => void;
  onToggleVideo: (disabled: boolean) => void;
  onToggleScreenShare: () => Promise<boolean>;
  isScreenSharing: boolean;
  isMuted: boolean;
  isCameraOff: boolean;
  localStream?: MediaStream | null;
  facingMode?: 'user' | 'environment';
  mediaWarning?: string | null;
  onSwitchCamera?: () => void;
  // in-call chat
  inCallMessages: Message[];
  onSendInCallMessage: (text: string) => void;
}

export const ActiveCallModal: React.FC<ActiveCallModalProps> = ({
  call,
  currentUser,
  webrtcManager,
  remoteStreams,
  speakingPeers,
  callConnectionState = 'connecting',
  onEndCall,
  onToggleMic,
  onToggleVideo,
  onToggleScreenShare,
  isScreenSharing,
  isMuted,
  isCameraOff,
  localStream,
  facingMode = 'user',
  mediaWarning,
  onSwitchCamera,
  inCallMessages,
  onSendInCallMessage,
}) => {
  const [duration, setDuration] = useState(0);
  const [layoutMode, setLayoutMode] = useState<'grid' | 'spotlight'>('grid');
  const [spotlightUserId, setSpotlightUserId] = useState<string | null>(null);
  const [showInCallChat, setShowInCallChat] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [needsAudioUnlock, setNeedsAudioUnlock] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRefs = useRef<Map<string, HTMLVideoElement>>(new Map());
  const remoteAudioRefs = useRef<Map<string, HTMLAudioElement>>(new Map());

  // Helper to check if a remote stream actually carries live unmuted video frames
  const hasActiveRemoteVideo = (peer: CallParticipant): boolean => {
    const stream = remoteStreams.get(peer.userId);
    if (!stream) return !peer.isCameraOff;
    const videoTracks = stream.getVideoTracks();
    if (videoTracks.length === 0) return false;
    return videoTracks.some((t) => t.readyState === 'live' && t.enabled) && !peer.isCameraOff;
  };

  // Call duration counter
  useEffect(() => {
    const timer = setInterval(() => {
      setDuration((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Format seconds to mm:ss
  const formatTime = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  // Attach local stream
  useEffect(() => {
    if (localVideoRef.current) {
      const activeStream = localStream || (webrtcManager ? webrtcManager.getLocalStream() : null);
      if (activeStream) {
        if (localVideoRef.current.srcObject !== activeStream) {
          localVideoRef.current.srcObject = activeStream;
        }
        localVideoRef.current.play().catch(() => {});
      }
    }
  }, [localStream, webrtcManager, isCameraOff, isScreenSharing, layoutMode, isMinimized]);

  // Attach dedicated audio-only streams to persistent <audio> tags for reliable crystal-clear sound
  useEffect(() => {
    remoteStreams.forEach((stream, peerId) => {
      const audioEl = remoteAudioRefs.current.get(peerId);
      if (audioEl) {
        const audioTracks = stream.getAudioTracks();
        if (audioTracks.length > 0) {
          const audioStream = new MediaStream(audioTracks);
          audioEl.srcObject = audioStream;
          audioEl.muted = false;
          audioEl.volume = 1.0;
          audioEl.play().catch(() => {
            setNeedsAudioUnlock(true);
          });
        }
      }

      const videoEl = remoteVideoRefs.current.get(peerId);
      if (videoEl) {
        if (videoEl.srcObject !== stream) {
          videoEl.srcObject = stream;
        }
        videoEl.muted = true; // Dedicated <audio> element plays voice cleanly without echo
        videoEl.play().catch(() => {});
      }
    });
  }, [remoteStreams, call.participants, layoutMode, isMinimized]);

  const handleUnlockMobileAudio = () => {
    remoteAudioRefs.current.forEach((el) => {
      el.muted = false;
      el.volume = 1.0;
      el.play().catch(() => {});
    });
    setNeedsAudioUnlock(false);
  };

  const handleFullscreenToggle = () => {
    if (!containerRef.current) return;
    if (!document.fullscreenElement) {
      containerRef.current.requestFullscreen().catch(() => {});
      setIsFullscreen(true);
    } else {
      document.exitFullscreen().catch(() => {});
      setIsFullscreen(false);
    }
  };

  const handleSendChat = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim()) return;
    onSendInCallMessage(chatInput.trim());
    setChatInput('');
  };

  const allParticipants = call.participants;
  const remoteParticipants = allParticipants.filter((p) => p.userId !== currentUser.id);

  // Persistent hidden <audio> elements (always rendered even when call is minimized so sound NEVER drops)
  const persistentAudioElements = (
    <div className="sr-only" aria-hidden="true">
      {Array.from(remoteStreams.entries()).map(([peerId, stream]) => (
        <audio
          key={`audio-${peerId}`}
          ref={(el) => {
            if (el) {
              remoteAudioRefs.current.set(peerId, el);
              const audioTracks = stream.getAudioTracks();
              if (audioTracks.length > 0) {
                el.srcObject = new MediaStream(audioTracks);
                el.muted = false;
                el.volume = 1.0;
                el.play().catch(() => setNeedsAudioUnlock(true));
              }
            } else {
              remoteAudioRefs.current.delete(peerId);
            }
          }}
          autoPlay
          playsInline
        />
      ))}
    </div>
  );

  // If minimized, display floating dock pill while keeping persistent audio active
  if (isMinimized) {
    return (
      <>
        {persistentAudioElements}
        <div className="fixed bottom-5 right-5 z-50 bg-slate-900 border border-slate-700 rounded-xl p-3 shadow-2xl flex items-center gap-3">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
            <span className="text-xs font-semibold text-white">
              {call.isGroup ? 'Group Stage Call' : `Call: ${remoteParticipants[0]?.name || call.initiatorName}`}
            </span>
            <span className="text-xs text-slate-400 tabular-nums">{formatTime(duration)}</span>
          </div>
          <div className="flex items-center gap-1.5">
            {needsAudioUnlock && (
              <button
                type="button"
                onClick={handleUnlockMobileAudio}
                className="px-2 py-1 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-lg text-[11px] font-bold"
              >
                Enable Audio
              </button>
            )}
            <button
              onClick={() => onToggleMic(!isMuted)}
              className={`p-2 rounded-lg text-xs ${
                isMuted ? 'bg-red-600/20 text-red-400' : 'bg-slate-800 text-slate-200'
              }`}
            >
              {isMuted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
            </button>
            <button
              onClick={() => setIsMinimized(false)}
              className="p-2 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-xs font-medium"
            >
              Expand
            </button>
            <button
              onClick={onEndCall}
              className="p-2 bg-red-600 hover:bg-red-500 text-white rounded-lg text-xs"
            >
              <PhoneOff className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </>
    );
  }

  // Choose spotlight participant
  const activeSpotlight = spotlightUserId
    ? allParticipants.find((p) => p.userId === spotlightUserId)
    : remoteParticipants[0] || allParticipants[0];

  return (
    <div
      ref={containerRef}
      className="fixed inset-0 z-50 bg-slate-950/95 backdrop-blur-md flex flex-col justify-between overflow-hidden"
    >
      {persistentAudioElements}
      {/* Top Header Bar */}
      <div className="h-14 border-b border-slate-800/80 px-4 md:px-6 flex items-center justify-between bg-slate-950/80 shrink-0">
        <div className="flex items-center gap-3">
          <span
            className={`w-2.5 h-2.5 rounded-full animate-pulse ${
              callConnectionState === 'connected'
                ? 'bg-emerald-500'
                : callConnectionState === 'reconnecting'
                ? 'bg-amber-400'
                : 'bg-blue-400'
            }`}
          />
          <div>
            <h2 className="text-sm font-semibold text-white tracking-tight flex items-center gap-2">
              <span>{call.isGroup ? 'Group Conference Room' : `1-on-1 Call with ${remoteParticipants[0]?.name || 'Peer'}`}</span>
              <span className="text-xs font-normal text-slate-400">·</span>
              <span className="text-xs font-mono tabular-nums text-slate-300">{formatTime(duration)}</span>
            </h2>
            <div className="text-[11px] text-slate-400 flex items-center gap-2">
              <span
                className={
                  callConnectionState === 'connected'
                    ? 'text-emerald-400 font-medium'
                    : callConnectionState === 'reconnecting'
                    ? 'text-amber-300 font-medium'
                    : 'text-blue-300'
                }
              >
                {callConnectionState === 'connected'
                  ? call.type === 'video'
                    ? 'Connected · HD Video'
                    : 'Connected · HD Voice'
                  : callConnectionState === 'reconnecting'
                  ? 'Reconnecting network...'
                  : 'Connecting peer...'}
              </span>
              <span aria-hidden="true">·</span>
              <span>{allParticipants.length} {allParticipants.length === 1 ? 'participant' : 'participants'}</span>
            </div>
          </div>
        </div>

        {/* View Layout Switcher & Header Controls */}
        <div className="flex items-center gap-2">
          {call.isGroup && (
            <div className="flex items-center bg-slate-900 border border-slate-800 rounded-lg p-0.5">
              <button
                onClick={() => setLayoutMode('grid')}
                className={`px-2.5 py-1 text-xs rounded-md transition-colors ${
                  layoutMode === 'grid'
                    ? 'bg-slate-800 text-white font-medium'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <LayoutGrid className="w-3.5 h-3.5 inline mr-1" />
                Grid
              </button>
              <button
                onClick={() => setLayoutMode('spotlight')}
                className={`px-2.5 py-1 text-xs rounded-md transition-colors ${
                  layoutMode === 'spotlight'
                    ? 'bg-slate-800 text-white font-medium'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Users className="w-3.5 h-3.5 inline mr-1" />
                Speaker
              </button>
            </div>
          )}

          <button
            onClick={() => setShowInCallChat(!showInCallChat)}
            className={`p-2 rounded-lg text-xs font-medium transition-colors ${
              showInCallChat
                ? 'bg-blue-600 text-white'
                : 'bg-slate-900 text-slate-300 hover:bg-slate-800 border border-slate-800'
            }`}
            title="In-call chat"
          >
            <MessageSquare className="w-4 h-4" />
          </button>

          <button
            onClick={handleFullscreenToggle}
            className="p-2 bg-slate-900 hover:bg-slate-800 border border-slate-800 rounded-lg text-slate-300 transition-colors"
            title="Toggle fullscreen"
          >
            <Maximize2 className="w-4 h-4" />
          </button>

          <button
            onClick={() => setIsMinimized(true)}
            className="p-2 bg-slate-900 hover:bg-slate-800 border border-slate-800 rounded-lg text-slate-300 transition-colors"
            title="Minimize call"
          >
            <Minimize2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Mobile Autoplay Audio Unlock Prompt */}
      {needsAudioUnlock && (
        <div className="bg-amber-950/90 border-b border-amber-500/40 px-4 py-2 flex items-center justify-center gap-3 shrink-0">
          <Volume2 className="w-4 h-4 text-amber-400 animate-pulse" />
          <span className="text-xs text-amber-200 font-medium">
            Tap below to enable speaker audio for this call.
          </span>
          <button
            type="button"
            onClick={handleUnlockMobileAudio}
            className="px-3 py-1 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-lg text-xs font-bold transition-colors"
          >
            Tap to Enable Call Audio
          </button>
        </div>
      )}

      {/* Optional Media Fallback Notice (e.g. audio-only recovery when camera unavailable) */}
      {mediaWarning && (
        <div className="bg-slate-900/95 border-b border-slate-800 px-4 py-1.5 text-center text-[11px] text-slate-300 shrink-0">
          {mediaWarning}
        </div>
      )}

      {/* Main Video Presentation Body */}
      <div className="flex-1 flex overflow-hidden p-3 md:p-6 gap-4">
        {/* Video Canvas Area */}
        <div className="flex-1 flex flex-col justify-center items-center overflow-hidden">
          {layoutMode === 'grid' || !call.isGroup ? (
            /* Responsive Video Grid */
            <div
              className={`w-full h-full grid gap-4 place-content-center ${
                allParticipants.length <= 1
                  ? 'grid-cols-1 max-w-3xl'
                  : allParticipants.length === 2
                  ? 'grid-cols-1 md:grid-cols-2 max-w-5xl'
                  : allParticipants.length <= 4
                  ? 'grid-cols-2 max-w-5xl'
                  : 'grid-cols-2 lg:grid-cols-3 max-w-6xl'
              }`}
            >
              {/* Local User Card */}
              <div
                className={`relative bg-slate-900 rounded-2xl overflow-hidden border transition-all flex items-center justify-center aspect-video shadow-lg ${
                  speakingPeers['local']
                    ? 'border-emerald-500 shadow-emerald-950/40 ring-2 ring-emerald-500/50'
                    : 'border-slate-800'
                }`}
              >
                {/* Live Video Element */}
                <video
                  ref={localVideoRef}
                  autoPlay
                  playsInline
                  muted
                  className={`w-full h-full object-cover ${
                    !isScreenSharing && facingMode === 'user' ? 'scale-x-[-1]' : ''
                  } ${isCameraOff && !isScreenSharing ? 'hidden' : 'block'}`}
                />

                {/* Avatar Fallback if camera is off */}
                {isCameraOff && !isScreenSharing && (
                  <div className="flex flex-col items-center justify-center gap-3">
                    {currentUser.avatar ? (
                      <img
                        src={currentUser.avatar}
                        alt={currentUser.name}
                        referrerPolicy="no-referrer"
                        className="w-20 h-20 rounded-full object-cover border-2 border-slate-700 shadow"
                      />
                    ) : (
                      <div className="w-20 h-20 rounded-full bg-blue-600 text-white flex items-center justify-center text-2xl font-bold">
                        {currentUser.name[0] || 'U'}
                      </div>
                    )}
                    <span className="text-xs text-slate-400 font-medium">Camera is turned off</span>
                  </div>
                )}

                {/* Local User Badge */}
                <div className="absolute bottom-3 left-3 bg-slate-950/80 backdrop-blur-sm px-2.5 py-1 rounded-lg text-xs font-medium text-white flex items-center gap-1.5 border border-slate-800">
                  <span>{currentUser.name} (You)</span>
                  {isMuted ? (
                    <MicOff className="w-3.5 h-3.5 text-red-400" />
                  ) : (
                    <Mic className="w-3.5 h-3.5 text-emerald-400" />
                  )}
                  {isScreenSharing && <ScreenShare className="w-3.5 h-3.5 text-blue-400" />}
                </div>

                {/* Speaking Indicator */}
                {speakingPeers['local'] && (
                  <div className="absolute top-3 right-3 bg-emerald-500/90 text-slate-950 px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-slate-950 animate-ping" />
                    Speaking
                  </div>
                )}
              </div>

              {/* Remote Participants Cards */}
              {remoteParticipants.map((peer) => {
                const isPeerSpeaking = Boolean(speakingPeers[peer.userId]);
                const isPeerVideoVisible = hasActiveRemoteVideo(peer);
                const isPeerCameraOff = !isPeerVideoVisible;

                return (
                  <div
                    key={peer.userId}
                    onClick={() => {
                      if (call.isGroup) {
                        setLayoutMode('spotlight');
                        setSpotlightUserId(peer.userId);
                      }
                    }}
                    className={`relative bg-slate-900 rounded-2xl overflow-hidden border transition-all flex items-center justify-center aspect-video shadow-lg ${
                      isPeerSpeaking
                        ? 'border-emerald-500 ring-2 ring-emerald-500/50 shadow-emerald-950/40'
                        : 'border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    {/* Remote Video Element (muted because persistent <audio> handles crystal-clear voice playback) */}
                    <video
                      ref={(el) => {
                        if (el) {
                          remoteVideoRefs.current.set(peer.userId, el);
                          const stream = remoteStreams.get(peer.userId);
                          if (stream && el.srcObject !== stream) {
                            el.srcObject = stream;
                            el.muted = true;
                            el.play().catch(() => {});
                          }
                        } else {
                          remoteVideoRefs.current.delete(peer.userId);
                        }
                      }}
                      autoPlay
                      playsInline
                      muted
                      className={
                        isPeerCameraOff
                          ? 'absolute w-px h-px opacity-0 pointer-events-none'
                          : 'w-full h-full object-cover'
                      }
                    />

                    {/* Remote Avatar Fallback if camera is off */}
                    {isPeerCameraOff && (
                      <div className="flex flex-col items-center justify-center gap-3">
                        {peer.avatar ? (
                          <img
                            src={peer.avatar}
                            alt={peer.name}
                            referrerPolicy="no-referrer"
                            className="w-20 h-20 rounded-full object-cover border-2 border-slate-700 shadow"
                            onError={(e) => {
                              e.currentTarget.onerror = null;
                              e.currentTarget.src = DEFAULT_AVATAR;
                            }}
                          />
                        ) : (
                          <div className="w-20 h-20 rounded-full bg-slate-700 text-white flex items-center justify-center text-2xl font-bold">
                            {peer.name[0] || 'P'}
                          </div>
                        )}
                        <span className="text-xs text-slate-400 font-medium">Audio Only</span>
                      </div>
                    )}

                    {/* Participant Details Badge */}
                    <div className="absolute bottom-3 left-3 bg-slate-950/80 backdrop-blur-sm px-2.5 py-1 rounded-lg text-xs font-medium text-white flex items-center gap-1.5 border border-slate-800">
                      <span>{peer.name}</span>
                      {peer.isMuted ? (
                        <MicOff className="w-3.5 h-3.5 text-red-400" />
                      ) : (
                        <Mic className="w-3.5 h-3.5 text-emerald-400" />
                      )}
                    </div>

                    {isPeerSpeaking && (
                      <div className="absolute top-3 right-3 bg-emerald-500/90 text-slate-950 px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider flex items-center gap-1">
                        <span className="w-1.5 h-1.5 rounded-full bg-slate-950 animate-ping" />
                        Speaking
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            /* Spotlight Mode Layout */
            <div className="w-full h-full flex flex-col gap-3 max-w-5xl">
              {/* Main Spotlight Window */}
              <div className="flex-1 bg-slate-900 rounded-2xl overflow-hidden border border-slate-800 relative flex items-center justify-center shadow-2xl">
                {activeSpotlight?.userId === currentUser.id ? (
                  <>
                    <video
                      ref={localVideoRef}
                      autoPlay
                      playsInline
                      muted
                      className={
                        isCameraOff && !isScreenSharing
                          ? 'absolute w-px h-px opacity-0 pointer-events-none'
                          : 'w-full h-full object-cover'
                      }
                    />
                    {isCameraOff && !isScreenSharing && (
                      <div className="flex flex-col items-center justify-center gap-3">
                        <div className="w-24 h-24 rounded-full bg-blue-600 text-white flex items-center justify-center text-3xl font-bold">
                          {currentUser.name[0] || 'U'}
                        </div>
                        <span className="text-xs text-slate-400 font-medium">Camera is turned off</span>
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    <video
                      ref={(el) => {
                        if (el && activeSpotlight) {
                          const stream = remoteStreams.get(activeSpotlight.userId);
                          if (stream && el.srcObject !== stream) {
                            el.srcObject = stream;
                            el.muted = true;
                            el.play().catch(() => {});
                          }
                        }
                      }}
                      autoPlay
                      playsInline
                      muted
                      className={
                        activeSpotlight && !hasActiveRemoteVideo(activeSpotlight)
                          ? 'absolute w-px h-px opacity-0 pointer-events-none'
                          : 'w-full h-full object-cover'
                      }
                    />
                    {activeSpotlight && !hasActiveRemoteVideo(activeSpotlight) && (
                      <div className="flex flex-col items-center justify-center gap-3">
                        <div className="w-24 h-24 rounded-full bg-slate-700 text-white flex items-center justify-center text-3xl font-bold">
                          {activeSpotlight.name[0] || 'P'}
                        </div>
                        <span className="text-xs text-slate-400 font-medium">Audio Only</span>
                      </div>
                    )}
                  </>
                )}
                <div className="absolute bottom-4 left-4 bg-slate-950/80 backdrop-blur px-3 py-1.5 rounded-lg text-xs font-semibold text-white flex items-center gap-2 border border-slate-800">
                  <span>{activeSpotlight?.name}</span>
                  <span className="text-[10px] text-blue-400 font-normal">Active Speaker</span>
                </div>
              </div>

              {/* Thumbnail Strip */}
              <div className="h-28 flex gap-3 overflow-x-auto pb-1">
                {allParticipants.map((p) => (
                  <div
                    key={p.userId}
                    onClick={() => setSpotlightUserId(p.userId)}
                    className={`h-full aspect-video bg-slate-900 rounded-xl overflow-hidden border cursor-pointer shrink-0 relative ${
                      activeSpotlight?.userId === p.userId ? 'border-blue-500' : 'border-slate-800'
                    }`}
                  >
                    <div className="w-full h-full flex items-center justify-center bg-slate-800 text-xs text-white font-medium">
                      {p.name}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* In-Call Chat Drawer */}
        {showInCallChat && (
          <div className="w-80 bg-slate-900 border border-slate-800 rounded-2xl flex flex-col overflow-hidden shadow-2xl shrink-0">
            <div className="p-3 border-b border-slate-800 flex items-center justify-between">
              <span className="text-xs font-semibold text-white flex items-center gap-1.5">
                <MessageSquare className="w-3.5 h-3.5 text-blue-400" />
                In-Call Live Messages
              </span>
              <button
                onClick={() => setShowInCallChat(false)}
                className="p-1 hover:bg-slate-800 rounded text-slate-400 hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-3">
              {inCallMessages.length === 0 ? (
                <div className="h-full flex items-center justify-center text-xs text-slate-500 text-center px-4">
                  Messages sent here are visible to everyone currently in the call.
                </div>
              ) : (
                inCallMessages.map((m) => (
                  <div key={m.id} className="text-xs space-y-0.5">
                    <div className="flex items-center gap-1.5 text-[10px] text-slate-400">
                      <span className="font-semibold text-slate-200">{m.senderName}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">
                        {new Date(m.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                    <p className="bg-slate-800/80 p-2 rounded-lg text-slate-200 leading-relaxed break-words">
                      {m.text}
                    </p>
                  </div>
                ))
              )}
            </div>

            <form onSubmit={handleSendChat} className="p-2 border-t border-slate-800 flex gap-1.5">
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder="Send to call..."
                className="flex-1 bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-blue-500"
              />
              <button
                type="submit"
                disabled={!chatInput.trim()}
                className="p-1.5 bg-blue-600 hover:bg-blue-500 disabled:bg-slate-800 disabled:text-slate-600 text-white rounded-lg transition-colors"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </form>
          </div>
        )}
      </div>

      {/* Control Dock (Bottom Center) */}
      <div className="h-20 border-t border-slate-800/80 bg-slate-950/90 px-6 flex items-center justify-center shrink-0">
        <div className="flex items-center gap-3">
          {/* Mute Mic */}
          <button
            onClick={() => onToggleMic(!isMuted)}
            className={`p-3.5 rounded-full transition-all duration-150 ${
              isMuted
                ? 'bg-red-500/20 text-red-400 border border-red-500/40 hover:bg-red-500/30'
                : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
            }`}
            title={isMuted ? 'Unmute microphone' : 'Mute microphone'}
          >
            {isMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
          </button>

          {/* Toggle Video */}
          <button
            onClick={() => onToggleVideo(!isCameraOff)}
            className={`p-3.5 rounded-full transition-all duration-150 ${
              isCameraOff
                ? 'bg-red-500/20 text-red-400 border border-red-500/40 hover:bg-red-500/30'
                : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
            }`}
            title={isCameraOff ? 'Turn video on' : 'Turn video off'}
          >
            {isCameraOff ? <VideoOff className="w-5 h-5" /> : <Video className="w-5 h-5" />}
          </button>

          {/* Switch Camera for Mobile */}
          {onSwitchCamera && !isCameraOff && (
            <button
              onClick={onSwitchCamera}
              className="p-3.5 rounded-full bg-slate-800 text-slate-200 hover:bg-slate-700 transition-all duration-150"
              title="Flip camera (front / back)"
            >
              <SwitchCamera className="w-5 h-5" />
            </button>
          )}

          {/* Screen Share */}
          <button
            onClick={onToggleScreenShare}
            className={`p-3.5 rounded-full transition-all duration-150 ${
              isScreenSharing
                ? 'bg-blue-600 text-white shadow-lg shadow-blue-500/30'
                : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
            }`}
            title={isScreenSharing ? 'Stop sharing screen' : 'Share screen'}
          >
            <ScreenShare className="w-5 h-5" />
          </button>

          {/* Hang Up Button */}
          <button
            onClick={onEndCall}
            className="px-6 py-3.5 bg-red-600 hover:bg-red-500 text-white rounded-full font-semibold text-xs tracking-wide shadow-lg shadow-red-600/30 flex items-center gap-2 transition-all duration-150 active:scale-95"
            title="Leave / Hang Up Call"
          >
            <PhoneOff className="w-5 h-5" />
            <span>Leave Call</span>
          </button>
        </div>
      </div>
    </div>
  );
};
