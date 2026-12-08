// Safe HD getUserMedia with audio-first recovery and fallback simulated streams
// Ensures voice & video calls achieve crystal-clear sound (AEC/NS/AGC) and crisp 720p HD video

import { isLowBandwidthConnection } from './networkSaver';

export const HD_AUDIO_CONSTRAINTS: MediaTrackConstraints = {
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
  channelCount: { ideal: 1 },
  sampleRate: { ideal: 48000 },
};

export function getHdVideoConstraints(facingMode: 'user' | 'environment' = 'user'): MediaTrackConstraints {
  if (isLowBandwidthConnection()) {
    return {
      facingMode,
      width: { ideal: 640, max: 640 },
      height: { ideal: 360, max: 360 },
      frameRate: { ideal: 15, max: 18 },
    };
  }
  return {
    facingMode,
    width: { ideal: 1280, min: 640 },
    height: { ideal: 720, min: 360 },
    frameRate: { ideal: 30, max: 30 },
  };
}

export function buildMediaConstraints(options: {
  audio?: boolean;
  video?: boolean;
  facingMode?: 'user' | 'environment';
}): MediaStreamConstraints {
  return {
    audio: options.audio !== false ? HD_AUDIO_CONSTRAINTS : false,
    video: options.video ? getHdVideoConstraints(options.facingMode || 'user') : false,
  };
}

export function createSimulatedMediaStream(displayName: string, isVideo = true): MediaStream {
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 480;
  const ctx = canvas.getContext('2d');

  let animationFrameId = 0;
  let phase = 0;

  const draw = () => {
    if (!ctx) return;
    phase += 0.04;

    const gradient = ctx.createLinearGradient(0, 0, 640, 480);
    gradient.addColorStop(0, '#0f172a');
    gradient.addColorStop(1, '#1e293b');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 640, 480);

    for (let i = 0; i < 3; i++) {
      const radius = 60 + Math.sin(phase + i) * 20;
      ctx.beginPath();
      ctx.arc(320, 210, radius, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(59, 130, 246, ${0.3 - i * 0.08})`;
      ctx.lineWidth = 3;
      ctx.stroke();
    }

    ctx.beginPath();
    ctx.arc(320, 210, 50, 0, Math.PI * 2);
    ctx.fillStyle = '#2563eb';
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 36px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText((displayName[0] || 'U').toUpperCase(), 320, 212);

    ctx.fillStyle = '#ffffff';
    ctx.font = '600 20px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(displayName, 320, 310);

    ctx.fillStyle = '#94a3b8';
    ctx.font = '14px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(isVideo ? 'Camera Unavailable · Avatar Stream' : 'Audio Stream', 320, 335);

    const barCount = 18;
    const barWidth = 12;
    const spacing = 8;
    const startX = 320 - (barCount * (barWidth + spacing)) / 2;

    for (let i = 0; i < barCount; i++) {
      const height = 10 + Math.abs(Math.sin(phase * 1.5 + i * 0.4)) * 36;
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(startX + i * (barWidth + spacing), 410 - height, barWidth, height);
    }

    animationFrameId = requestAnimationFrame(draw);
  };

  const combinedStream = new MediaStream();

  if (isVideo) {
    draw();
    const canvasStream = canvas.captureStream(30);
    if (canvasStream.getVideoTracks().length > 0) {
      const vTrack = canvasStream.getVideoTracks()[0];
      const origStop = vTrack.stop.bind(vTrack);
      vTrack.stop = () => {
        cancelAnimationFrame(animationFrameId);
        origStop();
      };
      combinedStream.addTrack(vTrack);
    }
  }

  // Silent fallback audio track so WebRTC negotiation still includes an audio m-line
  try {
    const AudioContextClass =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const actx = new AudioContextClass();
    const dest = actx.createMediaStreamDestination();
    const osc = actx.createOscillator();
    const gain = actx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(320, actx.currentTime);
    gain.gain.setValueAtTime(0.0001, actx.currentTime);
    osc.connect(gain);
    gain.connect(dest);
    osc.start();
    const audioTrack = dest.stream.getAudioTracks()[0];
    if (audioTrack) {
      combinedStream.addTrack(audioTrack);
    }
  } catch (e) {
    console.warn('Could not generate fallback audio track', e);
  }

  return combinedStream;
}

export async function acquireCameraTrack(
  facingMode: 'user' | 'environment' = 'user'
): Promise<MediaStreamTrack | null> {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    return null;
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: getHdVideoConstraints(facingMode),
    });
    return stream.getVideoTracks()[0] || null;
  } catch {
    try {
      const fallback = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: true,
      });
      return fallback.getVideoTracks()[0] || null;
    } catch {
      return null;
    }
  }
}

export async function getUserMediaSafe(
  constraints: MediaStreamConstraints,
  displayName: string
): Promise<{
  stream: MediaStream;
  isSimulated: boolean;
  hasRealAudio: boolean;
  hasRealVideo: boolean;
  warningMessage?: string;
}> {
  const wantsAudio = Boolean(constraints.audio);
  const wantsVideo = Boolean(constraints.video);

  const upgradedConstraints: MediaStreamConstraints = {
    audio: wantsAudio
      ? typeof constraints.audio === 'object'
        ? { ...HD_AUDIO_CONSTRAINTS, ...constraints.audio }
        : HD_AUDIO_CONSTRAINTS
      : false,
    video: wantsVideo
      ? typeof constraints.video === 'object'
        ? { ...getHdVideoConstraints(), ...constraints.video }
        : getHdVideoConstraints()
      : false,
  };

  if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
    // 1. Primary attempt with HD audio & HD video (if requested)
    try {
      const realStream = await navigator.mediaDevices.getUserMedia(upgradedConstraints);
      return {
        stream: realStream,
        isSimulated: false,
        hasRealAudio: realStream.getAudioTracks().length > 0,
        hasRealVideo: realStream.getVideoTracks().length > 0,
      };
    } catch (primaryErr) {
      // 2. If HD video constraints failed (e.g. strict device limits), try generic constraints
      if (wantsVideo) {
        try {
          const basicStream = await navigator.mediaDevices.getUserMedia({
            audio: wantsAudio ? HD_AUDIO_CONSTRAINTS : false,
            video: true,
          });
          return {
            stream: basicStream,
            isSimulated: false,
            hasRealAudio: basicStream.getAudioTracks().length > 0,
            hasRealVideo: basicStream.getVideoTracks().length > 0,
          };
        } catch {
          // Continue to audio-only recovery
        }

        // 3. Camera missing/busy/blocked: recover REAL microphone audio so voice still works!
        if (wantsAudio) {
          try {
            const audioOnlyStream = await navigator.mediaDevices.getUserMedia({
              audio: HD_AUDIO_CONSTRAINTS,
              video: false,
            });
            return {
              stream: audioOnlyStream,
              isSimulated: false,
              hasRealAudio: audioOnlyStream.getAudioTracks().length > 0,
              hasRealVideo: false,
              warningMessage: 'Camera unavailable — connected with HD microphone audio.',
            };
          } catch {
            // Continue to simulated fallback
          }
        }
      }

      console.info(
        'Native media device unavailable or permission denied, falling back cleanly:',
        primaryErr
      );
    }
  }

  const simStream = createSimulatedMediaStream(displayName, wantsVideo);
  return {
    stream: simStream,
    isSimulated: true,
    hasRealAudio: false,
    hasRealVideo: false,
    warningMessage: 'Microphone/camera access was blocked or unavailable in this browser.',
  };
}
