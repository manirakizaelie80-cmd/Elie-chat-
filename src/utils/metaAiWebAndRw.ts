import { AppLanguage } from '../types';

export const MIN_META_AI_VERIFY_MS = 5000;
export const MIN_VERIFICATION_WEBSITES = 11; // Strictly > 10 websites
export const MAX_VERIFICATION_WEBSITES = 15;

export interface WebSearchHit {
  title: string;
  url: string;
  snippet: string;
  domain: string;
  score: number;
  engines?: string[];
}

export interface DeepWebsiteRead {
  title: string;
  extract: string;
  url: string;
  domain: string;
}

export interface MultiWebsiteVerificationResult {
  hits: WebSearchHit[];
  deepReads: DeepWebsiteRead[];
  distinctDomainsCount: number;
  verifiedDomains: string[];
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

function cleanSnippetArtifacts(raw: string): string {
  return raw
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[\s*\]/g, '')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*{4,}/g, ' ')
    .replace(/\*{2}/g, '')
    .replace(/^\s*[*•|]+\s*/g, '')
    .replace(/[….]?\s*Read more\b/gi, '')
    .replace(/This site uses cookies[\s\S]*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

async function fetchTextWithTimeout(
  url: string,
  timeoutMs = 3800,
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

  const raw = await fetchTextWithTimeout(url, 3600, 'application/json');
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
  const raw = await fetchTextWithTimeout(url, 3400, 'application/json');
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

  const englishSignal =
    /\b(the|what|who|where|when|why|how|latest|news|economy|growth|programs|campuses|capital|population|currency|about|best|top|history|guide|overview|university|today|report|update)\b/i.test(
      trimmed
    );

  if (gtx) {
    const det = gtx.detectedSource.slice(0, 2);
    const isRw = rwHeuristic || (det === 'rw' && !englishSignal);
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

  const translatePlain = async (raw: string): Promise<string> => {
    const clean = raw.trim();
    if (!clean) return '';
    const gtx = await translateViaGoogleGtx(clean, sourceLang, targetLang);
    if (gtx?.translated) {
      return gtx.translated.replace(/\*\*\s+/g, '**').replace(/\s+\*\*/g, '**');
    }
    const mm = await translateViaMyMemory(clean.replace(/\*\*/g, ''), sourceLang, targetLang);
    return mm || clean;
  };

  const lines = answerText.split('\n');
  const translatedLines = await Promise.all(
    lines.map(async (line) => {
      const trimmed = line.trim();
      if (!trimmed) return '';
      if (/^https?:\/\//i.test(trimmed)) return line;

      // Preserve markdown bullet + domain prefix cleanly without Google Translate mangling "- **domain:**"
      const bulletMatch = trimmed.match(/^-\s+\*\*([^*]+?)\*\*:?\s*(.+)$/);
      if (bulletMatch) {
        const domainLabel = bulletMatch[1].replace(/:$/, '').trim();
        const translatedBody = await translatePlain(bulletMatch[2]);
        return `- **${domainLabel}:** ${translatedBody}`;
      }

      // Preserve bold title + optional (domain) tag
      const titleMatch = trimmed.match(/^\*\*([^*]+)\*\*(?:\s+(\([^)]+\)))?$/);
      if (titleMatch) {
        const translatedTitle = await translatePlain(titleMatch[1]);
        return titleMatch[2] ? `**${translatedTitle}** ${titleMatch[2]}` : `**${translatedTitle}**`;
      }

      return await translatePlain(trimmed);
    })
  );

  return translatedLines.join('\n');
}

export function extractUrlsFromText(text: string): string[] {
  const matches = text.match(/https?:\/\/[^\s<>)"']+/gi) || [];
  return Array.from(new Set(matches.map((u) => u.replace(/[.,;!?]+$/, ''))));
}

export function getHostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return '';
  }
}

export function getRootDomain(host: string): string {
  if (!host) return '';
  const parts = host.split('.').filter(Boolean);
  if (parts.length <= 2) return host;
  const lastTwo = parts.slice(-2).join('.');
  // Preserve multi-part ccTLD public suffixes like .gov.rw, .ac.rw, .co.rw, .co.uk, .org.uk
  if (/^(gov|ac|co|org|edu|net)\.[a-z]{2}$/i.test(lastTwo) && parts.length >= 3) {
    return parts.slice(-3).join('.');
  }
  return lastTwo;
}

function canonicalizeUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'fbclid', 'gclid'].forEach((k) =>
      parsed.searchParams.delete(k)
    );
    parsed.hash = '';
    return parsed.toString().replace(/\/$/, '');
  } catch {
    return rawUrl.trim().replace(/\/$/, '');
  }
}

