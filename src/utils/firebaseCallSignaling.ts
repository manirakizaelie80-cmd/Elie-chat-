import { 
  collection, 
  doc, 
  setDoc, 
  getDoc, 
  updateDoc, 
  onSnapshot, 
  addDoc, 
  query, 
  where,
  limit 
} from 'firebase/firestore';
import {
  db,
  handleFirestoreError,
  isFirebaseSessionAuthenticated,
  isQuotaSaverActive,
  OperationType,
} from '../firebase';
import { isLowBandwidthConnection } from './networkSaver';
import { CallSession, User } from '../types';

export const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun3.l.google.com:19302' },
  { urls: 'stun:stun4.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

export type CallConnectionState =
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'disconnected'
  | 'failed';

export interface ActiveWebRTCSession {
  callId: string;
  peerConnection: RTCPeerConnection;
  cleanup: () => void;
}

export interface RemoteMediaStateUpdate {
  isMuted?: boolean;
  isCameraOff?: boolean;
}

function createConfiguredPeerConnection(): RTCPeerConnection {
  return new RTCPeerConnection({
    iceServers: ICE_SERVERS,
    iceCandidatePoolSize: 10,
    bundlePolicy: 'max-bundle',
    rtcpMuxPolicy: 'require',
  });
}

/**
 * Optimizes WebRTC RTCRtpSender parameters for crisp 720p video and crystal-clear Opus voice audio
 */
export async function tunePeerConnectionQuality(pc: RTCPeerConnection): Promise<void> {
  if (pc.signalingState === 'closed') return;
  try {
    const senders = pc.getSenders();
    for (const sender of senders) {
      if (!sender.track) continue;
      const params = sender.getParameters();
      if (!params.encodings || params.encodings.length === 0) {
        params.encodings = [{}];
      }

      const lowData = isLowBandwidthConnection();
      if (sender.track.kind === 'video') {
        params.degradationPreference = 'balanced';
        params.encodings[0] = {
          ...params.encodings[0],
          maxBitrate: lowData ? 280_000 : 1_500_000, // 280 kbps low-data or 1.5 Mbps HD
          maxFramerate: lowData ? 15 : 30,
        };
      } else if (sender.track.kind === 'audio') {
        params.encodings[0] = {
          ...params.encodings[0],
          maxBitrate: lowData ? 28_000 : 64_000, // 28 kbps low-data or 64 kbps clear Opus
        };
      }

      await sender.setParameters(params).catch(() => {});
    }
  } catch {
    // Some browsers disallow tuning before negotiation; safely ignored
  }
}

/**
 * Lightweight AudioContext volume monitor for active speaking indicators on local & remote streams
 */
let sharedMonitorAudioCtx: AudioContext | null = null;

export function attachCallAudioMonitor(
  peerId: string,
  stream: MediaStream,
  onSpeakingChange: (peerId: string, isSpeaking: boolean) => void
): () => void {
  try {
    const audioTracks = stream.getAudioTracks();
    if (audioTracks.length === 0) return () => {};

    const AudioContextClass =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return () => {};

    if (!sharedMonitorAudioCtx || sharedMonitorAudioCtx.state === 'closed') {
      sharedMonitorAudioCtx = new AudioContextClass();
    }
    if (sharedMonitorAudioCtx.state === 'suspended') {
      sharedMonitorAudioCtx.resume().catch(() => {});
    }

    const audioOnlyStream = new MediaStream(audioTracks);
    const source = sharedMonitorAudioCtx.createMediaStreamSource(audioOnlyStream);
    const analyser = sharedMonitorAudioCtx.createAnalyser();
    analyser.fftSize = 64;
    analyser.smoothingTimeConstant = 0.5;
    source.connect(analyser);

    const dataArray = new Uint8Array(analyser.frequencyBinCount);
    let wasSpeaking = false;

    const intervalId = setInterval(() => {
      if (sharedMonitorAudioCtx?.state === 'suspended') {
        sharedMonitorAudioCtx.resume().catch(() => {});
      }
      analyser.getByteFrequencyData(dataArray);
      let sum = 0;
      for (let i = 0; i < dataArray.length; i++) {
        sum += dataArray[i];
      }
      const avg = sum / dataArray.length;
      const isSpeaking = avg > 14;
      if (isSpeaking !== wasSpeaking) {
        wasSpeaking = isSpeaking;
        onSpeakingChange(peerId, isSpeaking);
      }
    }, 160);

    return () => {
      clearInterval(intervalId);
      try {
        source.disconnect();
        analyser.disconnect();
      } catch {
        // ignore
      }
      if (wasSpeaking) {
        onSpeakingChange(peerId, false);
      }
    };
  } catch {
    return () => {};
  }
}

function attachRemoteTrackHandler(
  pc: RTCPeerConnection,
  remoteStream: MediaStream,
  onRemoteStream: (stream: MediaStream) => void
) {
  pc.ontrack = (event) => {
    const incomingStream = event.streams && event.streams[0];
    if (incomingStream) {
      incomingStream.getTracks().forEach((track) => {
        if (!remoteStream.getTracks().some((t) => t.id === track.id)) {
          remoteStream.addTrack(track);
        }
      });
    } else if (event.track) {
      if (!remoteStream.getTracks().some((t) => t.id === event.track.id)) {
        remoteStream.addTrack(event.track);
      }
    }

    if (event.track) {
      event.track.onunmute = () => {
        onRemoteStream(new MediaStream(remoteStream.getTracks()));
      };
      event.track.onended = () => {
        remoteStream.removeTrack(event.track);
        onRemoteStream(new MediaStream(remoteStream.getTracks()));
      };
    }

    // Always emit a fresh MediaStream wrapper so React audio/video elements re-bind new tracks
    onRemoteStream(new MediaStream(remoteStream.getTracks()));
  };
}

function attachConnectionRecovery(
  pc: RTCPeerConnection,
  onConnectionStateChange?: (state: CallConnectionState) => void
): () => void {
  let restartTimer: ReturnType<typeof setTimeout> | null = null;

  const notify = (state: CallConnectionState) => {
    onConnectionStateChange?.(state);
  };

  const tryIceRestart = () => {
    if (pc.signalingState === 'closed') return;
    try {
      if (typeof pc.restartIce === 'function') {
        pc.restartIce();
      }
    } catch {
      // ignore if unsupported
    }
  };

  const handleStateUpdate = () => {
    const ice = pc.iceConnectionState;
    const conn = pc.connectionState;

    if (conn === 'connected' || ice === 'connected' || ice === 'completed') {
      if (restartTimer) {
        clearTimeout(restartTimer);
        restartTimer = null;
      }
      tunePeerConnectionQuality(pc);
      notify('connected');
    } else if (conn === 'failed' || ice === 'failed') {
      notify('reconnecting');
      tryIceRestart();
    } else if (ice === 'disconnected') {
      notify('reconnecting');
      if (!restartTimer) {
        restartTimer = setTimeout(() => {
          restartTimer = null;
          if (pc.iceConnectionState === 'disconnected' && navigator.onLine) {
            tryIceRestart();
          }
        }, 1800);
      }
    } else if (conn === 'closed' || ice === 'closed') {
      notify('disconnected');
    } else {
      notify('connecting');
    }
  };

  pc.oniceconnectionstatechange = handleStateUpdate;
  pc.onconnectionstatechange = handleStateUpdate;

  const handleOnline = () => {
    if (pc.signalingState !== 'closed' && pc.iceConnectionState !== 'connected') {
      notify('reconnecting');
      tryIceRestart();
    }
  };
  window.addEventListener('online', handleOnline);

  return () => {
    if (restartTimer) clearTimeout(restartTimer);
    pc.oniceconnectionstatechange = null;
    pc.onconnectionstatechange = null;
    window.removeEventListener('online', handleOnline);
  };
}

export function subscribeIncomingCalls(
  currentUserId: string,
  onIncomingCall: (call: CallSession) => void,
  onCallCancelled?: (callId: string) => void
): () => void {
  if (!currentUserId || !isFirebaseSessionAuthenticated(currentUserId) || isQuotaSaverActive()) {
    return () => {};
  }
  const path = 'calls';
  try {
    const q = query(
      collection(db, path),
      where('receiverId', '==', currentUserId),
      where('status', '==', 'calling'),
      limit(10)
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        snapshot.docChanges().forEach((change) => {
          if (change.type === 'added') {
            const data = change.doc.data();
            const createdAt = typeof data.createdAt === 'number' ? data.createdAt : 0;
            if (Date.now() - createdAt < 60000) {
              onIncomingCall({
                id: data.id || change.doc.id,
                callerId: data.callerId,
                callerName: data.callerName,
                callerAvatar: data.callerAvatar,
                receiverId: data.receiverId,
                isGroup: Boolean(data.isGroup),
                type: data.type || 'audio',
                status: data.status,
                offer: data.offer,
                answer: data.answer,
                createdAt: data.createdAt,
              });
            }
          } else if (change.type === 'removed') {
            onCallCancelled?.(change.doc.id);
          }
        });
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

export async function startOutgoingCall(params: {
  callId: string;
  caller: User;
  receiverId: string;
  isGroup: boolean;
  type: 'audio' | 'video';
  localStream: MediaStream;
  onRemoteStream: (stream: MediaStream) => void;
  onCallStateChange: (status: CallSession['status']) => void;
  onConnectionStateChange?: (state: CallConnectionState) => void;
  onRemoteMediaStateChange?: (state: RemoteMediaStateUpdate) => void;
  onCallEnded: () => void;
}): Promise<ActiveWebRTCSession> {
  const {
    callId,
    caller,
    receiverId,
    isGroup,
    type,
    localStream,
    onRemoteStream,
    onCallStateChange,
    onConnectionStateChange,
    onRemoteMediaStateChange,
    onCallEnded,
  } = params;

  const pc = createConfiguredPeerConnection();
  const remoteStream = new MediaStream();
  let remoteDescriptionReady = false;
  const pendingCandidates: RTCIceCandidateInit[] = [];

  localStream.getTracks().forEach((track) => {
    pc.addTrack(track, localStream);
  });
  tunePeerConnectionQuality(pc);

  attachRemoteTrackHandler(pc, remoteStream, onRemoteStream);
  const cleanupRecovery = attachConnectionRecovery(pc, onConnectionStateChange);

  const addOrQueueCandidate = async (candidateInit: RTCIceCandidateInit) => {
    if (pc.signalingState === 'closed') return;
    if (remoteDescriptionReady && pc.remoteDescription) {
      await pc.addIceCandidate(new RTCIceCandidate(candidateInit)).catch(() => {});
    } else {
      pendingCandidates.push(candidateInit);
    }
  };

  const flushPendingCandidates = async () => {
    while (pendingCandidates.length > 0 && pc.signalingState !== 'closed') {
      const next = pendingCandidates.shift();
      if (next) {
        await pc.addIceCandidate(new RTCIceCandidate(next)).catch(() => {});
      }
    }
  };

  const callDocRef = doc(db, 'calls', callId);
  const callerCandidatesCol = collection(db, 'calls', callId, 'callerCandidates');
  const receiverCandidatesCol = collection(db, 'calls', callId, 'receiverCandidates');
  const seenLocalCandidates = new Set<string>();
  let sentCandidateCount = 0;

  pc.onicecandidate = async (event) => {
    if (event.candidate && event.candidate.candidate) {
      const candKey = `${event.candidate.sdpMid || ''}:${event.candidate.candidate}`;
      if (seenLocalCandidates.has(candKey) || sentCandidateCount >= 10) return;
      seenLocalCandidates.add(candKey);
      sentCandidateCount++;
      try {
        await addDoc(callerCandidatesCol, {
          candidate: event.candidate.candidate,
          sdpMid: event.candidate.sdpMid,
          sdpMLineIndex: event.candidate.sdpMLineIndex,
          createdAt: Date.now(),
        });
      } catch {
        // ignore transient candidate error
      }
    }
  };

  const offerDescription = await pc.createOffer({
    offerToReceiveAudio: true,
    offerToReceiveVideo: true,
  });
  await pc.setLocalDescription(offerDescription);

  let lastOfferSdp = offerDescription.sdp || '';
  let lastAnswerSdp = '';
  let hasSetRemoteAnswer = false;
  let isCleanedUp = false;

  const callData: Record<string, any> = {
    id: callId,
    callerId: caller.id,
    callerName: caller.name,
    callerAvatar: (caller.avatar || '').slice(0, 1000),
    receiverId,
    isGroup,
    type,
    status: 'calling',
    callerMuted: false,
    callerCameraOff: type === 'audio' || localStream.getVideoTracks().length === 0,
    offer: {
      type: offerDescription.type,
      sdp: offerDescription.sdp,
    },
    createdAt: Date.now(),
  };

  await setDoc(callDocRef, callData);

  // Bidirectional mid-call renegotiation (ICE restart or turning on video during an audio call)
  pc.onnegotiationneeded = async () => {
    if (!hasSetRemoteAnswer || isCleanedUp || pc.signalingState !== 'stable') return;
    try {
      const restartOffer = await pc.createOffer({
        iceRestart: pc.iceConnectionState === 'failed' || pc.iceConnectionState === 'disconnected',
        offerToReceiveAudio: true,
        offerToReceiveVideo: true,
      });
      if (pc.signalingState !== 'stable') return;
      await pc.setLocalDescription(restartOffer);
      lastOfferSdp = restartOffer.sdp || '';
      await updateDoc(callDocRef, {
        renegotiateBy: 'caller',
        offer: {
          type: restartOffer.type,
          sdp: restartOffer.sdp,
        },
      });
      tunePeerConnectionQuality(pc);
    } catch {
      // ignore transient renegotiation error
    }
  };

  const unsubscribeCall = onSnapshot(callDocRef, async (snapshot) => {
    if (isCleanedUp) return;
    const data = snapshot.data();
    if (!data) return;

    if (typeof data.receiverMuted === 'boolean' || typeof data.receiverCameraOff === 'boolean') {
      onRemoteMediaStateChange?.({
        isMuted: data.receiverMuted,
        isCameraOff: data.receiverCameraOff,
      });
    }

    if (data.status === 'accepted' && data.answer?.sdp && data.answer.sdp !== lastAnswerSdp) {
      const isInitialAnswer = !hasSetRemoteAnswer;
      hasSetRemoteAnswer = true;
      lastAnswerSdp = data.answer.sdp;
      const answerDescription = new RTCSessionDescription(data.answer);
      if (pc.signalingState === 'have-local-offer') {
        await pc.setRemoteDescription(answerDescription).catch(() => {});
        remoteDescriptionReady = true;
        await flushPendingCandidates();
        tunePeerConnectionQuality(pc);
        if (isInitialAnswer) {
          onCallStateChange('accepted');
        }
      }
    } else if (
      data.status === 'accepted' &&
      data.renegotiateBy === 'receiver' &&
      data.offer?.sdp &&
      data.offer.sdp !== lastOfferSdp &&
      pc.signalingState !== 'closed'
    ) {
      lastOfferSdp = data.offer.sdp;
      try {
        await pc.setRemoteDescription(new RTCSessionDescription(data.offer));
        remoteDescriptionReady = true;
        await flushPendingCandidates();
        const ans = await pc.createAnswer();
        await pc.setLocalDescription(ans);
        lastAnswerSdp = ans.sdp || '';
        await updateDoc(callDocRef, {
          answer: {
            type: ans.type,
            sdp: ans.sdp,
          },
        });
        tunePeerConnectionQuality(pc);
      } catch {
        // ignore transient renegotiation error
      }
    } else if (data.status === 'rejected') {
      onCallStateChange('rejected');
      cleanup();
      onCallEnded();
    } else if (data.status === 'ended') {
      onCallStateChange('ended');
      cleanup();
      onCallEnded();
    }
  });

  const unsubscribeCandidates = onSnapshot(receiverCandidatesCol, (snapshot) => {
    if (isCleanedUp) return;
    snapshot.docChanges().forEach((change) => {
      if (change.type === 'added') {
        const data = change.doc.data();
        if (data && data.candidate && pc.signalingState !== 'closed') {
          addOrQueueCandidate({
            candidate: data.candidate,
            sdpMid: data.sdpMid,
            sdpMLineIndex: data.sdpMLineIndex,
          });
        }
      }
    });
  });

  const cleanup = () => {
    if (isCleanedUp) return;
    isCleanedUp = true;
    unsubscribeCall();
    unsubscribeCandidates();
    cleanupRecovery();
    pc.ontrack = null;
    pc.onicecandidate = null;
    pc.onnegotiationneeded = null;
    if (pc.signalingState !== 'closed') {
      pc.close();
    }
  };

  return {
    callId,
    peerConnection: pc,
    cleanup,
  };
}

export async function answerIncomingCall(params: {
  callId: string;
  answeringUser: User;
  localStream: MediaStream;
  onRemoteStream: (stream: MediaStream) => void;
  onCallStateChange: (status: CallSession['status']) => void;
  onConnectionStateChange?: (state: CallConnectionState) => void;
  onRemoteMediaStateChange?: (state: RemoteMediaStateUpdate) => void;
  onCallEnded: () => void;
}): Promise<ActiveWebRTCSession> {
  const {
    callId,
    localStream,
    onRemoteStream,
    onCallStateChange,
    onConnectionStateChange,
    onRemoteMediaStateChange,
    onCallEnded,
  } = params;

  const pc = createConfiguredPeerConnection();
  const remoteStream = new MediaStream();
  let remoteDescriptionReady = false;
  const pendingCandidates: RTCIceCandidateInit[] = [];

  localStream.getTracks().forEach((track) => {
    pc.addTrack(track, localStream);
  });
  tunePeerConnectionQuality(pc);

  attachRemoteTrackHandler(pc, remoteStream, onRemoteStream);
  const cleanupRecovery = attachConnectionRecovery(pc, onConnectionStateChange);

  const addOrQueueCandidate = async (candidateInit: RTCIceCandidateInit) => {
    if (pc.signalingState === 'closed') return;
    if (remoteDescriptionReady && pc.remoteDescription) {
      await pc.addIceCandidate(new RTCIceCandidate(candidateInit)).catch(() => {});
    } else {
      pendingCandidates.push(candidateInit);
    }
  };

  const flushPendingCandidates = async () => {
    while (pendingCandidates.length > 0 && pc.signalingState !== 'closed') {
      const next = pendingCandidates.shift();
      if (next) {
        await pc.addIceCandidate(new RTCIceCandidate(next)).catch(() => {});
      }
    }
  };

  const callDocRef = doc(db, 'calls', callId);
  const callerCandidatesCol = collection(db, 'calls', callId, 'callerCandidates');
  const receiverCandidatesCol = collection(db, 'calls', callId, 'receiverCandidates');
  const seenLocalCandidates = new Set<string>();
  let sentCandidateCount = 0;

  pc.onicecandidate = async (event) => {
    if (event.candidate && event.candidate.candidate) {
      const candKey = `${event.candidate.sdpMid || ''}:${event.candidate.candidate}`;
      if (seenLocalCandidates.has(candKey) || sentCandidateCount >= 10) return;
      seenLocalCandidates.add(candKey);
      sentCandidateCount++;
      try {
        await addDoc(receiverCandidatesCol, {
          candidate: event.candidate.candidate,
          sdpMid: event.candidate.sdpMid,
          sdpMLineIndex: event.candidate.sdpMLineIndex,
          createdAt: Date.now(),
        });
      } catch {
        // ignore
      }
    }
  };

  const callSnap = await getDoc(callDocRef);
  const callData = callSnap.data();

  if (!callData || !callData.offer) {
    cleanupRecovery();
    pc.close();
    throw new Error('Call session or SDP offer not found');
  }

  if (typeof callData.callerMuted === 'boolean' || typeof callData.callerCameraOff === 'boolean') {
    onRemoteMediaStateChange?.({
      isMuted: callData.callerMuted,
      isCameraOff: callData.callerCameraOff,
    });
  }

  await pc.setRemoteDescription(new RTCSessionDescription(callData.offer));
  remoteDescriptionReady = true;
  await flushPendingCandidates();

  const answerDescription = await pc.createAnswer();
  await pc.setLocalDescription(answerDescription);

  let lastOfferSdp = callData.offer.sdp || '';
  let lastAnswerSdp = answerDescription.sdp || '';
  let isCleanedUp = false;

  await updateDoc(callDocRef, {
    status: 'accepted',
    receiverMuted: false,
    receiverCameraOff: callData.type === 'audio' || localStream.getVideoTracks().length === 0,
    answer: {
      type: answerDescription.type,
      sdp: answerDescription.sdp,
    },
  });

  onCallStateChange('accepted');

  pc.onnegotiationneeded = async () => {
    if (isCleanedUp || pc.signalingState !== 'stable') return;
    try {
      const offer = await pc.createOffer({
        offerToReceiveAudio: true,
        offerToReceiveVideo: true,
      });
      if (pc.signalingState !== 'stable') return;
      await pc.setLocalDescription(offer);
      lastOfferSdp = offer.sdp || '';
      await updateDoc(callDocRef, {
        renegotiateBy: 'receiver',
        offer: {
          type: offer.type,
          sdp: offer.sdp,
        },
      });
      tunePeerConnectionQuality(pc);
    } catch {
      // ignore transient renegotiation error
    }
  };

  const unsubscribeCandidates = onSnapshot(callerCandidatesCol, (snapshot) => {
    if (isCleanedUp) return;
    snapshot.docChanges().forEach((change) => {
      if (change.type === 'added') {
        const data = change.doc.data();
        if (data && data.candidate && pc.signalingState !== 'closed') {
          addOrQueueCandidate({
            candidate: data.candidate,
            sdpMid: data.sdpMid,
            sdpMLineIndex: data.sdpMLineIndex,
          });
        }
      }
    });
  });

  const unsubscribeCall = onSnapshot(callDocRef, async (snapshot) => {
    if (isCleanedUp) return;
    const data = snapshot.data();
    if (!data || data.status === 'ended') {
      onCallStateChange('ended');
      cleanup();
      onCallEnded();
      return;
    }

    if (typeof data.callerMuted === 'boolean' || typeof data.callerCameraOff === 'boolean') {
      onRemoteMediaStateChange?.({
        isMuted: data.callerMuted,
        isCameraOff: data.callerCameraOff,
      });
    }

    // Handle ICE-restart or mid-call video upgrade offer updates from caller
    if (
      data.renegotiateBy !== 'receiver' &&
      data.offer?.sdp &&
      data.offer.sdp !== lastOfferSdp &&
      pc.signalingState !== 'closed'
    ) {
      lastOfferSdp = data.offer.sdp;
      try {
        await pc.setRemoteDescription(new RTCSessionDescription(data.offer));
        remoteDescriptionReady = true;
        await flushPendingCandidates();
        const restartAnswer = await pc.createAnswer();
        await pc.setLocalDescription(restartAnswer);
        lastAnswerSdp = restartAnswer.sdp || '';
        await updateDoc(callDocRef, {
          answer: {
            type: restartAnswer.type,
            sdp: restartAnswer.sdp,
          },
        });
        tunePeerConnectionQuality(pc);
      } catch {
        // ignore transient renegotiation error
      }
    } else if (
      data.renegotiateBy === 'receiver' &&
      data.answer?.sdp &&
      data.answer.sdp !== lastAnswerSdp &&
      pc.signalingState === 'have-local-offer'
    ) {
      lastAnswerSdp = data.answer.sdp;
      await pc.setRemoteDescription(new RTCSessionDescription(data.answer)).catch(() => {});
      remoteDescriptionReady = true;
      await flushPendingCandidates();
      tunePeerConnectionQuality(pc);
    }
  });

  const cleanup = () => {
    if (isCleanedUp) return;
    isCleanedUp = true;
    unsubscribeCall();
    unsubscribeCandidates();
    cleanupRecovery();
    pc.ontrack = null;
    pc.onicecandidate = null;
    pc.onnegotiationneeded = null;
    if (pc.signalingState !== 'closed') {
      pc.close();
    }
  };

  return {
    callId,
    peerConnection: pc,
    cleanup,
  };
}

const lastCallMediaStateMap = new Map<string, string>();

export async function updateCallParticipantMediaState(
  callId: string,
  role: 'caller' | 'receiver',
  state: { isMuted?: boolean; isCameraOff?: boolean }
): Promise<void> {
  const callDocRef = doc(db, 'calls', callId);
  const updates: Record<string, boolean> = {};
  if (typeof state.isMuted === 'boolean') {
    updates[role === 'caller' ? 'callerMuted' : 'receiverMuted'] = state.isMuted;
  }
  if (typeof state.isCameraOff === 'boolean') {
    updates[role === 'caller' ? 'callerCameraOff' : 'receiverCameraOff'] = state.isCameraOff;
  }
  if (Object.keys(updates).length === 0) return;

  const stateKey = `${callId}:${role}`;
  const stateSig = JSON.stringify(updates);
  if (lastCallMediaStateMap.get(stateKey) === stateSig) return;
  lastCallMediaStateMap.set(stateKey, stateSig);

  try {
    await updateDoc(callDocRef, updates);
  } catch {
    // ignore if call already closed
  }
}

export async function rejectCallSession(callId: string): Promise<void> {
  const callDocRef = doc(db, 'calls', callId);
  try {
    await updateDoc(callDocRef, {
      status: 'rejected',
      endedAt: Date.now(),
    });
  } catch {
    // If not exists or already ended, silently ignore
  }
}

export async function endCallSession(callId: string): Promise<void> {
  const callDocRef = doc(db, 'calls', callId);
  try {
    await updateDoc(callDocRef, {
      status: 'ended',
      endedAt: Date.now(),
    });
  } catch {
    // Silently ignore if already closed
  }
}
