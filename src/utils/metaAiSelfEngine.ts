import { AppLanguage } from '../types';
import {
  detectAndTranslateQuery,
  extractQueryKeywords,
  extractUrlsFromText,
  getHostname,
  isPlantOrAgricultureQuery,
  isSchoolStudiesQuery,
  isTrustedAuthorityDomain,
  MAX_VERIFICATION_WEBSITES,
  MultiWebsiteVerificationResult,
  normalizeKinyarwandaMath,
  normalizeMetaAiQuery,
  readWebsiteExtract,
  translateAnswerToLanguage,
  verifyAcrossMultipleWebsites,
} from './metaAiWebAndRw';
import {
  gatherPicturesAndMapContext,
  isPictureOnlyRequest,
  MetaAiImage,
  MetaAiMapLocation,
  wantsExplicitPictures,
} from './metaAiMediaAndMaps';

export const NO_TRUSTED_ANSWER_TEXT = 'I did not find a reliable answer in trusted sources.';

export function formatSourceFooter(
  sources: Array<{ title?: string; uri?: string }>,
  fallbackSite = 'rab.gov.rw'
): string {
  const domains: string[] = [];
  for (const s of sources) {
    if (!s?.uri) continue;
    const host = getHostname(s.uri);
    if (host && !domains.includes(host)) {
      domains.push(host);
    }
    if (domains.length >= 2) break;
  }
  const label = domains.length > 0 ? domains.join(', ') : fallbackSite;
  return `*SOURCE: ${label}*`;
}

export function appendSourceFooter(
  answer: string,
  sources: Array<{ title?: string; uri?: string }>,
  fallbackSite = 'gov.rw'
): string {
  const trimmed = answer.trim();
  if (!trimmed || trimmed === NO_TRUSTED_ANSWER_TEXT) return trimmed;
  if (/\*SOURCE:\s*[^\n*]+\*/i.test(trimmed)) return trimmed;
  return `${trimmed}\n\n${formatSourceFooter(sources, fallbackSite)}`;
}

export function isConcisePresidentNameDateQuery(query: string): boolean {
  const q = query.trim();
  if (!q) return false;
  if (/\b(list|explain|sobanura|steps|how to plant|how to grow|for student)\b/i.test(q)) {
    return false;
  }
  return (
    /\b(who\s+(?:is|was|are)|president|prime\s+minister|head\s+of\s+state|what\s+(?:is|was)\s+(?:the\s+)?(?:name|date)|when\s+(?:was|did)|born|died|founded|ni\s+nde|perezida|minisitiri\s+w'intebe|ryari)\b/i.test(
      q
    ) || /\bgisa\s+rwigema\b/i.test(q)
  );
}

export function isExplainRequestQuery(query: string): boolean {
  return /\b(explain|how does|how do|why does|why is|why are|describe|process of|sobanura|uko\s+bikora|eleza|explique|pourquoi)\b/i.test(
    query
  );
}

export function formatAs3To5Steps(rawText: string): string {
  const cleaned = rawText
    .replace(/\r/g, '')
    .replace(/\*\*/g, '')
    .trim();
  if (!cleaned) return cleaned;

  const existingLines = cleaned
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length >= 18)
    .map((l) => l.replace(/^(?:[-*•]+|\d+[.)])\s*/, '').trim());

  const parts =
    existingLines.length >= 3
      ? existingLines
      : cleaned
          .split(/(?<=[.!?])\s+/)
          .map((s) => s.trim())
          .filter((s) => s.length >= 18 && !/\bTriple\s+Helix\b/i.test(s));

  const picked = parts.slice(0, 5);
  if (picked.length < 2) return rawText.trim();
  return picked.map((p, idx) => `${idx + 1}. ${p}`).join('\n');
}

export function buildRwandaFarmerPracticalGuide(query: string, lang: AppLanguage): string {
  const isMaize = /\b(maize|corn|ibigori)\b/i.test(query);
  const isBeans = /\b(beans?|ibishyimbo)\b/i.test(query);
  const isTeaCoffee = /\b(tea|coffee|icyayi|ikawa|naeb)\b/i.test(query);

  if (lang === 'rw') {
    if (isTeaCoffee) {
      return [
        '**Inama z’ifatizo ku muhinzi mu Rwanda (NAEB / RAB):**',
        '- **Aho ugura ingemwe n’ifumbire:** Gura ingemwe zemewe kuri koperative ya **NAEB** cyangwa amashami ya **RAB**, ugure ifumbire yunganirwa binyuze muri **Smart Nkunganire** (umucuruzi wemewe wa agro-dealer muri umurenge).',
        '- **Igihe cyo gutera:** Igihembwe cy’ihinga **A** (Nzeri–Mutarama) n’**B** (Gashyantare–Kamena) iyo imvura itangiye.',
        '- **Uburyo bwo gutera n’ifumbire:** Tegura imirima neza, ukoreshe ifumbire y’imborera hamwe na NPK yemewe na NAEB, ugatema/ugakata neza kugira ngo umusaruro wiyongere.',
      ].join('\n');
    }
    return [
      `**Inama z’ingenzi ku muhinzi mu Rwanda (RAB / MINAGRI):**`,
      `- **Aho ugura imbuto n’ifumbire:** Gura imbuto z’indobanure (nk’iza RAB) n’ifumbire (**DAP / NPK / UREA**) ku bacuruzi bemewe ba **Smart Nkunganire** (agro-dealers) muri uwo murenge kugira ngo ubone nkunganire ya Leta.`,
      `- **Igihe cyo gutera:** Tera mu ntangiriro z’igihembwe **A** (Nzeri–Mutarama) cyangwa **B** (Gashyantare–Kamena) imvura ikimara kugwa.`,
      isMaize
        ? `- **Intera yo gutera ibigori:** Siba imirongo kuri **75 cm** hagati y’imirongo na **25–30 cm** hagati y’icyobo n’ikindi, ushyire imbuto 1–2 mu cyobo hamwe n’ifumbire y’ibanze (**DAP**) n’iy’imborera; wongeremo **UREA** nyuma y’ibyumweru 4–6 (igiciro cyunganirwa gitangazwa na MINAGRI buri gihembwe kuri Smart Nkunganire).`
        : isBeans
          ? `- **Intera yo gutera ibishyimbo:** Tera kuri **40–50 cm** hagati y’imirongo na **20 cm** hagati y’utwobo (1–2 ku cyobo), uvangemo ifumbire y’imborera na **DAP** nto.`
          : `- **Gutera no kwita ku gihingwa:** Kurikiza intera yemewe na RAB, ukuremo ibyatsi hakiri kare, kandi ugashyiraho ifumbire y’imborera + DAP/NPK hakurikijwe inama z’umugoronome w’umurenge.`,
    ].join('\n');
  }

  if (isTeaCoffee) {
    return [
      '**Practical Guide for Rwandan Farmers (NAEB / RAB):**',
      '- **Where to buy seedlings & fertilizer:** Source certified seedlings through **NAEB** cooperatives or **RAB** stations, and purchase subsidized inputs from registered **Smart Nkunganire** agro-dealers in your sector.',
      '- **When to plant:** At the onset of **Season A** (September–January) or **Season B** (February–June).',
      '- **Planting & care:** Prepare deep planting holes with organic compost, apply NAEB-recommended NPK fertilizer rates, and mulch/prune regularly.',
    ].join('\n');
  }

  return [
    '**Practical Guide for Rwandan Farmers (RAB / MINAGRI):**',
    '- **Where to buy seeds & fertilizer:** Buy certified **RAB** improved seeds and **DAP / NPK / UREA** from accredited **Smart Nkunganire** agro-dealers in your sector (subsidized farmer prices are published each season by MINAGRI via Smart Nkunganire).',
    '- **When to plant:** Plant early at the start of **Season A** (September–January) or **Season B** (February–June).',
    isMaize
      ? '- **How to plant maize:** Plant in rows **75 cm apart** and **25–30 cm** between holes (1–2 seeds per hole) with organic manure + **DAP/NPK 17-17-17** at planting, then top-dress with **UREA** at 4–6 weeks and weed early.'
      : isBeans
        ? '- **How to plant beans:** Space rows **40–50 cm apart** and **20 cm** between holes (1–2 seeds per hole) with well-decomposed compost and basal **DAP**.'
        : '- **How to plant & care:** Follow **RAB** spacing, combine compost with basal DAP/NPK fertilizer at planting, weed within 2–3 weeks, and dry harvests safely to prevent aflatoxins.',
  ].join('\n');
}

export function buildForStudentSection(topic: string, lang: AppLanguage): string {
  const cleanTopic = topic.replace(/[?!.]+$/g, '').trim() || 'education research';
  const q = encodeURIComponent(cleanTopic);
  const scholarUrl = `https://scholar.google.com/scholar?q=${q}`;
  const ericUrl = `https://eric.ed.gov/?q=${q}`;
  const doiUrl = `https://search.crossref.org/?q=${q}&from_ui=yes`;
  const resolvedDoiNote = `https://doi.org/`;

  const exampleEn = isPlantOrAgricultureQuery(cleanTopic)
    ? 'Example from Rwanda: Students at **UR CAFF (Busogo)** and **RAB** test improved bean and maize seed spacing in Northern Province Season A trials.'
    : /photosynth|plant|cell|biolog|chem|physics|math|science/i.test(cleanTopic)
      ? 'Example from Rwanda: In **REB** Competency-Based Curriculum (CBC) secondary science labs in Kigali and Nyagatare, learners measure sunlight, leaf starch, or water uptake using local beans and maize.'
      : 'Example from Rwanda: **REB** and **UR** Competency-Based Curriculum programs apply practical group experiments and local Rwandan case studies in secondary schools.';

  const exampleRw = isPlantOrAgricultureQuery(cleanTopic)
    ? 'Urugero rwo mu Rwanda: Abanyeshuri ba **UR CAFF (Busogo)** n’abashakashatsi ba **RAB** bagerageza uburyo bwo gutera ibishyimbo n’ibigori ku ntera yemewe mu gihembwe cy’ihinga A.'
    : /photosynth|plant|cell|biolog|chem|physics|math|science/i.test(cleanTopic)
      ? 'Urugero rwo mu Rwanda: Mu mashuri yisumbuye akurikiza integanyanyigisho ya **REB (CBC)** i Kigali na Nyagatare, abanyeshuri bakora ubushakashatsi ku bibabi by’ibishyimbo cyangwa ibigori bakareba uko izuba n’amazi bituma ibimera bikura.'
      : 'Urugero rwo mu Rwanda: Mu mashuri yisumbuye ya **REB** no muri **UR**, abanyeshuri bigira ku ngero zifatika z’ubuzima bwa buri munsi mu Rwanda (Competency-Based Curriculum).';

  const summaryKinyarwanda =
    `Izi nyandiko z’ubushakashatsi kuri **${cleanTopic}** zisobanura mu buryo bworoshye uko amahame y’ibanze akora, uko abanyeshuri babyiga mu isomero no mu murima/laboratwari, n’uburyo bifasha gukemura ibibazo byo mu buzima busanzwe.`;

  return [
    '**For Student:**',
    `- **Research Links:**`,
    `  - Google Scholar: ${scholarUrl}`,
    `  - ERIC Education Research: ${ericUrl}`,
    `  - DOI / Crossref Academic Index (${resolvedDoiNote}): ${doiUrl}`,
    `- **Icyo ubushakashatsi buvuga (mu Kinyarwanda cyoroshye):** ${summaryKinyarwanda}`,
    `- **${lang === 'rw' ? 'Urugero rwo mu Rwanda' : 'Example from Rwanda'}:** ${lang === 'rw' ? exampleRw : exampleEn}`,
  ].join('\n');
}


export interface SelfEngineSource {
  title: string;
  uri: string;
}

export interface SelfEngineResult {
  answer: string;
  sources: SelfEngineSource[];
  engine: 'self-local' | 'self-knowledge';
  effectiveLanguage?: AppLanguage;
  images?: MetaAiImage[];
  mapData?: MetaAiMapLocation | null;
}

export function isElieChatCoFounderQuestion(query: string): boolean {
  const q = query.trim();
  if (!q) return false;
  return (
    /\b(co[\s-]?founder|founder|creator|created|founded|started|built|owner|uwatangije|uwahanze|washinze|watangije|mwanzilishi|aliyeanzisha|co[\s-]?fondateur|fondateur)\b[\s\S]*\b(elie\s*chat(?:\s+app)?|eliechat(?:\/app)?|this\s+(?:eliechat|app|application|chat|platform)|the\s+(?:app|application|chat)|iyi\s+(?:app|chat)|uru\s+rubuga)\b/i.test(
      q
    ) ||
    /\b(elie\s*chat(?:\s+app)?|eliechat(?:\/app)?|this\s+(?:eliechat|app|application|chat|platform))\b[\s\S]*\b(co[\s-]?founder|founder|creator|owner|uwatangije|uwahanze|washinze|watangije|mwanzilishi|co[\s-]?fondateur|fondateur)\b/i.test(
      q
    )
  );
}

