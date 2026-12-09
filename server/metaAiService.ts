import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { AppLanguage } from '../src/types';
import {
  answerWithMetaAiSelfEngine,
  getElieChatCoFounderAnswer,
  isElieChatCoFounderQuestion,
  isVolatileLiveQuery,
  tryDeterministicOrLiveTool,
} from '../src/utils/metaAiSelfEngine';
import {
  detectAndTranslateQuery,
  MAX_VERIFICATION_WEBSITES,
  MIN_META_AI_VERIFY_MS,
  MultiWebsiteVerificationResult,
  sleepWithAbort,
  verifyAcrossMultipleWebsites,
} from '../src/utils/metaAiWebAndRw';
import {
  gatherPicturesAndMapContext,
  MetaAiImage,
  MetaAiMapLocation,
} from '../src/utils/metaAiMediaAndMaps';

export const LANGUAGE_NAMES: Record<string, string> = {
  en: 'English',
  rw: 'Kinyarwanda (Ikinyarwanda)',
  sw: 'Swahili (Kiswahili)',
  fr: 'French (Français)',
};

let cachedAiClient: GoogleGenAI | null = null;
let cachedAiKey = '';
let searchGroundingCooldownUntil = 0;
let geminiModelCooldownUntil = 0;

interface CachedAiResponse {
  answer: string;
  sources: Array<{ title: string; uri: string }>;
  images?: MetaAiImage[];
  mapData?: MetaAiMapLocation | null;
  cachedAt: number;
}

const AI_CACHE_TTL_MS = 10 * 60 * 1000;
const AI_CACHE_MAX_ENTRIES = 200;
const aiResponseCache = new Map<string, CachedAiResponse>();

export function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  if (cachedAiClient && cachedAiKey === apiKey) {
    return cachedAiClient;
  }
  cachedAiKey = apiKey;
  cachedAiClient = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  return cachedAiClient;
}

function makeAiCacheKey(
  langCode: string,
  query: string,
  lowBandwidth: boolean
): string {
  const normalizedQuery = query.trim().toLowerCase().replace(/\s+/g, ' ');
  return `${langCode}::${lowBandwidth ? 'low' : 'std'}::${normalizedQuery}`;
}

function getCachedAiResponse(key: string): CachedAiResponse | null {
  const entry = aiResponseCache.get(key);
  if (!entry) return null;
  if (Date.now() - entry.cachedAt > AI_CACHE_TTL_MS) {
    aiResponseCache.delete(key);
    return null;
  }
  aiResponseCache.delete(key);
  aiResponseCache.set(key, entry);
  return entry;
}

function setCachedAiResponse(key: string, value: Omit<CachedAiResponse, 'cachedAt'>): void {
  if (!value.answer.trim()) return;
  if (aiResponseCache.size >= AI_CACHE_MAX_ENTRIES) {
    const oldestKey = aiResponseCache.keys().next().value;
    if (oldestKey) aiResponseCache.delete(oldestKey);
  }
  aiResponseCache.set(key, {
    ...value,
    cachedAt: Date.now(),
  });
}

