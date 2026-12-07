import { AppLanguage } from '../types';

export const META_AI_ROOM_ID = 'meta-ai-assistant';
export const META_AI_HISTORY_KEY = 'elie_chat_meta_ai_history';
export const META_AI_CACHE_KEY = 'elie_chat_meta_ai_cache';
export const META_AI_SYNC_EVENT = 'elie-meta-ai-updated';

export interface MetaAiSource {
  title: string;
  uri: string;
}

export interface MetaAiEntry {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  language: AppLanguage;
  sources?: MetaAiSource[];
  timestamp: number;
  isStreaming?: boolean;
}

interface ClientCacheEntry {
  answer: string;
  sources: MetaAiSource[];
  cachedAt: number;
}

const CLIENT_MEMORY_TTL_MS = 15 * 60 * 1000;
const CLIENT_DISK_TTL_MS = 24 * 60 * 60 * 1000;
const CLIENT_DISK_MAX_ENTRIES = 50;
const clientAnswerCache = new Map<string, ClientCacheEntry>();

function buildClientCacheKey(
  language: AppLanguage,
  query: string,
  history: Array<{ role: 'user' | 'assistant'; text: string }>
): string {
  const normalized = query.trim().toLowerCase().replace(/\s+/g, ' ');
  const lastTurn =
    history.length > 0 ? history[history.length - 1].text.trim().toLowerCase().slice(0, 120) : '';
  return `${language}::${lastTurn}::${normalized}`;
}

function readPersistentCache(): Record<string, ClientCacheEntry> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(META_AI_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function getCachedMetaAiAnswer(cacheKey: string): ClientCacheEntry | null {
  const now = Date.now();
  const mem = clientAnswerCache.get(cacheKey);
  if (mem && now - mem.cachedAt <= CLIENT_MEMORY_TTL_MS) {
    return mem;
  }

  const disk = readPersistentCache();
  const diskEntry = disk[cacheKey];
  if (diskEntry && typeof diskEntry.answer === 'string' && now - diskEntry.cachedAt <= CLIENT_DISK_TTL_MS) {
    clientAnswerCache.set(cacheKey, diskEntry);
    return diskEntry;
  }
  return null;
}

function saveCachedMetaAiAnswer(cacheKey: string, answer: string, sources: MetaAiSource[]): void {
  if (!answer.trim()) return;
  const entry: ClientCacheEntry = {
    answer: answer.trim(),
    sources,
    cachedAt: Date.now(),
  };

  if (clientAnswerCache.size >= 100) {
    const firstKey = clientAnswerCache.keys().next().value;
    if (firstKey) clientAnswerCache.delete(firstKey);
  }
  clientAnswerCache.set(cacheKey, entry);

  if (typeof window !== 'undefined') {
    try {
      const disk = readPersistentCache();
      disk[cacheKey] = entry;
      const entries = Object.entries(disk)
        .filter(([, v]) => v && typeof v.answer === 'string' && Date.now() - v.cachedAt <= CLIENT_DISK_TTL_MS)
        .sort((a, b) => b[1].cachedAt - a[1].cachedAt)
        .slice(0, CLIENT_DISK_MAX_ENTRIES);
      localStorage.setItem(META_AI_CACHE_KEY, JSON.stringify(Object.fromEntries(entries)));
    } catch {
      // ignore storage quota errors
    }
  }
}

export function isLowBandwidthConnection(): boolean {
  if (typeof navigator === 'undefined') return false;
  const conn = (navigator as any).connection || (navigator as any).mozConnection || (navigator as any).webkitConnection;
  if (!conn) return false;
  if (conn.saveData) return true;
  if (conn.effectiveType === 'slow-2g' || conn.effectiveType === '2g' || conn.effectiveType === '3g') {
    return true;
  }
  if (typeof conn.downlink === 'number' && conn.downlink > 0 && conn.downlink < 1.5) {
    return true;
  }
  return false;
}

function isNetworkFailure(err: any): boolean {
  if (!err) return false;
  if (err.name === 'TypeError') return true;
  const msg = String(err.message || err).toLowerCase();
  return (
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('network request failed') ||
    msg.includes('load failed') ||
    msg.includes('network') ||
    msg.includes('err_incomplete_chunked_encoding') ||
    msg.includes('http2') ||
    msg.includes('aborted')
  );
}

function formatFriendlyNetworkError(): string {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return 'You appear to be offline. Turn on mobile data or Wi-Fi and try again.';
  }
  return 'Weak or interrupted internet connection. Please check your mobile data signal and tap Ask again.';
}

export function loadMetaAiHistory(): MetaAiEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(META_AI_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item) => item && typeof item.text === 'string')
      .map((item) => ({ ...item, isStreaming: false }));
  } catch {
    return [];
  }
}