export function getElieChatCoFounderAnswer(lang: AppLanguage): SelfEngineResult {
  // Rule 6: NEVER reveal date/year of birth or place/country of birth — give Name and School ONLY
  const answers: Record<AppLanguage, string> = {
    en:
      'The co-founder of **ElieChat** is **Elie MANIRAKIZA**.\n\n' +
      '- **University:** Student at **UR CAFF** in **Crop Production (Y1)**\n' +
      '- **Secondary School:** Studied **MCB** at **Tabagwe**\n\n' +
      '*SOURCE: ElieChat Official*',
    rw:
      'Uwatangije (**co-founder**) **ElieChat** ni **Elie MANIRAKIZA**.\n\n' +
      '- **Kaminuza:** Umunyeshuri muri **UR CAFF** mu ishami rya **Crop Production (Y1)**\n' +
      '- **Amashuri yisumbuye:** Yize **MCB** i **Tabagwe**\n\n' +
      '*SOURCE: ElieChat Official*',
    sw:
      'Mwanzilishi mwenza (**co-founder**) wa **ElieChat** ni **Elie MANIRAKIZA**.\n\n' +
      '- **Chuo Kikuu:** Mwanafunzi katika **UR CAFF** akisomea **Crop Production (Y1)**\n' +
      '- **Sekondari:** Alisoma **MCB** katika shule ya **Tabagwe**\n\n' +
      '*SOURCE: ElieChat Official*',
    fr:
      'Le co-fondateur d’**ElieChat** est **Elie MANIRAKIZA**.\n\n' +
      '- **Université :** Étudiant à l’**UR CAFF** en **Crop Production (Y1)**\n' +
      '- **Secondaire :** A étudié **MCB** à **Tabagwe**\n\n' +
      '*SOURCE: ElieChat Official*',
  };

  return {
    answer: answers[lang],
    sources: [
      { title: 'ElieChat Official', uri: 'https://elie-chat-delta.vercel.app' },
      { title: 'UR CAFF', uri: 'https://caff.ur.ac.rw' },
    ],
    engine: 'self-local',
    effectiveLanguage: lang,
  };
}

const CITY_TIMEZONES: Array<{ aliases: string[]; label: string; tz: string }> = [
  { aliases: ['kigali', 'rwanda'], label: 'Kigali, Rwanda', tz: 'Africa/Kigali' },
  { aliases: ['nairobi', 'kenya', 'mombasa'], label: 'Nairobi, Kenya', tz: 'Africa/Nairobi' },
  { aliases: ['kampala', 'uganda', 'entebbe'], label: 'Kampala, Uganda', tz: 'Africa/Kampala' },
  { aliases: ['dar es salaam', 'tanzania', 'dodoma', 'arusha', 'zanzibar'], label: 'Dar es Salaam, Tanzania', tz: 'Africa/Dar_es_Salaam' },
  { aliases: ['bujumbura', 'gitega', 'burundi'], label: 'Bujumbura, Burundi', tz: 'Africa/Bujumbura' },
  { aliases: ['kinshasa', 'congo', 'drc'], label: 'Kinshasa, DR Congo', tz: 'Africa/Kinshasa' },
  { aliases: ['goma', 'lubumbashi', 'bukavu'], label: 'Lubumbashi, DR Congo', tz: 'Africa/Lubumbashi' },
  { aliases: ['addis ababa', 'ethiopia'], label: 'Addis Ababa, Ethiopia', tz: 'Africa/Addis_Ababa' },
  { aliases: ['lagos', 'abuja', 'nigeria'], label: 'Lagos, Nigeria', tz: 'Africa/Lagos' },
  { aliases: ['accra', 'ghana'], label: 'Accra, Ghana', tz: 'Africa/Accra' },
  { aliases: ['johannesburg', 'cape town', 'pretoria', 'south africa'], label: 'Johannesburg, South Africa', tz: 'Africa/Johannesburg' },
  { aliases: ['cairo', 'egypt'], label: 'Cairo, Egypt', tz: 'Africa/Cairo' },
  { aliases: ['casablanca', 'rabat', 'morocco'], label: 'Casablanca, Morocco', tz: 'Africa/Casablanca' },
  { aliases: ['dakar', 'senegal'], label: 'Dakar, Senegal', tz: 'Africa/Dakar' },
  { aliases: ['abidjan', 'ivory coast'], label: 'Abidjan, Côte d’Ivoire', tz: 'Africa/Abidjan' },
  { aliases: ['london', 'uk', 'united kingdom', 'england', 'britain'], label: 'London, UK', tz: 'Europe/London' },
  { aliases: ['paris', 'france'], label: 'Paris, France', tz: 'Europe/Paris' },
  { aliases: ['berlin', 'munich', 'germany'], label: 'Berlin, Germany', tz: 'Europe/Berlin' },
  { aliases: ['brussels', 'belgium'], label: 'Brussels, Belgium', tz: 'Europe/Brussels' },
  { aliases: ['geneva', 'zurich', 'switzerland'], label: 'Zurich, Switzerland', tz: 'Europe/Zurich' },
  { aliases: ['rome', 'milan', 'italy'], label: 'Rome, Italy', tz: 'Europe/Rome' },
  { aliases: ['madrid', 'barcelona', 'spain'], label: 'Madrid, Spain', tz: 'Europe/Madrid' },
  { aliases: ['amsterdam', 'netherlands'], label: 'Amsterdam, Netherlands', tz: 'Europe/Amsterdam' },
  { aliases: ['new york', 'nyc', 'washington', 'boston', 'miami'], label: 'New York, USA', tz: 'America/New_York' },
  { aliases: ['chicago', 'houston', 'dallas', 'texas'], label: 'Chicago, USA', tz: 'America/Chicago' },
  { aliases: ['los angeles', 'california', 'san francisco', 'seattle'], label: 'Los Angeles, USA', tz: 'America/Los_Angeles' },
  { aliases: ['toronto', 'montreal', 'ottawa', 'canada'], label: 'Toronto, Canada', tz: 'America/Toronto' },
  { aliases: ['sao paulo', 'rio de janeiro', 'brazil'], label: 'São Paulo, Brazil', tz: 'America/Sao_Paulo' },
  { aliases: ['dubai', 'abu dhabi', 'uae'], label: 'Dubai, UAE', tz: 'Asia/Dubai' },
  { aliases: ['riyadh', 'jeddah', 'saudi arabia'], label: 'Riyadh, Saudi Arabia', tz: 'Asia/Riyadh' },
  { aliases: ['doha', 'qatar'], label: 'Doha, Qatar', tz: 'Asia/Qatar' },
  { aliases: ['istanbul', 'ankara', 'turkey'], label: 'Istanbul, Turkey', tz: 'Europe/Istanbul' },
  { aliases: ['tokyo', 'osaka', 'japan'], label: 'Tokyo, Japan', tz: 'Asia/Tokyo' },
  { aliases: ['seoul', 'korea', 'south korea'], label: 'Seoul, South Korea', tz: 'Asia/Seoul' },
  { aliases: ['beijing', 'shanghai', 'china'], label: 'Beijing, China', tz: 'Asia/Shanghai' },
  { aliases: ['singapore'], label: 'Singapore', tz: 'Asia/Singapore' },
  { aliases: ['delhi', 'new delhi', 'mumbai', 'bangalore', 'india'], label: 'New Delhi, India', tz: 'Asia/Kolkata' },
  { aliases: ['sydney', 'melbourne', 'australia'], label: 'Sydney, Australia', tz: 'Australia/Sydney' },
  { aliases: ['auckland', 'new zealand'], label: 'Auckland, New Zealand', tz: 'Pacific/Auckland' },
];

const LOCALE_MAP: Record<AppLanguage, string> = {
  en: 'en-US',
  rw: 'rw-RW',
  sw: 'sw-KE',
  fr: 'fr-FR',
};

const WEATHER_CODE_LABELS: Record<number, Record<AppLanguage, string>> = {
  0: { en: 'Clear sky', rw: 'Ikirere gikeye', sw: 'Anga safi', fr: 'Ciel dégagé' },
  1: { en: 'Mainly clear', rw: 'Hakeye cyane', sw: 'Anga safi kwa kiasi', fr: 'Généralement dégagé' },
  2: { en: 'Partly cloudy', rw: 'Ibicu bike', sw: 'Mawingu kiasi', fr: 'Partiellement nuageux' },
  3: { en: 'Overcast', rw: 'Ibicu byinshi', sw: 'Mawingu mazito', fr: 'Couvert' },
  45: { en: 'Foggy', rw: 'Igihu', sw: 'Ukungu', fr: 'Brouillard' },
  48: { en: 'Rime fog', rw: 'Igihu gikonje', sw: 'Ukungu mzito', fr: 'Brouillard givrant' },
  51: { en: 'Light drizzle', rw: 'Imvura y’utujojoba duke', sw: 'Manyunyu mepesi', fr: 'Bruine légère' },
  61: { en: 'Light rain', rw: 'Imvura nke', sw: 'Mvua nyepesi', fr: 'Pluie légère' },
  63: { en: 'Moderate rain', rw: 'Imvura iringaniye', sw: 'Mvua ya wastani', fr: 'Pluie modérée' },
  65: { en: 'Heavy rain', rw: 'Imvura nyinshi', sw: 'Mvua kubwa', fr: 'Forte pluie' },
  80: { en: 'Rain showers', rw: 'Imvura igwa mu byiciro', sw: 'Manyunyu ya mvua', fr: 'Averses' },
  95: { en: 'Thunderstorm', rw: 'Inkuba n’imvura', sw: 'Mvua ya radi', fr: 'Orage' },
};