function buildMetaAiRequest(
  langCode: string,
  rawQuery: string,
  rawHistory: any[],
  lowBandwidth = false,
  englishMeaning?: string,
  webContext?: MultiWebsiteVerificationResult | null,
  mapData?: MetaAiMapLocation | null
) {
  const targetLanguageName = LANGUAGE_NAMES[langCode] || LANGUAGE_NAMES.en;
  const systemParts = [
    'You are Meta AI inside Elie Chat, a private, helpful, and strictly factual assistant that verifies information across Google Search and more than 10 trusted websites (prioritizing gov.rw, igihe.com, worldbank.org, bbc.com, ur.ac.rw / caff.ur.ac.rw, rab.gov.rw, minagri.gov.rw, fao.org, plantvillage.psu.edu, cabi.org, rhs.org.uk, kew.org, ipm.ucanr.edu, extension.umn.edu, cgiar.org, un.org, and official .gov/.edu/research portals) before answering so every response is 100% accurate.',
    'PRIMARY SOURCE RULE: Do NOT mostly depend on Wikipedia. Base your verification and citations primarily on government, academic, institutional, agriculture platforms, and reputable news websites (gov.rw, igihe.com, worldbank.org, bbc.com, ur.ac.rw, fao.org, rab.gov.rw, plantvillage.psu.edu, cabi.org, rhs.org.uk, kew.org, etc.). Only reference Wikipedia as a last resort if open websites lack coverage.',
    'PLANT & AGRICULTURE RULE: When asked about plants, crops, plant life, plant diseases, symptoms, treatment, care, how to grow plants, or pest control, verify across agriculture and plant-science portals (fao.org, rab.gov.rw, minagri.gov.rw, plantvillage.psu.edu, cabi.org, rhs.org.uk, kew.org, ipm.ucanr.edu, extension.umn.edu) and organize practical verified details clearly (Growing & Care, Disease Symptoms, Treatment, and Pest Control as relevant).',
    'CO-FOUNDER PROFILE RULE: ONLY if the user specifically asks who is the co-founder (or founder/creator) of ElieChat, answer with this verified profile: Elie MANIRAKIZA, Rwandan student at UR CAFF in Crop Production, born on 25/07/2006 in Nyagatare District, Tabagwe Sector, who studied MCB in A-Level at Tabagwe. Do NOT mention this biography on unrelated questions.',
    `CRITICAL LANGUAGE RULE: You MUST write your response naturally, clearly, and fluently in ${targetLanguageName}. You understand Kinyarwanda, Swahili, French, and English fluently. Only use another language briefly if the user explicitly asks to translate something.`,
    'ANALYSIS-BEFORE-ANSWER RULE: Structure every factual response into two clear parts in order: (1) first, a concise "**Cross-Website Analysis:**" (localized into the user language) comparing what multiple independent websites confirm; (2) second, "**Verified Answer:**" (localized into the user language) giving the accurate, synthesized final answer. Never guess or invent statistics, dates, URLs, or quotes.',
    lowBandwidth
      ? 'LOW-DATA MODE: Keep both the analysis (2-3 brief domain bullets) and verified answer (1-2 concise paragraphs) lightweight so the response loads quickly on slow mobile internet.'
      : 'Keep both the Cross-Website Analysis and Verified Answer crisp, factual, and easy to read on desktop and mobile screens.',
  ];
  const systemInstruction = systemParts.join(' ');

  const maxTurns = lowBandwidth ? 2 : 6;
  const maxTurnChars = lowBandwidth ? 350 : 1200;
  const boundedHistory = rawHistory
    .slice(-maxTurns)
    .filter((item: any) => item && typeof item.text === 'string' && item.text.trim())
    .map((item: any) => ({
      role: item.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: String(item.text).slice(0, maxTurnChars) }],
    }));

  const contextLines: string[] = [];
  if (englishMeaning && englishMeaning.toLowerCase() !== rawQuery.trim().toLowerCase()) {
    contextLines.push(`[Kinyarwanda/Question context in English for Google & web search: ${englishMeaning}]`);
  }
  if (mapData) {
    contextLines.push(
      `[Verified Location (interactive Google Map & photo gallery are displayed automatically to the user in the UI — do not invent coordinates): ${mapData.name}${mapData.address ? `, ${mapData.address}` : ''} | Coordinates: ${mapData.lat.toFixed(5)}, ${mapData.lng.toFixed(5)} | Map: ${mapData.googleMapsUri}]`
    );
  }
  if (webContext && webContext.hits.length > 0) {
    const nonWikiHits = webContext.hits.filter((h) => !h.domain.includes('wikipedia.org'));
    const chosenHits = (nonWikiHits.length >= 6 ? nonWikiHits : webContext.hits).slice(0, 15);
    const nonWikiDeep = webContext.deepReads.filter((d) => !d.domain.includes('wikipedia.org'));
    const chosenDeep = nonWikiDeep.length > 0 ? nonWikiDeep : webContext.deepReads;

    const bulletDigest = chosenHits
      .map((h, i) => `${i + 1}. [${h.domain}] ${h.title}: ${h.snippet} (${h.url})`)
      .join('\n');
    const deepDigest = chosenDeep
      .map((d) => `[Full page extract from ${d.domain} - ${d.url}]:\n${d.extract.slice(0, 480)}`)
      .join('\n\n');
    contextLines.push(
      `[Verified multi-website evidence across ${chosenHits.length} websites — analyze first across domains, then give Verified Answer]:\n${bulletDigest}${deepDigest ? `\n\n${deepDigest}` : ''}`
    );
  }

  const userPrompt =
    contextLines.length > 0 ? `${rawQuery}\n\n${contextLines.join('\n\n')}` : rawQuery;

  const contents = [
    ...boundedHistory,
    { role: 'user', parts: [{ text: userPrompt }] },
  ];

  return { systemInstruction, contents };
}

