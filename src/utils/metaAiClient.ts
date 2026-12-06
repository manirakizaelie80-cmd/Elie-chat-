import { AppLanguage } from '../types';

export const META_AI_ROOM_ID = 'meta-ai-assistant';
export const META_AI_HISTORY_KEY = 'elie_chat_meta_ai_history';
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

const CLIENT_CACHE_TTL_MS = 10 * 60 * 1000;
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

  const cacheKey = buildClientCacheKey(language, cleanQuery, history);
  const cached = clientAnswerCache.get(cacheKey);
  if (cached && Date.now() - cached.cachedAt <= CLIENT_CACHE_TTL_MS) {
    onChunk(cached.answer, cached.answer);
    onDone(cached.answer, cached.sources);
    return;
  }

  try {
    const response = await fetch('/api/ai/ask-stream', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify({
        query: cleanQuery,
        language,
        history: history.slice(-8),
      }),
    });

    if (!response.ok) {
      const errData = await response.json().catch(() => ({}));
      throw new Error(errData.error || `Request failed (${response.status})`);
    }

    if (!response.body) {
      const data = await response.json().catch(() => ({}));
      const answer = typeof data.answer === 'string' ? data.answer : '';
      const sources = Array.isArray(data.sources) ? data.sources : [];
      if (!answer) throw new Error(data.error || 'No answer returned.');
      onChunk(answer, answer);
      onDone(answer, sources);
      return;
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let accumulated = '';
    let resolved = false;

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
        accumulated += evt.text;
        onChunk(evt.text, accumulated);
      } else if (evt.type === 'done') {
        resolved = true;
        const finalAnswer =
          typeof evt.answer === 'string' && evt.answer.trim() ? evt.answer.trim() : accumulated.trim();
        const sources: MetaAiSource[] = Array.isArray(evt.sources) ? evt.sources : [];
        if (finalAnswer) {
          if (clientAnswerCache.size >= 100) {
            const firstKey = clientAnswerCache.keys().next().value;
            if (firstKey) clientAnswerCache.delete(firstKey);
          }
          clientAnswerCache.set(cacheKey, {
            answer: finalAnswer,
            sources,
            cachedAt: Date.now(),
          });
        }
        onDone(finalAnswer, sources);
      } else if (evt.type === 'error') {
        resolved = true;
        onError(evt.error || 'Failed to retrieve information from Meta AI.');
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

    if (!resolved) {
      if (accumulated.trim()) {
        onDone(accumulated.trim(), []);
      } else {
        onError('Connection ended before receiving an answer.');
      }
    }
  } catch (err: any) {
    if (err?.name === 'AbortError') return;
    onError(err?.message || 'Could not reach Meta AI service.');
  }
}
