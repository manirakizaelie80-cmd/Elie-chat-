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
import { db, handleFirestoreError, OperationType } from '../firebase';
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

function createConfiguredPeerConnection(): RTCPeerConnection {
  return new RTCPeerConnection({
    iceServers: ICE_SERVERS,
    iceCandidatePoolSize: 10,
    bundlePolicy: 'max-bundle',
    rtcpMuxPolicy: 'require',
  });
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
    // Always emit a fresh MediaStream wrapper so React video/audio elements re-bind new tracks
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
            // Ignore stale calls initiated more than 60 seconds ago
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
    onCallEnded,
  } = params;

  const pc = createConfiguredPeerConnection();
  const remoteStream = new MediaStream();
  let remoteDescriptionReady = false;
  const pendingCandidates: RTCIceCandidateInit[] = [];

  localStream.getTracks().forEach((track) => {
    pc.addTrack(track, localStream);
  });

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

  pc.onicecandidate = async (event) => {
    if (event.candidate) {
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
    offerToReceiveVideo: type === 'video',
  });
  await pc.setLocalDescription(offerDescription);

  const callData: Record<string, any> = {
    id: callId,
    callerId: caller.id,
    callerName: caller.name,
    callerAvatar: (caller.avatar || '').slice(0, 1000),
    receiverId,
    isGroup,
    type,
    status: 'calling',
    offer: {
      type: offerDescription.type,
      sdp: offerDescription.sdp,
    },
    createdAt: Date.now(),
  };

  await setDoc(callDocRef, callData);

  let hasSetRemoteAnswer = false;
  let lastAnswerSdp = '';
  let isCleanedUp = false;

  pc.onnegotiationneeded = async () => {
    if (!hasSetRemoteAnswer || isCleanedUp || pc.signalingState !== 'stable') return;
    try {
      const restartOffer = await pc.createOffer({ iceRestart: true });
      await pc.setLocalDescription(restartOffer);
      await updateDoc(callDocRef, {
        offer: {
          type: restartOffer.type,
          sdp: restartOffer.sdp,
        },
      });
    } catch {
      // ignore transient renegotiation error
    }
  };

  const unsubscribeCall = onSnapshot(callDocRef, async (snapshot) => {
    if (isCleanedUp) return;
    const data = snapshot.data();
    if (!data) return;

    if (data.status === 'accepted' && data.answer?.sdp && data.answer.sdp !== lastAnswerSdp) {
      const isInitialAnswer = !hasSetRemoteAnswer;
      hasSetRemoteAnswer = true;
      lastAnswerSdp = data.answer.sdp;
      const answerDescription = new RTCSessionDescription(data.answer);
      if (pc.signalingState === 'have-local-offer') {
        await pc.setRemoteDescription(answerDescription).catch(() => {});
        remoteDescriptionReady = true;
        await flushPendingCandidates();
        if (isInitialAnswer) {
          onCallStateChange('accepted');
        }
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
  onCallEnded: () => void;
}): Promise<ActiveWebRTCSession> {
  const {
    callId,
    localStream,
    onRemoteStream,
    onCallStateChange,
    onConnectionStateChange,
    onCallEnded,
  } = params;

  const pc = createConfiguredPeerConnection();
  const remoteStream = new MediaStream();
  let remoteDescriptionReady = false;
  const pendingCandidates: RTCIceCandidateInit[] = [];

  localStream.getTracks().forEach((track) => {
    pc.addTrack(track, localStream);
  });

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

  pc.onicecandidate = async (event) => {
    if (event.candidate) {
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

  await pc.setRemoteDescription(new RTCSessionDescription(callData.offer));
  remoteDescriptionReady = true;
  await flushPendingCandidates();

  const answerDescription = await pc.createAnswer();
  await pc.setLocalDescription(answerDescription);

  await updateDoc(callDocRef, {
    status: 'accepted',
    answer: {
      type: answerDescription.type,
      sdp: answerDescription.sdp,
    },
  });

  onCallStateChange('accepted');

  let isCleanedUp = false;
  let lastOfferSdp = callData.offer.sdp || '';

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

    // Handle ICE-restart offer updates if caller switches mobile/Wi-Fi networks
    if (data.offer?.sdp && data.offer.sdp !== lastOfferSdp && pc.signalingState !== 'closed') {
      lastOfferSdp = data.offer.sdp;
      try {
        await pc.setRemoteDescription(new RTCSessionDescription(data.offer));
        remoteDescriptionReady = true;
        await flushPendingCandidates();
        const restartAnswer = await pc.createAnswer();
        await pc.setLocalDescription(restartAnswer);
        await updateDoc(callDocRef, {
          answer: {
            type: restartAnswer.type,
            sdp: restartAnswer.sdp,
          },
        });
      } catch {
        // ignore transient renegotiation error
      }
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