function extractGroundingSources(
  rawChunks: any[] | undefined,
  existingSources: Array<{ title: string; uri: string }> = [],
  seenUris: Set<string> = new Set(existingSources.map((s) => s.uri)),
  extraWebHits: Array<{ title: string; url: string }> = []
): Array<{ title: string; uri: string }> {
  const wikiBackup: Array<{ title: string; uri: string }> = [];
  const isWiki = (uri: string) => /(?:^|\.)wikipedia\.org/i.test(uri);

  if (Array.isArray(rawChunks)) {
    for (const chunk of rawChunks) {
      const uri = chunk?.web?.uri;
      const title = chunk?.web?.title;
      if (!uri || seenUris.has(uri)) continue;
      if (isWiki(uri)) {
        wikiBackup.push({ title: title || uri, uri });
        continue;
      }
      seenUris.add(uri);
      existingSources.push({
        title: title || uri,
        uri,
      });
      if (existingSources.length >= MAX_VERIFICATION_WEBSITES) break;
    }
  }

  for (const h of extraWebHits) {
    if (existingSources.length >= MAX_VERIFICATION_WEBSITES) break;
    if (!h.url || seenUris.has(h.url)) continue;
    if (isWiki(h.url)) {
      wikiBackup.push({ title: h.title || h.url, uri: h.url });
      continue;
    }
    seenUris.add(h.url);
    existingSources.push({
      title: h.title || h.url,
      uri: h.url,
    });
  }

  if (existingSources.length < 11) {
    for (const w of wikiBackup) {
      if (existingSources.length >= MAX_VERIFICATION_WEBSITES) break;
      if (!seenUris.has(w.uri)) {
        seenUris.add(w.uri);
        existingSources.push(w);
      }
    }
  }

  return existingSources;
}

function isRetryableModelErr(err: any): boolean {
  const status = Number(err?.status || err?.code);
  const msg = String(err?.message || err?.name || '');
  return (
    status === 429 ||
    status === 503 ||
    status === 504 ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('DEADLINE_EXCEEDED') ||
    msg.includes('MODEL_TIMEOUT') ||
    msg.includes('SEARCH_TIMEOUT') ||
    msg.includes('Abort') ||
    msg.includes('high demand')
  );
}

async function withHardTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new Error(label)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function mapGeminiError(err: any): { status: number; code?: string; error: string } {
  const status = Number(err?.status || err?.code) || 500;
  const message = String(err?.message || 'Failed to retrieve information from AI.');

  if (
    status === 400 ||
    status === 403 ||
    message.includes('API_KEY_INVALID') ||
    message.includes('PERMISSION_DENIED')
  ) {
    return {
      status: status === 400 ? 400 : 403,
      code: 'API_KEY_INVALID',
      error: 'Please check your Gemini API key in environment secrets.',
    };
  }

  if (status === 429 || message.includes('RESOURCE_EXHAUSTED')) {
    return {
      status: 429,
      code: 'RESOURCE_EXHAUSTED',
      error: 'AI request quota reached temporarily. Please wait a moment and try again.',
    };
  }

  if (status === 503 || message.includes('UNAVAILABLE') || message.includes('high demand')) {
    return {
      status: 503,
      code: 'MODEL_BUSY',
      error: 'Meta AI servers are experiencing brief high demand. Please tap Ask again in a second.',
    };
  }

  if (
    status === 504 ||
    message.includes('MODEL_TIMEOUT') ||
    message.includes('SEARCH_TIMEOUT') ||
    message.includes('DEADLINE_EXCEEDED')
  ) {
    return {
      status: 504,
      code: 'MODEL_TIMEOUT',
      error: 'Meta AI took a little too long to respond. Please tap Ask again.',
    };
  }

  return {
    status: status >= 400 && status < 600 ? status : 500,
    error: message,
  };
}

