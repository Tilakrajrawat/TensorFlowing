import { supabase } from '@/lib/supabase';

export type TranscriptionEngine = 'gemini-live' | 'browser-speech';

export interface LiveTranscriptCallbacks {
  onTranscriptDelta: (text: string, isFinal: boolean) => void;
  onEngineChange?: (engine: TranscriptionEngine) => void;
  onError?: (message: string) => void;
}

const GEMINI_WS_BASE =
  'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContentConstrained';

export class GeminiLiveTranscriber {
  private ws: WebSocket | null = null;
  private isReady = false;
  private pendingChunks: string[] = [];
  private callbacks: LiveTranscriptCallbacks;

  constructor(callbacks: LiveTranscriptCallbacks) {
    this.callbacks = callbacks;
  }

  async connect(): Promise<boolean> {
    try {
      const { data, error } = await supabase.functions.invoke<{ token?: string; error?: string }>(
        'gemini-live-token',
        { method: 'POST' }
      );

      if (error || !data?.token) {
        throw new Error(data?.error || error?.message || 'Failed to get Gemini live token.');
      }

      const url = `${GEMINI_WS_BASE}?access_token=${encodeURIComponent(data.token)}`;

      await new Promise<void>((resolve, reject) => {
        const ws = new WebSocket(url);
        this.ws = ws;

        const timeout = window.setTimeout(() => {
          reject(new Error('Gemini Live connection timed out.'));
        }, 8000);

        ws.onopen = () => {
          ws.send(
            JSON.stringify({
              setup: {
                model: 'models/gemini-3.5-transcribe-live',
                generationConfig: {
                  responseModalities: ['TEXT'],
                },
                inputAudioTranscription: {},
              },
            })
          );
        };

        ws.onmessage = async (event) => {
          try {
            const raw =
              event.data instanceof Blob ? await event.data.text() : String(event.data);
            const msg = JSON.parse(raw);

            if (msg.setupComplete && !this.isReady) {
              window.clearTimeout(timeout);
              this.isReady = true;
              this.callbacks.onEngineChange?.('gemini-live');
              this.flushPending();
              resolve();
              return;
            }

            const inputText: string | undefined =
              msg?.serverContent?.inputTranscription?.text;
            if (inputText && inputText.trim()) {
              this.callbacks.onTranscriptDelta(inputText.trim(), true);
            }

            const modelParts = msg?.serverContent?.modelTurn?.parts;
            if (Array.isArray(modelParts)) {
              const text = modelParts
                .map((p: { text?: string }) => p.text ?? '')
                .join('')
                .trim();
              if (text) {
                this.callbacks.onTranscriptDelta(
                  text,
                  Boolean(msg?.serverContent?.turnComplete)
                );
              }
            }
          } catch {
            // Ignore malformed keepalive frames
          }
        };

        ws.onerror = () => {
          window.clearTimeout(timeout);
          if (!this.isReady) {
            reject(new Error('Gemini Live WebSocket error.'));
          } else {
            this.callbacks.onError?.('Gemini Live connection interrupted.');
          }
        };

        ws.onclose = () => {
          window.clearTimeout(timeout);
          if (!this.isReady) {
            reject(new Error('Gemini Live WebSocket closed before setup completed.'));
          }
          this.isReady = false;
        };
      });

      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gemini Live unavailable.';
      this.callbacks.onError?.(msg);
      this.disconnect();
      return false;
    }
  }

  sendAudioChunk(pcm16Base64: string) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    if (!this.isReady) {
      if (this.pendingChunks.length < 25) {
        this.pendingChunks.push(pcm16Base64);
      }
      return;
    }
    this.sendFrame(pcm16Base64);
  }

  private flushPending() {
    while (this.pendingChunks.length > 0) {
      const chunk = this.pendingChunks.shift();
      if (chunk) this.sendFrame(chunk);
    }
  }

  private sendFrame(pcm16Base64: string) {
    this.ws?.send(
      JSON.stringify({
        realtimeInput: {
          mediaChunks: [
            {
              mimeType: 'audio/pcm;rate=16000',
              data: pcm16Base64,
            },
          ],
        },
      })
    );
  }

  disconnect() {
    this.isReady = false;
    this.pendingChunks = [];
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // Ignore close errors
      }
      this.ws = null;
    }
  }
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export class BrowserSpeechTranscriber {
  private recognition: SpeechRecognitionLike | null = null;
  private active = false;
  private callbacks: LiveTranscriptCallbacks;

  constructor(callbacks: LiveTranscriptCallbacks) {
    this.callbacks = callbacks;
  }

  start(language = 'en-US'): boolean {
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) return false;

    const rec = new SpeechRec();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = language;

    rec.onresult = (event) => {
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        const text = result[0]?.transcript?.trim();
        if (text) {
          this.callbacks.onTranscriptDelta(text, result.isFinal);
        }
      }
    };

    rec.onerror = (event) => {
      if (event.error !== 'no-speech' && event.error !== 'aborted') {
        this.callbacks.onError?.(`Browser speech error: ${event.error}`);
      }
    };

    rec.onend = () => {
      if (this.active) {
        try {
          rec.start();
        } catch {
          // Ignore restart race
        }
      }
    };

    this.active = true;
    this.recognition = rec;
    rec.start();
    this.callbacks.onEngineChange?.('browser-speech');
    return true;
  }

  stop() {
    this.active = false;
    if (this.recognition) {
      try {
        this.recognition.stop();
      } catch {
        // Ignore stop errors
      }
      this.recognition = null;
    }
  }
}
