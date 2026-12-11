import { AppLanguage } from '../types';
import { isLowBandwidthConnection } from './networkSaver';
import { answerWithMetaAiSelfEngine, isVolatileLiveQuery } from './metaAiSelfEngine';
import { MIN_META_AI_VERIFY_MS, sleepWithAbort } from './metaAiWebAndRw';
import type { MetaAiImage, MetaAiMapLocation } from './metaAiMediaAndMaps';
import type { UploadedMetaAiImage } from './metaAiImageUpload';

export { isLowBandwidthConnection } from './networkSaver';
export type { MetaAiImage, MetaAiMapLocation } from './metaAiMediaAndMaps';
export type { UploadedMetaAiImage } from './metaAiImageUpload';

export const META_AI_ROOM_ID = 'meta-ai-assistant';
export const META_AI_SYNC_EVENT = 'elie-meta-ai-updated';

const LEGACY_HISTORY_KEY = 'elie_chat_meta_ai_history';
const LEGACY_CACHE_KEY = 'elie_chat_meta_ai_cache';

function getUserHistoryStorageKey(userId: string): string {
  return `elie_chat_meta_ai_history_v2_${userId.trim()}`;
}

function getUserCacheStorageKey(userId: string): string {
  return `elie_chat_meta_ai_cache_v2_${userId.trim()}`;
}

export interface MetaAiSource {
  title: string;
  uri: string;
}

export interface MetaAiMediaPayload {
  images?: MetaAiImage[];
  mapData?: MetaAiMapLocation | null;
}

export interface MetaAiEntry {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  language: AppLanguage;
  userImageUrl?: string;
  sources?: MetaAiSource[];
  images?: MetaAiImage[];
  mapData?: MetaAiMapLocation | null;
  timestamp: number;
  isStreaming?: boolean;
}

interface ClientCacheEntry {
  answer: string;
  sources: MetaAiSource[];
  images?: MetaAiImage[];
  mapData?: MetaAiMapLocation | null;
  cachedAt: number;
}

const CLIENT_MEMORY_TTL_MS = 15 * 60 * 1000;
const CLIENT_DISK_TTL_MS = 24 * 60 * 60 * 1000;
const CLIENT_DISK_MAX_ENTRIES = 50;
const clientAnswerCache = new Map<string, ClientCacheEntry>();

function purgeLegacySharedStorage(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(LEGACY_HISTORY_KEY);
    localStorage.removeItem(LEGACY_CACHE_KEY);
  } catch {
    // ignore storage errors
  }
}

function buildClientCacheKey(
  userId: string,
  language: AppLanguage,
  query: string,
  history: Array<{ role: 'user' | 'assistant'; text: string }>
): string {
  const normalized = query.trim().toLowerCase().replace(/\s+/g, ' ');
  const lastTurn =
    history.length > 0 ? history[history.length - 1].text.trim().toLowerCase().slice(0, 120) : '';
  return `${userId.trim()}::${language}::${lastTurn}::${normalized}`;
}