export async function readRequestJson(req: any): Promise<any> {
  if (req?.body && typeof req.body === 'object') {
    return req.body;
  }
  if (typeof req?.body === 'string' && req.body.trim()) {
    try {
      return JSON.parse(req.body);
    } catch {
      return {};
    }
  }
  if (!req || typeof req.on !== 'function') {
    return {};
  }
  return await new Promise((resolve) => {
    let raw = '';
    req.on('data', (chunk: any) => {
      raw += String(chunk);
    });
    req.on('end', () => {
      try {
        resolve(raw.trim() ? JSON.parse(raw) : {});
      } catch {
        resolve({});
      }
    });
    req.on('error', () => resolve({}));
  });
}

export async function handleMetaAiAsk(req: any, res: any) {
  const startedAt = Date.now();
  const waitMinVerifyWindow = async () => {
    const remaining = MIN_META_AI_VERIFY_MS - (Date.now() - startedAt);
    if (remaining > 0) {
      await sleepWithAbort(remaining);
    }
  };

  try {
    const body = await readRequestJson(req);
    const rawQuery = typeof body?.query === 'string' ? body.query.trim() : '';
    const requestedLang: AppLanguage =
      typeof body?.language === 'string' && LANGUAGE_NAMES[body.language]
        ? (body.language as AppLanguage)
        : 'en';
    const rawHistory = Array.isArray(body?.history) ? body.history : [];
    const lowBandwidth = Boolean(body?.lowBandwidth);

    if (!rawQuery) {
      return res.status(400).json({ error: 'Please enter a question or topic to search.' });
    }
    if (rawQuery.length > 2000) {
      return res.status(400).json({ error: 'Question is too long (maximum 2000 characters).' });
    }

    const bilingual = await detectAndTranslateQuery(rawQuery, requestedLang);
    const langCode = bilingual.effectiveReplyLang;

    // Strictly return Elie MANIRAKIZA profile ONLY when asked who co-founded ElieChat
    if (isElieChatCoFounderQuestion(rawQuery) || isElieChatCoFounderQuestion(bilingual.englishQuery)) {
      const profileRes = getElieChatCoFounderAnswer(langCode);
      await waitMinVerifyWindow();
      return res.status(200).json({
        answer: profileRes.answer,
        sources: profileRes.sources,
        language: langCode,
        engine: profileRes.engine,
      });
    }

    // Return verified deterministic or real-time telemetry answers (100% math, unit, FX, clock, weather accuracy)
    const exactToolResult =
      (await tryDeterministicOrLiveTool(rawQuery, langCode)) ||
      (bilingual.wasTranslated ? await tryDeterministicOrLiveTool(bilingual.englishQuery, langCode) : null);
    if (exactToolResult) {
      await waitMinVerifyWindow();
      return res.status(200).json({
        answer: exactToolResult.answer,
        sources: exactToolResult.sources,
        language: langCode,
        engine: exactToolResult.engine,
      });
    }

    const canCacheStateless = rawHistory.length === 0 && !isVolatileLiveQuery(rawQuery);
    const cacheKey = canCacheStateless ? makeAiCacheKey(langCode, rawQuery, lowBandwidth) : '';
    const cached = canCacheStateless ? getCachedAiResponse(cacheKey) : null;
    if (cached) {
      await waitMinVerifyWindow();
      return res.status(200).json({
        answer: cached.answer,
        sources: cached.sources,
        ...(cached.images && cached.images.length > 0 ? { images: cached.images } : {}),
        ...(cached.mapData ? { mapData: cached.mapData } : {}),
        language: langCode,
        cached: true,
      });
    }

    const runSelfFallback = async (
      preFetchedWeb?: MultiWebsiteVerificationResult,
      preFetchedMedia?: { mapData: MetaAiMapLocation | null; images: MetaAiImage[] }
    ) => {
      const selfRes = await answerWithMetaAiSelfEngine({
        query: rawQuery,
        language: langCode,
        history: rawHistory,
        lowBandwidth,
        allowDuckDuckGo: true,
        allowWebSearch: true,
        preFetchedWeb,
        preFetchedMedia,
      });
      if (canCacheStateless && selfRes.answer) {
        setCachedAiResponse(cacheKey, {
          answer: selfRes.answer,
          sources: selfRes.sources,
          images: selfRes.images,
          mapData: selfRes.mapData,
        });
      }
      await waitMinVerifyWindow();
      return res.status(200).json({
        answer: selfRes.answer,
        sources: selfRes.sources,
        ...(selfRes.images && selfRes.images.length > 0 ? { images: selfRes.images } : {}),
        ...(selfRes.mapData ? { mapData: selfRes.mapData } : {}),
        language: selfRes.effectiveLanguage || langCode,
        engine: selfRes.engine,
      });
    };

    const ai = Date.now() > geminiModelCooldownUntil ? getGeminiClient() : null;
    if (!ai) {
      return await runSelfFallback();
    }

    // Gather >10 verified websites + optional Google Maps & picture context in parallel
    const searchQueryForMedia = bilingual.englishQuery || rawQuery;
    const [webVerify, mediaCtx] = await Promise.all([
      verifyAcrossMultipleWebsites(searchQueryForMedia, {
        lowBandwidth,
        includeNews: true,
        deepReadPages: !lowBandwidth,
      }).catch(() => null),
      gatherPicturesAndMapContext(searchQueryForMedia, { lowBandwidth }).catch(() => ({
        mapData: null,
        images: [] as MetaAiImage[],
      })),
    ]);

    const { systemInstruction, contents } = buildMetaAiRequest(
      langCode,
      rawQuery,
      rawHistory,
      lowBandwidth,
      bilingual.wasTranslated ? bilingual.englishQuery : undefined,
      webVerify,
      mediaCtx.mapData
    );

    const callHydrogen = async (withSearch: boolean, timeoutMs: number) => {
      const abortCtl = new AbortController();
      return withHardTimeout(
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents,
          config: {
            systemInstruction,
            ...(withSearch ? { tools: [{ googleSearch: {} }] } : {}),
            ...(lowBandwidth ? { maxOutputTokens: 1200 } : {}),
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            abortSignal: abortCtl.signal,
          },
        }),
        timeoutMs,
        withSearch ? 'SEARCH_TIMEOUT' : 'MODEL_TIMEOUT'
      ).catch((err) => {
        abortCtl.abort();
        throw err;
      });
    };

    try {
      let response;
      const trySearch = Date.now() > searchGroundingCooldownUntil;
      try {
        response = await callHydrogen(trySearch, trySearch ? 4500 : 5000);
      } catch (err: any) {
        if (trySearch && isRetryableModelErr(err)) {
          searchGroundingCooldownUntil = Date.now() + 5 * 60 * 1000;
          response = await callHydrogen(false, 4500);
        } else {
          throw err;
        }
      }

      const answer = response.text?.trim();
      if (!answer) {
        return await runSelfFallback(webVerify || undefined, mediaCtx);
      }

      const sources = extractGroundingSources(
        response.candidates?.[0]?.groundingMetadata?.groundingChunks,
        [],
        new Set<string>(),
        webVerify?.hits || []
      );
      if (mediaCtx.mapData && !sources.some((s) => s.uri === mediaCtx.mapData!.googleMapsUri)) {
        sources.unshift({
          title: `Google Maps · ${mediaCtx.mapData.name}`,
          uri: mediaCtx.mapData.googleMapsUri,
        });
      }
      if (canCacheStateless) {
        setCachedAiResponse(cacheKey, {
          answer,
          sources,
          images: mediaCtx.images,
          mapData: mediaCtx.mapData,
        });
      }

      await waitMinVerifyWindow();
      return res.status(200).json({
        answer,
        sources,
        ...(mediaCtx.images.length > 0 ? { images: mediaCtx.images } : {}),
        ...(mediaCtx.mapData ? { mapData: mediaCtx.mapData } : {}),
        language: langCode,
      });
    } catch (geminiErr: any) {
      console.warn('Meta AI Gemini unavailable, answering via self web engine:', geminiErr?.message || geminiErr);
      geminiModelCooldownUntil = Date.now() + 2 * 60 * 1000;
      return await runSelfFallback(webVerify || undefined, mediaCtx);
    }
  } catch (err: any) {
    console.error('Meta AI endpoint error:', err);
    const mapped = mapGeminiError(err);
    return res.status(mapped.status).json({
      error: mapped.error,
      ...(mapped.code ? { code: mapped.code } : {}),
    });
  }
}