export function isTrustedAuthorityDomain(host: string): boolean {
  if (!host) return false;
  return (
    host === 'gov.rw' ||
    host.endsWith('.gov.rw') ||
    host === 'rab.gov.rw' ||
    host === 'rab.com' ||
    host === 'naeb.gov.rw' ||
    host === 'minagri.gov.rw' ||
    host === 'mineduc.gov.rw' ||
    host === 'reb.rw' ||
    host.endsWith('.reb.rw') ||
    host === 'nesa.gov.rw' ||
    host === 'hec.gov.rw' ||
    host === 'rtb.gov.rw' ||
    host === 'rgb.rw' ||
    host.endsWith('.rgb.rw') ||
    host === 'parliament.gov.rw' ||
    host === 'primature.gov.rw' ||
    host === 'ur.ac.rw' ||
    host.endsWith('.ur.ac.rw') ||
    host.endsWith('.ac.rw') ||
    host === 'igihe.com' ||
    host.endsWith('.igihe.com') ||
    host === 'newtimes.co.rw' ||
    host === 'ktpress.rw' ||
    host === 'rba.co.rw' ||
    host === 'worldbank.org' ||
    host.endsWith('.worldbank.org') ||
    host === 'bbc.com' ||
    host === 'bbc.co.uk' ||
    host.endsWith('.bbc.com') ||
    host.endsWith('.bbc.co.uk') ||
    host.endsWith('britannica.com') ||
    host === 'khanacademy.org' ||
    host.endsWith('.khanacademy.org') ||
    host === 'brainly.com' ||
    host.endsWith('.brainly.com') ||
    host.includes('agrotech') ||
    host.includes('agritech') ||
    host === 'fao.org' ||
    host.endsWith('.fao.org') ||
    host === 'plantvillage.psu.edu' ||
    host === 'cabi.org' ||
    host.endsWith('.cabi.org') ||
    host === 'cabidigitallibrary.org' ||
    host === 'plantwiseplusknowledgebank.org' ||
    host === 'rhs.org.uk' ||
    host.endsWith('.rhs.org.uk') ||
    host === 'kew.org' ||
    host.endsWith('.kew.org') ||
    host === 'ipm.ucanr.edu' ||
    host === 'extension.umn.edu' ||
    host === 'apsnet.org' ||
    host === 'gardeningknowhow.com' ||
    host === 'almanac.com' ||
    host === 'cgiar.org' ||
    host.endsWith('.cgiar.org') ||
    host === 'iita.org' ||
    host === 'cipotato.org' ||
    host === 'eol.org' ||
    host === 'inaturalist.org' ||
    host === 'gbif.org' ||
    host.endsWith('.gov') ||
    host.endsWith('.edu') ||
    host === 'un.org' ||
    host.endsWith('.un.org') ||
    host === 'who.int' ||
    host === 'reuters.com' ||
    host === 'apnews.com' ||
    host === 'nasa.gov' ||
    host === 'nationalgeographic.com' ||
    host === 'worldwildlife.org' ||
    host === 'nature.com' ||
    host === 'sciencedirect.com' ||
    host === 'springer.com' ||
    host === 'frontiersin.org' ||
    host === 'mdpi.com' ||
    host === 'nih.gov'
  );
}

export function isPlantOrAgricultureQuery(query: string): boolean {
  return /\b(plant|plants|crop|crops|agriculture|agricultural|agribusiness|agroforestry|agrotech|agritech|farming|farm|farmer|farmers|agronomy|horticulture|botany|soil|fertilizer|compost|npk|urea|dap|seed|seeds|seedling|germination|spacing|harvest|post-harvest|postharvest|yield|irrigation|greenhouse|hydroponics|mulch|pruning|propagate|cultivat\w*|grow|growing|plant care|leaf|leaves|root|roots|stem|flower|fruit|blight|rust|wilt|mosaic|mildew|rot|leaf spot|fungus|fungal|bacteria|bacterial|viral|virus|disease|diseases|symptom|symptoms|treatment|treat|cure|remedy|pest|pests|insect|insects|aphid|aphids|caterpillar|armyworm|weevil|mite|mites|nematode|beetle|whitefly|locust|pesticide|fungicide|organic control|ipm|livestock|cattle|dairy|poultry|goat|pig|aquaculture|fish farming|rab|naeb|minagri|banana|maize|corn|cassava|beans|bean|potato|tomato|coffee|tea|rice|wheat|sorghum|avocado|mango|cabbage|onion|passion fruit|soybean|pyrethrum|igihingwa|ibihingwa|ubuhinzi|ubworozi|umuhinzi|umusaruro|igiti|ibiti|imbuto|indwara|ibimenyetso|umuti|kuvura|udukoko|kurwanya|guhinga|fumbire|ifumbire|ubutaka|ibibabi|imizi|ikigori|ibigori|ibishyimbo|ibirayi|imyumbati|igitoki|insina|ikawa|icyayi|umuceri|inyanya|plante|plantes|maladie|sympt[oô]mes|traitement|ravageur|mmea|mimea|ugonjwa|dalili|matibabu|wadudu|kilimo)\b/i.test(
    query
  );
}

export function isPoliticsOrGovernanceQuery(query: string): boolean {
  return /\b(politics|political|governance|government|parliament|senate|cabinet|minister|ministry|president|prime minister|mayor|governor|election|elections|voting|democracy|constitution|policy|policies|public administration|decentralization|imihigo|vision 2050|nst1|nst2|rgb|parliamentary|bill|legislation|law|laws|diplomacy|foreign policy|united nations|african union|east african community|eac|guverinoma|politiki|imiyoborere|inteko ishinga amategeko|itegeko|itegeko nshinga|amatora|siasa|utawala|serikali|bunge|gouvernement|politique|gouvernance)\b/i.test(
    query
  );
}

export function isSchoolStudiesQuery(query: string): boolean {
  return /\b(school|study|studies|student|students|homework|assignment|exam|exams|test|syllabus|curriculum|reb|nesa|hec|mineduc|university|college|secondary|primary|a-level|o-level|mcb|pcb|pcm|physics|chemistry|biology|mathematics|math|algebra|geometry|calculus|trigonometry|geography|history|economics|literature|essay|lesson|notes|theorem|formula|equation|cell|mitosis|meiosis|osmosis|photosynthesis|respiration|newton|ohm|mole|periodic table|ishuri|amasomo|ikizamini|umunyeshuri|kaminuza|ubumenyi|shule|masomo|mtihani|mwanafunzi|école|études|examen|élève)\b/i.test(
    query
  );
}

const QUERY_STOP_WORDS = new Set([
  'the', 'and', 'for', 'are', 'was', 'were', 'what', 'which', 'who', 'when', 'where', 'why', 'how',
  'from', 'with', 'about', 'that', 'this', 'into', 'does', 'can', 'will', 'site', 'com', 'org',
  'role', 'roles', 'importance', 'function', 'functions', 'purpose', 'work', 'works', 'explain', 'tell',
]);

export function extractQueryKeywords(query: string): string[] {
  return Array.from(
    new Set(
      query
        .toLowerCase()
        .replace(/\(site:[^)]+\)/gi, ' ')
        .replace(/site:\S+/gi, ' ')
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 3 && !QUERY_STOP_WORDS.has(w))
    )
  );
}