export function saveMetaAiHistory(entries: MetaAiEntry[]): void {
  if (typeof window === 'undefined') return;
  try {
    const clean = entries
      .filter((item) => !item.isStreaming || item.text.trim().length > 0)
      .slice(-40)
      .map((item) => ({ ...item, isStreaming: false }));
    localStorage.setItem(META_AI_HISTORY_KEY, JSON.stringify(clean));
    window.dispatchEvent(new CustomEvent(META_AI_SYNC_EVENT));
  } catch {
    // ignore storage quota errors
  }
}

export function clearMetaAiHistory(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(META_AI_HISTORY_KEY);
    window.dispatchEvent(new CustomEvent(META_AI_SYNC_EVENT));
  } catch {
    // ignore
  }
}

export interface StreamMetaAiOptions {
  query: string;
  language: AppLanguage;
  history?: Array<{ role: 'user' | 'assistant'; text: string }>;
  signal?: AbortSignal;
  onChunk: (deltaText: string, accumulatedText: string) => void;
  onDone: (finalAnswer: string, sources: MetaAiSource[]) => void;
  onError: (errorMessage: string) => void;
}

async function fetchCompactMetaAi({
  query,
  language,
  history,
  lowBandwidth,
  signal,
}: {
  query: string;
  language: AppLanguage;
  history: Array<{ role: 'user' | 'assistant'; text: string }>;
  lowBandwidth: boolean;
  signal?: AbortSignal;
}): Promise<{ answer: string; sources: MetaAiSource[] }> {
  const maxAttempts = 2;
  let lastError: any;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    const reqController = new AbortController();
    const timeoutId = setTimeout(() => reqController.abort(new Error('REQUEST_TIMEOUT')), 20000);
    const onParentAbort = () => reqController.abort(signal?.reason);
    signal?.addEventListener('abort', onParentAbort, { once: true });

    try {
      const res = await fetch('/api/ai/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: reqController.signal,
        body: JSON.stringify({
          query,
          language,
          lowBandwidth,
          history,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const err = new Error(data.error || `Request failed (${res.status})`) as Error & { status?: number };
        err.status = res.status;
        if (res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429) {
          throw err;
        }
        throw err;
      }

      const answer = typeof data.answer === 'string' ? data.answer.trim() : '';
      const sources: MetaAiSource[] = Array.isArray(data.sources) ? data.sources : [];
      if (!answer) {
        throw new Error(data.error || 'No answer returned.');
      }

      return { answer, sources };
    } catch (err: any) {
      lastError = err;
      if (signal?.aborted || err?.name === 'AbortError' && signal?.aborted) {
        throw err;
      }
      const status = Number(err?.status);
      if (status >= 400 && status < 500 && status !== 408 && status !== 429) {
        throw err;
      }
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 650));
      }
    } finally {
      clearTimeout(timeoutId);
      signal?.removeEventListener('abort', onParentAbort);
    }
  }

  throw lastError;
}