function describeWeatherCode(code: number, lang: AppLanguage): string {
  if (WEATHER_CODE_LABELS[code]) return WEATHER_CODE_LABELS[code][lang];
  if (code >= 51 && code <= 67) return WEATHER_CODE_LABELS[63][lang];
  if (code >= 80 && code <= 82) return WEATHER_CODE_LABELS[80][lang];
  if (code >= 95) return WEATHER_CODE_LABELS[95][lang];
  return WEATHER_CODE_LABELS[2][lang];
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function hasWord(text: string, phrase: string): boolean {
  const re = new RegExp(`\\b${escapeRegex(phrase)}\\b`, 'i');
  return re.test(text);
}

/**
 * Returns true if the query asks for time-sensitive live telemetry (time, date, weather, FX rate, news),
 * which must NEVER be served from stale persistent cache.
 */
export function isVolatileLiveQuery(query: string): boolean {
  return /\b(what time|current time|time in|time now|isaha|amasaha|saa ngapi|quelle heure|date today|today'?s date|weather|forecast|temperature|ikirere|ubushyuhe|hali ya hewa|météo|usd|rwf|eur|kes|ugx|tzs|gbp|exchange rate|today|right now|latest|live)\b/i.test(
    query
  );
}

function formatNumberClean(val: number): string {
  if (!Number.isFinite(val)) return String(val);
  const rounded = Math.round(val * 1_000_000) / 1_000_000;
  if (Number.isInteger(rounded)) {
    return rounded.toLocaleString('en-US');
  }
  const [intPart, decPart] = String(rounded).split('.');
  const formattedInt = Number(intPart).toLocaleString('en-US');
  return decPart ? `${formattedInt}.${decPart}` : formattedInt;
}

// Safe recursive-descent arithmetic evaluator (no eval/Function)
function evaluateSafeMath(raw: string): number | null {
  let expr = normalizeKinyarwandaMath(raw)
    .trim()
    .toLowerCase()
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/π/g, `(${Math.PI})`)
    .replace(/\bpi\b/g, `(${Math.PI})`)
    .replace(/,/g, '');

  const hasExplicitMathPrefix =
    /^(?:can you\s+|please\s+|could you\s+)?(?:what\s+is|calculate|compute|solve|eval|evaluate|find\s+(?:the\s+)?value\s+of|combien\s+fait|combien\s+font|calcule|hesabu|ni\s+angahe|bara)\b/i.test(
      expr
    );

  // Strip natural wrappers anywhere at start/end
  expr = expr
    .replace(/^(?:can you\s+|please\s+|could you\s+|tell me\s+)+/i, '')
    .replace(
      /^(?:what\s+is|calculate|compute|solve|eval|evaluate|find\s+(?:the\s+)?value\s+of|combien\s+fait|combien\s+font|calcule|hesabu|ni\s+angahe|bara)\s+/i,
      ''
    )
    .replace(/\s*(?:ni\s+angahe|what\s+is|please|merci|murakoze|asante|[=?])+$/gi, '')
    .trim();

  // Natural word math operators
  expr = expr
    .replace(/\bsquare\s+root\s+of\s+(-?\d+(?:\.\d+)?)\b/gi, 'sqrt($1)')
    .replace(/\bcube\s+root\s+of\s+(-?\d+(?:\.\d+)?)\b/gi, 'cbrt($1)')
    .replace(/\b(-?\d+(?:\.\d+)?)\s+to\s+the\s+power\s+of\s+(-?\d+(?:\.\d+)?)\b/gi, '($1^$2)')
    .replace(/\b(-?\d+(?:\.\d+)?)\s+squared\b/gi, '($1^2)')
    .replace(/\b(-?\d+(?:\.\d+)?)\s+cubed\b/gi, '($1^3)')
    .replace(/\bhalf\s+of\s+(-?\d+(?:\.\d+)?)\b/gi, '($1/2)')
    .replace(/\bplus\b/gi, '+')
    .replace(/\bminus\b/gi, '-')
    .replace(/\b(?:times|multiplied\s+by)\b/gi, '*')
    .replace(/\bdivided\s+by\b/gi, '/');

  // Natural word percentages: "15% of 200", "20% off 150", "increase 150 by 20%", "decrease 150 by 20%"
  const pctOfMatch = expr.match(/^(-?\d+(?:\.\d+)?)\s*%\s*(?:of|ya|de|wa)\s*(-?\d+(?:\.\d+)?)$/i);
  if (pctOfMatch) {
    const p = Number(pctOfMatch[1]);
    const base = Number(pctOfMatch[2]);
    if (Number.isFinite(p) && Number.isFinite(base)) {
      return Math.round((p / 100) * base * 1_000_000_000) / 1_000_000_000;
    }
  }

  const pctOffMatch = expr.match(/^(-?\d+(?:\.\d+)?)\s*%\s*(?:off|discount\s+on)\s*(-?\d+(?:\.\d+)?)$/i);
  if (pctOffMatch) {
    const p = Number(pctOffMatch[1]);
    const base = Number(pctOffMatch[2]);
    if (Number.isFinite(p) && Number.isFinite(base)) {
      return Math.round(base * (1 - p / 100) * 1_000_000_000) / 1_000_000_000;
    }
  }

  const incDecMatch = expr.match(/^(increase|decrease)\s+(-?\d+(?:\.\d+)?)\s+by\s+(-?\d+(?:\.\d+)?)\s*%$/i);
  if (incDecMatch) {
    const dir = incDecMatch[1].toLowerCase() === 'increase' ? 1 : -1;
    const base = Number(incDecMatch[2]);
    const p = Number(incDecMatch[3]);
    if (Number.isFinite(base) && Number.isFinite(p)) {
      return Math.round(base * (1 + (dir * p) / 100) * 1_000_000_000) / 1_000_000_000;
    }
  }

  // Require at least one mathematical operator or function so bare years like "2026" aren't echoed
  const hasMathSymbol = /[+\-*/^%]|\b(?:sqrt|cbrt|abs|log10|log|ln)\s*\(/i.test(expr);
  if (!hasMathSymbol && !hasExplicitMathPrefix) {
    return null;
  }
  if (!hasMathSymbol && /^\d+(?:\.\d+)?$/.test(expr)) {
    return null;
  }

  // Support sqrt(n), cbrt(n), abs(n), log/log10(n), ln(n)
  for (let pass = 0; pass < 3; pass++) {
    expr = expr.replace(/sqrt\(\s*([^()]+)\s*\)/gi, (_, inner) => {
      const val = evaluateSafeMath(inner);
      return val !== null && val >= 0 ? String(Math.sqrt(val)) : 'NaN';
    });
    expr = expr.replace(/cbrt\(\s*([^()]+)\s*\)/gi, (_, inner) => {
      const val = evaluateSafeMath(inner);
      return val !== null ? String(Math.cbrt(val)) : 'NaN';
    });
    expr = expr.replace(/abs\(\s*([^()]+)\s*\)/gi, (_, inner) => {
      const val = evaluateSafeMath(inner);
      return val !== null ? String(Math.abs(val)) : 'NaN';
    });
    expr = expr.replace(/\b(?:log10|log)\(\s*([^()]+)\s*\)/gi, (_, inner) => {
      const val = evaluateSafeMath(inner);
      return val !== null && val > 0 ? String(Math.log10(val)) : 'NaN';
    });
    expr = expr.replace(/\bln\(\s*([^()]+)\s*\)/gi, (_, inner) => {
      const val = evaluateSafeMath(inner);
      return val !== null && val > 0 ? String(Math.log(val)) : 'NaN';
    });
  }

  if (!/^[0-9+\-*/().\s^%]+$/.test(expr) || !/\d/.test(expr)) {
    return null;
  }

  // Support implicit multiplication like 2(3+4) and (2+3)(4+5)
  expr = expr
    .replace(/(\d)\s*\(/g, '$1*(')
    .replace(/\)\s*(\d)/g, ')*$1')
    .replace(/\)\s*\(/g, ')*(')
    .replace(/(\d+(?:\.\d+)?)%/g, '($1/100)');

  let pos = 0;
  const skipWs = () => {
    while (pos < expr.length && expr[pos] === ' ') pos++;
  };

  const parseExpression = (): number => {
    let val = parseTerm();
    skipWs();
    while (pos < expr.length && (expr[pos] === '+' || expr[pos] === '-')) {
      const op = expr[pos++];
      const rhs = parseTerm();
      val = op === '+' ? val + rhs : val - rhs;
      skipWs();
    }
    return val;
  };

  const parseTerm = (): number => {
    let val = parsePower();
    skipWs();
    while (pos < expr.length && (expr[pos] === '*' || expr[pos] === '/')) {
      const op = expr[pos++];
      const rhs = parsePower();
      if (op === '/') {
        if (rhs === 0) return NaN;
        val /= rhs;
      } else {
        val *= rhs;
      }
      skipWs();
    }
    return val;
  };

  const parsePower = (): number => {
    let val = parseUnary();
    skipWs();
    if (pos < expr.length && expr[pos] === '^') {
      pos++;
      const exp = parsePower();
      val = Math.pow(val, exp);
    }
    return val;
  };

  const parseUnary = (): number => {
    skipWs();
    if (expr[pos] === '+') {
      pos++;
      return parseUnary();
    }
    if (expr[pos] === '-') {
      pos++;
      return -parseUnary();
    }
    return parsePrimary();
  };

  const parsePrimary = (): number => {
    skipWs();
    if (expr[pos] === '(') {
      pos++;
      const inner = parseExpression();
      skipWs();
      if (expr[pos] !== ')') return NaN;
      pos++;
      return inner;
    }
    const start = pos;
    while (pos < expr.length && /[0-9.]/.test(expr[pos])) pos++;
    if (start === pos) return NaN;
    const num = Number(expr.slice(start, pos));
    return Number.isFinite(num) ? num : NaN;
  };

  const result = parseExpression();
  skipWs();
  if (pos !== expr.length || !Number.isFinite(result)) {
    return null;
  }
  return Math.round(result * 1_000_000_000) / 1_000_000_000;
}

interface UnitDef {
  category: 'length' | 'mass' | 'volume' | 'data' | 'time' | 'area';
  factorToBase: number;
  label: string;
}

const UNIT_DEFS: Record<string, UnitDef> = {
  mm: { category: 'length', factorToBase: 0.001, label: 'mm' },
  millimeter: { category: 'length', factorToBase: 0.001, label: 'mm' },
  millimeters: { category: 'length', factorToBase: 0.001, label: 'mm' },
  cm: { category: 'length', factorToBase: 0.01, label: 'cm' },
  centimeter: { category: 'length', factorToBase: 0.01, label: 'cm' },
  centimeters: { category: 'length', factorToBase: 0.01, label: 'cm' },
  m: { category: 'length', factorToBase: 1, label: 'm' },
  meter: { category: 'length', factorToBase: 1, label: 'm' },
  meters: { category: 'length', factorToBase: 1, label: 'm' },
  metre: { category: 'length', factorToBase: 1, label: 'm' },
  metres: { category: 'length', factorToBase: 1, label: 'm' },
  km: { category: 'length', factorToBase: 1000, label: 'km' },
  kilometer: { category: 'length', factorToBase: 1000, label: 'km' },
  kilometers: { category: 'length', factorToBase: 1000, label: 'km' },
  kilometre: { category: 'length', factorToBase: 1000, label: 'km' },
  kilometres: { category: 'length', factorToBase: 1000, label: 'km' },
  mi: { category: 'length', factorToBase: 1609.344, label: 'miles' },
  mile: { category: 'length', factorToBase: 1609.344, label: 'miles' },
  miles: { category: 'length', factorToBase: 1609.344, label: 'miles' },
  ft: { category: 'length', factorToBase: 0.3048, label: 'ft' },
  foot: { category: 'length', factorToBase: 0.3048, label: 'ft' },
  feet: { category: 'length', factorToBase: 0.3048, label: 'ft' },
  in: { category: 'length', factorToBase: 0.0254, label: 'in' },
  inch: { category: 'length', factorToBase: 0.0254, label: 'inches' },
  inches: { category: 'length', factorToBase: 0.0254, label: 'inches' },
  yd: { category: 'length', factorToBase: 0.9144, label: 'yards' },
  yard: { category: 'length', factorToBase: 0.9144, label: 'yards' },
  yards: { category: 'length', factorToBase: 0.9144, label: 'yards' },

  mg: { category: 'mass', factorToBase: 0.001, label: 'mg' },
  g: { category: 'mass', factorToBase: 1, label: 'g' },
  gram: { category: 'mass', factorToBase: 1, label: 'g' },
  grams: { category: 'mass', factorToBase: 1, label: 'g' },
  kg: { category: 'mass', factorToBase: 1000, label: 'kg' },
  kilogram: { category: 'mass', factorToBase: 1000, label: 'kg' },
  kilograms: { category: 'mass', factorToBase: 1000, label: 'kg' },
  lb: { category: 'mass', factorToBase: 453.59237, label: 'lbs' },
  lbs: { category: 'mass', factorToBase: 453.59237, label: 'lbs' },
  pound: { category: 'mass', factorToBase: 453.59237, label: 'lbs' },
  pounds: { category: 'mass', factorToBase: 453.59237, label: 'lbs' },
  oz: { category: 'mass', factorToBase: 28.349523125, label: 'oz' },
  ounce: { category: 'mass', factorToBase: 28.349523125, label: 'oz' },
  ounces: { category: 'mass', factorToBase: 28.349523125, label: 'oz' },
  ton: { category: 'mass', factorToBase: 1_000_000, label: 'tonnes' },
  tonne: { category: 'mass', factorToBase: 1_000_000, label: 'tonnes' },
  tonnes: { category: 'mass', factorToBase: 1_000_000, label: 'tonnes' },

  ml: { category: 'volume', factorToBase: 0.001, label: 'ml' },
  l: { category: 'volume', factorToBase: 1, label: 'L' },
  liter: { category: 'volume', factorToBase: 1, label: 'L' },
  liters: { category: 'volume', factorToBase: 1, label: 'L' },
  litre: { category: 'volume', factorToBase: 1, label: 'L' },
  litres: { category: 'volume', factorToBase: 1, label: 'L' },
  gal: { category: 'volume', factorToBase: 3.785411784, label: 'gallons' },
  gallon: { category: 'volume', factorToBase: 3.785411784, label: 'gallons' },
  gallons: { category: 'volume', factorToBase: 3.785411784, label: 'gallons' },

  m2: { category: 'area', factorToBase: 1, label: 'm²' },
  sqm: { category: 'area', factorToBase: 1, label: 'm²' },
  are: { category: 'area', factorToBase: 100, label: 'ares' },
  ares: { category: 'area', factorToBase: 100, label: 'ares' },
  ha: { category: 'area', factorToBase: 10_000, label: 'ha' },
  hectare: { category: 'area', factorToBase: 10_000, label: 'hectares' },
  hectares: { category: 'area', factorToBase: 10_000, label: 'hectares' },
  acre: { category: 'area', factorToBase: 4046.8564224, label: 'acres' },
  acres: { category: 'area', factorToBase: 4046.8564224, label: 'acres' },
  km2: { category: 'area', factorToBase: 1_000_000, label: 'km²' },
  sqkm: { category: 'area', factorToBase: 1_000_000, label: 'km²' },

  kb: { category: 'data', factorToBase: 1 / 1024, label: 'KB' },
  mb: { category: 'data', factorToBase: 1, label: 'MB' },
  gb: { category: 'data', factorToBase: 1024, label: 'GB' },
  tb: { category: 'data', factorToBase: 1024 * 1024, label: 'TB' },

  s: { category: 'time', factorToBase: 1, label: 'seconds' },
  sec: { category: 'time', factorToBase: 1, label: 'seconds' },
  second: { category: 'time', factorToBase: 1, label: 'seconds' },
  seconds: { category: 'time', factorToBase: 1, label: 'seconds' },
  min: { category: 'time', factorToBase: 60, label: 'minutes' },
  minute: { category: 'time', factorToBase: 60, label: 'minutes' },
  minutes: { category: 'time', factorToBase: 60, label: 'minutes' },
  h: { category: 'time', factorToBase: 3600, label: 'hours' },
  hr: { category: 'time', factorToBase: 3600, label: 'hours' },
  hrs: { category: 'time', factorToBase: 3600, label: 'hours' },
  hour: { category: 'time', factorToBase: 3600, label: 'hours' },
  hours: { category: 'time', factorToBase: 3600, label: 'hours' },
  day: { category: 'time', factorToBase: 86400, label: 'days' },
  days: { category: 'time', factorToBase: 86400, label: 'days' },
  week: { category: 'time', factorToBase: 604800, label: 'weeks' },
  weeks: { category: 'time', factorToBase: 604800, label: 'weeks' },
};

function normalizeTempUnit(raw: string): 'C' | 'F' | 'K' | null {
  const clean = raw.replace(/°/g, '').trim().toLowerCase();
  if (clean === 'c' || clean === 'celsius' || clean === 'centigrade') return 'C';
  if (clean === 'f' || clean === 'fahrenheit') return 'F';
  if (clean === 'k' || clean === 'kelvin') return 'K';
  return null;
}

function tryUnitConversion(query: string, lang: AppLanguage): SelfEngineResult | null {
  const m = query.match(
    /(?:convert\s+|hindura\s+|badilisha\s+|convertir\s+)?(-?\d+(?:\.\d+)?)\s*°?\s*([A-Za-z]+)\s+(?:to|in|into|en|kwa|mu)\s+°?\s*([A-Za-z]+)/i
  );
  if (!m) return null;

  const amount = Number(m[1]);
  if (!Number.isFinite(amount)) return null;

  const fromTemp = normalizeTempUnit(m[2]);
  const toTemp = normalizeTempUnit(m[3]);
  if (fromTemp && toTemp) {
    let celsius = amount;
    if (fromTemp === 'F') celsius = ((amount - 32) * 5) / 9;
    if (fromTemp === 'K') celsius = amount - 273.15;

    let out = celsius;
    if (toTemp === 'F') out = (celsius * 9) / 5 + 32;
    if (toTemp === 'K') out = celsius + 273.15;

    const label: Record<AppLanguage, string> = {
      en: `**Conversion:** ${formatNumberClean(amount)}°${fromTemp} = **${formatNumberClean(out)}°${toTemp}**`,
      rw: `**Ihinduka:** ${formatNumberClean(amount)}°${fromTemp} = **${formatNumberClean(out)}°${toTemp}**`,
      sw: `**Ubadilishaji:** ${formatNumberClean(amount)}°${fromTemp} = **${formatNumberClean(out)}°${toTemp}**`,
      fr: `**Conversion :** ${formatNumberClean(amount)}°${fromTemp} = **${formatNumberClean(out)}°${toTemp}**`,
    };
    return { answer: label[lang], sources: [], engine: 'self-local' };
  }

  const fromUnit = UNIT_DEFS[m[2].toLowerCase()];
  const toUnit = UNIT_DEFS[m[3].toLowerCase()];
  if (!fromUnit || !toUnit || fromUnit.category !== toUnit.category) return null;

  const converted = (amount * fromUnit.factorToBase) / toUnit.factorToBase;
  const label: Record<AppLanguage, string> = {
    en: `**Conversion:** ${formatNumberClean(amount)} ${fromUnit.label} = **${formatNumberClean(converted)} ${toUnit.label}**`,
    rw: `**Ihinduka:** ${formatNumberClean(amount)} ${fromUnit.label} = **${formatNumberClean(converted)} ${toUnit.label}**`,
    sw: `**Ubadilishaji:** ${formatNumberClean(amount)} ${fromUnit.label} = **${formatNumberClean(converted)} ${toUnit.label}**`,
    fr: `**Conversion :** ${formatNumberClean(amount)} ${fromUnit.label} = **${formatNumberClean(converted)} ${toUnit.label}**`,
  };
  return { answer: label[lang], sources: [], engine: 'self-local' };
}

function tryStructuredCalculation(query: string, lang: AppLanguage): SelfEngineResult | null {
  const q = query.trim();

  // A. Quadratic equation: ax^2 + bx + c = 0
  const quadClean = q
    .replace(/^(?:please\s+|can you\s+)?(?:solve(?:\s+for\s+x)?|find\s+x|calculate)\s*:?\s*/i, '')
    .replace(/²/g, '^2')
    .replace(/\s+/g, '')
    .replace(/−/g, '-');
  const quadMatch = quadClean.match(/^([+-]?\d*(?:\.\d+)?)x\^2([+-]\d*(?:\.\d+)?)?x?([+-]\d+(?:\.\d+)?)?=0$/i);
  if (quadMatch) {
    const parseCoef = (raw: string | undefined, defOne: boolean) => {
      if (!raw) return defOne ? 1 : 0;
      if (raw === '+' || raw === '-') return raw === '-' ? -1 : 1;
      return Number(raw);
    };
    const a = parseCoef(quadMatch[1], true);
    let b = 0;
    let c = 0;
    const rhsBody = quadClean.slice(quadMatch[1].length + 3, -2); // after x^2 up to =0
    const xTerm = rhsBody.match(/([+-]?\d*(?:\.\d+)?)x/i);
    if (xTerm) {
      b = parseCoef(xTerm[1], true);
      const rest = rhsBody.replace(xTerm[0], '');
      if (rest) c = Number(rest);
    } else if (rhsBody) {
      c = Number(rhsBody);
    }
    if (a !== 0 && Number.isFinite(a) && Number.isFinite(b) && Number.isFinite(c)) {
      const disc = b * b - 4 * a * c;
      if (disc < 0) {
        const msg: Record<AppLanguage, string> = {
          en: `**Quadratic Equation:** ${a}x² + (${b})x + (${c}) = 0\n- Discriminant Δ = b² - 4ac = **${formatNumberClean(disc)}** (< 0)\n- **Result:** No real solutions (complex roots only).`,
          rw: `**Ekwasisiyo ya kabiri:** ${a}x² + (${b})x + (${c}) = 0\n- Δ = b² - 4ac = **${formatNumberClean(disc)}** (< 0)\n- **Igisubizo:** Nta gisubizo nyakuri (real root) kibamo.`,
          sw: `**Mlinganyo wa Quadratic:** ${a}x² + (${b})x + (${c}) = 0\n- Δ = b² - 4ac = **${formatNumberClean(disc)}** (< 0)\n- **Jibu:** Hakuna jawabu halisi (real roots).`,
          fr: `**Équation du 2e degré :** ${a}x² + (${b})x + (${c}) = 0\n- Discriminant Δ = b² - 4ac = **${formatNumberClean(disc)}** (< 0)\n- **Résultat :** Pas de solution réelle.`,
        };
        return { answer: msg[lang], sources: [], engine: 'self-local' };
      }
      const sqrtD = Math.sqrt(disc);
      const x1 = (-b + sqrtD) / (2 * a);
      const x2 = (-b - sqrtD) / (2 * a);
      const solStr =
        disc === 0
          ? `x = **${formatNumberClean(x1)}**`
          : `x₁ = **${formatNumberClean(x1)}**, x₂ = **${formatNumberClean(x2)}**`;
      const msg: Record<AppLanguage, string> = {
        en: `**Step-by-Step Solution:**\n1. Identify coefficients: a = ${a}, b = ${b}, c = ${c}\n2. Discriminant: Δ = (${b})² - 4(${a})(${c}) = **${formatNumberClean(disc)}**\n3. Formula: x = (-b ± √Δ) / (2a)\n- **Final Answer:** ${solStr}`,
        rw: `**Uko ikorwa intambwe ku ntambwe:**\n1. a = ${a}, b = ${b}, c = ${c}\n2. Δ = (${b})² - 4(${a})(${c}) = **${formatNumberClean(disc)}**\n3. x = (-b ± √Δ) / (2a)\n- **Igisubizo:** ${solStr}`,
        sw: `**Hatua kwa Hatua:**\n1. a = ${a}, b = ${b}, c = ${c}\n2. Δ = (${b})² - 4(${a})(${c}) = **${formatNumberClean(disc)}**\n3. x = (-b ± √Δ) / (2a)\n- **Jibu:** ${solStr}`,
        fr: `**Résolution étape par étape :**\n1. a = ${a}, b = ${b}, c = ${c}\n2. Δ = (${b})² - 4(${a})(${c}) = **${formatNumberClean(disc)}**\n3. x = (-b ± √Δ) / (2a)\n- **Réponse finale :** ${solStr}`,
      };
      return { answer: msg[lang], sources: [], engine: 'self-local' };
    }
  }

  // B. Linear equation in x (e.g. "solve 2x + 6 = 14", "3x - 5 = 16", "5x = 35")
  const linClean = q
    .replace(/^(?:please\s+|can you\s+)?(?:solve(?:\s+for\s+x)?|find\s+x|calculate)\s*:?\s*/i, '')
    .replace(/\s+/g, '')
    .replace(/−/g, '-');
  if (/^[+-]?\d*(?:\.\d+)?x(?:[+-]\d+(?:\.\d+)?)?=[+-]?\d+(?:\.\d+)?$/i.test(linClean)) {
    const [lhs, rhs] = linClean.split('=');
    const lhsMatch = lhs.match(/^([+-]?\d*(?:\.\d+)?)x([+-]\d+(?:\.\d+)?)?$/i);
    if (lhsMatch) {
      const aRaw = lhsMatch[1];
      const a = aRaw === '' || aRaw === '+' ? 1 : aRaw === '-' ? -1 : Number(aRaw);
      const b = lhsMatch[2] ? Number(lhsMatch[2]) : 0;
      const c = Number(rhs);
      if (a !== 0 && Number.isFinite(a) && Number.isFinite(b) && Number.isFinite(c)) {
        const x = (c - b) / a;
        const step1 =
          b === 0
            ? `${a}x = ${c}`
            : b > 0
              ? `Subtract ${b} from both sides: ${a}x = ${c} - ${b} = ${formatNumberClean(c - b)}`
              : `Add ${Math.abs(b)} to both sides: ${a}x = ${c} + ${Math.abs(b)} = ${formatNumberClean(c - b)}`;
        const msg: Record<AppLanguage, string> = {
          en: `**Step-by-Step Solution:**\n1. ${step1}\n2. Divide both sides by ${a}: x = ${formatNumberClean(c - b)} ÷ ${a}\n- **Final Answer:** x = **${formatNumberClean(x)}**`,
          rw: `**Uko bikorwa intambwe ku ntambwe:**\n1. ${step1}\n2. Gabanya impande zombi na ${a}: x = ${formatNumberClean(c - b)} ÷ ${a}\n- **Igisubizo:** x = **${formatNumberClean(x)}**`,
          sw: `**Hatua kwa Hatua:**\n1. ${step1}\n2. Gawanya pande zote mbili kwa ${a}: x = ${formatNumberClean(c - b)} ÷ ${a}\n- **Jibu:** x = **${formatNumberClean(x)}**`,
          fr: `**Résolution étape par étape :**\n1. ${step1}\n2. Divisez par ${a} : x = ${formatNumberClean(c - b)} ÷ ${a}\n- **Réponse finale :** x = **${formatNumberClean(x)}**`,
        };
        return { answer: msg[lang], sources: [], engine: 'self-local' };
      }
    }
  }

  // C. Mean / Average / Sum of numbers
  const statMatch = q.match(
    /^(?:calculate|find|what is|compute|bara|hesabu|calcule)?\s*(?:the\s+)?(average|mean|sum|total|impuzandengo|igiteranyo)\s+(?:of|ya|de)\s+([0-9.,\s+-]+)$/i
  );
  if (statMatch) {
    const nums = statMatch[2]
      .split(/[\s,;]+/)
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isFinite(n));
    if (nums.length >= 2) {
      const sum = nums.reduce((acc, n) => acc + n, 0);
      const isAvg = /^(average|mean|impuzandengo)$/i.test(statMatch[1]);
      if (isAvg) {
        const avg = sum / nums.length;
        return {
          answer:
            `**Step-by-Step Calculation:**\n` +
            `1. Sum of ${nums.length} numbers: ${nums.join(' + ')} = **${formatNumberClean(sum)}**\n` +
            `2. Divide by count (${nums.length}): ${formatNumberClean(sum)} ÷ ${nums.length}\n` +
            `- **Average (Mean):** **${formatNumberClean(avg)}**`,
          sources: [],
          engine: 'self-local',
        };
      }
      return {
        answer: `**Calculation:** ${nums.join(' + ')} = **${formatNumberClean(sum)}**`,
        sources: [],
        engine: 'self-local',
      };
    }
  }

  // D. Percentage change from X to Y
  const pctChangeMatch = q.match(
    /(?:percentage|percent)\s+(increase|decrease|change)\s+from\s+(-?\d+(?:\.\d+)?)\s+to\s+(-?\d+(?:\.\d+)?)/i
  );
  if (pctChangeMatch) {
    const fromVal = Number(pctChangeMatch[2]);
    const toVal = Number(pctChangeMatch[3]);
    if (fromVal !== 0 && Number.isFinite(fromVal) && Number.isFinite(toVal)) {
      const diff = toVal - fromVal;
      const pct = (diff / Math.abs(fromVal)) * 100;
      const kind = diff >= 0 ? 'increase' : 'decrease';
      return {
        answer:
          `**Step-by-Step Percentage Change:**\n` +
          `1. Difference: ${formatNumberClean(toVal)} - ${formatNumberClean(fromVal)} = **${formatNumberClean(diff)}**\n` +
          `2. Formula: (${formatNumberClean(Math.abs(diff))} ÷ ${formatNumberClean(Math.abs(fromVal))}) × 100%\n` +
          `- **Result:** **${formatNumberClean(Math.abs(pct))}% ${kind}**`,
        sources: [],
        engine: 'self-local',
      };
    }
  }

  // E. Geometry calculations (Triangle, Rectangle, Circle)
  const triMatch = q.match(
    /area\s+of\s+(?:a\s+)?triangle\s+(?:with\s+)?base\s+(\d+(?:\.\d+)?)\s*(?:cm|m|km)?\s*(?:and|,)\s*height\s+(\d+(?:\.\d+)?)/i
  );
  if (triMatch) {
    const base = Number(triMatch[1]);
    const height = Number(triMatch[2]);
    const area = 0.5 * base * height;
    return {
      answer:
        `**Triangle Area Calculation:**\n` +
        `1. Formula: Area = ½ × base × height\n` +
        `2. Calculation: 0.5 × ${base} × ${height}\n` +
        `- **Result:** **${formatNumberClean(area)} square units**`,
      sources: [],
      engine: 'self-local',
    };
  }

  const rectMatch = q.match(
    /(area|perimeter)\s+of\s+(?:a\s+)?rectangle\s+(?:with\s+)?length\s+(\d+(?:\.\d+)?)\s*(?:cm|m|km)?\s*(?:and|,)\s*width\s+(\d+(?:\.\d+)?)/i
  );
  if (rectMatch) {
    const kind = rectMatch[1].toLowerCase();
    const len = Number(rectMatch[2]);
    const wid = Number(rectMatch[3]);
    if (kind === 'area') {
      return {
        answer:
          `**Rectangle Area Calculation:**\n` +
          `1. Formula: Area = length × width\n` +
          `2. Calculation: ${len} × ${wid}\n` +
          `- **Result:** **${formatNumberClean(len * wid)} square units**`,
        sources: [],
        engine: 'self-local',
      };
    }
    return {
      answer:
        `**Rectangle Perimeter Calculation:**\n` +
        `1. Formula: Perimeter = 2 × (length + width)\n` +
        `2. Calculation: 2 × (${len} + ${wid})\n` +
        `- **Result:** **${formatNumberClean(2 * (len + wid))} units**`,
      sources: [],
      engine: 'self-local',
    };
  }

  const circleMatch = q.match(
    /(area|circumference)\s+of\s+(?:a\s+)?circle\s+(?:with\s+)?radius\s+(\d+(?:\.\d+)?)/i
  );
  if (circleMatch) {
    const kind = circleMatch[1].toLowerCase();
    const r = Number(circleMatch[2]);
    if (kind === 'area') {
      const area = Math.PI * r * r;
      return {
        answer:
          `**Circle Area Calculation:**\n` +
          `1. Formula: Area = π × r²\n` +
          `2. Calculation: 3.14159 × ${r}² = 3.14159 × ${formatNumberClean(r * r)}\n` +
          `- **Result:** **${formatNumberClean(Math.round(area * 10000) / 10000)} square units**`,
        sources: [],
        engine: 'self-local',
      };
    }
    const circ = 2 * Math.PI * r;
    return {
      answer:
        `**Circle Circumference Calculation:**\n` +
        `1. Formula: C = 2 × π × r\n` +
        `2. Calculation: 2 × 3.14159 × ${r}\n` +
        `- **Result:** **${formatNumberClean(Math.round(circ * 10000) / 10000)} units**`,
      sources: [],
      engine: 'self-local',
    };
  }

  // F. Simple interest calculation
  const siMatch = q.match(
    /simple\s+interest\s+(?:on\s+|for\s+)?(\d+(?:,\d{3})*(?:\.\d+)?)\s+(?:at\s+)?(\d+(?:\.\d+)?)\s*%\s+(?:for\s+)?(\d+(?:\.\d+)?)\s*years?/i
  );
  if (siMatch) {
    const P = Number(siMatch[1].replace(/,/g, ''));
    const R = Number(siMatch[2]);
    const T = Number(siMatch[3]);
    const si = (P * R * T) / 100;
    return {
      answer:
        `**Simple Interest Calculation:**\n` +
        `1. Formula: SI = (P × R × T) ÷ 100\n` +
        `2. Calculation: (${formatNumberClean(P)} × ${R} × ${T}) ÷ 100\n` +
        `- **Simple Interest:** **${formatNumberClean(si)}**\n` +
        `- **Total Amount:** **${formatNumberClean(P + si)}**`,
      sources: [],
      engine: 'self-local',
    };
  }

  // G. Agronomy Plant Population Calculation (spacing R cm x P cm or m in N ha)
  const spacingMatch = q.match(
    /(?:plant\s+population|number\s+of\s+plants|how\s+many\s+plants|seedlings)[\s\S]*?(\d+(?:\.\d+)?)\s*(cm|m)\s*(?:x|×|by|\*)\s*(\d+(?:\.\d+)?)\s*(cm|m)(?:[\s\S]*?(?:in|for|per)\s+(\d+(?:\.\d+)?)\s*(?:ha|hectares?))?/i
  );
  if (spacingMatch) {
    const rVal = Number(spacingMatch[1]) * (spacingMatch[2].toLowerCase() === 'cm' ? 0.01 : 1);
    const pVal = Number(spacingMatch[3]) * (spacingMatch[4].toLowerCase() === 'cm' ? 0.01 : 1);
    const haCount = spacingMatch[5] ? Number(spacingMatch[5]) : 1;
    if (rVal > 0 && pVal > 0 && haCount > 0) {
      const areaM2 = haCount * 10_000;
      const pop = Math.round(areaM2 / (rVal * pVal));
      return {
        answer:
          `**Agronomy Plant Population Calculation:**\n` +
          `1. Area: ${haCount} ha = **${formatNumberClean(areaM2)} m²**\n` +
          `2. Spacing per plant: ${rVal} m × ${pVal} m = **${formatNumberClean(rVal * pVal)} m²**\n` +
          `3. Formula: Plant Population = Area ÷ Spacing Area = ${formatNumberClean(areaM2)} ÷ ${formatNumberClean(rVal * pVal)}\n` +
          `- **Result:** **${formatNumberClean(pop)} plants**`,
        sources: [],
        engine: 'self-local',
      };
    }
  }

  return null;
}

