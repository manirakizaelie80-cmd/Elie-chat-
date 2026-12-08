import { AppLanguage } from '../types';

export const MIN_META_AI_VERIFY_MS = 5000;

export interface WebSearchHit {
  title: string;
  url: string;
  snippet: string;
  domain: string;
  score: number;
}

export interface BilingualQueryInfo {
  originalQuery: string;
  detectedLang: AppLanguage | 'other';
  effectiveReplyLang: AppLanguage;
  englishQuery: string;
  wasTranslated: boolean;
}

const KINYARWANDA_MARKERS =
  /\b(ni iki|ni nde|ni uwuhe|ni iyihe|ni ayahe|ni bangahe|ni ryari|ni hehe|muraho|mwaramutse|mwiriwe|amakuru|murakoze|sobanura|mbwira|nyabuneka|ese|kuki|kubera iki|kimeze gite|bimeze bite|ubushyuhe|ikirere|umurwa mukuru|umubare w|amafaranga|ifaranga|mu rwanda|ku isi|igihugu|inyamaswa|ubuzima|gukuba|guteranya|gukuramo|kugabanya|ibisobanuro|cyane|byinshi|ryari|ute|gute|y'u rwanda|w'u rwanda|by'u rwanda|muri iki gihe)\b/i;

export function isLikelyKinyarwanda(text: string): boolean {
  const clean = text.trim();
  if (!clean) return false;
  if (KINYARWANDA_MARKERS.test(clean)) return true;
  // Additional Kinyarwanda morphological clues (apostrophe contractions + rw prepositions)
  if (/\b(?:w'u|y'u|ry'u|cy'u|by'u|k'u|bw'u|cy'i|mu\s+rwanda|kuri\s+isi)\b/i.test(clean)) {
    return true;
  }
  return false;
}

export function normalizeKinyarwandaMath(raw: string): string {
  return raw
    .replace(/\bgukuba\s+na\b|\bgukuba\b/gi, '*')
    .replace(/\bkugabanya\s+na\b|\bkugabanya\b/gi, '/')
    .replace(/\bguteranya\s+na\b|\bguteranya\b/gi, '+')
    .replace(/\bgukuramo\b/gi, '-');
}

function decodeBase64UrlSafe(input: string): string {
  try {
    const padded = input.replace(/-/g, '+').replace(/_/g, '/');
    const padLen = (4 - (padded.length % 4)) % 4;
    const base64 = padded + '='.repeat(padLen);
    if (typeof atob === 'function') {
      const bin = atob(base64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return new TextDecoder().decode(bytes);
    }
    if (typeof Buffer !== 'undefined') {
      return Buffer.from(base64, 'base64').toString('utf8');
    }
  } catch {
    // ignore decode failure
  }
  return '';
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function fetchTextWithTimeout(
  url: string,
  timeoutMs = 4500,
  accept = 'text/plain, text/html, application/xml, application/json'
): Promise<string | null> {
  const headers: Record<string, string> = {
    Accept: accept,
    'Api-User-Agent': 'ElieChatMetaAI/1.0 (https://elie-chat-delta.vercel.app)',
  };
  if (typeof window === 'undefined') {
    headers['User-Agent'] = 'ElieChatMetaAI/1.0 (https://elie-chat-delta.vercel.app)';
  }

  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctl.signal, headers });
    if (!res.ok) return null;
    return await res.text();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function translateViaGoogleGtx(
  text: string,
  sourceLang: string,
  targetLang: string
): Promise<{ translated: string; detectedSource: string } | null> {
  const clean = text.trim();
  if (!clean) return null;

  const url =
    `https://translate.googleapis.com/translate_a/single?client=gtx` +
    `&sl=${encodeURIComponent(sourceLang)}&tl=${encodeURIComponent(targetLang)}&dt=t&q=${encodeURIComponent(clean)}`;

  const raw = await fetchTextWithTimeout(url, 4000, 'application/json');
  if (!raw) return null;

  try {
    const parsed = JSON.parse(raw);
    const segments = Array.isArray(parsed?.[0]) ? parsed[0] : [];
    const translated = segments
      .map((seg: any) => (typeof seg?.[0] === 'string' ? seg[0] : ''))
      .join('')
      .trim();
    const detectedSource = typeof parsed?.[2] === 'string' ? parsed[2].toLowerCase() : sourceLang;
    if (!translated) return null;
    return { translated, detectedSource };
  } catch {
    return null;
  }
}

async function translateViaMyMemory(
  text: string,
  sourceLang: string,
  targetLang: string
): Promise<string | null> {
  if (sourceLang === 'auto') return null;
  const clean = text.trim().slice(0, 480);
  if (!clean) return null;
  const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(clean)}&langpair=${encodeURIComponent(`${sourceLang}|${targetLang}`)}`;
  const raw = await fetchTextWithTimeout(url, 3800, 'application/json');
  if (!raw) return null;
  try {
    const data = JSON.parse(raw);
    const translated = data?.responseData?.translatedText;
    if (typeof translated === 'string' && translated.trim() && !/QUERY LENGTH LIMIT/i.test(translated)) {
      return translated.trim();
    }
  } catch {
    // ignore
  }
  return null;
}

/**
 * Understands Kinyarwanda (as well as French/Swahili/English), auto-detects if the user wrote in
 * Kinyarwanda even if another UI language was selected, and provides a faithful English query for
 * searching global Google/web sources.
 */
export async function detectAndTranslateQuery(
  rawQuery: string,
  uiLanguage: AppLanguage
): Promise<BilingualQueryInfo> {
  const trimmed = rawQuery.trim();
  const rwHeuristic = isLikelyKinyarwanda(trimmed);

  // Skip translation call only for pure arithmetic expressions with no letters
  if (!/[A-Za-zÀ-ÿ]/.test(trimmed)) {
    return {
      originalQuery: trimmed,
      detectedLang: uiLanguage,
      effectiveReplyLang: uiLanguage,
      englishQuery: trimmed,
      wasTranslated: false,
    };
  }

  const slHint = rwHeuristic ? 'rw' : 'auto';
  const gtx = await translateViaGoogleGtx(trimmed, slHint, 'en');

  if (gtx) {
    const det = gtx.detectedSource.slice(0, 2);
    const isRw = rwHeuristic || det === 'rw';
    const detectedLang: AppLanguage | 'other' =
      isRw ? 'rw' : det === 'sw' ? 'sw' : det === 'fr' ? 'fr' : det === 'en' ? 'en' : 'other';

    return {
      originalQuery: trimmed,
      detectedLang,
      effectiveReplyLang: isRw ? 'rw' : uiLanguage,
      englishQuery: gtx.translated || trimmed,
      wasTranslated: detectedLang !== 'en' && gtx.translated.toLowerCase() !== trimmed.toLowerCase(),
    };
  }

  if (rwHeuristic || uiLanguage !== 'en') {
    const src = rwHeuristic ? 'rw' : uiLanguage;
    const mm = await translateViaMyMemory(trimmed, src, 'en');
    if (mm) {
      return {
        originalQuery: trimmed,
        detectedLang: rwHeuristic ? 'rw' : uiLanguage,
        effectiveReplyLang: rwHeuristic ? 'rw' : uiLanguage,
        englishQuery: mm,
        wasTranslated: mm.toLowerCase() !== trimmed.toLowerCase(),
      };
    }
  }

  return {
    originalQuery: trimmed,
    detectedLang: rwHeuristic ? 'rw' : uiLanguage,
    effectiveReplyLang: rwHeuristic ? 'rw' : uiLanguage,
    englishQuery: trimmed,
    wasTranslated: false,
  };
}

/**
 * Translates an English verified factual answer cleanly into Kinyarwanda (or Swahili/French)
 * while preserving markdown bullet formatting, bold markers, and URLs.
 */
export async function translateAnswerToLanguage(
  answerText: string,
  targetLang: AppLanguage,
  sourceLang = 'en'
): Promise<string> {
  if (!answerText.trim() || targetLang === sourceLang) return answerText;

  // Preserve bold titles/bullets line-by-line where feasible so markdown stays crisp
  const lines = answerText.split('\n');
  const outLines: string[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) {
      outLines.push('');
      continue;
    }

    // Do not corrupt URLs or already-localized short notes
    if (/^https?:\/\//i.test(trimmed)) {
      outLines.push(line);
      continue;
    }

    const gtx = await translateViaGoogleGtx(trimmed, sourceLang, targetLang);
    if (gtx?.translated) {
      outLines.push(gtx.translated.replace(/\*\*\s+/g, '**').replace(/\s+\*\*/g, '**'));
      continue;
    }

    const mm = await translateViaMyMemory(trimmed.replace(/\*\*/g, ''), sourceLang, targetLang);
    outLines.push(mm || line);
  }

  return outLines.join('\n');
}

export function extractUrlsFromText(text: string): string[] {
  const matches = text.match(/https?:\/\/[^\s<>)"']+/gi) || [];
  return Array.from(new Set(matches.map((u) => u.replace(/[.,;!?]+$/, ''))));
}

function getHostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

function scoreWebResult(query: string, title: string, url: string, snippet: string, rank: number): number {
  const normQuery = query.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  const qWords = normQuery.split(' ').filter((w) => w.length >= 3);
  const combined = `${title} ${snippet}`.toLowerCase();

  let score = Math.max(0, 20 - rank * 2);
  if (qWords.length > 0) {
    const matched = qWords.filter((w) => combined.includes(w)).length;
    score += (matched / qWords.length) * 55;
  }

  const host = getHostname(url);
  if (
    host.endsWith('wikipedia.org') ||
    host.endsWith('britannica.com') ||
    host.endsWith('.gov') ||
    host.endsWith('.edu') ||
    host === 'un.org' ||
    host === 'who.int' ||
    host === 'bbc.com' ||
    host === 'reuters.com' ||
    host === 'apnews.com' ||
    host === 'nasa.gov'
  ) {
    score += 22;
  }

  if (snippet.length >= 90) score += 12;
  if (snippet.length < 30) score -= 15;
  return score;
}

export async function searchBingWebViaJina(query: string): Promise<WebSearchHit[]> {
  const url = `https://r.jina.ai/https://www.bing.com/search?q=${encodeURIComponent(query)}`;
  const txt = await fetchTextWithTimeout(url, 5500, 'text/plain');
  if (!txt) return [];

  const matches = Array.from(
    txt.matchAll(/\d+\.\s+##\s+\[([^\]]+)\]\((https?:\/\/[^)]+)\)\s*([^\n]+(?:\n(?!\d+\.\s+##)[^\n]+)*)/g)
  ).slice(0, 6);

  const hits: WebSearchHit[] = [];
  for (let i = 0; i < matches.length; i++) {
    const m = matches[i];
    const title = m[1].replace(/\*\*/g, '').replace(/\s+/g, ' ').trim();
    let targetUrl = m[2].trim();
    const uParam = targetUrl.match(/[?&]u=a1([^&]+)/);
    if (uParam) {
      const decoded = decodeBase64UrlSafe(uParam[1]);
      if (decoded.startsWith('http')) {
        targetUrl = decoded;
      }
    }

    // Skip redirect/ad/login tracking URLs if decoding failed
    if (/bing\.com\/(?:ck|aclick)/i.test(targetUrl)) continue;

    const snippet = m[3]
      .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 380);

    if (!title || !targetUrl || snippet.length < 25) continue;

    hits.push({
      title,
      url: targetUrl,
      snippet,
      domain: getHostname(targetUrl),
      score: scoreWebResult(query, title, targetUrl, snippet, i),
    });
  }

  return hits.sort((a, b) => b.score - a.score);
}

export async function searchGoogleNewsRss(query: string): Promise<WebSearchHit[]> {
  const url = `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=en-US&gl=US&ceid=US:en`;
  const xml = await fetchTextWithTimeout(url, 4500, 'application/rss+xml, application/xml, text/xml');
  if (!xml) return [];

  const items = Array.from(xml.matchAll(/<item>([\s\S]*?)<\/item>/g)).slice(0, 5);
  const hits: WebSearchHit[] = [];

  for (let i = 0; i < items.length; i++) {
    const block = items[i][1];
    const titleRaw = (block.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || '';
    const linkRaw = (block.match(/<link>([\s\S]*?)<\/link>/) || [])[1] || '';
    const descRaw = (block.match(/<description>([\s\S]*?)<\/description>/) || [])[1] || '';
    const pubDate = (block.match(/<pubDate>([\s\S]*?)<\/pubDate>/) || [])[1] || '';

    const title = decodeXmlEntities(titleRaw);
    const link = linkRaw.trim();
    const desc = decodeXmlEntities(descRaw);
    if (!title || !link) continue;

    const dateTag = pubDate ? ` (${pubDate.replace(/\s+\+\d{4}$/, '').trim()})` : '';
    const snippet = `${desc || title}${dateTag}`.slice(0, 320);

    hits.push({
      title,
      url: link,
      snippet,
      domain: getHostname(link) || 'news.google.com',
      score: scoreWebResult(query, title, link, snippet, i),
    });
  }

  return hits;
}

/**
 * Fetches and extracts clean key sentences from a live website URL using Jina Reader.
 */
export async function readWebsiteExtract(
  targetUrl: string,
  focusQuery: string,
  maxSentences = 4
): Promise<{ title: string; extract: string; url: string } | null> {
  if (!/^https?:\/\//i.test(targetUrl)) return null;
  let raw = await fetchTextWithTimeout(`https://r.jina.ai/${targetUrl}`, 5000, 'text/plain');
  let title = '';
  let body = '';

  if (raw && raw.length >= 120 && !/Just a moment|Access Denied|403 Forbidden/i.test(raw.slice(0, 300))) {
    const titleMatch = raw.match(/^Title:\s*(.+)$/m);
    title = (titleMatch?.[1] || getHostname(targetUrl) || targetUrl).trim();
    const markerIdx = raw.indexOf('Markdown Content:');
    body = (markerIdx >= 0 ? raw.slice(markerIdx + 17) : raw)
      .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/^#{1,6}\s+/gm, '')
      .replace(/\*\*|__/g, '');
  } else {
    // Fallback direct HTML fetch and clean text extraction
    const html = await fetchTextWithTimeout(targetUrl, 4500, 'text/html');
    if (!html || html.length < 200) return null;
    const tMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    title = decodeXmlEntities(tMatch?.[1] || getHostname(targetUrl) || targetUrl);
    body = html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<\/(?:p|div|li|h[1-6]|tr)>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&nbsp;/g, ' ')
      .replace(/&quot;/g, '"')
      .replace(/&#39;|&apos;/g, "'");
  }

  const queryTerms = focusQuery
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3);

  const paragraphs = body
    .split(/\n+/)
    .map((p) => p.replace(/\s+/g, ' ').trim())
    .filter(
      (p) =>
        p.length >= 55 &&
        !/^(cookie|privacy|subscribe|sign in|log in|menu|skip to|copyright|all rights reserved|access denied|enable javascript)/i.test(
          p
        )
    );

  if (paragraphs.length === 0) return null;

  const ranked = paragraphs
    .slice(0, 25)
    .map((p, idx) => {
      const low = p.toLowerCase();
      const hits = queryTerms.filter((t) => low.includes(t)).length;
      return { p, score: hits * 10 - idx * 0.25 };
    })
    .sort((a, b) => b.score - a.score);

  const selectedText = ranked
    .slice(0, maxSentences)
    .map((x) => x.p)
    .join('\n\n')
    .slice(0, 1100);

  if (!selectedText.trim()) return null;
  return { title, extract: selectedText, url: targetUrl };
}

export async function sleepWithAbort(
  ms: number,
  shouldStop?: () => boolean
): Promise<void> {
  if (ms <= 0) return;
  const start = Date.now();
  while (Date.now() - start < ms) {
    if (shouldStop?.()) return;
    const step = Math.min(200, ms - (Date.now() - start));
    await new Promise((r) => setTimeout(r, step));
  }
}