export async function streamMetaAiQuestion({
  query,
  language,
  history = [],
  signal,
  onChunk,
  onDone,
  onError,
}: StreamMetaAiOptions): Promise<void> {
  const cleanQuery = query.trim();
  if (!cleanQuery) {
    onError('Please enter a question or topic.');
    return;
  }

  const lowBandwidth = isLowBandwidthConnection();
  const compactHistory = history
    .slice(lowBandwidth ? -2 : -4)
    .map((item) => ({
      role: item.role,
      text: item.text.slice(0, lowBandwidth ? 300 : 600),
    }));

  const cacheKey = buildClientCacheKey(language, cleanQuery, compactHistory);
  const cached = getCachedMetaAiAnswer(cacheKey) || getCachedMetaAiAnswer(buildClientCacheKey(language, cleanQuery, []));
  if (cached) {
    onChunk(cached.answer, cached.answer);
    onDone(cached.answer, cached.sources);
    return;
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    onError(formatFriendlyNetworkError());
    return;
  }

  // On slow 2G/3G or Save-Data mobile internet, skip SSE streaming and use compact single-request JSON directly
  if (lowBandwidth) {
    try {
      const { answer, sources } = await fetchCompactMetaAi({
        query: cleanQuery,
        language,
        history: compactHistory,
        lowBandwidth: true,
        signal,
      });
      saveCachedMetaAiAnswer(cacheKey, answer, sources);
      onChunk(answer, answer);
      onDone(answer, sources);
    } catch (err: any) {
      if (signal?.aborted) return;
      onError(isNetworkFailure(err) ? formatFriendlyNetworkError() : (err?.message || formatFriendlyNetworkError()));
    }
    return;
  }

  // Try SSE streaming first, and seamlessly fall back to compact /api/ai/ask on any proxy/network failure
  const streamController = new AbortController();
  let firstChunkTimer: ReturnType<typeof setTimeout> | undefined = setTimeout(() => {
    streamController.abort(new Error('STREAM_CONNECT_TIMEOUT'));
  }, 11000);
  const onParentAbort = () => streamController.abort(signal?.reason);
  signal?.addEventListener('abort', onParentAbort, { once: true });

  let accumulated = '';
  let resolved = false;
  let serverErrorMessage: string | null = null;

  try {
    const response = await fetch('/api/ai/ask-stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: streamController.signal,
      body: JSON.stringify({
        query: cleanQuery,
        language,
        lowBandwidth: false,
        history: compactHistory,
      }),
    });

    if (!response.ok) {
      const errData = await response.json().catch(() => ({}));
      const status = response.status;
      // Only fail immediately for non-retryable client errors like 400/403
      if (status >= 400 && status < 500 && status !== 408 && status !== 429) {
        const msg: string = errData.error || `Request failed (${status})`;
        serverErrorMessage = msg;
        throw new Error(msg);
      }
      throw new Error(errData.error || `Stream unavailable (${status})`);
    }

    if (!response.body) {
      if (firstChunkTimer) {
        clearTimeout(firstChunkTimer);
        firstChunkTimer = undefined;
      }
      const data = await response.json().catch(() => ({}));
      const answer = typeof data.answer === 'string' ? data.answer.trim() : '';
      const sources = Array.isArray(data.sources) ? data.sources : [];
      if (!answer) throw new Error(data.error || 'No answer returned.');
      saveCachedMetaAiAnswer(cacheKey, answer, sources);
      onChunk(answer, answer);
      onDone(answer, sources);
      return;
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    const processLine = (rawLine: string) => {
      const line = rawLine.trim();
      if (!line.startsWith('data:')) return;
      const jsonText = line.slice(5).trim();
      if (!jsonText) return;

      let evt: any;
      try {
        evt = JSON.parse(jsonText);
      } catch {
        return;
      }

      if (evt.type === 'chunk' && typeof evt.text === 'string') {
        if (firstChunkTimer) {
          clearTimeout(firstChunkTimer);
          firstChunkTimer = undefined;
        }
        accumulated += evt.text;
        onChunk(evt.text, accumulated);
      } else if (evt.type === 'done') {
        if (firstChunkTimer) {
          clearTimeout(firstChunkTimer);
          firstChunkTimer = undefined;
        }
        resolved = true;
        const finalAnswer =
          typeof evt.answer === 'string' && evt.answer.trim() ? evt.answer.trim() : accumulated.trim();
        const sources: MetaAiSource[] = Array.isArray(evt.sources) ? evt.sources : [];
        if (finalAnswer) {
          saveCachedMetaAiAnswer(cacheKey, finalAnswer, sources);
        }
        onDone(finalAnswer, sources);
      } else if (evt.type === 'error') {
        if (firstChunkTimer) {
          clearTimeout(firstChunkTimer);
          firstChunkTimer = undefined;
        }
        resolved = true;
        const msg: string = evt.error || 'Failed to retrieve information from Meta AI.';
        serverErrorMessage = msg;
        onError(msg);
      }
    };

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        processLine(line);
      }
    }

    if (buffer.trim()) {
      processLine(buffer);
    }

    if (resolved) return;

    if (accumulated.trim().length > 0) {
      const finalAnswer = accumulated.trim();
      saveCachedMetaAiAnswer(cacheKey, finalAnswer, []);
      onDone(finalAnswer, []);
      return;
    }

    throw new Error('Empty stream');
  } catch (streamErr: any) {
    if (signal?.aborted) return;

    // Do not retry if the server explicitly returned a validation or auth error
    if (serverErrorMessage && !isNetworkFailure(streamErr)) {
      if (!resolved) onError(serverErrorMessage);
      return;
    }

    // Automatic low-bandwidth fallback to compact /api/ai/ask
    try {
      const { answer, sources } = await fetchCompactMetaAi({
        query: cleanQuery,
        language,
        history: compactHistory.slice(-2),
        lowBandwidth: true,
        signal,
      });
      saveCachedMetaAiAnswer(cacheKey, answer, sources);
      onChunk(answer, answer);
      onDone(answer, sources);
    } catch (fallbackErr: any) {
      if (signal?.aborted) return;
      onError(
        isNetworkFailure(fallbackErr)
          ? formatFriendlyNetworkError()
          : (fallbackErr?.message || formatFriendlyNetworkError())
      );
    }
  } finally {
    if (firstChunkTimer) clearTimeout(firstChunkTimer);
    signal?.removeEventListener('abort', onParentAbort);
  }
}