function tryInstantLocalAnswer(query: string, lang: AppLanguage): SelfEngineResult | null {
  const q = query.trim();
  const lower = q.toLowerCase().replace(/[!?.,]+$/g, '').trim();

  // 1. Unit conversions (deterministic exact math)
  const unitConv = tryUnitConversion(q, lang);
  if (unitConv) return unitConv;

  // 2. Structured equations, geometry, statistics, agronomy calculations
  const structuredCalc = tryStructuredCalculation(q, lang);
  if (structuredCalc) return structuredCalc;

  // 3. Math expressions (deterministic recursive-descent parser with clear steps when applicable)
  const mathResult = evaluateSafeMath(q);
  if (mathResult !== null) {
    const formatted = formatNumberClean(mathResult);
    const cleanedExpr = normalizeKinyarwandaMath(q)
      .trim()
      .replace(/^(?:can you\s+|please\s+|could you\s+|tell me\s+)+/i, '')
      .replace(/^(?:what\s+is|calculate|compute|solve|eval|evaluate|find\s+(?:the\s+)?value\s+of|combien\s+fait|combien\s+font|calcule|hesabu|ni\s+angahe|bara)\s+/i, '')
      .replace(/\s*(?:ni\s+angahe|what\s+is|please|merci|murakoze|asante|[=?])+$/gi, '')
      .trim();
    const showFormulaStep =
      cleanedExpr.length > 0 &&
      cleanedExpr.length <= 60 &&
      /[+\-*/^%()]/.test(cleanedExpr);
    const answers: Record<AppLanguage, string> = {
      en: showFormulaStep ? `**Calculation:** ${cleanedExpr} = **${formatted}**` : `**Result:** ${formatted}`,
      rw: showFormulaStep ? `**Imibare:** ${cleanedExpr} = **${formatted}**` : `**Igisubizo:** ${formatted}`,
      sw: showFormulaStep ? `**Hesabu:** ${cleanedExpr} = **${formatted}**` : `**Jibu:** ${formatted}`,
      fr: showFormulaStep ? `**Calcul :** ${cleanedExpr} = **${formatted}**` : `**Résultat :** ${formatted}`,
    };
    return { answer: answers[lang], sources: [], engine: 'self-local' };
  }

  // 3. Greetings & Identity
  const greetingPattern =
    /^(hi|hello|hey|good morning|good afternoon|good evening|muraho|mwaramutse|mwiriwe|amakuru|habari|jambo|mambo|sasa|hujambo|bonjour|salut|bonsoir|coucou)(\s+(meta\s*ai|ai|there|friend))?$/i;
  if (greetingPattern.test(lower)) {
    const answers: Record<AppLanguage, string> = {
      en: 'Hello! I am **Meta AI** inside Elie Chat. Ask me about world facts, countries, people, science, live weather, currency rates, world time zones, unit conversions, math, or how to use Elie Chat.',
      rw: 'Muraho! Ndi **Meta AI** muri Elie Chat. Mbaza ku makuru yo ku isi, ibihugu, abantu, ubumenyi, ikirere, ivunjisha, amasaha ku isi, ihindura ry’ibipimo, imibare, cyangwa uko bakoresha Elie Chat.',
      sw: 'Habari! Mimi ni **Meta AI** ndani ya Elie Chat. Niulize kuhusu taarifa za dunia, nchi, watu, sayansi, hali ya hewa, viwango vya fedha, saa za dunia, hesabu, au matumizi ya Elie Chat.',
      fr: 'Bonjour ! Je suis **Meta AI** dans Elie Chat. Posez-moi des questions sur le monde, les pays, les sciences, la météo, les taux de change, l’heure, les conversions, les calculs ou Elie Chat.',
    };
    return { answer: answers[lang], sources: [], engine: 'self-local' };
  }

  const thanksPattern = /^(thanks|thank you|thx|murakoze|urakoze|asante|asanteni|merci|merci beaucoup)$/i;
  if (thanksPattern.test(lower)) {
    const answers: Record<AppLanguage, string> = {
      en: 'You’re welcome! Let me know anytime you need accurate information.',
      rw: 'Murakoze namwe! Umbaze igihe cyose ukeneye amakuru yizewe.',
      sw: 'Karibu sana! Niulize wakati wowote unapohitaji taarifa sahihi.',
      fr: 'Avec plaisir ! N’hésitez pas si vous avez besoin d’informations précises.',
    };
    return { answer: answers[lang], sources: [], engine: 'self-local' };
  }

  const identityPattern =
    /^(who are you|what are you|what can you do|uri nde|ukora iki|wewe ni nani|unafanya nini|qui es[- ]tu|que peux[- ]tu faire)$/i;
  if (identityPattern.test(lower)) {
    const answers: Record<AppLanguage, string> = {
      en: 'I am **Meta AI** inside Elie Chat — your private assistant. Only you can see your Meta AI questions and answers.\n\n- **Verified Facts:** Capitals, leaders, populations, currencies, science, history & definitions\n- **Live Utilities:** City weather, live currency exchange, world time zones, unit conversions & math\n- **Languages:** English, Kinyarwanda, Swahili, and French',
      rw: 'Ndi **Meta AI** yo muri Elie Chat — umufasha wawe wihariye. Wowe wenyine ni wowe ubona ibyo wabajije.\n\n- **Amakuru yizewe:** Imirwa mikuru, abayobozi, umubare w’abaturage, amafaranga, ubumenyi n’ibisobanuro\n- **Ibindi byihuse:** Ikirere, ivunjisha, amasaha ku isi, ihindura ry’ibipimo n’imibare\n- **Indimi:** Ikinyarwanda, Icyongereza, Igiswahili, n’Igifaransa',
      sw: 'Mimi ni **Meta AI** ndani ya Elie Chat — msaidizi wako wa faragha. Ni wewe pekee unayeona maswali na majibu yako.\n\n- **Taarifa Sahihi:** Miji mikuu, viongozi, idadi ya watu, sarafu, sayansi, historia na maelezo\n- **Huduma za Moja kwa Moja:** Hali ya hewa, ubadilishaji wa fedha, saa za dunia na hesabu\n- **Lugha:** Kiswahili, Kinyarwanda, Kiingereza, na Kifaransa',
      fr: 'Je suis **Meta AI** dans Elie Chat — votre assistant privé. Vous seul voyez vos questions et réponses.\n\n- **Faits vérifiés :** Capitales, dirigeants, populations, devises, sciences, histoire et définitions\n- **Outils en direct :** Météo, taux de change, fuseaux horaires, conversions et calculs\n- **Langues :** Français, Kinyarwanda, Swahili et Anglais',
    };
    return { answer: answers[lang], sources: [], engine: 'self-local' };
  }

  // 4. Date & Time / World Clock (with word boundaries + guard against philosophy/physics of "time")
  const isConceptualTimeQuestion =
    /\b(history of time|theory of time|what is time|physics|relativity|space[- ]time)\b/i.test(lower);
  const isTimeOrDateQuery =
    !isConceptualTimeQuestion &&
    /\b(what time|current time|time in|time right now|time now|date today|today'?s date|what day is it|isaha|amasaha|saa ngapi|tarehe ya leo|quelle heure|quel jour sommes|date d'aujourd'hui)\b/i.test(
      lower
    );

  if (isTimeOrDateQuery) {
    const matchedCity = CITY_TIMEZONES.find((c) =>
      c.aliases.some((alias) => hasWord(lower, alias))
    );
    const now = new Date();
    const locale = LOCALE_MAP[lang] || 'en-US';
    const targetTz = matchedCity?.tz;

    let formatted: string;
    try {
      formatted = new Intl.DateTimeFormat(locale, {
        dateStyle: 'full',
        timeStyle: 'short',
        ...(targetTz ? { timeZone: targetTz } : {}),
      }).format(now);
    } catch {
      formatted = new Intl.DateTimeFormat('en-US', {
        dateStyle: 'full',
        timeStyle: 'short',
        ...(targetTz ? { timeZone: targetTz } : {}),
      }).format(now);
    }

    const label = matchedCity ? matchedCity.label : 'Local Time';
    const answers: Record<AppLanguage, string> = {
      en: `**${label}:** ${formatted}`,
      rw: `**Igihe (${label}):** ${formatted}`,
      sw: `**Wakati (${label}):** ${formatted}`,
      fr: `**Heure (${label}) :** ${formatted}`,
    };
    return { answer: answers[lang], sources: [], engine: 'self-local' };
  }

  // 5. Elie Chat App Help
  const isAppHelp =
    /(elie chat|video call|voice call|add contact|@username|low data|meta ai|language|kinyarwanda|swahili)/i.test(
      lower
    ) && /\b(how|use|change|make|start|add|ukoresha|gute|namna gani|comment|help)\b/i.test(lower);
  if (isAppHelp) {
    const answers: Record<AppLanguage, string> = {
      en: '**Elie Chat Quick Guide:**\n- **Voice & Video Calls:** Open any contact or group and tap the Phone or Video button at the top of the chat.\n- **Add Friends:** Click **Add** in Contacts and search by exact `@username`.\n- **Languages:** Use the **Language** button at the top right to switch between Kinyarwanda, Swahili, English, and French.\n- **Low Internet:** Low-Data mode automatically keeps data usage compact below 5 Mbps.',
      rw: '**Uko bakoresha Elie Chat:**\n- **Guhamagara (Ijwi & Video):** Fungura ikiganiro cyangwa itsinda ukande akamenyetso ka Telefoni cyangwa Video hejuru.\n- **Kongeraho Inshuti:** Kanda **Ongera** muri Contacts ushakishishe `@username`.\n- **Ururimi:** Kanda ahari **Ururimi** hejuru iburyo uhitemo Ikinyarwanda, Igiswahili, Icyongereza, cyangwa Igifaransa.',
      sw: '**Mwongozo wa Haraka wa Elie Chat:**\n- **Simu ya Sauti na Video:** Fungua mazungumzo au kikundi kisha gusa kitufe cha Simu au Video juu.\n- **Kuongeza Marafiki:** Bonyeza **Ongeza** kwenye Anwani na utafute kwa `@username`.\n- **Lugha:** Tumia kitufe cha **Lugha** juu kulia kubadilisha Kinyarwanda, Kiswahili, Kiingereza, au Kifaransa.',
      fr: '**Guide rapide Elie Chat :**\n- **Appels Audio & Vidéo :** Ouvrez une discussion ou un groupe puis appuyez sur Téléphone ou Vidéo en haut.\n- **Ajouter un contact :** Cliquez sur **Ajouter** dans Contacts et cherchez par `@username`.\n- **Langue :** Utilisez le bouton **Langue** en haut à droite (Kinyarwanda, Swahili, Anglais, Français).',
    };
    return { answer: answers[lang], sources: [], engine: 'self-local' };
  }

  return null;
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 4500): Promise<any | null> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Api-User-Agent': 'ElieChatMetaAI/1.0 (https://elie-chat-delta.vercel.app)',
  };
  if (typeof window === 'undefined') {
    headers['User-Agent'] = 'ElieChatMetaAI/1.0 (https://elie-chat-delta.vercel.app)';
  }

  for (let attempt = 1; attempt <= 2; attempt++) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        signal: ctl.signal,
        headers,
      });
      if (res.ok) {
        return await res.json();
      }
      if (attempt < 2 && (res.status === 429 || res.status >= 502)) {
        await new Promise((r) => setTimeout(r, 350));
        continue;
      }
      return null;
    } catch {
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 250));
        continue;
      }
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

