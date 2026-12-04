import { useCallback, useEffect, useRef, useState } from 'react';
import { AudioSourceMode, detectActiveSpeaker } from '@/lib/diarization';

export type RecordingState = 'idle' | 'recording' | 'paused';

export interface CapturedAudioResult {
  blob: Blob | null;
  objectUrl: string | null;
  durationSeconds: number;
}

interface UseAudioCaptureOptions {
  onPcmChunk?: (pcm16Base64: string) => void;
  onActiveSpeakerChange?: (speaker: string) => void;
  onStreamEnded?: () => void;
}

function downsampleTo16kHzInt16(input: Float32Array, inputSampleRate: number): Int16Array {
  if (inputSampleRate === 16000) {
    const out = new Int16Array(input.length);
    for (let i = 0; i < input.length; i++) {
      const s = Math.max(-1, Math.min(1, input[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return out;
  }

  const ratio = inputSampleRate / 16000;
  const outputLength = Math.floor(input.length / ratio);
  const out = new Int16Array(outputLength);
  for (let i = 0; i < outputLength; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(Math.floor((i + 1) * ratio), input.length);
    let sum = 0;
    const count = Math.max(1, end - start);
    for (let j = start; j < end; j++) {
      sum += input[j];
    }
    const avg = Math.max(-1, Math.min(1, sum / count));
    out[i] = avg < 0 ? avg * 0x8000 : avg * 0x7fff;
  }
  return out;
}

function int16ToBase64(pcm: Int16Array): string {
  const bytes = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function computeRms(analyser: AnalyserNode | null, buffer: Float32Array): number {
  if (!analyser) return 0;
  analyser.getFloatTimeDomainData(buffer);
  let sum = 0;
  for (let i = 0; i < buffer.length; i++) {
    sum += buffer[i] * buffer[i];
  }
  return Math.sqrt(sum / buffer.length);
}

export function useAudioCapture(options: UseAudioCaptureOptions = {}) {
  const [state, setState] = useState<RecordingState>('idle');
  const [durationSeconds, setDurationSeconds] = useState(0);
  const [micLevel, setMicLevel] = useState(0);
  const [tabLevel, setTabLevel] = useState(0);
  const [activeSpeaker, setActiveSpeaker] = useState<string>('You');
  const [error, setError] = useState<string | null>(null);

  const optionsRef = useRef(options);
  optionsRef.current = options;

  const modeRef = useRef<AudioSourceMode>('mic');
  const stateRef = useRef<RecordingState>('idle');
  const audioCtxRef = useRef<AudioContext | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const tabStreamRef = useRef<MediaStream | null>(null);
  const micAnalyserRef = useRef<AnalyserNode | null>(null);
  const tabAnalyserRef = useRef<AnalyserNode | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const durationRef = useRef(0);
  const lastSpeakerRef = useRef<string>('You');

  const cleanupStreams = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (processorRef.current) {
      processorRef.current.disconnect();
      processorRef.current.onaudioprocess = null;
      processorRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    micStreamRef.current?.getTracks().forEach((t) => t.stop());
    micStreamRef.current = null;
    tabStreamRef.current?.getTracks().forEach((t) => t.stop());
    tabStreamRef.current = null;
    micAnalyserRef.current = null;
    tabAnalyserRef.current = null;
    setMicLevel(0);
    setTabLevel(0);
  }, []);

  useEffect(() => {
    return () => {
      cleanupStreams();
    };
  }, [cleanupStreams]);

  const startMeterLoop = useCallback(() => {
    const buffer = new Float32Array(1024);
    const tick = () => {
      if (stateRef.current === 'recording') {
        const micRms = computeRms(micAnalyserRef.current, buffer);
        const tabRms = computeRms(tabAnalyserRef.current, buffer);
        setMicLevel(Math.min(1, micRms * 5));
        setTabLevel(Math.min(1, tabRms * 5));

        const speaker = detectActiveSpeaker(micRms, tabRms, modeRef.current);
        if (speaker !== lastSpeakerRef.current) {
          lastSpeakerRef.current = speaker;
          setActiveSpeaker(speaker);
          optionsRef.current.onActiveSpeakerChange?.(speaker);
        }
      }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  }, []);

  const start = useCallback(
    async (mode: AudioSourceMode) => {
      setError(null);
      modeRef.current = mode;
      chunksRef.current = [];
      durationRef.current = 0;
      setDurationSeconds(0);

      let micStream: MediaStream | null = null;
      let tabStream: MediaStream | null = null;

      try {
        if (mode === 'mic' || mode === 'both') {
          micStream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            },
          });
          micStreamRef.current = micStream;
        }

        if (mode === 'tab' || mode === 'both') {
          const displayStream = await navigator.mediaDevices.getDisplayMedia({
            video: true,
            audio: true,
          });
          // Stop video track immediately; only audio is needed
          displayStream.getVideoTracks().forEach((t) => t.stop());

          const audioTracks = displayStream.getAudioTracks();
          if (audioTracks.length === 0) {
            displayStream.getTracks().forEach((t) => t.stop());
            throw new Error(
              'No tab audio was shared. Please select a browser tab and enable "Share tab audio".'
            );
          }

          tabStream = new MediaStream(audioTracks);
          tabStreamRef.current = tabStream;

          audioTracks[0].onended = () => {
            if (stateRef.current !== 'idle') {
              optionsRef.current.onStreamEnded?.();
            }
          };
        }

        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new AudioCtx();
        audioCtxRef.current = ctx;

        const destination = ctx.createMediaStreamDestination();
        const mixerGain = ctx.createGain();
        mixerGain.gain.value = 1.0;

        if (micStream) {
          const micSource = ctx.createMediaStreamSource(micStream);
          const micAnalyser = ctx.createAnalyser();
          micAnalyser.fftSize = 1024;
          micSource.connect(micAnalyser);
          micAnalyser.connect(mixerGain);
          micAnalyserRef.current = micAnalyser;
        }

        if (tabStream) {
          const tabSource = ctx.createMediaStreamSource(tabStream);
          const tabAnalyser = ctx.createAnalyser();
          tabAnalyser.fftSize = 1024;
          tabSource.connect(tabAnalyser);
          tabAnalyser.connect(mixerGain);
          tabAnalyserRef.current = tabAnalyser;
        }

        mixerGain.connect(destination);

        // Stream 16 kHz mono Int16 PCM for Gemini Live transcription
        const processor = ctx.createScriptProcessor(4096, 1, 1);
        mixerGain.connect(processor);
        // Connect to a silent gain node so ScriptProcessorNode fires without feedback
        const silentGain = ctx.createGain();
        silentGain.gain.value = 0;
        processor.connect(silentGain);
        silentGain.connect(ctx.destination);

        processor.onaudioprocess = (event) => {
          if (stateRef.current !== 'recording' || !optionsRef.current.onPcmChunk) return;
          const inputData = event.inputBuffer.getChannelData(0);
          const pcm16 = downsampleTo16kHzInt16(inputData, ctx.sampleRate);
          optionsRef.current.onPcmChunk(int16ToBase64(pcm16));
        };
        processorRef.current = processor;

        // Record mixed audio locally via MediaRecorder
        const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
          ? 'audio/webm;codecs=opus'
          : MediaRecorder.isTypeSupported('audio/webm')
            ? 'audio/webm'
            : '';

        const recorder = mimeType
          ? new MediaRecorder(destination.stream, { mimeType })
          : new MediaRecorder(destination.stream);

        recorder.ondataavailable = (e) => {
          if (e.data.size > 0) chunksRef.current.push(e.data);
        };
        recorder.start(1000);
        recorderRef.current = recorder;

        const initialSpeaker = mode === 'tab' ? 'Remote' : 'You';
        lastSpeakerRef.current = initialSpeaker;
        setActiveSpeaker(initialSpeaker);

        stateRef.current = 'recording';
        setState('recording');

        timerRef.current = window.setInterval(() => {
          if (stateRef.current === 'recording') {
            durationRef.current += 1;
            setDurationSeconds(durationRef.current);
          }
        }, 1000);

        startMeterLoop();
      } catch (err) {
        cleanupStreams();
        stateRef.current = 'idle';
        setState('idle');
        const message =
          err instanceof Error ? err.message : 'Could not start audio capture.';
        setError(message);
        throw err;
      }
    },
    [cleanupStreams, startMeterLoop]
  );

  const pause = useCallback(async () => {
    if (stateRef.current !== 'recording') return;
    stateRef.current = 'paused';
    setState('paused');
    if (recorderRef.current?.state === 'recording') {
      recorderRef.current.pause();
    }
    if (audioCtxRef.current?.state === 'running') {
      await audioCtxRef.current.suspend();
    }
  }, []);

  const resume = useCallback(async () => {
    if (stateRef.current !== 'paused') return;
    if (audioCtxRef.current?.state === 'suspended') {
      await audioCtxRef.current.resume();
    }
    if (recorderRef.current?.state === 'paused') {
      recorderRef.current.resume();
    }
    stateRef.current = 'recording';
    setState('recording');
  }, []);

  const stop = useCallback((): Promise<CapturedAudioResult> => {
    return new Promise((resolve) => {
      const finalDuration = durationRef.current;
      stateRef.current = 'idle';
      setState('idle');

      const recorder = recorderRef.current;
      recorderRef.current = null;

      if (recorder && recorder.state !== 'inactive') {
        recorder.onstop = () => {
          const blob =
            chunksRef.current.length > 0
              ? new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' })
              : null;
          const objectUrl = blob ? URL.createObjectURL(blob) : null;
          cleanupStreams();
          resolve({ blob, objectUrl, durationSeconds: finalDuration });
        };
        recorder.stop();
      } else {
        cleanupStreams();
        resolve({ blob: null, objectUrl: null, durationSeconds: finalDuration });
      }
    });
  }, [cleanupStreams]);

  return {
    state,
    durationSeconds,
    micLevel,
    tabLevel,
    activeSpeaker,
    error,
    start,
    pause,
    resume,
    stop,
  };
}