function scoreWebResult(query: string, title: string, url: string, snippet: string, rank: number): number {
  const qWords = extractQueryKeywords(query);
  const combined = `${title} ${snippet}`.toLowerCase();

  let score = Math.max(0, 22 - rank * 1.4);
  if (qWords.length > 0) {
    const matched = qWords.filter((w) => combined.includes(w)).length;
    score += (matched / qWords.length) * 58;
  }

  const host = getHostname(url);
  if (host.includes('wikipedia.org')) {
    score -= 35;
  } else if (isTrustedAuthorityDomain(host)) {
    score += 30;
  }

  // Domain-matched authority boost by topic category
  if (
    isPlantOrAgricultureQuery(query) &&
    /(rab\.gov\.rw|rab\.com|naeb\.gov\.rw|minagri\.gov\.rw|fao\.org|cabi\.org|cgiar\.org|plantvillage|iita\.org|cipotato\.org|agrotech|agritech|caff\.ur\.ac\.rw|europepmc\.org)/i.test(
      host
    )
  ) {
    score += 18;
  } else if (
    isPoliticsOrGovernanceQuery(query) &&
    /(gov\.rw|rgb\.rw|parliament\.gov\.rw|bbc\.com|igihe\.com|newtimes\.co\.rw|worldbank\.org|un\.org)/i.test(host)
  ) {
    score += 16;
  } else if (
    isSchoolStudiesQuery(query) &&
    /(ac\.rw|reb\.rw|mineduc\.gov\.rw|nesa\.gov\.rw|khanacademy\.org|brainly\.com|bbc\.co\.uk|britannica\.com)/i.test(
      host
    )
  ) {
    score += 16;
  }

  if (
    /\.(pdf|docx?|xlsx?|pptx?|zip)(\?|$)/i.test(url) ||
    /^PDF\b/i.test(title.trim()) ||
    /\b(?:resettlement plan|procurement plan|environmental and social|audit report|financial statements)\b/i.test(title)
  ) {
    score -= 30;
  }

  if (snippet.length >= 90) score += 12;
  if (snippet.length < 28) score -= 15;
  return score;
}