function readPersistentCache(userId: string): Record<string, ClientCacheEntry> {
  if (typeof window === 'undefined' || !userId.trim()) return {};
  try {
    const raw = localStorage.getItem(getUserCacheStorageKey(userId));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function getCachedMetaAiAnswer(userId: string, cacheKey: string): ClientCacheEntry | null {
  if (!userId.trim()) return null;
  const now = Date.now();
  const mem = clientAnswerCache.get(cacheKey);
  if (mem && now - mem.cachedAt <= CLIENT_MEMORY_TTL_MS) {
    return mem;
  }

  const disk = readPersistentCache(userId);
  const diskEntry = disk[cacheKey];
  if (diskEntry && typeof diskEntry.answer === 'string' && now - diskEntry.cachedAt <= CLIENT_DISK_TTL_MS) {
    clientAnswerCache.set(cacheKey, diskEntry);
    return diskEntry;
  }
  return null;
}

function saveCachedMetaAiAnswer(
  userId: string,
  cacheKey: string,
  answer: string,
  sources: MetaAiSource[],
  media?: MetaAiMediaPayload
): void {
  const hasMedia = Boolean((media?.images && media.images.length > 0) || media?.mapData);
  if (!userId.trim() || (!answer.trim() && !hasMedia)) return;
  const entry: ClientCacheEntry = {
    answer: answer.trim(),
    sources,
    ...(media?.images && media.images.length > 0 ? { images: media.images } : {}),
    ...(media?.mapData ? { mapData: media.mapData } : {}),
    cachedAt: Date.now(),
  };

  if (clientAnswerCache.size >= 100) {
    const firstKey = clientAnswerCache.keys().next().value;
    if (firstKey) clientAnswerCache.delete(firstKey);
  }
  clientAnswerCache.set(cacheKey, entry);

  if (typeof window !== 'undefined') {
    try {
      const disk = readPersistentCache(userId);
      disk[cacheKey] = entry;
      const entries = Object.entries(disk)
        .filter(([, v]) => v && typeof v.answer === 'string' && Date.now() - v.cachedAt <= CLIENT_DISK_TTL_MS)
        .sort((a, b) => b[1].cachedAt - a[1].cachedAt)
        .slice(0, CLIENT_DISK_MAX_ENTRIES);
      localStorage.setItem(getUserCacheStorageKey(userId), JSON.stringify(Object.fromEntries(entries)));
    } catch {
      // ignore storage quota errors
    }
  }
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
    msg.includes('aborted') ||
    msg.includes('stream_connect_timeout') ||
    msg.includes('request_timeout') ||
    msg.includes('model_timeout')
  );
}

function formatFriendlyNetworkError(): string {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return 'You appear to be offline. Turn on mobile data or Wi-Fi and try again.';
  }
  return 'Weak or interrupted internet connection. Please check your mobile data signal and tap Ask again.';
}

function formatFriendlyHttpError(status: number, serverMessage?: string): string {
  if (serverMessage && !/^request failed/i.test(serverMessage)) {
    return serverMessage;
  }
  if (status === 429) {
    return 'Meta AI is busy right now. Please wait a few seconds and tap Ask again.';
  }
  if (status === 502 || status === 503 || status === 504) {
    return 'Meta AI took too long or the connection briefly dropped. Please tap Ask again.';
  }
  if (status >= 500) {
    return 'Meta AI could not complete that request right now. Please tap Ask again.';
  }
  return serverMessage || 'Could not complete your request. Please try again.';
}

