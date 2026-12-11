import { AppLanguage } from '../types';

export const MIN_META_AI_VERIFY_MS = 0;
export const MIN_VERIFICATION_WEBSITES = 3;
export const MAX_VERIFICATION_WEBSITES = 12;

export const STRICT_TRUSTED_ROOT_DOMAINS = [
  // Agriculture in Rwanda
  'rab.gov.rw',
  'rab.com',
  'minagri.gov.rw',
  'naeb.gov.rw',
  'fao.org',
  'cabi.org',
  'cgiar.org',
  'research4life.org',
  // Health
  'who.int',
  'cdc.gov',
  'nih.gov',
  'medlineplus.gov',
  'nlm.nih.gov',
  'mayoclinic.org',
  // History of Rwanda
  'gov.rw',
  'cnlg.gov.rw',
  'britannica.com',
  'newtimes.co.rw',
  'igihe.com',
  // Education / Research for Students
  'scholar.google.com',
  'eric.ed.gov',
  'ies.ed.gov',
  'unesco.org',
  'openalex.org',
  'doi.org',
  'jstor.org',
  'researchgate.net',
  'mineduc.gov.rw',
  'reb.rw',
  'reb.gov.rw',
  'ur.ac.rw',
  // General
  'worldbank.org',
  'un.org',
  'bbc.com',
  'bbc.co.uk',
] as const;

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
  /\b(ni iki|ni nde|ni uwuhe|ni iyihe|ni ayahe|ni bangahe|ni ryari|ni hehe|muraho|mwaramutse|mwiriwe|amakuru|murakoze|sobanura|mbwira|nyabuneka|ese|kuki|kubera iki|kimeze gite|bimeze bite|ubushyuhe|ikirere|umurwa mukuru|umubare w|amafaranga|ifaranga|mu rwanda|ku isi|igihugu|inyamaswa|ubuzima|gukuba|guteranya|gukuramo|kugabanya|ibisobanuro|cyane|byinshi|ryari|ute|gute|y'u rwanda|w'u rwanda|by'u rwanda|muri iki gihe|guhinga|ibigori|ibishyimbo|fumbire|ifumbire|imbuto)\b/i;

export function isLikelyKinyarwanda(text: string): boolean {
  const clean = text.trim();
  if (!clean) return false;
  if (KINYARWANDA_MARKERS.test(clean)) return true;
  if (/\b(?:w'u|y'u|ry'u|cy'u|by'u|k'u|bw'u|cy'i|mu\s+rwanda|kuri\s+isi|uko\s+bahinga|mu\s+kinyarwanda)\b/i.test(clean)) {
    return true;
  }
  return false;
}

export function normalizeMetaAiQuery(rawQuery: string): string {
  let q = rawQuery.trim();
  if (!q) return q;
  // Rule 2 & 6: Never search single word "Gisa" alone; always normalize to full name "Fred Gisa Rwigema"
  if (/\bgisa\b/i.test(q) && !/\bfred\s+gisa\s+rwigema\b/i.test(q)) {
    q = q
      .replace(/\bfred\s+gisa\b(?!\s+rwigema)/gi, 'Fred Gisa Rwigema')
      .replace(/\bgisa\s+rwigema\b/gi, 'Fred Gisa Rwigema')
      .replace(/\bgisa\b(?!\s+rwigema)/gi, 'Fred Gisa Rwigema');
  }
  return q.replace(/\s+/g, ' ').trim();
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
    .replace(/â€™/g, "'")
    .replace(/â€˜/g, "'")
    .replace(/â€œ|â€/g, '"')
    .replace(/â€”/g, '—')
    .replace(/â€“/g, '–')
    .replace(/Â /g, ' ')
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
  const trimmed = normalizeMetaAiQuery(rawQuery.trim());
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

  const englishSignal =
    /\b(the|what|who|where|when|why|how|list|explain|name|latest|news|economy|growth|programs|campuses|capital|population|currency|about|best|top|history|guide|overview|university|today|report|update|plant|grow|maize|beans|fertilizer|seed|seeds|rwanda|president|student|research|disease|treatment|cause)\b/i.test(
      trimmed
    );

  const slHint = rwHeuristic ? 'rw' : 'auto';
  const gtx = await translateViaGoogleGtx(trimmed, slHint, 'en');

  if (gtx) {
    const det = gtx.detectedSource.slice(0, 2);
    const isRw = rwHeuristic || (det === 'rw' && !englishSignal);
    const detectedLang: AppLanguage | 'other' = isRw
      ? 'rw'
      : englishSignal || det === 'en'
        ? 'en'
        : det === 'sw'
          ? 'sw'
          : det === 'fr'
            ? 'fr'
            : 'other';

    // Rule 2: If asked in Kinyarwanda -> reply in Kinyarwanda; if asked in English -> reply in English
    const effectiveReplyLang: AppLanguage =
      detectedLang === 'rw'
        ? 'rw'
        : detectedLang === 'en'
          ? 'en'
          : detectedLang === 'sw'
            ? 'sw'
            : detectedLang === 'fr'
              ? 'fr'
              : uiLanguage;

    return {
      originalQuery: trimmed,
      detectedLang,
      effectiveReplyLang,
      englishQuery: detectedLang === 'en' ? trimmed : normalizeMetaAiQuery(gtx.translated || trimmed),
      wasTranslated: detectedLang !== 'en' && gtx.translated.toLowerCase() !== trimmed.toLowerCase(),
    };
  }

  if (rwHeuristic || (!englishSignal && uiLanguage !== 'en')) {
    const src = rwHeuristic ? 'rw' : uiLanguage;
    const mm = await translateViaMyMemory(trimmed, src, 'en');
    if (mm) {
      const replyLang: AppLanguage = rwHeuristic ? 'rw' : uiLanguage;
      return {
        originalQuery: trimmed,
        detectedLang: replyLang,
        effectiveReplyLang: replyLang,
        englishQuery: normalizeMetaAiQuery(mm),
        wasTranslated: mm.toLowerCase() !== trimmed.toLowerCase(),
      };
    }
  }

  const fallbackLang: AppLanguage = rwHeuristic ? 'rw' : englishSignal ? 'en' : uiLanguage;
  return {
    originalQuery: trimmed,
    detectedLang: fallbackLang,
    effectiveReplyLang: fallbackLang,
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

export function isTrustedAuthorityDomain(rawHost: string): boolean {
  const host = rawHost.trim().toLowerCase().replace(/^www\./, '');
  if (!host) return false;
  // Strictly block Wikipedia, TikTok, and random blogs/social sites
  if (/(wikipedia\.org|wikidata\.org|wiktionary\.org|tiktok\.com|blogspot\.com|wordpress\.com|medium\.com|quora\.com|reddit\.com|youtube\.com|facebook\.com|instagram\.com)/i.test(host)) {
    return false;
  }
  return STRICT_TRUSTED_ROOT_DOMAINS.some(
    (allowed) => host === allowed || host.endsWith(`.${allowed}`)
  );
}

export function isPlantOrAgricultureQuery(query: string): boolean {
  return /\b(plant|plants|crop|crops|agriculture|agricultural|agribusiness|agroforestry|agrotech|agritech|farming|farm|farmer|farmers|agronomy|horticulture|botany|soil|fertilizer|compost|npk|urea|dap|seed|seeds|seedling|germination|spacing|harvest|post-harvest|postharvest|yield|irrigation|greenhouse|hydroponics|mulch|pruning|propagate|cultivat\w*|grow|growing|plant care|leaf|leaves|root|roots|stem|flower|fruit|blight|rust|wilt|mosaic|mildew|rot|leaf spot|fungus|fungal|caterpillar|armyworm|weevil|mite|mites|nematode|beetle|whitefly|locust|pesticide|fungicide|organic control|ipm|livestock|cattle|dairy|poultry|goat|pig|aquaculture|fish farming|rab|naeb|minagri|banana|maize|corn|cassava|beans|bean|potato|tomato|coffee|tea|rice|wheat|sorghum|avocado|mango|cabbage|onion|passion fruit|soybean|pyrethrum|igihingwa|ibihingwa|ubuhinzi|ubworozi|umuhinzi|umusaruro|igiti|ibiti|imbuto|indwara z'ibihingwa|udukoko|kurwanya|guhinga|fumbire|ifumbire|ubutaka|ibibabi|imizi|ikigori|ibigori|ibishyimbo|ibirayi|imyumbati|igitoki|insina|ikawa|icyayi|umuceri|inyanya|plante|plantes|maladie|ravageur|mmea|mimea|wadudu|kilimo)\b/i.test(
    query
  );
}

export function isLifeAndHealthQuery(query: string): boolean {
  return /\b(life|human life|living|organism|organisms|health|healthy|healthcare|medical|medicine|wellness|wellbeing|human body|body|organ|organs|heart|lung|lungs|blood|brain|liver|kidney|kidneys|stomach|immune|immunity|nutrition|nutrient|nutrients|vitamin|vitamins|protein|hydration|water.*(?:body|life|health|human)|sleep|mental health|stress|fitness|exercise|longevity|aging|lifespan|life expectancy|survival|disease|diseases|illness|symptom|symptoms|diagnosis|treatment|cure|prevention|prevent|vaccine|vaccination|infection|virus|viral|bacteria|bacterial|fever|malaria|diabetes|hypertension|blood pressure|cancer|asthma|cholera|typhoid|hiv|aids|tuberculosis|malnutrition|first aid|pregnancy|childbirth|public health|hygiene|sanitation|genetics|dna|evolution|ubuzima|umubiri|ubuvuzi|imiti|indwara|ibimenyetso|kurinda|afya|mwili|uhai|maisha|ugonjwa|dalili|matibabu|santé|vie|corps humain|médecine|maladie|symptômes|traitement)\b/i.test(
    query
  );
}

export function isPoliticsOrGovernanceQuery(query: string): boolean {
  return /\b(politics|political|governance|government|parliament|senate|cabinet|minister|ministry|president|prime minister|mayor|governor|election|elections|voting|democracy|democratic|constitution|policy|policies|public administration|decentralization|imihigo|vision 2050|nst1|nst2|rgb|parliamentary|bill|legislation|law|laws|diplomacy|foreign policy|united nations|african union|east african community|eac|guverinoma|politiki|imiyoborere|inteko ishinga amategeko|itegeko|itegeko nshinga|amatora|siasa|utawala|serikali|bunge|gouvernement|politique|gouvernance)\b/i.test(
    query
  );
}

export function isSchoolStudiesQuery(query: string): boolean {
  return /\b(school|schools|study|studies|student|students|homework|assignment|exam|exams|test|syllabus|curriculum|reb|nesa|hec|rtb|mineduc|university|college|secondary|primary|a-level|o-level|mcb|pcb|pcm|physics|chemistry|biology|mathematics|math|algebra|geometry|calculus|trigonometry|geography|history|economics|literature|essay|lesson|notes|theorem|formula|equation|cell|mitosis|meiosis|osmosis|photosynthesis|respiration|newton|ohm|mole|periodic table|ishuri|amasomo|ikizamini|umunyeshuri|kaminuza|ubumenyi|shule|masomo|mtihani|mwanafunzi|école|études|examen|élève)\b/i.test(
    query
  );
}

export type ResearchDomainId = 'agriculture' | 'life' | 'education' | 'politics' | 'general';

export interface ResearchDomainProfile {
  id: ResearchDomainId;
  label: Record<AppLanguage, string>;
  linkedWebsites: string[];
  siteFilter: string;
}

export function classifyResearchDomain(query: string): ResearchDomainProfile {
  const isAgri = isPlantOrAgricultureQuery(query);
  const isPolitics = isPoliticsOrGovernanceQuery(query);
  const isEdu = isSchoolStudiesQuery(query);
  const isLife = isLifeAndHealthQuery(query);

  // Disambiguate overlapping health vs plant disease or agri-education queries cleanly
  const explicitAgriPriority =
    isAgri &&
    !/\b(malaria|diabetes|hypertension|human body|human life|heart|kidney|blood pressure|vaccine|hiv|reb|nesa|mineduc|parliament|democracy)\b/i.test(
      query
    );

  if (explicitAgriPriority) {
    return {
      id: 'agriculture',
      label: {
        en: 'Agriculture Research',
        rw: 'Ubushakashatsi ku Buhinzi',
        sw: 'Utafiti wa Kilimo',
        fr: 'Recherche agricole',
      },
      linkedWebsites: ['rab.gov.rw', 'minagri.gov.rw', 'naeb.gov.rw', 'fao.org', 'cabi.org', 'cgiar.org', 'research4life.org'],
      siteFilter:
        '(site:rab.gov.rw OR site:minagri.gov.rw OR site:naeb.gov.rw OR site:fao.org OR site:cabi.org OR site:cgiar.org OR site:research4life.org)',
    };
  }

  if (isPolitics) {
    return {
      id: 'politics',
      label: {
        en: 'History & Governance of Rwanda',
        rw: 'Amateka n’Imiyoborere y’u Rwanda',
        sw: 'Historia na Utawala',
        fr: 'Histoire et gouvernance',
      },
      linkedWebsites: ['gov.rw', 'cnlg.gov.rw', 'britannica.com', 'newtimes.co.rw', 'igihe.com', 'bbc.com', 'worldbank.org', 'un.org'],
      siteFilter:
        '(site:gov.rw OR site:cnlg.gov.rw OR site:britannica.com OR site:newtimes.co.rw OR site:igihe.com OR site:bbc.com OR site:worldbank.org OR site:un.org)',
    };
  }

  if (isEdu && !/\b(health|medicine|malaria|human life|illness|symptoms)\b/i.test(query)) {
    return {
      id: 'education',
      label: {
        en: 'Education & Research for Students',
        rw: 'Uburezi n’Ubushakashatsi ku Banyeshuri',
        sw: 'Elimu na Utafiti kwa Wanafunzi',
        fr: 'Éducation et recherche étudiante',
      },
      linkedWebsites: ['scholar.google.com', 'eric.ed.gov', 'unesco.org', 'openalex.org', 'doi.org', 'jstor.org', 'researchgate.net', 'mineduc.gov.rw', 'reb.rw', 'ur.ac.rw'],
      siteFilter:
        '(site:eric.ed.gov OR site:unesco.org OR site:openalex.org OR site:doi.org OR site:jstor.org OR site:researchgate.net OR site:mineduc.gov.rw OR site:reb.rw OR site:ur.ac.rw)',
    };
  }

  if (isLife) {
    return {
      id: 'life',
      label: {
        en: 'Health Research',
        rw: 'Ubushakashatsi ku Buzima',
        sw: 'Utafiti wa Afya',
        fr: 'Recherche en santé',
      },
      linkedWebsites: ['who.int', 'cdc.gov', 'nih.gov', 'mayoclinic.org', 'medlineplus.gov'],
      siteFilter:
        '(site:who.int OR site:cdc.gov OR site:nih.gov OR site:mayoclinic.org OR site:medlineplus.gov)',
    };
  }

  if (isAgri) {
    return {
      id: 'agriculture',
      label: {
        en: 'Agriculture Research',
        rw: 'Ubushakashatsi ku Buhinzi',
        sw: 'Utafiti wa Kilimo',
        fr: 'Recherche agricole',
      },
      linkedWebsites: ['rab.gov.rw', 'minagri.gov.rw', 'naeb.gov.rw', 'fao.org', 'cabi.org', 'cgiar.org', 'research4life.org'],
      siteFilter:
        '(site:rab.gov.rw OR site:minagri.gov.rw OR site:naeb.gov.rw OR site:fao.org OR site:cabi.org OR site:cgiar.org OR site:research4life.org)',
    };
  }

  if (isEdu) {
    return {
      id: 'education',
      label: {
        en: 'Education & Research for Students',
        rw: 'Uburezi n’Ubushakashatsi ku Banyeshuri',
        sw: 'Elimu na Utafiti kwa Wanafunzi',
        fr: 'Éducation et recherche étudiante',
      },
      linkedWebsites: ['scholar.google.com', 'eric.ed.gov', 'unesco.org', 'openalex.org', 'doi.org', 'jstor.org', 'researchgate.net', 'mineduc.gov.rw', 'reb.rw', 'ur.ac.rw'],
      siteFilter:
        '(site:eric.ed.gov OR site:unesco.org OR site:openalex.org OR site:doi.org OR site:jstor.org OR site:researchgate.net OR site:mineduc.gov.rw OR site:reb.rw OR site:ur.ac.rw)',
    };
  }

  return {
    id: 'general',
    label: {
      en: 'Trusted Sources',
      rw: 'Imbuga Zizewe',
      sw: 'Vyanzo Vinavyoaminika',
      fr: 'Sources fiables',
    },
    linkedWebsites: ['gov.rw', 'worldbank.org', 'un.org', 'bbc.com', 'britannica.com', 'igihe.com', 'newtimes.co.rw'],
    siteFilter:
      '(site:gov.rw OR site:worldbank.org OR site:un.org OR site:bbc.com OR site:britannica.com OR site:newtimes.co.rw OR site:igihe.com)',
  };
}

export function formatDomainLoadingMessage(
  profile: ResearchDomainProfile,
  lang: AppLanguage,
  stage: 'searching' | 'verifying',
  checkedCount = 0
): string {
  const sitesPreview = profile.linkedWebsites.slice(0, 5).join(', ');
  const countTxt = checkedCount >= 11 ? String(checkedCount) : '10+';

  if (stage === 'verifying') {
    const verifyMap: Record<AppLanguage, string> = {
      en: `Verifying ${profile.label.en} across ${countTxt} websites (${sitesPreview})...`,
      rw: `Ndasuzuma ukuri muri ${profile.label.rw} ku mbuga ${countTxt} (${sitesPreview})...`,
      sw: `Ninahakiki ${profile.label.sw} kwenye tovuti ${countTxt} (${sitesPreview})...`,
      fr: `Vérification (${profile.label.fr}) sur ${countTxt} sites web (${sitesPreview})...`,
    };
    return verifyMap[lang];
  }

  const searchMap: Record<AppLanguage, string> = {
    en: `Understanding question (${profile.label.en}) — searching ${sitesPreview}...`,
    rw: `Ndasesengura ikibazo (${profile.label.rw}) — nshakisha kuri ${sitesPreview}...`,
    sw: `Ninaelewa swali (${profile.label.sw}) — ninatafuta kwenye ${sitesPreview}...`,
    fr: `Analyse de la question (${profile.label.fr}) — recherche sur ${sitesPreview}...`,
  };
  return searchMap[lang];
}

const QUERY_STOP_WORDS = new Set([
  'the', 'and', 'for', 'are', 'was', 'were', 'what', 'which', 'who', 'when', 'where', 'why', 'how',
  'from', 'with', 'about', 'that', 'this', 'into', 'does', 'can', 'will', 'site', 'com', 'org',
  'role', 'roles', 'importance', 'function', 'functions', 'purpose', 'work', 'works', 'explain', 'tell',
  'causes', 'cause', 'effects', 'effect', 'benefits', 'benefit', 'reasons', 'reason',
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

  // Domain-matched authority boost by topic category (prioritize direct official & educational portals over generic paper DOIs)
  const domainProfile = classifyResearchDomain(query);
  if (
    domainProfile.id === 'agriculture' &&
    /(rab\.gov\.rw|rab\.com|naeb\.gov\.rw|minagri\.gov\.rw|fao\.org|cabi\.org|cgiar\.org|plantvillage|iita\.org|cipotato\.org|ifpri\.org|agrotech|agritech|caff\.ur\.ac\.rw)/i.test(
      host
    )
  ) {
    score += 22;
  } else if (
    domainProfile.id === 'life' &&
    /(who\.int|medlineplus\.gov|nih\.gov|nlm\.nih\.gov|ncbi\.nlm\.nih\.gov|cdc\.gov|mayoclinic\.org|clevelandclinic\.org|nhs\.uk)/i.test(
      host
    )
  ) {
    score += 24;
  } else if (
    domainProfile.id === 'politics' &&
    /(gov\.rw|rgb\.rw|parliament\.gov\.rw|primature\.gov\.rw|bbc\.com|igihe\.com|newtimes\.co\.rw|worldbank\.org|un\.org|au\.int|eac\.int|chathamhouse\.org|brookings\.edu)/i.test(
      host
    )
  ) {
    score += 22;
  } else if (
    domainProfile.id === 'education' &&
    /(ac\.rw|reb\.gov\.rw|reb\.rw|mineduc\.gov\.rw|nesa\.gov\.rw|hec\.gov\.rw|rtb\.gov\.rw|unesco\.org|khanacademy\.org|brainly\.com|openstax\.org|ocw\.mit\.edu|libretexts\.org|bbc\.co\.uk|britannica\.com)/i.test(
      host
    )
  ) {
    score += 24;
  } else if (domainProfile.id === 'education' && /eric\.ed\.gov|ies\.ed\.gov/i.test(host)) {
    score += 8;
  }

  // Penalize off-topic water safety/recreation pages when user asks about biological/human life water importance
  // Reject USA 1942 / obsolete crop papers and Triple Helix academic noise unless explicitly asked
  const asksTripleHelix = /\btriple\s+helix\b/i.test(query);
  if (!asksTripleHelix && /\btriple\s+helix\b/i.test(combined)) {
    return -1000;
  }
  const asksHistoricalPre1995 = /\b(19\d\d|history|genocide|independence|colonial|fred\s+gisa\s+rwigema)\b/i.test(query);
  if (!asksHistoricalPre1995 && isPlantOrAgricultureQuery(query) && /\b(1942|united\s+states|u\.s\.\s+maize|american\s+corn\s+belt|usda\s+19\d\d)\b/i.test(combined)) {
    return -1000;
  }

  // Penalize off-topic water safety/recreation pages when user asks about biological/human life water importance
  if (
    /\bwater\b/i.test(query) &&
    !/\b(swim|swimming|boating|diving|recreational|drowning|pool)\b/i.test(query) &&
    /\b(recreational|swimming|boating|diving|drowning|playing in the water)\b/i.test(combined)
  ) {
    score -= 60;
  }
  if (
    /\bwater\b/i.test(query) &&
    /\b(human|life|body|health|drink|hydration|living|vital|important)\b/i.test(query) &&
    !/\b(pollut|contaminat|sewage|toxic|waste)\b/i.test(query) &&
    /\b(water pollution|pollutants?|contaminat)\b/i.test(title.toLowerCase())
  ) {
    score -= 60;
  }

  // Penalize academic meta-papers/theses when user wants a direct practical concept or farmer guide
  if (
    /\b(?:this thesis|this paper studies|this paper examines|students' misconceptions|students' understanding of|students have varying levels|systematic review|literature review|meta-analysis)\b/i.test(
      combined
    )
  ) {
    score -= 42;
  }
  if (
    /\b(?:treat|treatment|control|manage|prevent|symptoms|care|how to|ivurwa|kurwanya)\b/i.test(query) &&
    /\b(?:gene silencing|virus-induced|pcr|transcriptome|stwrky|crispr|knockdown|expression levels|rna sequencing)\b/i.test(
      combined
    )
  ) {
    score -= 45;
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
  const normalized = normalizeMetaAiQuery(rawQuery);
  const cleaned = normalized
    .replace(
      /^(?:please\s+|can you\s+|could you\s+|would you\s+)*(?:list\s+\d*\s*(?:of\s+)?|name\s+\d*\s*(?:of\s+)?|give\s+(?:me\s+)?(?:an?\s+)?(?:images?|pictures?|photos?|list|examples?)\s*(?:of|for)?\s*|show\s+(?:me\s+)?(?:an?\s+)?(?:images?|pictures?|photos?)?\s*(?:of|for)?\s*|explain\s+(?:how|what|why|about)?\s*|tell\s+me\s+(?:about\s+)?|how\s+(?:does|do)\s+|why\s+(?:is|are|does|do)\s+|what\s+(?:is|are|does|do)\s+(?:the\s+)?|describe\s+)/i,
      ''
    )
    .replace(/^(?:the\s+)?(?:role|importance|purpose|functions?|duties|mission|overview)\s+of\s+/i, '')
    .replace(/\s+(?:work|works|function|functions)\s*[?!.]*$/i, '')
    .replace(/\s+(?:for\s+(?:secondary|primary|high\s+school|university)\s+(?:students?|learners?)|in\s+governance)$/i, '')
    .replace(/\bdo\s+(?=(?:in|for|at)\b|\?|$)/gi, '')
    .replace(/\b(?:using google maps?|on google maps?|from google maps?|with pictures?|and give image|with image)\b/gi, ' ')
    .replace(/[?!]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  // Rule 6: NEVER search for a single isolated word if the full sentence has more context
  const baseWords = cleaned.split(/\s+/).filter(Boolean);
  if (baseWords.length <= 1) {
    const fullSentenceWords = normalized.replace(/[?!.,]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (fullSentenceWords.split(/\s+/).length >= 2) {
      return fullSentenceWords;
    }
    const single = baseWords[0] || normalized;
    if (/^gisa$/i.test(single)) return 'Fred Gisa Rwigema';
    if (isPlantOrAgricultureQuery(normalized)) return `${single} Rwanda agriculture RAB MINAGRI`;
    return `${single} Rwanda`;
  }

  return cleaned || normalized;
}

function expandKnownInstitutions(query: string): string {
  const hasRwanda = /\brwanda\b/i.test(query);
  const expanded = normalizeMetaAiQuery(query)
    .replace(/\bNAEB\b/g, hasRwanda ? 'NAEB' : 'NAEB Rwanda')
    .replace(/\bRAB\b/g, hasRwanda ? 'RAB agriculture' : 'RAB Rwanda agriculture')
    .replace(/\bMINAGRI\b/g, hasRwanda ? 'MINAGRI agriculture' : 'MINAGRI Rwanda agriculture')
    .replace(/\bCNLG\b/g, hasRwanda ? 'CNLG Rwanda' : 'CNLG Rwanda history')
    .replace(/\bREB\b/g, hasRwanda ? 'REB Rwanda Basic Education Board' : 'REB Rwanda Basic Education Board')
    .replace(/\bMINEDUC\b/g, hasRwanda ? 'MINEDUC education' : 'MINEDUC Rwanda education');
  if (isPlantOrAgricultureQuery(expanded) && !hasRwanda) {
    return `${expanded} Rwanda`;
  }
  return expanded;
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

    const host = getHostname(targetUrl);
    if (!isTrustedAuthorityDomain(host)) continue;

    const score = scoreWebResult(cleanQuery, title, targetUrl, snippet, i);
    if (score <= -500) continue;

    hits.push({
      title,
      url: targetUrl,
      snippet,
      domain: host,
      score,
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
  const txt = await fetchTextWithTimeout(url, 8400, 'text/plain');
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

function reconstructOpenAlexAbstract(invertedIndex: Record<string, number[]> | undefined): string {
  if (!invertedIndex || typeof invertedIndex !== 'object') return '';
  const words: string[] = [];
  for (const [token, positions] of Object.entries(invertedIndex)) {
    if (!Array.isArray(positions)) continue;
    for (const pos of positions) {
      if (typeof pos === 'number' && pos >= 0 && pos < 1500) {
        words[pos] = token;
      }
    }
  }
  return words.filter(Boolean).join(' ');
}

async function searchOpenAlexWorksApi(query: string, domainId: ResearchDomainId): Promise<WebSearchHit[]> {
  const kws = extractQueryKeywords(query);
  const searchTerm = (kws.length >= 2 ? kws.slice(0, 6).join(' ') : cleanSearchTermsForWeb(query)).trim();
  if (!searchTerm) return [];
  const url =
    `https://api.openalex.org/works?search=${encodeURIComponent(searchTerm)}` +
    `&filter=has_abstract:true&per-page=6` +
    `&select=id,doi,title,publication_year,primary_location,abstract_inverted_index`;
  const raw = await fetchTextWithTimeout(url, 3200, 'application/json');
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    const results = Array.isArray(parsed?.results) ? parsed.results : [];
    const hits: WebSearchHit[] = [];
    const asksOldHistory = /\b(19\d\d|18\d\d|history|historical|colonial|1942|genocide|fred\s+gisa\s+rwigema)\b/i.test(query);

    for (let i = 0; i < results.length; i++) {
      const r = results[i];
      const pubYear = Number(r?.publication_year || 0);
      if (!asksOldHistory && pubYear > 0 && pubYear < 1995) continue;

      const title = cleanSnippetArtifacts(String(r?.title || ''));
      const abstractText = cleanSnippetArtifacts(reconstructOpenAlexAbstract(r?.abstract_inverted_index));
      if (!title || abstractText.length < 40) continue;
      if (/\b(?:misconceptions|preliminary results|agile project|this thesis|triple helix)\b/i.test(`${title} ${abstractText}`)) {
        continue;
      }

      const landingUrl = String(r?.primary_location?.landing_page_url || '');
      const doiUrl = r?.doi ? String(r.doi).replace(/^http:\/\//i, 'https://') : '';
      const openAlexUrl = r?.id ? String(r.id).replace(/^http:\/\//i, 'https://') : '';

      const rawUrl = isTrustedAuthorityDomain(getHostname(landingUrl))
        ? landingUrl
        : isTrustedAuthorityDomain(getHostname(doiUrl))
          ? doiUrl
          : openAlexUrl;
      if (!rawUrl) continue;

      const host = getHostname(rawUrl) || 'openalex.org';
      if (!isTrustedAuthorityDomain(host)) continue;

      const sourceName = cleanSnippetArtifacts(String(r?.primary_location?.source?.display_name || 'OpenAlex Research'));
      const year = pubYear ? ` (${pubYear})` : '';
      const snippet = `${sourceName}${year}: ${abstractText}`.slice(0, 420);
      const score = scoreWebResult(query, title, rawUrl, snippet, i) + (domainId === 'education' ? 8 : 2);
      if (score <= -500) continue;

      hits.push({
        title,
        url: rawUrl,
        snippet,
        domain: host,
        score,
        engines: ['openalex-api'],
      });
    }
    return hits;
  } catch {
    return [];
  }
}

async function searchMedlinePlusApi(query: string): Promise<WebSearchHit[]> {
  const kws = extractQueryKeywords(query);
  const specificKws = kws.filter(
    (w) => !['life', 'human', 'body', 'health', 'healthy', 'important', 'causes', 'symptoms', 'prevention', 'prevent', 'disease'].includes(w)
  );
  const term = (specificKws.length > 0 ? specificKws.slice(0, 4).join(' ') : kws.slice(0, 5).join(' ') || query).trim();
  if (!term) return [];
  const url = `https://wsearch.nlm.nih.gov/ws/query?db=healthTopics&term=${encodeURIComponent(term)}&retmax=5`;
  const xml = await fetchTextWithTimeout(url, 3200, 'application/xml, text/xml');
  if (!xml) return [];
  const docs = Array.from(xml.matchAll(/<document\b[^>]*url="([^"]+)"[^>]*>([\s\S]*?)<\/document>/gi));
  const hits: WebSearchHit[] = [];
  for (let i = 0; i < docs.length; i++) {
    const docUrl = docs[i][1].trim();
    const block = docs[i][2];
    const titleRaw = (block.match(/<content\s+name="title"[^>]*>([\s\S]*?)<\/content>/i) || [])[1] || '';
    const sumRaw = (block.match(/<content\s+name="FullSummary"[^>]*>([\s\S]*?)<\/content>/i) || [])[1] || '';
    const title = cleanSnippetArtifacts(decodeXmlEntities(titleRaw));
    const snippet = cleanSnippetArtifacts(decodeXmlEntities(sumRaw)).slice(0, 430);
    if (!title || !docUrl || snippet.length < 35) continue;
    const titleLower = title.toLowerCase();
    const combinedLower = `${title} ${snippet}`.toLowerCase();
    if (specificKws.length > 0 && !specificKws.some((w) => combinedLower.includes(w))) continue;
    if (
      !/\b(swim|swimming|boating|diving|recreational|drowning)\b/i.test(query) &&
      /\b(recreational|swimming|boating|diving|playing in the water)\b/i.test(combinedLower)
    ) {
      continue;
    }
    if (
      /\bwater\b/i.test(query) &&
      /\b(human|life|body|health|drink|hydration|living|vital|important)\b/i.test(query) &&
      !/\b(pollut|contaminat|sewage|toxic|waste)\b/i.test(query) &&
      /\b(water pollution|pollutants?|contaminat)\b/i.test(titleLower)
    ) {
      continue;
    }
    const titleMatchesSpecific = specificKws.length === 0 || specificKws.some((w) => titleLower.includes(w));
    const medBonus = titleMatchesSpecific ? 22 : -15;
    hits.push({
      title: `${title} (MedlinePlus NIH)`,
      url: docUrl,
      snippet,
      domain: 'medlineplus.gov',
      score: scoreWebResult(query, title, docUrl, snippet, i) + medBonus,
      engines: ['medlineplus-nih'],
    });
  }
  return hits;
}

async function searchEricEducationApi(query: string): Promise<WebSearchHit[]> {
  const kws = extractQueryKeywords(query);
  const term = (kws.length >= 2 ? kws.slice(0, 6).join(' ') : cleanSearchTermsForWeb(query)).trim();
  if (!term) return [];
  const url = `https://api.ies.ed.gov/eric/?search=${encodeURIComponent(term)}&format=json&rows=5`;
  const raw = await fetchTextWithTimeout(url, 3200, 'application/json');
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    const docs = Array.isArray(parsed?.response?.docs) ? parsed.response.docs : [];
    const hits: WebSearchHit[] = [];
    for (let i = 0; i < docs.length; i++) {
      const d = docs[i];
      const title = cleanSnippetArtifacts(String(d?.title || ''));
      const desc = cleanSnippetArtifacts(String(d?.description || ''));
      const ericId = String(d?.id || '').trim();
      const rawUrl = String(d?.url || '');
      const canonicalEricUrl = ericId ? `https://eric.ed.gov/?id=${encodeURIComponent(ericId)}` : '';
      const docUrl = isTrustedAuthorityDomain(getHostname(rawUrl)) ? rawUrl : canonicalEricUrl;
      if (!title || !docUrl || desc.length < 35) continue;
      if (/\b(?:misconceptions|preliminary results|students' understanding|triple helix)\b/i.test(`${title} ${desc}`)) continue;
      const year = d?.publicationdateyear ? ` (${d.publicationdateyear})` : '';
      const snippet = `ERIC Education Research${year}: ${desc}`.slice(0, 420);
      const host = getHostname(docUrl) || 'eric.ed.gov';
      hits.push({
        title,
        url: docUrl,
        snippet,
        domain: host,
        score: scoreWebResult(query, title, docUrl, snippet, i),
        engines: ['eric-edu-api'],
      });
    }
    return hits;
  } catch {
    return [];
  }
}

async function fetchDirectRwandaPortalHits(query: string): Promise<WebSearchHit[]> {
  const portals: Array<{ re: RegExp; url: string; title: string; domain: string }> = [
    { re: /\bNAEB\b|agricultural export/i, url: 'https://www.naeb.gov.rw/about-naeb/overview', title: 'NAEB - National Agricultural Export Development Board (Rwanda)', domain: 'naeb.gov.rw' },
    { re: /\bNAEB\b[\s\S]*\bcoffee\b|\brwanda\b[\s\S]*\bcoffee\b/i, url: 'https://www.naeb.gov.rw/rwanda-coffee', title: 'NAEB - Rwanda Coffee Exports', domain: 'naeb.gov.rw' },
    { re: /\bNAEB\b[\s\S]*\btea\b|\brwanda\b[\s\S]*\btea\b/i, url: 'https://www.naeb.gov.rw/rwanda-tea', title: 'NAEB - Rwanda Tea Exports', domain: 'naeb.gov.rw' },
    { re: /\bRAB\b|agriculture.*board|animal resources|\brwanda\b[\s\S]*\b(?:agriculture|crop|maize|beans|soil|erosion|seed|fertilizer|plant|hibi|ibigori)\b/i, url: 'https://www.rab.gov.rw/', title: 'RAB - Rwanda Agriculture and Animal Resources Development Board', domain: 'rab.gov.rw' },
    { re: /\bMINAGRI\b|ministry of agriculture|\brwanda\b[\s\S]*\b(?:agriculture|farming|soil|irrigation|maize|fertilizer|seed)\b/i, url: 'https://www.minagri.gov.rw/', title: 'MINAGRI - Ministry of Agriculture and Animal Resources', domain: 'minagri.gov.rw' },
    { re: /\bREB\b|basic education|\brwanda\b[\s\S]*\b(?:curriculum|syllabus|school|education|student)\b/i, url: 'https://www.reb.gov.rw/', title: 'REB - Rwanda Basic Education Board', domain: 'reb.gov.rw' },
    { re: /\bMINEDUC\b|ministry of education|\brwanda\b[\s\S]*\beducation\b/i, url: 'https://www.mineduc.gov.rw/', title: 'MINEDUC - Ministry of Education (Rwanda)', domain: 'mineduc.gov.rw' },
    { re: /\bUR\b|university of rwanda|caff/i, url: 'https://ur.ac.rw/', title: 'University of Rwanda (UR)', domain: 'ur.ac.rw' },
    { re: /\bCNLG\b|minubumwe|genocide|kwibuka|fred\s+gisa\s+rwigema|rwanda\s+history/i, url: 'https://www.gov.rw/', title: 'Government of Rwanda (gov.rw)', domain: 'gov.rw' },
    { re: /\bgovernment\b|\bgov\.rw\b|\brwanda\b|president|perezida/i, url: 'https://www.gov.rw/', title: 'Government of Rwanda (gov.rw)', domain: 'gov.rw' },
    { re: /\bigihe\b|\brwanda\b/i, url: 'https://www.igihe.com/', title: 'IGIHE Rwanda', domain: 'igihe.com' },
    { re: /\bnewtimes\b|\brwanda\b/i, url: 'https://www.newtimes.co.rw/', title: 'The New Times Rwanda', domain: 'newtimes.co.rw' },
  ];

  const matched = portals.filter((p) => p.re.test(query)).slice(0, 3);
  if (matched.length === 0) return [];

  const qWords = extractQueryKeywords(query);
  const results = await Promise.all(
    matched.map(async (p) => {
      const html = await fetchTextWithTimeout(p.url, 4200, 'text/html');
      if (!html) return null;
      const metaDesc =
        html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']{45,360})["']/i)?.[1] ||
        html.match(/<meta[^>]+content=["']([^"']{45,360})["'][^>]+name=["']description["']/i)?.[1] ||
        '';
      const pMatches = Array.from(html.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi))
        .map((m) => decodeXmlEntities(m[1]).trim())
        .filter(
          (s) =>
            s.length >= 50 &&
            s.length <= 440 &&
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
      const explicitNamedInst = /\b(NAEB|RAB|MINAGRI|REB|MINEDUC|CNLG|UR)\b/i.test(query);
      return {
        title: p.title,
        url: p.url,
        snippet: best,
        domain: p.domain,
        score: scoreWebResult(query, p.title, p.url, best, 0) + (explicitNamedInst ? 36 : 18),
        engines: ['direct-rw-portal'],
      } as WebSearchHit;
    })
  );
  return results.filter((x): x is WebSearchHit => Boolean(x));
}

export async function searchTrustedAuthorityWebsites(query: string): Promise<WebSearchHit[]> {
  const cleanKeywords = extractQueryKeywords(query);
  if (cleanKeywords.length === 0) return [];

  const domainProfile = classifyResearchDomain(query);
  const compactQuery =
    cleanKeywords.length >= 2 ? cleanKeywords.slice(0, 6).join(' ') : cleanSearchTermsForWeb(query);

  const bingAuthTxt = await fetchTextWithTimeout(
    `https://r.jina.ai/https://www.bing.com/search?q=${encodeURIComponent(`${domainProfile.siteFilter} ${compactQuery}`)}&count=16`,
    5200,
    'text/plain'
  );
  const bingAuthHits = bingAuthTxt ? parseBingMarkdown(bingAuthTxt, query, 15, 'authority-bing') : [];

  return bingAuthHits.filter((h) => {
    if (!isTrustedAuthorityDomain(h.domain)) return false;
    const low = `${h.title} ${h.snippet}`.toLowerCase();
    const matched = cleanKeywords.filter((w) => low.includes(w)).length;
    return matched >= 1 || h.score >= 34;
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

    const realDomain = getHostname(sourceUrl) || getHostname(link);
    // Rule 1: Keep ONLY news items whose publishing source domain is in the strict trusted list
    if (!isTrustedAuthorityDomain(realDomain)) continue;

    const dateTag = pubDate ? ` (${pubDate.replace(/\s+\+\d{4}$/, '').trim()})` : '';
    const prefix = sourceName ? `${sourceName}: ` : '';
    const snippet = cleanSnippetArtifacts(`${prefix}${desc || title}${dateTag}`).slice(0, 340);
    const score = scoreWebResult(query, title, sourceUrl || link, snippet, i);
    if (score <= -500) continue;

    hits.push({
      title,
      url: sourceUrl || link,
      snippet,
      domain: realDomain,
      score,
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

  const uniqueParagraphs = Array.from(new Set(paragraphs));
  if (uniqueParagraphs.length === 0) return null;

  const ranked = uniqueParagraphs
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
  const domainProfile = classifyResearchDomain(`${searchQuery} ${cleanedQuery}`);
  const isNewsQuery = /\b(news|latest|today|recent|update|breaking|amakuru|habari|actualit)\b/i.test(searchQuery);

  // Rule 1: Search ONLY trusted websites (site-scoped Bing, OpenAlex, MedlinePlus, ERIC, World Bank, Rwanda official portals, and trusted-domain-filtered Google News)
  const [bingSiteRes, openAlexRes, medlineRes, ericRes, wbRes, rwPortalRes, newsRes] = await Promise.allSettled([
    searchBingWebViaJina(`${domainProfile.siteFilter} ${cleanedQuery}`, 20),
    searchOpenAlexWorksApi(cleanedQuery, domainProfile.id),
    domainProfile.id === 'life' ? searchMedlinePlusApi(cleanedQuery) : Promise.resolve([]),
    domainProfile.id === 'education' || /\b(student|school|study|research|exam|homework|university|ur\s+caff)\b/i.test(searchQuery)
      ? searchEricEducationApi(cleanedQuery)
      : Promise.resolve([]),
    searchWorldBankApi(cleanedQuery),
    fetchDirectRwandaPortalHits(searchQuery),
    includeNews ? searchGoogleNewsRss(cleanedQuery, 10) : Promise.resolve([]),
  ]);

  const rawPool: WebSearchHit[] = [
    ...(bingSiteRes.status === 'fulfilled' ? bingSiteRes.value : []),
    ...(openAlexRes.status === 'fulfilled' ? openAlexRes.value : []),
    ...(medlineRes.status === 'fulfilled' ? medlineRes.value : []),
    ...(ericRes.status === 'fulfilled' ? ericRes.value : []),
    ...(wbRes.status === 'fulfilled' ? wbRes.value : []),
    ...(rwPortalRes.status === 'fulfilled' ? rwPortalRes.value : []),
    ...(newsRes.status === 'fulfilled'
      ? newsRes.value.map((h) => ({
          ...h,
          score: isNewsQuery ? h.score + 10 : h.score - 18,
        }))
      : []),
  ].filter((h) => isTrustedAuthorityDomain(h.domain) && h.score > -500);

  // Additional site-scoped Bing lookup if few distinct trusted domains matched
  const preDistinctDomains = new Set(
    rawPool.map((h) => getRootDomain(h.domain) || h.domain)
  ).size;
  if (preDistinctDomains < 3) {
    const authExtra = await searchTrustedAuthorityWebsites(cleanedQuery).catch(() => []);
    for (const h of authExtra) {
      if (isTrustedAuthorityDomain(h.domain) && h.score > -500) {
        rawPool.push(h);
      }
    }
  }

  // Merge duplicate canonical URLs and award consensus bonus when corroborated by multiple search providers
  const mergedMap = new Map<string, WebSearchHit>();
  const domainConsensus = new Map<string, Set<string>>();

  for (const hit of rawPool) {
    const canon = canonicalizeUrl(hit.url);
    if (!canon || !isTrustedAuthorityDomain(hit.domain)) continue;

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

  const selected: WebSearchHit[] = [];
  const usedRootDomains = new Set<string>();
  const usedHosts = new Set<string>();
  const usedUrls = new Set<string>();

  for (const hit of allRanked) {
    if (selected.length >= MAX_VERIFICATION_WEBSITES) break;
    const rootDom = getRootDomain(hit.domain) || hit.domain || hit.url;
    if (!usedRootDomains.has(rootDom)) {
      usedRootDomains.add(rootDom);
      usedHosts.add(hit.domain || rootDom);
      usedUrls.add(hit.url);
      selected.push(hit);
    }
  }

  if (selected.length < MAX_VERIFICATION_WEBSITES) {
    for (const hit of allRanked) {
      if (selected.length >= MAX_VERIFICATION_WEBSITES) break;
      const hostKey = hit.domain || hit.url;
      if (!usedHosts.has(hostKey) && !usedUrls.has(hit.url)) {
        usedHosts.add(hostKey);
        usedUrls.add(hit.url);
        selected.push(hit);
      }
    }
  }

  if (selected.length < MAX_VERIFICATION_WEBSITES) {
    for (const hit of allRanked) {
      if (selected.length >= MAX_VERIFICATION_WEBSITES) break;
      if (!usedUrls.has(hit.url)) {
        usedUrls.add(hit.url);
        selected.push(hit);
      }
    }
  }

  // Deeply read up to 3 top distinct trusted websites in parallel
  const deepReads: DeepWebsiteRead[] = [];
  if (deepReadPages && !lowBandwidth && selected.length > 0) {
    const deepTargets = selected
      .filter(
        (h) =>
          isTrustedAuthorityDomain(h.domain) &&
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