const CURRENCY_ALIASES: Record<string, string> = {
  usd: 'USD', dollar: 'USD', dollars: 'USD',
  rwf: 'RWF', frw: 'RWF',
  eur: 'EUR', euro: 'EUR', euros: 'EUR',
  gbp: 'GBP', pound: 'GBP', pounds: 'GBP',
  kes: 'KES', ksh: 'KES',
  ugx: 'UGX', ush: 'UGX',
  tzs: 'TZS', tsh: 'TZS',
  bif: 'BIF',
  cdf: 'CDF',
  zar: 'ZAR', rand: 'ZAR',
  ngn: 'NGN', naira: 'NGN',
  ghs: 'GHS', cedi: 'GHS',
  cad: 'CAD', aud: 'AUD', jpy: 'JPY', cny: 'CNY', inr: 'INR', aed: 'AED', chf: 'CHF',
};

async function tryCurrencyConversion(query: string, lang: AppLanguage): Promise<SelfEngineResult | null> {
  const m = query.match(
    /(?:convert\s+|how\s+much\s+is\s+|hindura\s+|badilisha\s+)?(\d+(?:,\d{3})*(?:\.\d+)?)\s*([A-Za-z]{3,10})\s+(?:to|in|into|mu|kwa|en)\s+([A-Za-z]{3,10})/i
  );
  if (!m) return null;

  const amount = Number(m[1].replace(/,/g, ''));
  const fromCode = CURRENCY_ALIASES[m[2].toLowerCase()];
  const toCode = CURRENCY_ALIASES[m[3].toLowerCase()];
  if (!Number.isFinite(amount) || !fromCode || !toCode) return null;

  if (fromCode === toCode) {
    return {
      answer: `${formatNumberClean(amount)} ${fromCode} = **${formatNumberClean(amount)} ${toCode}**`,
      sources: [],
      engine: 'self-local',
    };
  }

  const fxData = await fetchJsonWithTimeout(`https://open.er-api.com/v6/latest/${fromCode}`, 4500);
  const rate = fxData?.rates?.[toCode];
  if (typeof rate !== 'number' || !Number.isFinite(rate)) return null;

  const result = amount * rate;
  const formattedResult = formatNumberClean(Math.round(result * 100) / 100);
  const formattedRate = formatNumberClean(Math.round(rate * 10000) / 10000);

  const answers: Record<AppLanguage, string> = {
    en: `**Live Exchange Rate:** ${formatNumberClean(amount)} ${fromCode} = **${formattedResult} ${toCode}**\n- **Rate:** 1 ${fromCode} = ${formattedRate} ${toCode}`,
    rw: `**Ivunjisha rya none:** ${formatNumberClean(amount)} ${fromCode} = **${formattedResult} ${toCode}**\n- **Igipimo:** 1 ${fromCode} = ${formattedRate} ${toCode}`,
    sw: `**Kiwango cha Fedha cha Sasa:** ${formatNumberClean(amount)} ${fromCode} = **${formattedResult} ${toCode}**\n- **Kiwango:** 1 ${fromCode} = ${formattedRate} ${toCode}`,
    fr: `**Taux de change en direct :** ${formatNumberClean(amount)} ${fromCode} = **${formattedResult} ${toCode}**\n- **Taux :** 1 ${fromCode} = ${formattedRate} ${toCode}`,
  };

  return {
    answer: answers[lang],
    sources: [{ title: `ExchangeRate-API (${fromCode}/${toCode})`, uri: 'https://www.exchangerate-api.com/' }],
    engine: 'self-knowledge',
  };
}