export function cleanSearchTermsForWeb(rawQuery: string): string {
  const cleaned = rawQuery
    .replace(
      /^(?:please\s+|can you\s+|could you\s+|would you\s+)*(?:list\s+\d*\s*(?:of\s+)?|name\s+\d*\s*(?:of\s+)?|give\s+(?:me\s+)?(?:an?\s+)?(?:images?|pictures?|photos?|list|examples?)\s*(?:of|for)?\s*|show\s+(?:me\s+)?(?:an?\s+)?(?:images?|pictures?|photos?)?\s*(?:of|for)?\s*|explain\s+(?:how|what|why|about)?\s*|tell\s+me\s+(?:about\s+)?|what\s+(?:is|are)\s+(?:the\s+)?|describe\s+)/i,
      ''
    )
    .replace(/^(?:the\s+)?(?:role|importance|purpose|functions?|overview)\s+of\s+/i, '')
    .replace(/\b(?:using google maps?|on google maps?|from google maps?|with pictures?|and give image|with image)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return cleaned || rawQuery.trim();
}

function expandKnownInstitutions(query: string): string {
  const hasRwanda = /\brwanda\b/i.test(query);
  return query
    .replace(/\bNAEB\b/g, hasRwanda ? 'NAEB' : 'NAEB Rwanda')
    .replace(/\bRAB\b/g, hasRwanda ? 'RAB agriculture' : 'RAB Rwanda agriculture')
    .replace(/\bMINAGRI\b/g, hasRwanda ? 'MINAGRI agriculture' : 'MINAGRI Rwanda agriculture')
    .replace(/\bRGB\b/g, hasRwanda ? 'RGB governance' : 'RGB Rwanda governance')
    .replace(/\bREB\b/g, hasRwanda ? 'REB education' : 'REB Rwanda education')
    .replace(/\bNESA\b/g, hasRwanda ? 'NESA exams' : 'NESA Rwanda exams');
}

function parseBingMarkdown(txt: string, cleanQuery: string, limit: number, engineTag: string): WebSearchHit[] {
  const matches = Array.from(
    txt.matchAll(/\d+\.\s+(?:##\s+)?\[([^\]]+)\]\((https?:\/\/[^)]+)\)[ \t]*\n*([\s\S]*?)(?=\n\s*\d+\.\s+(?:##\s+)?\[|$)/g)
  ).slice(0, limit);

  const hits: WebSearchHit[] = [];
  for (let i = 0; i < matches.length; i++) {
    const m = matches[i];
    let title = m[1].replace(/\*{2,}/g, ' ').replace(/\s+/g, ' ').trim();
    let targetUrl = m[2].trim();
    const uParam = targetUrl.match(/[?&]u=a1([^&]+)/);
    if (uParam) {
      const decoded = decodeBase64UrlSafe(uParam[1]);
      if (decoded.startsWith('http')) {
        targetUrl = decoded;
      }
    }

    if (
      /bing\.com\/(?:ck|aclick|search|th|images|videos|maps)|^https?:\/\/th\.bing\.com|go\.microsoft\.com|microsoft\.com\/[^/]+\/privacy|nickfinder\.com|namertag\.com|namegenerator|usernameguide|namescrunch|nameskindom|namehubes\.com|exitlag\.com/i.test(
        targetUrl
      )
    ) {
      continue;
    }
    if (/^read more$|^images$|^videos$|^maps$|^pagination$/i.test(title)) continue;

    // Strip inline breadcrumb URLs that Bing Jina sometimes merges into the link anchor
    if (/^[a-z0-9.-]+\s+https?:\/\//i.test(title)) {
      const domainOnly = getHostname(targetUrl) || title.split(/\s+/)[0];
      const slugTitle = targetUrl
        .split('/')
        .filter(Boolean)
        .pop()
        ?.replace(/[-_]+/g, ' ')
        .replace(/\.[a-z0-9]+$/i, '')
        .trim();
      title = slugTitle && slugTitle.length >= 3
        ? slugTitle.replace(/\b\w/g, (c) => c.toUpperCase())
        : domainOnly;
    }

    const rawBody = (m[3] || '').split(/\n\s*---|\n\s*Related searches|\n\s*\d+\.\s*#{1,4}\s*Pagination/i)[0] || '';
    if (/\bPagination\b|\bFORM=PERE\b|\bFPIG=/i.test(rawBody)) continue;
    const snippet = cleanSnippetArtifacts(rawBody).slice(0, 440);
    if (!title || !targetUrl || snippet.length < 22) continue;

    const qWords = extractQueryKeywords(cleanQuery);
    const combinedLower = `${title} ${snippet}`.toLowerCase();
    const matchedCount = qWords.filter((w) => combinedLower.includes(w)).length;
    if (qWords.length >= 1 && matchedCount === 0) continue;

    hits.push({
      title,
      url: targetUrl,
      snippet,
      domain: getHostname(targetUrl),
      score: scoreWebResult(cleanQuery, title, targetUrl, snippet, i),
      engines: [engineTag],
    });
  }

  return hits.sort((a, b) => b.score - a.score);
}

function parseDdgLiteMarkdown(txt: string, cleanQuery: string, limit: number, engineTag: string): WebSearchHit[] {
  const matches = Array.from(
    txt.matchAll(/\d+\.\s*\[([^\]]+)\]\((https?:\/\/[^)]+)\)\s*([\s\S]*?)(?=\n\d+\.\s*\[|$)/g)
  ).slice(0, limit);

  const hits: WebSearchHit[] = [];
  for (let i = 0; i < matches.length; i++) {
    const m = matches[i];
    const title = m[1].replace(/\*{2,}/g, ' ').replace(/\s+/g, ' ').trim();
    let targetUrl = m[2].trim();

    if (/duckduckgo\.com\/y\.js/i.test(targetUrl)) continue;
    const uddgMatch = targetUrl.match(/[?&]uddg=([^&]+)/);
    if (uddgMatch) {
      try {
        const decoded = decodeURIComponent(uddgMatch[1]);
        if (decoded.startsWith('http')) {
          targetUrl = decoded;
        }
      } catch {
        // keep original
      }
    }

    if (/duckduckgo\.com/i.test(getHostname(targetUrl))) continue;

    const snippet = cleanSnippetArtifacts(
      m[3].replace(/\b(?:[a-z0-9-]+\.)+[a-z]{2,}\/\S*/gi, '')
    ).slice(0, 420);

    if (!title || !targetUrl || snippet.length < 20) continue;

    hits.push({
      title,
      url: targetUrl,
      snippet,
      domain: getHostname(targetUrl),
      score: scoreWebResult(cleanQuery, title, targetUrl, snippet, i),
      engines: [engineTag],
    });
  }

  return hits.sort((a, b) => b.score - a.score);
}

export async function searchBingWebViaJina(query: string, limit = 18): Promise<WebSearchHit[]> {
  const url = `https://r.jina.ai/https://www.bing.com/search?q=${encodeURIComponent(query)}&count=20`;
  const txt = await fetchTextWithTimeout(url, 6200, 'text/plain');
  if (!txt) return [];
  return parseBingMarkdown(txt, query, limit, 'bing');
}

export async function searchDuckDuckGoWebViaJina(_query: string, _limit = 18): Promise<WebSearchHit[]> {
  // lite.duckduckgo.com via r.jina.ai returns HTTP 403 AbuseAlleviationError; rely on Bing + direct JSON APIs instead
  return [];
}

async function searchWorldBankApi(query: string): Promise<WebSearchHit[]> {
  const url = `https://search.worldbank.org/api/v2/wds?format=json&qterm=${encodeURIComponent(query)}&rows=5`;
  const raw = await fetchTextWithTimeout(url, 3200, 'application/json');
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    const docsObj = parsed?.documents;
    if (!docsObj || typeof docsObj !== 'object') return [];
    const hits: WebSearchHit[] = [];
    for (const [key, doc] of Object.entries<any>(docsObj)) {
      if (key === 'facets' || !doc || typeof doc !== 'object') continue;
      const title = cleanSnippetArtifacts(String(doc.display_title || doc.title || 'World Bank Document'));
      const docUrl = String(doc.url || '');
      const snippet = cleanSnippetArtifacts(
        String(doc.abstracts?.['cdata!'] || doc.docty || doc.majtheme || title)
      ).slice(0, 380);
      if (!docUrl || !title || snippet.length < 20) continue;
      hits.push({
        title,
        url: docUrl,
        snippet,
        domain: 'documents.worldbank.org',
        score: scoreWebResult(query, title, docUrl, snippet, hits.length),
        engines: ['worldbank-api'],
      });
    }
    return hits;
  } catch {
    return [];
  }
}

async function searchEuropePmcApi(query: string): Promise<WebSearchHit[]> {
  const url = `https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${encodeURIComponent(query)}&format=json&resultType=core&pageSize=4`;
  const raw = await fetchTextWithTimeout(url, 3400, 'application/json');
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    const rows = Array.isArray(parsed?.resultList?.result) ? parsed.resultList.result : [];
    const hits: WebSearchHit[] = [];
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      const title = cleanSnippetArtifacts(decodeXmlEntities(String(r?.title || '')));
      const abs = cleanSnippetArtifacts(decodeXmlEntities(String(r?.abstractText || '')));
      const docUrl = r?.pmcid
        ? `https://europepmc.org/article/PMC/${r.pmcid}`
        : r?.pmid
          ? `https://europepmc.org/article/MED/${r.pmid}`
          : '';
      if (!title || !docUrl || abs.length < 40) continue;
      hits.push({
        title,
        url: docUrl,
        snippet: abs.slice(0, 420),
        domain: 'europepmc.org',
        score: scoreWebResult(query, title, docUrl, abs, i) + 12,
        engines: ['europepmc-api'],
      });
    }
    return hits;
  } catch {
    return [];
  }
}