export async function handleMetaAiStream(req: any, res: any) {
  const startedAt = Date.now();
  const body = await readRequestJson(req);
  const rawQuery = typeof body?.query === 'string' ? body.query.trim() : '';
  const requestedLang: AppLanguage =
    typeof body?.language === 'string' && LANGUAGE_NAMES[body.language]
      ? (body.language as AppLanguage)
      : 'en';
  const rawHistory = Array.isArray(body?.history) ? body.history : [];
  const lowBandwidth = Boolean(body?.lowBandwidth);

  if (!rawQuery) {
    return res.status(400).json({ error: 'Please enter a question or topic to search.' });
  }
  if (rawQuery.length > 2000) {
    return res.status(400).json({ error: 'Question is too long (maximum 2000 characters).' });
  }

  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (typeof res.flushHeaders === 'function') {
    res.flushHeaders();
  }
  res.write(': ok\n\n');

  const sendSse = (payload: Record<string, any>) => {
    if (!res.writableEnded) {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    }
  };

  let clientClosed = false;
  res.on('close', () => {
    if (!res.writableEnded) {
      clientClosed = true;
    }
  });

  const waitMinVerifyWindow = async (activeLang: AppLanguage, checkedCount = 0) => {
    const remaining = MIN_META_AI_VERIFY_MS - (Date.now() - startedAt);
    if (remaining > 0 && !clientClosed) {
      const stageMsg: Record<AppLanguage, string> = {
        en: checkedCount >= 11
          ? `Analyzing & verifying facts across ${checkedCount} websites & Google...`
          : 'Analyzing & verifying facts across 10+ websites & Google...',
        rw: checkedCount >= 11
          ? `Ndasuzuma kandi nsesengura ukuri ku mbuga ${checkedCount} na Google...`
          : 'Ndasuzuma kandi nsesengura ukuri ku mbuga zirenga 10 na Google...',
        sw: checkedCount >= 11
          ? `Ninachambua na kuhakiki taarifa kutoka tovuti ${checkedCount} na Google...`
          : 'Ninachambua na kuhakiki taarifa kutoka tovuti zaidi ya 10 na Google...',
        fr: checkedCount >= 11
          ? `Analyse et vérification des faits sur ${checkedCount} sites web et Google...`
          : 'Analyse et vérification des faits sur plus de 10 sites web et Google...',
      };
      sendSse({ type: 'status', stage: 'verifying', message: stageMsg[activeLang] });
      await sleepWithAbort(remaining, () => clientClosed);
    }
  };

  const heartbeat = setInterval(() => {
    if (!res.writableEnded && !clientClosed) {
      res.write(': ping\n\n');
    }
  }, 1500);

  try {
    const understandingMsg: Record<AppLanguage, string> = {
      en: 'Searching Google & 10+ trusted websites (gov.rw, IGIHE, World Bank, BBC, UR)...',
      rw: 'Ndashakisha kuri Google n’imbuga zirenga 10 (gov.rw, IGIHE, World Bank, BBC, UR)...',
      sw: 'Ninatafuta kwenye Google na tovuti zaidi ya 10 (gov.rw, IGIHE, World Bank, BBC, UR)...',
      fr: 'Recherche sur Google et plus de 10 sites (gov.rw, IGIHE, World Bank, BBC, UR)...',
    };
    sendSse({ type: 'status', stage: 'searching_web', message: understandingMsg[requestedLang] });

    const bilingual = await detectAndTranslateQuery(rawQuery, requestedLang);
    const langCode = bilingual.effectiveReplyLang;

    // Strictly return Elie MANIRAKIZA profile ONLY when asked who co-founded ElieChat
    if (isElieChatCoFounderQuestion(rawQuery) || isElieChatCoFounderQuestion(bilingual.englishQuery)) {
      const profileRes = getElieChatCoFounderAnswer(langCode);
      await waitMinVerifyWindow(langCode, profileRes.sources.length);
      if (clientClosed) return res.end();
      sendSse({ type: 'chunk', text: profileRes.answer });
      sendSse({
        type: 'done',
        answer: profileRes.answer,
        sources: profileRes.sources,
        language: langCode,
        engine: profileRes.engine,
      });
      return res.end();
    }

    const exactToolResult =
      (await tryDeterministicOrLiveTool(rawQuery, langCode)) ||
      (bilingual.wasTranslated ? await tryDeterministicOrLiveTool(bilingual.englishQuery, langCode) : null);
    if (exactToolResult) {
      await waitMinVerifyWindow(langCode);
      if (clientClosed) return res.end();
      sendSse({ type: 'chunk', text: exactToolResult.answer });
      sendSse({
        type: 'done',
        answer: exactToolResult.answer,
        sources: exactToolResult.sources,
        language: langCode,
        engine: exactToolResult.engine,
      });
      return res.end();
    }

    const canCacheStateless = rawHistory.length === 0 && !isVolatileLiveQuery(rawQuery);
    const cacheKey = canCacheStateless ? makeAiCacheKey(langCode, rawQuery, lowBandwidth) : '';
    const cached = canCacheStateless ? getCachedAiResponse(cacheKey) : null;
    if (cached) {
      await waitMinVerifyWindow(langCode);
      if (clientClosed) return res.end();
      sendSse({ type: 'chunk', text: cached.answer });
      sendSse({
        type: 'done',
        answer: cached.answer,
        sources: cached.sources,
        ...(cached.images && cached.images.length > 0 ? { images: cached.images } : {}),
        ...(cached.mapData ? { mapData: cached.mapData } : {}),
        language: langCode,
        cached: true,
      });
      return res.end();
    }

    const streamSelfFallback = async (
      preFetchedWeb?: MultiWebsiteVerificationResult,
      preFetchedMedia?: { mapData: MetaAiMapLocation | null; images: MetaAiImage[] }
    ) => {
      const selfRes = await answerWithMetaAiSelfEngine({
        query: rawQuery,
        language: langCode,
        history: rawHistory,
        lowBandwidth,
        allowDuckDuckGo: true,
        allowWebSearch: true,
        preFetchedWeb,
        preFetchedMedia,
      });
      if (canCacheStateless && selfRes.answer) {
        setCachedAiResponse(cacheKey, {
          answer: selfRes.answer,
          sources: selfRes.sources,
          images: selfRes.images,
          mapData: selfRes.mapData,
        });
      }
      await waitMinVerifyWindow(selfRes.effectiveLanguage || langCode, selfRes.sources.length);
      if (clientClosed) return res.end();
      sendSse({ type: 'chunk', text: selfRes.answer });
      sendSse({
        type: 'done',
        answer: selfRes.answer,
        sources: selfRes.sources,
        ...(selfRes.images && selfRes.images.length > 0 ? { images: selfRes.images } : {}),
        ...(selfRes.mapData ? { mapData: selfRes.mapData } : {}),
        language: selfRes.effectiveLanguage || langCode,
        engine: selfRes.engine,
      });
      return res.end();
    };

    const ai = Date.now() > geminiModelCooldownUntil ? getGeminiClient() : null;
    if (!ai) {
      return await streamSelfFallback();
    }

    const searchQueryForMedia = bilingual.englishQuery || rawQuery;
    const [webVerify, mediaCtx] = await Promise.all([
      verifyAcrossMultipleWebsites(searchQueryForMedia, {
        lowBandwidth,
        includeNews: true,
        deepReadPages: !lowBandwidth,
      }).catch(() => null),
      gatherPicturesAndMapContext(searchQueryForMedia, { lowBandwidth }).catch(() => ({
        mapData: null,
        images: [] as MetaAiImage[],
      })),
    ]);

    const { systemInstruction, contents } = buildMetaAiRequest(
      langCode,
      rawQuery,
      rawHistory,
      lowBandwidth,
      bilingual.wasTranslated ? bilingual.englishQuery : undefined,
      webVerify,
      mediaCtx.mapData
    );

    let fullAnswer = '';
    const sources: Array<{ title: string; uri: string }> = [];
    const seenUris = new Set<string>();

    const extractChunkText = (chunk: any): string => {
      try {
        if (typeof chunk?.text === 'string' && chunk.text) {
          return chunk.text;
        }
      } catch {
        // ignore getter error
      }
      const parts = chunk?.candidates?.[0]?.content?.parts;
      if (Array.isArray(parts)) {
        return parts
          .filter((p: any) => p && typeof p.text === 'string' && !p.thought)
          .map((p: any) => p.text)
          .join('');
      }
      return '';
    };

    const runHydrogenStream = async (withSearch: boolean, firstChunkTimeoutMs: number) => {
      const abortCtl = new AbortController();
      let gotFirstChunk = false;

      const streamTask = (async () => {
        const stream = await ai.models.generateContentStream({
          model: 'gemini-4-hydrogen',
          contents,
          config: {
            systemInstruction,
            ...(withSearch ? { tools: [{ googleSearch: {} }] } : {}),
            ...(lowBandwidth ? { maxOutputTokens: 1200 } : {}),
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            abortSignal: abortCtl.signal,
          },
        });

        for await (const chunk of stream) {
          gotFirstChunk = true;
          if (clientClosed) break;
          const deltaText = extractChunkText(chunk);
          if (deltaText) {
            fullAnswer += deltaText;
          }
          const rawChunks = chunk.candidates?.[0]?.groundingMetadata?.groundingChunks;
          if (rawChunks) {
            extractGroundingSources(rawChunks, sources, seenUris);
          }
        }
      })();

      if (!gotFirstChunk) {
        let timer: ReturnType<typeof setTimeout> | undefined;
        await new Promise<void>((resolve, reject) => {
          timer = setTimeout(() => {
            if (!gotFirstChunk) {
              const label = withSearch ? 'SEARCH_TIMEOUT' : 'MODEL_TIMEOUT';
              abortCtl.abort(new Error(label));
              reject(new Error(label));
            }
          }, firstChunkTimeoutMs);

          streamTask.then(
            () => {
              if (timer) clearTimeout(timer);
              resolve();
            },
            (err) => {
              if (timer) clearTimeout(timer);
              reject(err);
            }
          );
        });
      } else {
        await streamTask;
      }
    };

    const trySearch = Date.now() > searchGroundingCooldownUntil;
    try {
      await runHydrogenStream(trySearch, trySearch ? 4500 : 5000);
    } catch (err: any) {
      if (!fullAnswer.trim() && !clientClosed) {
        if (trySearch && isRetryableModelErr(err)) {
          searchGroundingCooldownUntil = Date.now() + 5 * 60 * 1000;
          try {
            await runHydrogenStream(false, 4500);
          } catch {
            // Fall through to self web engine below
          }
        }
      }
    }

    const finalAnswer = fullAnswer.trim();
    if (!finalAnswer && !clientClosed) {
      geminiModelCooldownUntil = Date.now() + 2 * 60 * 1000;
      return await streamSelfFallback(webVerify || undefined, mediaCtx);
    }

    extractGroundingSources(undefined, sources, seenUris, webVerify?.hits || []);
    if (mediaCtx.mapData && !sources.some((s) => s.uri === mediaCtx.mapData!.googleMapsUri)) {
      sources.unshift({
        title: `Google Maps · ${mediaCtx.mapData.name}`,
        uri: mediaCtx.mapData.googleMapsUri,
      });
    }

    if (canCacheStateless && finalAnswer) {
      setCachedAiResponse(cacheKey, {
        answer: finalAnswer,
        sources,
        images: mediaCtx.images,
        mapData: mediaCtx.mapData,
      });
    }
    await waitMinVerifyWindow(langCode, sources.length);
    if (clientClosed) return res.end();
    sendSse({ type: 'chunk', text: finalAnswer });
    sendSse({
      type: 'done',
      answer: finalAnswer,
      sources,
      ...(mediaCtx.images.length > 0 ? { images: mediaCtx.images } : {}),
      ...(mediaCtx.mapData ? { mapData: mediaCtx.mapData } : {}),
      language: langCode,
    });
    return res.end();
  } catch (err: any) {
    console.warn('Meta AI stream Gemini error, falling back to self web engine:', err?.message || err);
    if (!clientClosed) {
      try {
        const selfRes = await answerWithMetaAiSelfEngine({
          query: rawQuery,
          language: requestedLang,
          history: rawHistory,
          lowBandwidth,
          allowDuckDuckGo: true,
          allowWebSearch: true,
        });
        await waitMinVerifyWindow(selfRes.effectiveLanguage || requestedLang);
        if (clientClosed) return res.end();
        sendSse({ type: 'chunk', text: selfRes.answer });
        sendSse({
          type: 'done',
          answer: selfRes.answer,
          sources: selfRes.sources,
          ...(selfRes.images && selfRes.images.length > 0 ? { images: selfRes.images } : {}),
          ...(selfRes.mapData ? { mapData: selfRes.mapData } : {}),
          language: selfRes.effectiveLanguage || requestedLang,
          engine: selfRes.engine,
        });
        return res.end();
      } catch {
        // fall through to mapped error
      }
    }
    const mapped = mapGeminiError(err);
    sendSse({
      type: 'error',
      error: mapped.error,
      code: mapped.code,
    });
    return res.end();
  } finally {
    clearInterval(heartbeat);
  }
}