async function tryLiveWeather(query: string, lang: AppLanguage): Promise<SelfEngineResult | null> {
  // Never hijack scientific/general concept questions like "What is climate change?" or "What is weather?"
  if (
    /\b(why does|how does|what causes|what is weather|what is meteorology|climate change|global warming|acid rain|rain\s*forest|weathering|definition|meaning)\b/i.test(
      query
    )
  ) {
    return null;
  }

  const weatherMatch =
    query.match(
      /(?:weather|forecast|temperature|is it raining|ikirere|ubushyuhe|hali ya hewa|joto|météo|température)\s+(?:like\s+in|in|at|for|of|cy'i|ry'i|y'i|i|ya|muri|kwa|à|en|au)\s+([A-Za-zÀ-ÿ\s-]{2,40})/i
    ) ||
    query.match(
      /^([A-Za-zÀ-ÿ\s-]{2,35})\s+(?:weather|forecast|météo|hali ya hewa|ikirere)\b/i
    );

  if (!weatherMatch) return null;

  const cityRaw = weatherMatch[1]
    .replace(/\b(today|now|right now|tomorrow|currently|this week|ubu|leo|kimeze|gite|uyu munsi|aujourd'hui|maintenant|please)\b/gi, '')
    .trim();
  if (
    !cityRaw ||
    cityRaw.length < 2 ||
    /^(ese|how|what|why|when|where|today|local|my|our|the|is|it|what's)$/i.test(cityRaw)
  ) {
    return null;
  }

  const geo = await fetchJsonWithTimeout(
    `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(cityRaw)}&count=3&language=${lang === 'fr' ? 'fr' : 'en'}&format=json`,
    4500
  );
  const results = Array.isArray(geo?.results) ? geo.results : [];
  if (results.length === 0) return null;

  // Prefer larger populated city matching query
  results.sort((a: any, b: any) => (b.population ?? 0) - (a.population ?? 0));
  const place = results[0];

  const forecast = await fetchJsonWithTimeout(
    `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&current=temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,weather_code&timezone=auto`,
    4500
  );
  const curr = forecast?.current;
  if (!curr || typeof curr.temperature_2m !== 'number') return null;

  const placeLabel = [place.name, place.country].filter(Boolean).join(', ');
  const condition = describeWeatherCode(Number(curr.weather_code ?? 0), lang);
  const temp = `${curr.temperature_2m}°C`;
  const feels = typeof curr.apparent_temperature === 'number' ? `${curr.apparent_temperature}°C` : temp;
  const wind = `${curr.wind_speed_10m ?? 0} km/h`;
  const humidity = `${curr.relative_humidity_2m ?? 0}%`;

  const answers: Record<AppLanguage, string> = {
    en: `**Live Weather · ${placeLabel}**\n- **Condition:** ${condition}\n- **Temperature:** ${temp} (feels like ${feels})\n- **Humidity:** ${humidity}\n- **Wind:** ${wind}`,
    rw: `**Ikirere muri ${placeLabel}**\n- **Uko bimeze:** ${condition}\n- **Ubushyuhe:** ${temp} (bwumvikana nka ${feels})\n- **Ubuhehere:** ${humidity}\n- **Umuyaga:** ${wind}`,
    sw: `**Hali ya Hewa · ${placeLabel}**\n- **Hali:** ${condition}\n- **Joto:** ${temp} (linahisika ${feels})\n- **Unyevu:** ${humidity}\n- **Upepo:** ${wind}`,
    fr: `**Météo en direct · ${placeLabel}**\n- **Temps :** ${condition}\n- **Température :** ${temp} (ressenti ${feels})\n- **Humidité :** ${humidity}\n- **Vent :** ${wind}`,
  };

  return {
    answer: answers[lang],
    sources: [{ title: `Open-Meteo · ${placeLabel}`, uri: 'https://open-meteo.com/' }],
    engine: 'self-knowledge',
  };
}

/**
 * Resolves exact deterministic calculations, unit conversions, live world clock, live FX, and live weather.
 * Used both on the server (before LLM) and in the zero-API-key self-engine for 100% numeric/live accuracy.
 */
export async function tryDeterministicOrLiveTool(
  query: string,
  language: AppLanguage
): Promise<SelfEngineResult | null> {
  const instant = tryInstantLocalAnswer(query, language);
  if (instant) return instant;

  const fx = await tryCurrencyConversion(query, language);
  if (fx) return fx;

  const weather = await tryLiveWeather(query, language);
  if (weather) return weather;

  return null;
}

type RelationalAttr =
  | 'capital'
  | 'population'
  | 'currency'
  | 'language'
  | 'leader'
  | 'prime_minister'
  | 'location'
  | 'founder'
  | 'birthdate'
  | 'area';

interface RelationalIntent {
  attribute: RelationalAttr;
  entity: string;
}

function detectRelationalIntent(rawQuery: string): RelationalIntent | null {
  const cleaned = rawQuery.trim().replace(/[?!.]+$/g, '').trim();

  const patterns: Array<{ attr: RelationalAttr; regex: RegExp }> = [
    {
      attr: 'capital',
      regex: /^(?:what is\s+(?:the\s+)?|quelle est\s+(?:la\s+)?|ni ikihe\s+|ni upi\s+)?(?:capital(?:\s+city)?|capitale|umurwa\s+mukuru|mji\s+mkuu)\s+(?:of|de|du|des|d'|wa|ya)\s+(.+)$/i,
    },
    {
      attr: 'population',
      regex: /^(?:what is\s+(?:the\s+)?|how many people live in\s+|quelle est\s+(?:la\s+)?|ni bangahe\s+)?(?:population|abaturage|idadi\s+ya\s+watu)\s+(?:of|in|de|du|des|d'|wa|ya|muri)?\s*(.+)$/i,
    },
    {
      attr: 'currency',
      regex: /^(?:what\s+(?:is\s+the\s+)?currency\s+(?:of|in|used in)|which currency does\s+(.+?)\s+use|what currency does\s+(.+?)\s+use|quelle est la monnaie de|ni ayahe mafaranga akoreshwa muri|sarafu ya)\s*(.*)$/i,
    },
    {
      attr: 'language',
      regex: /^(?:what\s+(?:are\s+the\s+|is\s+the\s+)?official\s+languages?\s+(?:of|in)|what languages are spoken in|quelles langues parle-t-on en|ni izihe ndimi zivugwa muri|lugha za)\s+(.+)$/i,
    },
    {
      attr: 'prime_minister',
      regex: /^(?:who\s+is\s+(?:the\s+)?|qui\s+est\s+(?:le\s+)?|ni\s+nde\s+|nani\s+ni\s+)(?:prime\s+minister|premier\s+ministre|minisitiri\s+w'intebe|waziri\s+mkuu)\s+(?:of|de|du|des|d'|wa|ya)\s+(.+)$/i,
    },
    {
      attr: 'leader',
      regex: /^(?:who\s+is\s+(?:the\s+)?|qui\s+est\s+(?:le\s+)?|ni\s+nde\s+|nani\s+ni\s+)(?:president|head\s+of\s+state|king|monarch|président|perezida|rais)\s+(?:of|de|du|des|d'|wa|ya)\s+(.+)$/i,
    },
    {
      attr: 'founder',
      regex: /^(?:who\s+(?:is\s+the\s+)?(?:founder|created|founded|invented|started)|qui\s+a\s+(?:fondé|créé|inventé)|ni\s+nde\s+washinze)\s+(?:of\s+|de\s+)?(.+)$/i,
    },
    {
      attr: 'birthdate',
      regex: /^(?:when\s+was\s+|quand\s+est\s+né\s+|ryari\s+)(.+?)(?:\s+born|\s+founded|\s+created|\s+established)?$/i,
    },
    {
      attr: 'area',
      regex: /^(?:what is\s+(?:the\s+)?|how big is\s+)?(?:area|size|superficie|ubuso|eneo)\s+(?:of|de|du|ya|wa)\s+(.+)$/i,
    },
    {
      attr: 'location',
      regex: /^(?:where is|où se trouve|où est|ni hehe|iko wapi)\s+(.+)$/i,
    },
  ];

  for (const { attr, regex } of patterns) {
    const match = cleaned.match(regex);
    if (match) {
      const entity = (match[1] || match[2] || match[3] || '')
        .replace(/^(?:the|a|an|le|la|l'|un|une)\s+/i, '')
        .replace(/\s+(?:today|currently|now|use|located)$/i, '')
        .trim();
      if (entity.length >= 2) {
        return { attribute: attr, entity };
      }
    }
  }
  return null;
}

async function queryTrustedFactConcise(
  rawQuery: string,
  intent: RelationalIntent,
  lang: AppLanguage,
  webVerify: MultiWebsiteVerificationResult
): Promise<SelfEngineResult | null> {
  const trustedHits = webVerify.hits.filter((h) => isTrustedAuthorityDomain(h.domain));
  const trustedDeep = webVerify.deepReads.filter((d) => isTrustedAuthorityDomain(d.domain));
  if (trustedHits.length === 0 && trustedDeep.length === 0) return null;

  const entityLower = intent.entity.toLowerCase();
  const candidates: Array<{ text: string; url: string; title: string; domain: string }> = [];

  for (const d of trustedDeep) {
    const clean = (d.extract.split('\n\n')[0] || d.extract).trim();
    if (clean.length >= 25 && !/\bTriple\s+Helix\b/i.test(clean)) {
      candidates.push({ text: clean, url: d.url, title: d.title, domain: d.domain });
    }
  }
  for (const h of trustedHits) {
    if (h.snippet && h.snippet.length >= 25 && !/\bTriple\s+Helix\b/i.test(h.snippet)) {
      candidates.push({ text: h.snippet, url: h.url, title: h.title, domain: h.domain });
    }
  }

  const best =
    candidates.find((c) => c.text.toLowerCase().includes(entityLower)) || candidates[0];
  if (!best) return null;

  // Rule 2: For PRESIDENT, NAME, DATE -> give name + 1 crisp sentence ONLY
  const firstSentence = best.text.split(/(?<=[.!?])\s+/)[0]?.trim() || best.text.slice(0, 240);
  let conciseText =
    firstSentence.length > 260 ? `${firstSentence.slice(0, 255).replace(/[,;:\s]+$/, '')}.` : firstSentence;

  if (lang !== 'en') {
    conciseText = await translateAnswerToLanguage(conciseText, lang, 'en');
  }

  const sources: SelfEngineSource[] = trustedHits.slice(0, 6).map((h) => ({ title: h.title, uri: h.url }));
  if (sources.length === 0) {
    sources.push({ title: best.title, uri: best.url });
  }

  const normalizedCheck = normalizeMetaAiQuery(rawQuery);
  const answer =
    /\bfred\s+gisa\s+rwigema\b/i.test(normalizedCheck) && !/fred\s+gisa\s+rwigema/i.test(conciseText)
      ? `**Fred Gisa Rwigema** — ${conciseText}`
      : conciseText;

  return {
    answer: appendSourceFooter(answer, sources, best.domain),
    sources,
    engine: 'self-knowledge',
    effectiveLanguage: lang,
  };
}

export async function answerWithMetaAiSelfEngine(params: {
  query: string;
  language: AppLanguage;
  history?: Array<{ role: string; text: string }>;
  lowBandwidth?: boolean;
  allowDuckDuckGo?: boolean;
  allowWebSearch?: boolean;
  preFetchedWeb?: MultiWebsiteVerificationResult;
  preFetchedMedia?: { mapData: MetaAiMapLocation | null; images: MetaAiImage[] };
}): Promise<SelfEngineResult> {
  const {
    query,
    language,
    history = [],
    lowBandwidth = false,
    allowDuckDuckGo = false,
    allowWebSearch = allowDuckDuckGo,
    preFetchedWeb,
    preFetchedMedia,
  } = params;

  // Normalize query (e.g. Gisa -> Fred Gisa Rwigema; never search 1-word "Gisa")
  const normalizedRawQuery = normalizeMetaAiQuery(query);

  // 0. Detect language cleanly (en -> en, rw -> rw) & translate for search if non-English
  const bilingual = await detectAndTranslateQuery(normalizedRawQuery, language);
  const effectiveLang = bilingual.effectiveReplyLang;
  const searchQuery = normalizeMetaAiQuery(bilingual.englishQuery || normalizedRawQuery);

  // 0b. ElieChat co-founder memory (Name and School ONLY; never DOB or place of birth)
  if (isElieChatCoFounderQuestion(normalizedRawQuery) || isElieChatCoFounderQuestion(searchQuery)) {
    return getElieChatCoFounderAnswer(effectiveLang);
  }

  // 0c. Simple greetings
  if (
    /^(?:hi|hello|hey|good\s+(?:morning|afternoon|evening)|muraho|mwiriwe|mwaramutse|amakuru(?:\s+yawe)?|habari|mambo|bonjour|salut|bonsoir)(?:\s+meta\s*ai|\s+test)?[!?.]*$/i.test(
      normalizedRawQuery.trim()
    )
  ) {
    const greetReplies: Record<AppLanguage, string> = {
      en: 'Hello! I am Meta AI inside ElieChat. Ask me any question or upload an image and I will answer using trusted sources.',
      rw: 'Muraho! Ndi Meta AI muri ElieChat. Mbaza ikibazo icyo ari cyo cyose cyangwa wohereze ifoto nguhe igisubizo cyizewe.',
      sw: 'Habari! Mimi ni Meta AI ndani ya ElieChat. Niulize swali lolote au pakia picha.',
      fr: 'Bonjour ! Je suis Meta AI dans ElieChat. Posez-moi une question ou envoyez une image.',
    };
    return {
      answer: appendSourceFooter(greetReplies[effectiveLang], [], 'ElieChat Official'),
      sources: [],
      engine: 'self-local',
      effectiveLanguage: effectiveLang,
    };
  }

  // 1. Exact deterministic math, conversions, time, FX, and live weather
  const toolDirect = await tryDeterministicOrLiveTool(normalizedRawQuery, effectiveLang);
  if (toolDirect) {
    return {
      ...toolDirect,
      answer: appendSourceFooter(toolDirect.answer, toolDirect.sources, 'ElieChat Utilities'),
      effectiveLanguage: effectiveLang,
    };
  }
  if (bilingual.wasTranslated) {
    const toolTranslated = await tryDeterministicOrLiveTool(searchQuery, effectiveLang);
    if (toolTranslated) {
      return {
        ...toolTranslated,
        answer: appendSourceFooter(toolTranslated.answer, toolTranslated.sources, 'ElieChat Utilities'),
        effectiveLanguage: effectiveLang,
      };
    }
  }

  // 1b. Picture-only requests
  if (allowWebSearch && (isPictureOnlyRequest(normalizedRawQuery) || isPictureOnlyRequest(searchQuery))) {
    const picMedia = preFetchedMedia || (await gatherPicturesAndMapContext(searchQuery, { lowBandwidth }));
    if (picMedia.images.length > 0 || picMedia.mapData) {
      const picSources: SelfEngineSource[] = [];
      const seenPicUris = new Set<string>();
      if (picMedia.mapData?.googleMapsUri) {
        seenPicUris.add(picMedia.mapData.googleMapsUri);
        picSources.push({
          title: `Google Maps · ${picMedia.mapData.name}`,
          uri: picMedia.mapData.googleMapsUri,
        });
      }
      for (const img of picMedia.images) {
        const uri = img.sourceUrl || img.url;
        if (uri && !seenPicUris.has(uri)) {
          seenPicUris.add(uri);
          picSources.push({ title: img.sourceName || img.title, uri });
        }
      }
      return {
        answer: '',
        sources: picSources,
        engine: 'self-knowledge',
        effectiveLanguage: effectiveLang,
        ...(picMedia.images.length > 0 ? { images: picMedia.images } : {}),
        ...(picMedia.mapData ? { mapData: picMedia.mapData } : {}),
      };
    }
  }

  // 2. Direct pasted URL reading (trusted domains only)
  const pastedUrls = allowWebSearch ? extractUrlsFromText(normalizedRawQuery) : [];
  const effectiveSearchQuery =
    pastedUrls.length > 0
      ? searchQuery.replace(/https?:\/\/\S+/gi, '').trim() || pastedUrls[0]
      : searchQuery;
  if (pastedUrls.length > 0) {
    const firstHost = getHostname(pastedUrls[0]);
    if (isTrustedAuthorityDomain(firstHost)) {
      const [pageData, extraWeb] = await Promise.all([
        readWebsiteExtract(pastedUrls[0], effectiveSearchQuery, lowBandwidth ? 2 : 4),
        verifyAcrossMultipleWebsites(effectiveSearchQuery, {
          lowBandwidth,
          includeNews: true,
          deepReadPages: false,
        }),
      ]);
      if (pageData) {
        const linkSources: SelfEngineSource[] = [{ title: pageData.title, uri: pageData.url }];
        const seenLinkUris = new Set<string>([pageData.url]);
        for (const h of extraWeb.hits) {
          if (isTrustedAuthorityDomain(h.domain) && !seenLinkUris.has(h.url) && linkSources.length < MAX_VERIFICATION_WEBSITES) {
            seenLinkUris.add(h.url);
            linkSources.push({ title: h.title, uri: h.url });
          }
        }
        let body = `**${pageData.title}**\n${pageData.extract}`;
        if (effectiveLang !== 'en') {
          body = await translateAnswerToLanguage(body, effectiveLang, 'en');
        }
        return {
          answer: appendSourceFooter(body, linkSources, firstHost),
          sources: linkSources,
          engine: 'self-knowledge',
          effectiveLanguage: effectiveLang,
        };
      }
    }
  }

  const cleanLookupQuery =
    pastedUrls.length > 0
      ? effectiveSearchQuery || searchQuery
      : searchQuery;

  const fallbackTopic = [...history]
    .reverse()
    .find((h) => h.role === 'user' && h.text.trim().length > 4)?.text;
  const topic =
    cleanLookupQuery.trim().length >= 3 ? cleanLookupQuery.trim() : (fallbackTopic || normalizedRawQuery);

  // 3. Trusted sources only search (NO Wikipedia, NO Wikidata, NO DictionaryAPI, NO TikTok, NO blogs)
  const multiWebPromise: Promise<MultiWebsiteVerificationResult> = preFetchedWeb
    ? Promise.resolve(preFetchedWeb)
    : allowWebSearch
      ? verifyAcrossMultipleWebsites(topic, {
          lowBandwidth,
          includeNews: true,
          deepReadPages: !lowBandwidth,
        })
      : Promise.resolve({ hits: [], deepReads: [], distinctDomainsCount: 0, verifiedDomains: [] });

  const mediaPromise = preFetchedMedia
    ? Promise.resolve(preFetchedMedia)
    : allowWebSearch
      ? gatherPicturesAndMapContext(topic, { lowBandwidth })
      : Promise.resolve({ mapData: null, images: [] as MetaAiImage[] });

  const [multiWeb, mediaCtx] = await Promise.all([multiWebPromise, mediaPromise]);

  const isAgriculture = isPlantOrAgricultureQuery(`${normalizedRawQuery} ${searchQuery}`);
  const isStudent = isSchoolStudiesQuery(`${normalizedRawQuery} ${searchQuery}`);

  const isBannedResultNoise = (txt: string): boolean => {
    if (/\bTriple\s+Helix\b/i.test(txt)) return true;
    if (isAgriculture && /\b(?:1942|united\s+states\s+corn\s+belt|usda\s+1942|american\s+midwest)\b/i.test(txt)) {
      return true;
    }
    return false;
  };

  const trustedHits = multiWeb.hits.filter(
    (h) =>
      isTrustedAuthorityDomain(h.domain) &&
      !isBannedResultNoise(`${h.title} ${h.snippet}`)
  );
  const trustedDeepReads = multiWeb.deepReads.filter(
    (d) =>
      isTrustedAuthorityDomain(d.domain) &&
      !isBannedResultNoise(`${d.title} ${d.extract}`)
  );

  // Check concise relational fact intent (President, Name, Date) purely via trusted sources
  const relIntent =
    detectRelationalIntent(normalizedRawQuery) ||
    (bilingual.wasTranslated ? detectRelationalIntent(searchQuery) : null);
  if (relIntent && !isStudent && !isAgriculture) {
    const conciseFact = await queryTrustedFactConcise(
      normalizedRawQuery,
      relIntent,
      effectiveLang,
      { ...multiWeb, hits: trustedHits, deepReads: trustedDeepReads }
    );
    if (conciseFact) {
      const relSources = [...conciseFact.sources];
      if (mediaCtx.mapData && !relSources.some((s) => s.uri === mediaCtx.mapData!.googleMapsUri)) {
        relSources.push({
          title: `Google Maps · ${mediaCtx.mapData.name}`,
          uri: mediaCtx.mapData.googleMapsUri,
        });
      }
      return {
        ...conciseFact,
        sources: relSources,
        ...(mediaCtx.images.length > 0 ? { images: mediaCtx.images } : {}),
        ...(mediaCtx.mapData ? { mapData: mediaCtx.mapData } : {}),
      };
    }
  }

  // Zero-hallucination gate: If NO reliable answer found in trusted sources, refuse cleanly!
  if (trustedHits.length === 0 && trustedDeepReads.length === 0) {
    if (mediaCtx.mapData || (wantsExplicitPictures(normalizedRawQuery) && mediaCtx.images.length > 0)) {
      const picSources: SelfEngineSource[] = [];
      if (mediaCtx.mapData) {
        picSources.push({ title: `Google Maps · ${mediaCtx.mapData.name}`, uri: mediaCtx.mapData.googleMapsUri });
      }
      for (const img of mediaCtx.images) {
        if (img.sourceUrl) picSources.push({ title: img.sourceName || img.title, uri: img.sourceUrl });
      }
      const label = mediaCtx.mapData
        ? `**${mediaCtx.mapData.name}**${mediaCtx.mapData.address ? ` — ${mediaCtx.mapData.address}` : ''}`
        : `**${topic}**`;
      return {
        answer: appendSourceFooter(label, picSources, 'maps.google.com'),
        sources: picSources,
        engine: 'self-knowledge',
        effectiveLanguage: effectiveLang,
        ...(mediaCtx.images.length > 0 ? { images: mediaCtx.images } : {}),
        ...(mediaCtx.mapData ? { mapData: mediaCtx.mapData } : {}),
      };
    }

    return {
      answer: NO_TRUSTED_ANSWER_TEXT,
      sources: [],
      engine: 'self-knowledge',
      effectiveLanguage: effectiveLang,
    };
  }

  const sources: SelfEngineSource[] = [];
  const seenUrls = new Set<string>();
  const addSource = (title: string, uri: string) => {
    if (!uri || seenUrls.has(uri) || sources.length >= MAX_VERIFICATION_WEBSITES) return;
    seenUrls.add(uri);
    sources.push({ title, uri });
  };

  for (const h of trustedHits) {
    addSource(h.title, h.url);
  }
  for (const d of trustedDeepReads) {
    addSource(d.title, d.url);
  }
  if (mediaCtx.mapData) {
    addSource(`Google Maps · ${mediaCtx.mapData.name}`, mediaCtx.mapData.googleMapsUri);
  }

  const isPdfHit = (h: { url: string; title: string }) =>
    /\.(pdf|docx?|xlsx?|pptx?|zip)(\?|$)/i.test(h.url) || /^PDF\b/i.test(h.title.trim());

  const wantsListFormat =
    /\b(list|name|examples? of|types? of|kinds? of|what are the|mention|rondora|urutonde|vuga|taja|orodhesha|lister|liste)\b/i.test(
      `${normalizedRawQuery} ${searchQuery}`
    );
  const requestedCountMatch = `${normalizedRawQuery} ${searchQuery}`.match(
    /\b(?:list|name|give|mention|taja|vuga)\s+(\d{1,2})\b/i
  );
  const requestedListCount = requestedCountMatch
    ? Math.min(10, Math.max(1, Number(requestedCountMatch[1])))
    : 5;

  const isConciseFact = !wantsListFormat && isConcisePresidentNameDateQuery(`${normalizedRawQuery} ${searchQuery}`);
  const isExplain = !wantsListFormat && !isConciseFact && isExplainRequestQuery(`${normalizedRawQuery} ${searchQuery}`);

  const topicCoreWords = extractQueryKeywords(topic).filter((w) => w.length >= 2);
  const scoreSnippetMatch = (txt: string): number => {
    const low = txt.toLowerCase();
    return topicCoreWords.filter((w) => low.includes(w)).length;
  };

  const cleanText = (txt: string): string =>
    txt
      .replace(/%PDF-|\/FlateDecode|\bendobj\b|\/Type\/XRef/gi, '')
      .replace(/This site uses cookies[\s\S]*$/i, '')
      .replace(/\s+/g, ' ')
      .trim();

  const candidateSnippets = [
    ...trustedDeepReads.map((d) => ({ text: cleanText(d.extract), domain: d.domain, isPdf: false })),
    ...trustedHits
      .filter((h) => !isPdfHit(h) && h.snippet.length >= 30)
      .map((h) => ({ text: cleanText(h.snippet), domain: dHost(h.domain), isPdf: false })),
    ...trustedHits
      .filter((h) => h.snippet.length >= 25)
      .map((h) => ({ text: cleanText(h.snippet), domain: dHost(h.domain), isPdf: true })),
  ]
    .filter((c) => c.text.length >= 25 && !isBannedResultNoise(c.text))
    .sort((a, b) => {
      const aEncyclo = isConciseFact && /(britannica|bbc|gov\.rw|cnlg\.gov\.rw|newtimes\.co\.rw|igihe\.com|un\.org)/i.test(a.domain) ? 3 : 0;
      const bEncyclo = isConciseFact && /(britannica|bbc|gov\.rw|cnlg\.gov\.rw|newtimes\.co\.rw|igihe\.com|un\.org)/i.test(b.domain) ? 3 : 0;
      const diff = (scoreSnippetMatch(b.text) + bEncyclo) - (scoreSnippetMatch(a.text) + aEncyclo);
      return diff;
    });

  function dHost(domain: string): string {
    return domain;
  }

  if (candidateSnippets.length === 0) {
    return {
      answer: NO_TRUSTED_ANSWER_TEXT,
      sources: [],
      engine: 'self-knowledge',
      effectiveLanguage: effectiveLang,
    };
  }

  let bodyText = '';
  const leadText = candidateSnippets[0].text;
  const leadDomain = candidateSnippets[0].domain;

  if (wantsListFormat) {
    // Rule 2: LIST -> Short bullet points ONLY. No long story.
    const bulletItems: string[] = [];
    const seenItems = new Set<string>();
    const combinedRaw = candidateSnippets.slice(0, 6).map((c) => c.text).join('\n');
    const explicitLines = combinedRaw
      .split(/\n|(?:\s*[;•]\s*)/)
      .map((l) => l.replace(/^(?:[-*•]+|\d+[.)])\s*/, '').trim())
      .filter((l) => l.length >= 8 && l.length <= 160 && !isBannedResultNoise(l));

    const sourceLines =
      explicitLines.length >= 2
        ? explicitLines
        : combinedRaw
            .split(/(?<=[.!?])\s+/)
            .map((s) => s.trim())
            .filter((s) => s.length >= 12 && s.length <= 160);

    for (const item of sourceLines) {
      const key = item.toLowerCase().slice(0, 40);
      if (seenItems.has(key)) continue;
      seenItems.add(key);
      bulletItems.push(`- ${item}`);
      if (bulletItems.length >= requestedListCount) break;
    }
    bodyText = bulletItems.join('\n') || `- ${leadText.slice(0, 160)}`;
  } else if (isConciseFact) {
    // Rule 2: PRESIDENT / NAME / DATE -> Name + 1 sentence ONLY
    const firstSentence =
      leadText.split(/(?<!\b(?:St|Mr|Mrs|Ms|Dr|Prof|Rev|Inc|Ltd|U\.S))\.\s+|(?<=[!?])\s+/)[0]?.trim() ||
      leadText.slice(0, 240);
    bodyText =
      /\bfred\s+gisa\s+rwigema\b/i.test(normalizedRawQuery) && !/fred\s+gisa\s+rwigema/i.test(firstSentence)
        ? `**Fred Gisa Rwigema** — ${firstSentence}`
        : firstSentence;
  } else if (isExplain) {
    // Rule 2: EXPLAIN -> 3-5 simple steps
    const combinedExplain = candidateSnippets
      .slice(0, 4)
      .map((c) => c.text)
      .slice(0, 4)
      .join(' ');
    bodyText = formatAs3To5Steps(combinedExplain);
  } else {
    const secondary = candidateSnippets.find((c) => c.domain !== leadDomain);
    const conciseMain = leadText.slice(0, 500).trim();
    const secondaryLine = secondary ? `\n\n- **${secondary.domain}:** ${secondary.text.slice(0, 240).trim()}` : '';
    bodyText = `${conciseMain}${secondaryLine}`;
  }

  // Translate main answer cleanly to user's language (rw -> rw, en -> en)
  if (effectiveLang !== 'en') {
    bodyText = await translateAnswerToLanguage(bodyText, effectiveLang, 'en');
  }

  // Rule 2 (Agriculture): Always provide practical Rwandan farmer guidance (where to buy seeds/fertilizer, price, planting)
  if (isAgriculture && !wantsListFormat) {
    const farmerGuide = buildRwandaFarmerPracticalGuide(`${normalizedRawQuery} ${searchQuery}`, effectiveLang);
    bodyText = `${farmerGuide}\n\n${bodyText}`;
  }

  // Rule 3: For Student section (2-3 links from scholar/eric/doi + simple Kinyarwanda paper summary + 1 Rwanda example)
  if (isStudent && !wantsListFormat && !isConciseFact) {
    bodyText = `${bodyText}\n\n${buildForStudentSection(topic, effectiveLang)}`;
  }

  return {
    answer: appendSourceFooter(bodyText, sources, leadDomain),
    sources,
    engine: 'self-knowledge',
    effectiveLanguage: effectiveLang,
    ...(mediaCtx.images.length > 0 ? { images: mediaCtx.images } : {}),
    ...(mediaCtx.mapData ? { mapData: mediaCtx.mapData } : {}),
  };
}