async function fetchDirectRwandaPortalHits(query: string): Promise<WebSearchHit[]> {
  const portals: Array<{ re: RegExp; url: string; title: string; domain: string }> = [
    { re: /\bNAEB\b|agricultural export/i, url: 'https://www.naeb.gov.rw/about-naeb/overview', title: 'NAEB - National Agricultural Export Development Board (Overview)', domain: 'naeb.gov.rw' },
    { re: /\bNAEB\b[\s\S]*\bcoffee\b|\brwanda\b[\s\S]*\bcoffee\b/i, url: 'https://www.naeb.gov.rw/rwanda-coffee', title: 'NAEB - Rwanda Coffee Exports', domain: 'naeb.gov.rw' },
    { re: /\bNAEB\b[\s\S]*\btea\b|\brwanda\b[\s\S]*\btea\b/i, url: 'https://www.naeb.gov.rw/rwanda-tea', title: 'NAEB - Rwanda Tea Exports', domain: 'naeb.gov.rw' },
    { re: /\bRAB\b|agriculture.*board|animal resources|\brwanda\b[\s\S]*\b(?:agriculture|crop|maize|soil|erosion)\b/i, url: 'https://www.rab.gov.rw/about-rab', title: 'RAB - Rwanda Agriculture and Animal Resources Development Board', domain: 'rab.gov.rw' },
    { re: /\bMINAGRI\b|ministry of agriculture|\brwanda\b[\s\S]*\b(?:agriculture|farming|soil|irrigation)\b/i, url: 'https://www.minagri.gov.rw/', title: 'MINAGRI - Ministry of Agriculture and Animal Resources', domain: 'minagri.gov.rw' },
    { re: /\bparliament\b|\bsenate\b|chamber of deputies/i, url: 'https://www.parliament.gov.rw/', title: 'Parliament of Rwanda', domain: 'parliament.gov.rw' },
    { re: /\bgovernment\b|\bgov\.rw\b|\brwanda\b/i, url: 'https://www.gov.rw/', title: 'Government of Rwanda (gov.rw)', domain: 'gov.rw' },
    { re: /\bRGB\b|governance board/i, url: 'https://www.rgb.rw/', title: 'RGB - Rwanda Governance Board', domain: 'rgb.rw' },
  ];

  const matched = portals.filter((p) => p.re.test(query)).slice(0, 3);
  if (matched.length === 0) return [];

  const qWords = extractQueryKeywords(query);
  const results = await Promise.all(
    matched.map(async (p) => {
      const html = await fetchTextWithTimeout(p.url, 3200, 'text/html');
      if (!html) return null;
      const metaDesc =
        html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']{45,360})["']/i)?.[1] ||
        html.match(/<meta[^>]+content=["']([^"']{45,360})["'][^>]+name=["']description["']/i)?.[1] ||
        '';
      const pMatches = Array.from(html.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi))
        .map((m) => decodeXmlEntities(m[1]).trim())
        .filter(
          (s) =>
            s.length >= 60 &&
            s.length <= 420 &&
            !/\b(NAVIGATION|QUICK LINKS|More News|Our Partners|Read more|All rights reserved|cookies)\b/i.test(s)
        );
      const candidates = [decodeXmlEntities(metaDesc), ...pMatches].filter((s) => s.length >= 45);
      const best =
        candidates.sort((a, b) => {
          const ha = qWords.filter((w) => a.toLowerCase().includes(w)).length;
          const hb = qWords.filter((w) => b.toLowerCase().includes(w)).length;
          return hb - ha;
        })[0] || '';
      if (!best) return null;
      return {
        title: p.title,
        url: p.url,
        snippet: best,
        domain: p.domain,
        score: scoreWebResult(query, p.title, p.url, best, 0) + 18,
        engines: ['direct-rw-portal'],
      } as WebSearchHit;
    })
  );
  return results.filter((x): x is WebSearchHit => Boolean(x));
}

/**
 * Targeted query checking primary global, Rwandan & agricultural non-Wikipedia authorities
 * (rab.gov.rw, naeb.gov.rw, minagri.gov.rw, gov.rw, bbc.com, igihe.com, worldbank.org, ur.ac.rw, fao.org, cabi, Europe PMC).
 */
export async function searchTrustedAuthorityWebsites(query: string): Promise<WebSearchHit[]> {
  const cleanKeywords = extractQueryKeywords(query);
  if (cleanKeywords.length === 0) return [];

  const isAgri = isPlantOrAgricultureQuery(query);
  const isScienceOrStudies =
    isSchoolStudiesQuery(query) ||
    /\b(photosynthesis|chlorophyll|biology|cell|respiration|disease|virus|bacteria|infection|medicine|treatment|climate|soil|ecology|genetics|nutrition)\b/i.test(
      query
    );
  const isPolitics = isPoliticsOrGovernanceQuery(query);

  const siteFilter = isAgri
    ? '(site:rab.gov.rw OR site:naeb.gov.rw OR site:minagri.gov.rw OR site:fao.org OR site:cabi.org OR site:cgiar.org OR site:plantvillage.psu.edu OR site:ur.ac.rw)'
    : isPolitics
      ? '(site:gov.rw OR site:rgb.rw OR site:parliament.gov.rw OR site:bbc.com OR site:igihe.com OR site:newtimes.co.rw OR site:worldbank.org OR site:un.org)'
      : isScienceOrStudies
        ? '(site:ur.ac.rw OR site:reb.rw OR site:mineduc.gov.rw OR site:nesa.gov.rw OR site:bbc.co.uk OR site:khanacademy.org OR site:brainly.com OR site:britannica.com)'
        : '(site:gov.rw OR site:bbc.com OR site:igihe.com OR site:worldbank.org OR site:ur.ac.rw OR site:reuters.com OR site:un.org OR site:britannica.com)';

  const bingAuthTxt = await fetchTextWithTimeout(
    `https://r.jina.ai/https://www.bing.com/search?q=${encodeURIComponent(`${siteFilter} ${query}`)}&count=16`,
    5200,
    'text/plain'
  );
  const bingAuthHits = bingAuthTxt ? parseBingMarkdown(bingAuthTxt, query, 15, 'authority-bing') : [];

  return bingAuthHits.filter((h) => {
    const low = `${h.title} ${h.snippet}`.toLowerCase();
    const matched = cleanKeywords.filter((w) => low.includes(w)).length;
    return matched >= Math.min(2, cleanKeywords.length) || h.score >= 46;
  });
}