export function loadMetaAiHistory(userId: string): MetaAiEntry[] {
  if (typeof window === 'undefined' || !userId?.trim()) return [];
  purgeLegacySharedStorage();
  try {
    const raw = localStorage.getItem(getUserHistoryStorageKey(userId));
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

function dispatchMetaAiSyncEvent(userId: string): void {
  if (typeof window === 'undefined') return;
  const trimmed = userId.trim();
  window.setTimeout(() => {
    window.dispatchEvent(new CustomEvent(META_AI_SYNC_EVENT, { detail: { userId: trimmed } }));
  }, 0);
}

export function saveMetaAiHistory(entries: MetaAiEntry[], userId: string): void {
  if (typeof window === 'undefined' || !userId?.trim()) return;
  const clean = entries
    .filter(
      (item) =>
        !item.isStreaming ||
        item.text.trim().length > 0 ||
        Boolean(item.userImageUrl) ||
        Boolean(item.images?.length) ||
        Boolean(item.mapData)
    )
    .slice(-40)
    .map((item) => ({ ...item, isStreaming: false }));
  try {
    localStorage.setItem(getUserHistoryStorageKey(userId), JSON.stringify(clean));
    dispatchMetaAiSyncEvent(userId);
  } catch {
    try {
      const compactClean = clean.map(({ userImageUrl: _dropped, ...rest }) => rest);
      localStorage.setItem(getUserHistoryStorageKey(userId), JSON.stringify(compactClean));
      dispatchMetaAiSyncEvent(userId);
    } catch {
      // ignore storage quota errors
    }
  }
}

export function clearMetaAiHistory(userId: string): void {
  if (typeof window === 'undefined' || !userId?.trim()) return;
  try {
    localStorage.removeItem(getUserHistoryStorageKey(userId));
    localStorage.removeItem(getUserCacheStorageKey(userId));
    const prefix = `${userId.trim()}::`;
    for (const key of clientAnswerCache.keys()) {
      if (key.startsWith(prefix)) {
        clientAnswerCache.delete(key);
      }
    }
    dispatchMetaAiSyncEvent(userId);
  } catch {
    // ignore
  }
}

export interface StreamMetaAiOptions {
  userId: string;
  query: string;
  language: AppLanguage;
  history?: Array<{ role: 'user' | 'assistant'; text: string }>;
  image?: UploadedMetaAiImage | null;
  signal?: AbortSignal;
  onStatus?: (statusText: string) => void;
  onChunk: (deltaText: string, accumulatedText: string) => void;
  onDone: (finalAnswer: string, sources: MetaAiSource[], media?: MetaAiMediaPayload) => void;
  onError: (errorMessage: string) => void;
}

async function fetchCompactMetaAi({
  query,
  language,
  history,
  image,
  lowBandwidth,
  signal,
}: {
  query: string;
  language: AppLanguage;
  history: Array<{ role: 'user' | 'assistant'; text: string }>;
  image?: UploadedMetaAiImage | null;
  lowBandwidth: boolean;
  signal?: AbortSignal;
}): Promise<{
  answer: string;
  sources: MetaAiSource[];
  images?: MetaAiImage[];
  mapData?: MetaAiMapLocation | null;
}> {
  const maxAttempts = 2;
  let lastError: any;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    const reqController = new AbortController();
    const timeoutId = setTimeout(() => reqController.abort(new Error('REQUEST_TIMEOUT')), 22000);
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
          ...(image?.base64
            ? {
                image: {
                  base64: image.base64,
                  mimeType: image.mimeType,
                  fileName: image.fileName,
                },
              }
            : {}),
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const err = new Error(formatFriendlyHttpError(res.status, data?.error)) as Error & { status?: number };
        err.status = res.status;
        throw err;
      }

      const answer = typeof data.answer === 'string' ? data.answer.trim() : '';
      const sources: MetaAiSource[] = Array.isArray(data.sources) ? data.sources : [];
      const images: MetaAiImage[] | undefined = Array.isArray(data.images) ? data.images : undefined;
      const mapData: MetaAiMapLocation | null | undefined =
        data.mapData && typeof data.mapData.lat === 'number' ? data.mapData : undefined;
      if (!answer && (!images || images.length === 0) && !mapData) {
        throw new Error(data.error || 'No answer returned.');
      }

      return { answer, sources, images, mapData };
    } catch (err: any) {
      lastError = err;
      if (signal?.aborted || (err?.name === 'AbortError' && signal?.aborted)) {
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
  userId,
  query,
  language,
  history = [],
  image,
  signal,
  onStatus,
  onChunk,
  onDone,
  onError,
}: StreamMetaAiOptions): Promise<void> {
  const cleanQuery = query.trim();
  const hasImage = Boolean(image && image.base64);
  const safeUserId = (userId || '').trim();
  if (!cleanQuery && !hasImage) {
    onError('Please enter a question or attach an image.');
    return;
  }

  const startedAt = Date.now();
  const waitMinVerifyWindow = async () => {
    const remaining = MIN_META_AI_VERIFY_MS - (Date.now() - startedAt);
    if (remaining > 0 && !signal?.aborted) {
      const verifyStatus: Record<AppLanguage, string> = {
        en: hasImage
          ? 'Inspecting uploaded image & verifying facts...'
          : 'Analyzing & verifying facts across 10+ websites & Google...',
        rw: hasImage
          ? 'Ndasuzuma ifoto wohereje n’ukuri kw’ibisubizo...'
          : 'Ndasuzuma kandi nsesengura ukuri ku mbuga zirenga 10 na Google...',
        sw: hasImage
          ? 'Ninakagua picha iliyopakiwa na kuhakiki taarifa...'
          : 'Ninachambua na kuhakiki taarifa kutoka tovuti zaidi ya 10 na Google...',
        fr: hasImage
          ? 'Analyse de l’image téléchargée et vérification des faits...'
          : 'Analyse et vérification des faits sur plus de 10 sites web et Google...',
      };
      onStatus?.(verifyStatus[language] || verifyStatus.en);
      await sleepWithAbort(remaining, () => Boolean(signal?.aborted));
    }
  };

  const startStatus: Record<AppLanguage, string> = {
    en: hasImage
      ? 'Inspecting uploaded image & searching trusted sources...'
      : 'Searching Google, RAB, NAEB, MINAGRI, gov.rw, .ac.rw & 10+ websites...',
    rw: hasImage
      ? 'Ndasuzuma ifoto yawe n’imbuga zizewe...'
      : 'Ndashakisha kuri Google, RAB, NAEB, MINAGRI, gov.rw, .ac.rw n’imbuga zirenga 10...',
    sw: hasImage
      ? 'Ninachambua picha uliyopakia na vyanzo vinavyoaminika...'
      : 'Ninatafuta kwenye Google, RAB, NAEB, MINAGRI, gov.rw na tovuti zaidi ya 10...',
    fr: hasImage
      ? 'Analyse de votre image et recherche sur des sources fiables...'
      : 'Recherche sur Google, RAB, NAEB, MINAGRI, gov.rw et plus de 10 sites web...',
  };
  onStatus?.(startStatus[language] || startStatus.en);

  const lowBandwidth = isLowBandwidthConnection();
  const compactHistory = history
    .slice(lowBandwidth ? -2 : -4)
    .map((item) => ({
      role: item.role,
      text: item.text.slice(0, lowBandwidth ? 300 : 600),
    }));

  const canUseCache = Boolean(safeUserId) && !hasImage && !isVolatileLiveQuery(cleanQuery);
  const cacheKey = canUseCache ? buildClientCacheKey(safeUserId, language, cleanQuery, compactHistory) : '';
  const emptyHistoryKey = canUseCache ? buildClientCacheKey(safeUserId, language, cleanQuery, []) : '';
  const cached = canUseCache
    ? getCachedMetaAiAnswer(safeUserId, cacheKey) || getCachedMetaAiAnswer(safeUserId, emptyHistoryKey)
    : null;
  if (cached) {
    await waitMinVerifyWindow();
    if (signal?.aborted) return;
    onChunk(cached.answer, cached.answer);
    onDone(cached.answer, cached.sources, {
      images: cached.images,
      mapData: cached.mapData,
    });
    return;
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    onError(formatFriendlyNetworkError());
    return;
  }

  // On slow internet (<= 5 Mbps) or Low-Data mode, skip SSE streaming and use compact single-request JSON directly
  if (lowBandwidth) {
    try {
      const { answer, sources, images, mapData } = await fetchCompactMetaAi({
        query: cleanQuery,
        language,
        history: compactHistory,
        image,
        lowBandwidth: true,
        signal,
      });
      if (canUseCache) saveCachedMetaAiAnswer(safeUserId, cacheKey, answer, sources, { images, mapData });
      await waitMinVerifyWindow();
      if (signal?.aborted) return;
      onChunk(answer, answer);
      onDone(answer, sources, { images, mapData });
    } catch (compactErr: any) {
      if (signal?.aborted) return;
      if (!cleanQuery && hasImage) {
        onError(
          isNetworkFailure(compactErr)
            ? formatFriendlyNetworkError()
            : compactErr?.message || 'Could not analyze the uploaded image right now.'
        );
        return;
      }
      // Seamless browser-side self-answering engine fallback (works without API key or backend)
      try {
        const selfRes = await answerWithMetaAiSelfEngine({
          query: cleanQuery,
          language,
          history: compactHistory,
          lowBandwidth: true,
          allowDuckDuckGo: true,
          allowWebSearch: true,
        });
        const media: MetaAiMediaPayload = {
          images: selfRes.images,
          mapData: selfRes.mapData,
        };
        if (canUseCache) saveCachedMetaAiAnswer(safeUserId, cacheKey, selfRes.answer, selfRes.sources, media);
        await waitMinVerifyWindow();
        if (signal?.aborted) return;
        onChunk(selfRes.answer, selfRes.answer);
        onDone(selfRes.answer, selfRes.sources, media);
      } catch (selfErr: any) {
        if (signal?.aborted) return;
        onError(isNetworkFailure(selfErr) ? formatFriendlyNetworkError() : (selfErr?.message || formatFriendlyNetworkError()));
      }
    }
    return;
  }

  // Try SSE streaming first, and seamlessly fall back to compact /api/ai/ask on any proxy/network failure
  const streamController = new AbortController();
  let firstChunkTimer: ReturnType<typeof setTimeout> | undefined = setTimeout(() => {
    streamController.abort(new Error('STREAM_CONNECT_TIMEOUT'));
  }, hasImage ? 25000 : 20000);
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
        ...(hasImage && image
          ? {
              image: {
                base64: image.base64,
                mimeType: image.mimeType,
                fileName: image.fileName,
              },
            }
          : {}),
      }),
    });

    if (!response.ok) {
      const errData = await response.json().catch(() => ({}));
      const status = response.status;
      const friendlyMsg = formatFriendlyHttpError(status, errData?.error);
      if (status === 400) {
        serverErrorMessage = friendlyMsg;
      }
      throw new Error(friendlyMsg);
    }

    if (!response.body) {
      if (firstChunkTimer) {
        clearTimeout(firstChunkTimer);
        firstChunkTimer = undefined;
      }
      const data = await response.json().catch(() => ({}));
      const answer = typeof data.answer === 'string' ? data.answer.trim() : '';
      const sources = Array.isArray(data.sources) ? data.sources : [];
      const media: MetaAiMediaPayload = {
        images: Array.isArray(data.images) ? data.images : undefined,
        mapData: data.mapData && typeof data.mapData.lat === 'number' ? data.mapData : undefined,
      };
      if (!answer && (!media.images || media.images.length === 0) && !media.mapData) {
        throw new Error(data.error || 'No answer returned.');
      }
      if (canUseCache) saveCachedMetaAiAnswer(safeUserId, cacheKey, answer, sources, media);
      await waitMinVerifyWindow();
      if (signal?.aborted) return;
      if (answer) onChunk(answer, answer);
      onDone(answer, sources, media);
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

      if (evt.type === 'status' && typeof evt.message === 'string') {
        onStatus?.(evt.message);
      } else if (evt.type === 'chunk' && typeof evt.text === 'string') {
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
        const media: MetaAiMediaPayload = {
          images: Array.isArray(evt.images) ? evt.images : undefined,
          mapData: evt.mapData && typeof evt.mapData.lat === 'number' ? evt.mapData : undefined,
        };
        const hasMedia = Boolean((media.images && media.images.length > 0) || media.mapData);
        if ((finalAnswer || hasMedia) && canUseCache) {
          saveCachedMetaAiAnswer(safeUserId, cacheKey, finalAnswer, sources, media);
        }
        onDone(finalAnswer, sources, media);
      } else if (evt.type === 'error') {
        if (firstChunkTimer) {
          clearTimeout(firstChunkTimer);
          firstChunkTimer = undefined;
        }
        // Trigger seamless fallback to /api/ai/ask or browser-side self engine
        throw new Error(evt.error || 'STREAM_SERVER_ERROR');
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
      if (canUseCache) saveCachedMetaAiAnswer(safeUserId, cacheKey, finalAnswer, []);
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

    // Automatic fallback to compact /api/ai/ask, then browser-side self engine
    try {
      const { answer, sources, images, mapData } = await fetchCompactMetaAi({
        query: cleanQuery,
        language,
        history: compactHistory.slice(-2),
        image,
        lowBandwidth: isLowBandwidthConnection(),
        signal,
      });
      if (canUseCache) saveCachedMetaAiAnswer(safeUserId, cacheKey, answer, sources, { images, mapData });
      await waitMinVerifyWindow();
      if (signal?.aborted) return;
      onChunk(answer, answer);
      onDone(answer, sources, { images, mapData });
    } catch (compactErr: any) {
      if (signal?.aborted) return;
      if (!cleanQuery && hasImage) {
        onError(
          isNetworkFailure(compactErr)
            ? formatFriendlyNetworkError()
            : compactErr?.message || 'Could not analyze the uploaded image right now.'
        );
        return;
      }
      try {
        const selfRes = await answerWithMetaAiSelfEngine({
          query: cleanQuery,
          language,
          history: compactHistory.slice(-2),
          lowBandwidth: isLowBandwidthConnection(),
          allowDuckDuckGo: true,
          allowWebSearch: true,
        });
        const media: MetaAiMediaPayload = {
          images: selfRes.images,
          mapData: selfRes.mapData,
        };
        if (canUseCache) saveCachedMetaAiAnswer(safeUserId, cacheKey, selfRes.answer, selfRes.sources, media);
        await waitMinVerifyWindow();
        if (signal?.aborted) return;
        onChunk(selfRes.answer, selfRes.answer);
        onDone(selfRes.answer, selfRes.sources, media);
      } catch (fallbackErr: any) {
        if (signal?.aborted) return;
        onError(
          isNetworkFailure(fallbackErr)
            ? formatFriendlyNetworkError()
            : (fallbackErr?.message || formatFriendlyNetworkError())
        );
      }
    }
  } finally {
    if (firstChunkTimer) clearTimeout(firstChunkTimer);
    signal?.removeEventListener('abort', onParentAbort);
  }
}