export async function searchGoogleNewsRss(query: string, limit = 10): Promise<WebSearchHit[]> {
  const url = `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=en-US&gl=US&ceid=US:en`;
  const xml = await fetchTextWithTimeout(url, 3600, 'application/rss+xml, application/xml, text/xml');
  if (!xml) return [];

  const items = Array.from(xml.matchAll(/<item>([\s\S]*?)<\/item>/g)).slice(0, limit);
  const hits: WebSearchHit[] = [];

  for (let i = 0; i < items.length; i++) {
    const block = items[i][1];
    const titleRaw = (block.match(/<title>([\s\S]*?)<\/title>/) || [])[1] || '';
    const linkRaw = (block.match(/<link>([\s\S]*?)<\/link>/) || [])[1] || '';
    const descRaw = (block.match(/<description>([\s\S]*?)<\/description>/) || [])[1] || '';
    const pubDate = (block.match(/<pubDate>([\s\S]*?)<\/pubDate>/) || [])[1] || '';
    const sourceMatch = block.match(/<source(?:\s+url="([^"]*)")?>([\s\S]*?)<\/source>/);
    const sourceUrl = sourceMatch?.[1] || '';
    const sourceName = decodeXmlEntities(sourceMatch?.[2] || '');

    const title = decodeXmlEntities(titleRaw);
    const link = linkRaw.trim();
    const desc = decodeXmlEntities(descRaw);
    if (!title || !link) continue;

    const realDomain = getHostname(sourceUrl) || getHostname(link) || 'news.google.com';
    const dateTag = pubDate ? ` (${pubDate.replace(/\s+\+\d{4}$/, '').trim()})` : '';
    const prefix = sourceName ? `${sourceName}: ` : '';
    const snippet = cleanSnippetArtifacts(`${prefix}${desc || title}${dateTag}`).slice(0, 340);

    hits.push({
      title,
      url: link,
      snippet,
      domain: realDomain,
      score: scoreWebResult(query, title, sourceUrl || link, snippet, i),
      engines: ['google-news'],
    });
  }

  return hits;
}

export async function searchWikipediaWebHits(query: string, lang: AppLanguage = 'en', limit = 6): Promise<WebSearchHit[]> {
  const endpoint =
    `https://${lang === 'en' ? 'en' : lang}.wikipedia.org/w/api.php?action=query&list=search` +
    `&srsearch=${encodeURIComponent(query)}&srlimit=${limit}&format=json&origin=*`;
  const raw = await fetchTextWithTimeout(endpoint, 3600, 'application/json');
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    const rows = Array.isArray(parsed?.query?.search) ? parsed.query.search : [];
    return rows
      .filter((r: any) => r?.title && (r.ns === 0 || r.ns === undefined))
      .map((r: any, idx: number) => {
        const title = String(r.title);
        const snippet = cleanSnippetArtifacts(decodeXmlEntities(String(r.snippet || '')));
        const url = `https://${lang === 'en' ? 'en' : lang}.wikipedia.org/wiki/${encodeURIComponent(title.replace(/\s+/g, '_'))}`;
        return {
          title: `${title} - Wikipedia`,
          url,
          snippet: snippet || title,
          domain: `${lang === 'en' ? 'en' : lang}.wikipedia.org`,
          score: scoreWebResult(query, title, url, snippet, idx),
          engines: ['wikipedia'],
        };
      });
  } catch {
    return [];
  }
}

/**
 * Fetches and extracts clean key sentences from a live website URL using Jina Reader (with HTML fallback).
 */
export async function readWebsiteExtract(
  targetUrl: string,
  focusQuery: string,
  maxSentences = 4,
  timeoutMs = 3600
): Promise<{ title: string; extract: string; url: string } | null> {
  if (!/^https?:\/\//i.test(targetUrl)) return null;
  if (/\.(pdf|docx?|xlsx?|pptx?|zip|tar|gz)(\?|$)/i.test(targetUrl)) return null;

  const isBinaryOrPdfGarbage = (txt: string): boolean => {
    const sample = txt.slice(0, 1500);
    if (/%PDF-|\/FlateDecode|\/Type\/XRef|\bendobj\b|\bxref\b|\/FontDescriptor/i.test(sample)) {
      return true;
    }
    const replacementCount = (sample.match(/\uFFFD/g) || []).length;
    return replacementCount >= 3;
  };

  // Try direct HTML fetch first to preserve r.jina.ai quota and speed up reading; fallback to r.jina.ai if needed
  let title = '';
  let body = '';

  const html = await fetchTextWithTimeout(targetUrl, Math.min(timeoutMs, 2600), 'text/html');
  if (html && html.length >= 250 && !isBinaryOrPdfGarbage(html) && !/enable javascript|cf-browser-verification/i.test(html.slice(0, 1500))) {
    const tMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    title = decodeXmlEntities(tMatch?.[1] || getHostname(targetUrl) || targetUrl);
    body = html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<nav[\s\S]*?<\/nav>/gi, ' ')
      .replace(/<header[\s\S]*?<\/header>/gi, ' ')
      .replace(/<footer[\s\S]*?<\/footer>/gi, ' ')
      .replace(/<\/(?:p|div|li|h[1-6]|tr)>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&nbsp;/g, ' ')
      .replace(/&quot;/g, '"')
      .replace(/&#39;|&apos;/g, "'");
  }

  if (!body || body.replace(/\s+/g, ' ').trim().length < 240) {
    const raw = await fetchTextWithTimeout(`https://r.jina.ai/${targetUrl}`, timeoutMs, 'text/plain');
    if (
      raw &&
      raw.length >= 120 &&
      !isBinaryOrPdfGarbage(raw) &&
      !/Just a moment|Access Denied|403 Forbidden|AbuseAlleviationError/i.test(raw.slice(0, 350))
    ) {
      const titleMatch = raw.match(/^Title:\s*(.+)$/m);
      title = (titleMatch?.[1] || getHostname(targetUrl) || targetUrl).trim();
      const markerIdx = raw.indexOf('Markdown Content:');
      body = (markerIdx >= 0 ? raw.slice(markerIdx + 17) : raw)
        .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
        .replace(/\[\s*\]\([^)]*?"([^"]+)"\s*\)/g, '$1')
        .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
        .replace(/^#{1,6}\s+/gm, '')
        .replace(/\*{2,}/g, ' ');
    }
  }

  if (!body || isBinaryOrPdfGarbage(body)) return null;

  const queryTerms = extractQueryKeywords(focusQuery);

  const paragraphs = body
    .split(/\n+/)
    .map((p) => p.replace(/\s+/g, ' ').replace(/^\s*[*•|]+\s*/, '').trim())
    .filter(
      (p) =>
        p.length >= 60 &&
        !isBinaryOrPdfGarbage(p) &&
        !/^(cookie|privacy|subscribe|sign in|log in|menu|skip to|copyright|all rights reserved|access denied|enable javascript|advertisement|stock market)/i.test(
          p
        ) &&
        !/\b(this site uses cookies|to learn more about cookies|accept all cookies|continue to navigate this website)\b/i.test(
          p
        ) &&
        !/^(?:[A-Z][a-z]+){3,}/.test(p)
    );

  if (paragraphs.length === 0) return null;

  const ranked = paragraphs
    .slice(0, 30)
    .map((p, idx) => {
      const low = p.toLowerCase();
      const hits = queryTerms.filter((t) => low.includes(t)).length;
      return { p, score: hits * 10 - idx * 0.25 };
    })
    .sort((a, b) => b.score - a.score);

  const joinedText = ranked
    .slice(0, maxSentences)
    .map((x) => x.p)
    .join('\n\n');
  let selectedText = joinedText.slice(0, 1200);
  if (joinedText.length > 1200) {
    const lastSpace = selectedText.lastIndexOf(' ');
    if (lastSpace > 800) {
      selectedText = `${selectedText.slice(0, lastSpace).replace(/[,;:\s]+$/, '')}...`;
    }
  }

  if (!selectedText.trim()) return null;
  return { title, extract: selectedText, url: targetUrl };
}

/**
 * Searches and cross-verifies answers across >10 distinct websites (Bing Web Search, Trusted Authorities
 * including gov.rw, bbc.com, igihe.com, worldbank.org, ur.ac.rw, Europe PMC, Google News RSS, and Wikipedia),
 * prioritizes domain diversity (11–15 distinct websites), and deeply reads up to 3 top authoritative pages.
 */
export async function verifyAcrossMultipleWebsites(
  searchQuery: string,
  options?: {
    lowBandwidth?: boolean;
    includeNews?: boolean;
    deepReadPages?: boolean;
  }
): Promise<MultiWebsiteVerificationResult> {
  const { lowBandwidth = false, includeNews = true, deepReadPages = true } = options || {};
  const cleanedQuery = expandKnownInstitutions(cleanSearchTermsForWeb(searchQuery));
  const isNewsQuery = /\b(news|latest|today|recent|update|breaking|amakuru|habari|actualit)\b/i.test(searchQuery);
  const isAgriOrScience =
    isPlantOrAgricultureQuery(searchQuery) ||
    isSchoolStudiesQuery(searchQuery) ||
    /\b(photosynthesis|chlorophyll|biology|cell|respiration|disease|virus|bacteria|infection|medicine|treatment|climate|soil|ecology|genetics|nutrition)\b/i.test(
      searchQuery
    );

  // Fire ONE r.jina.ai Bing search in parallel with direct JSON/XML/HTML portals (avoids r.jina.ai concurrency throttling)
  const [bingRes, wbRes, epmcRes, rwPortalRes, newsRes] = await Promise.allSettled([
    searchBingWebViaJina(`${cleanedQuery} -site:wikipedia.org`, 20),
    searchWorldBankApi(cleanedQuery),
    isAgriOrScience ? searchEuropePmcApi(cleanedQuery) : Promise.resolve([]),
    fetchDirectRwandaPortalHits(searchQuery),
    includeNews ? searchGoogleNewsRss(cleanedQuery, 10) : Promise.resolve([]),
  ]);

  const rawPool: WebSearchHit[] = [
    ...(bingRes.status === 'fulfilled' ? bingRes.value : []),
    ...(wbRes.status === 'fulfilled' ? wbRes.value : []),
    ...(epmcRes.status === 'fulfilled' ? epmcRes.value : []),
    ...(rwPortalRes.status === 'fulfilled' ? rwPortalRes.value : []),
    ...(newsRes.status === 'fulfilled'
      ? newsRes.value.map((h) => ({
          ...h,
          // Keep Google News headlines below full web articles unless the user explicitly asked for news
          score: isNewsQuery ? h.score + 10 : h.score - 28,
        }))
      : []),
  ];

  // Sequential authority-site fallback via r.jina.ai ONLY if open pool has < 10 non-Wikipedia hits
  const preNonWikiCount = rawPool.filter((h) => !h.domain.includes('wikipedia.org')).length;
  if (preNonWikiCount < 10) {
    const authExtra = await searchTrustedAuthorityWebsites(cleanedQuery).catch(() => []);
    rawPool.push(...authExtra);
  }

  // Merge duplicate canonical URLs and award consensus bonus when corroborated by multiple search providers
  const mergedMap = new Map<string, WebSearchHit>();
  const domainConsensus = new Map<string, Set<string>>();

  for (const hit of rawPool) {
    const canon = canonicalizeUrl(hit.url);
    if (!canon) continue;

    const engList = hit.engines || [];
    if (!domainConsensus.has(hit.domain)) {
      domainConsensus.set(hit.domain, new Set());
    }
    engList.forEach((e) => domainConsensus.get(hit.domain)!.add(e));

    const existing = mergedMap.get(canon);
    if (existing) {
      const mergedEngines = Array.from(new Set([...(existing.engines || []), ...engList]));
      const multiEngineBonus = (mergedEngines.length - 1) * 16;
      mergedMap.set(canon, {
        ...existing,
        snippet: hit.snippet.length > existing.snippet.length ? hit.snippet : existing.snippet,
        score: Math.max(existing.score, hit.score) + multiEngineBonus,
        engines: mergedEngines,
      });
    } else {
      mergedMap.set(canon, { ...hit, url: canon, engines: engList });
    }
  }

  const allRanked = Array.from(mergedMap.values())
    .map((h) => {
      const domainEngines = domainConsensus.get(h.domain)?.size || 1;
      return {
        ...h,
        score: h.score + (domainEngines > 1 ? 14 : 0),
      };
    })
    .sort((a, b) => b.score - a.score);

  const nonWikiRanked = allRanked.filter((h) => !h.domain.includes('wikipedia.org'));

  // Select 11–15 distinct non-Wikipedia root websites first
  const selected: WebSearchHit[] = [];
  const usedRootDomains = new Set<string>();
  const usedHosts = new Set<string>();
  const usedUrls = new Set<string>();
  let googleNewsCount = 0;

  for (const hit of nonWikiRanked) {
    if (selected.length >= MAX_VERIFICATION_WEBSITES) break;
    const isGoogleNewsUrl = hit.url.includes('news.google.com');
    if (isGoogleNewsUrl && googleNewsCount >= (isNewsQuery ? 2 : 1)) continue;

    const rootDom = getRootDomain(hit.domain) || hit.domain || hit.url;
    if (!usedRootDomains.has(rootDom)) {
      usedRootDomains.add(rootDom);
      usedHosts.add(hit.domain || rootDom);
      usedUrls.add(hit.url);
      if (isGoogleNewsUrl) googleNewsCount++;
      selected.push(hit);
    }
  }

  // Second pass: distinct non-Wikipedia subdomains if fewer than MAX_VERIFICATION_WEBSITES root domains matched
  if (selected.length < MAX_VERIFICATION_WEBSITES) {
    for (const hit of nonWikiRanked) {
      if (selected.length >= MAX_VERIFICATION_WEBSITES) break;
      const isGoogleNewsUrl = hit.url.includes('news.google.com');
      if (isGoogleNewsUrl && googleNewsCount >= (isNewsQuery ? 3 : 1)) continue;
      const hostKey = hit.domain || hit.url;
      if (!usedHosts.has(hostKey) && !usedUrls.has(hit.url)) {
        usedHosts.add(hostKey);
        usedUrls.add(hit.url);
        if (isGoogleNewsUrl) googleNewsCount++;
        selected.push(hit);
      }
    }
  }

  // Third pass: unique non-Wikipedia URLs if still < MAX_VERIFICATION_WEBSITES
  if (selected.length < MAX_VERIFICATION_WEBSITES) {
    for (const hit of nonWikiRanked) {
      if (selected.length >= MAX_VERIFICATION_WEBSITES) break;
      const isGoogleNewsUrl = hit.url.includes('news.google.com');
      if (isGoogleNewsUrl && googleNewsCount >= (isNewsQuery ? 3 : 1)) continue;
      if (!usedUrls.has(hit.url)) {
        usedUrls.add(hit.url);
        if (isGoogleNewsUrl) googleNewsCount++;
        selected.push(hit);
      }
    }
  }

  // Fallback ONLY if non-Wikipedia websites returned fewer than MIN_VERIFICATION_WEBSITES (11)
  if (selected.length < MIN_VERIFICATION_WEBSITES) {
    const wikiBackup = await searchWikipediaWebHits(searchQuery, 'en', 3);
    for (const w of wikiBackup) {
      if (selected.length >= MIN_VERIFICATION_WEBSITES) break;
      if (!usedUrls.has(w.url)) {
        usedRootDomains.add(getRootDomain(w.domain) || w.domain);
        usedUrls.add(w.url);
        selected.push(w);
      }
    }
  }

  // Deeply read up to 3 top distinct non-Wikipedia, non-Google-News websites in parallel
  const deepReads: DeepWebsiteRead[] = [];
  if (deepReadPages && !lowBandwidth && selected.length > 0) {
    const deepTargets = selected
      .filter(
        (h) =>
          !h.domain.includes('wikipedia.org') &&
          !h.url.includes('news.google.com') &&
          !/\.(pdf|docx?|xlsx?|pptx?|zip)(\?|$)/i.test(h.url) &&
          !/^PDF\b/i.test(h.title.trim())
      )
      .slice(0, 3);

    const extracted = await Promise.allSettled(
      deepTargets.map(async (target) => {
        const res = await readWebsiteExtract(target.url, searchQuery, 2, 2600);
        return res ? { ...res, domain: target.domain } : null;
      })
    );

    for (const item of extracted) {
      if (item.status === 'fulfilled' && item.value) {
        deepReads.push(item.value);
      }
    }
  }

  return {
    hits: selected,
    deepReads,
    distinctDomainsCount: usedRootDomains.size,
    verifiedDomains: Array.from(usedRootDomains),
  };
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
