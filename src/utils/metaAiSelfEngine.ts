import { AppLanguage } from '../types';
import {
  detectAndTranslateQuery,
  extractQueryKeywords,
  extractUrlsFromText,
  isPlantOrAgricultureQuery,
  MAX_VERIFICATION_WEBSITES,
  MultiWebsiteVerificationResult,
  normalizeKinyarwandaMath,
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
  const answers: Record<AppLanguage, string> = {
    en:
      'The co-founder of **ElieChat** is **Elie MANIRAKIZA**.\n\n' +
      '- **University & Program:** Student at **UR CAFF** in **Crop Production (Y1)**\n' +
      '- **Date of Birth:** **25/07/2006**\n' +
      '- **Birthplace:** **Rwanda, Nyagatare District** (Tabagwe Sector)\n' +
      '- **Secondary Education:** Studied **MCB** in secondary at **Tabagwe**',
    rw:
      'Uwatangije (**co-founder**) **ElieChat / iyi App** ni **Elie MANIRAKIZA**.\n\n' +
      '- **Kaminuza n’ishami:** Ni umunyeshuri muri **UR CAFF** mu ishami rya **Crop Production (Y1)**\n' +
      '- **Itariki y’amavuko:** **25/07/2006**\n' +
      '- **Aho yavukiye:** **Mu Rwanda, Akarere ka Nyagatare** (Umurenge wa Tabagwe)\n' +
      '- **Amashuri yisumbuye:** Yize **MCB** mu mashuri yisumbuye i **Tabagwe**',
    sw:
      'Mwanzilishi mwenza (**co-founder**) wa **ElieChat / App hii** ni **Elie MANIRAKIZA**.\n\n' +
      '- **Chuo na Masomo:** Mwanafunzi katika **UR CAFF** akisomea **Crop Production (Y1)**\n' +
      '- **Tarehe ya kuzaliwa:** **25/07/2006**\n' +
      '- **Mahali alipozaliwa:** **Rwanda, Wilaya ya Nyagatare** (Sekta ya Tabagwe)\n' +
      '- **Sekondari:** Alisoma **MCB** katika shule ya sekondari **Tabagwe**',
    fr:
      'Le co-fondateur d’**ElieChat / cette application** est **Elie MANIRAKIZA**.\n\n' +
      '- **Université & Filière :** Étudiant à l’**UR CAFF** en **Crop Production (Y1)**\n' +
      '- **Date de naissance :** **25/07/2006**\n' +
      '- **Lieu de naissance :** **Rwanda, District de Nyagatare** (Secteur de Tabagwe)\n' +
      '- **Secondaire :** A étudié **MCB** au secondaire à **Tabagwe**',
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

function pickBestClaims(claimsList: any[]): any[] {
  if (!Array.isArray(claimsList) || claimsList.length === 0) return [];
  const valid = claimsList.filter((c) => c && c.rank !== 'deprecated' && c.mainsnak?.datavalue);
  if (valid.length === 0) return [];

  const currentYear = new Date().getUTCFullYear();
  const nonEnded = valid.filter((c) => {
    const endTime = c.qualifiers?.P582?.[0]?.datavalue?.value?.time;
    if (typeof endTime !== 'string') return true;
    const yearMatch = endTime.match(/^[+-]?(\d{4})/);
    return yearMatch ? Number(yearMatch[1]) > currentYear : false;
  });

  const pool = nonEnded.length > 0 ? nonEnded : valid;
  const preferred = pool.filter((c) => c.rank === 'preferred');
  if (preferred.length > 0) return preferred;

  // Sort by point-in-time (P585) or start-time (P580) descending if present
  return [...pool].sort((a, b) => {
    const timeA = String(a.qualifiers?.P585?.[0]?.datavalue?.value?.time || a.qualifiers?.P580?.[0]?.datavalue?.value?.time || '');
    const timeB = String(b.qualifiers?.P585?.[0]?.datavalue?.value?.time || b.qualifiers?.P580?.[0]?.datavalue?.value?.time || '');
    return timeB.localeCompare(timeA);
  });
}

function formatWikidataDate(rawTime: string): string {
  const m = rawTime.match(/^[+-]?(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return rawTime;
  const [, y, mo, d] = m;
  if (mo === '00' || d === '00') return y;
  return `${y}-${mo}-${d}`;
}

async function queryWikidataFact(
  intent: RelationalIntent,
  lang: AppLanguage,
  verificationQuery?: string,
  allowWebSearch = false,
  lowBandwidth = false,
  preFetchedWeb?: MultiWebsiteVerificationResult
): Promise<SelfEngineResult | null> {
  const [searchData, webVerify] = await Promise.all([
    fetchJsonWithTimeout(
      `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(intent.entity)}&language=en&limit=4&format=json&origin=*`,
      4000
    ),
    preFetchedWeb
      ? Promise.resolve(preFetchedWeb)
      : allowWebSearch && verificationQuery
        ? verifyAcrossMultipleWebsites(verificationQuery, {
            lowBandwidth,
            includeNews: true,
            deepReadPages: false,
          })
        : Promise.resolve(null),
  ]);
  const candidates = Array.isArray(searchData?.search) ? searchData.search : [];
  if (candidates.length === 0) return null;

  // Skip Wikimedia disambiguation/list items
  const entityCandidate = candidates.find(
    (c: any) => !/disambiguation|wikimedia list/i.test(String(c.description || ''))
  ) || candidates[0];
  const entityId = entityCandidate?.id;
  if (!entityId) return null;

  const entRes = await fetchJsonWithTimeout(
    `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${entityId}&props=claims|labels|descriptions&languages=${lang}|en&format=json&origin=*`,
    4500
  );
  const entity = entRes?.entities?.[entityId];
  if (!entity || !entity.claims) return null;

  const entityLabel =
    entity.labels?.[lang]?.value || entity.labels?.en?.value || entityCandidate.label || intent.entity;
  const claims = entity.claims;

  const resolveQidLabels = async (qids: string[]): Promise<string[]> => {
    if (qids.length === 0) return [];
    const unique = Array.from(new Set(qids)).slice(0, 5);
    const labelRes = await fetchJsonWithTimeout(
      `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${unique.join('|')}&props=labels&languages=${lang}|en&format=json&origin=*`,
      4000
    );
    return unique
      .map((id) => {
        const lbl = labelRes?.entities?.[id]?.labels;
        return lbl?.[lang]?.value || lbl?.en?.value || '';
      })
      .filter(Boolean);
  };

  const sourceUri = `https://www.wikidata.org/wiki/${entityId}`;
  const wikiTitleForContext = entity.labels?.en?.value || entityLabel;

  let factLine = '';

  if (intent.attribute === 'capital') {
    const capClaims = pickBestClaims(claims.P36);
    const qids = capClaims.map((c) => c.mainsnak?.datavalue?.value?.id).filter(Boolean);
    const labels = await resolveQidLabels(qids);
    if (labels.length > 0) {
      const val = labels.join(', ');
      const map: Record<AppLanguage, string> = {
        en: `The capital of **${entityLabel}** is **${val}**.`,
        rw: `Umurwa mukuru wa **${entityLabel}** ni **${val}**.`,
        sw: `Mji mkuu wa **${entityLabel}** ni **${val}**.`,
        fr: `La capitale de **${entityLabel}** est **${val}**.`,
      };
      factLine = map[lang];
    }
  } else if (intent.attribute === 'leader' || intent.attribute === 'prime_minister') {
    const prop = intent.attribute === 'prime_minister' ? 'P6' : 'P35';
    const leaderClaims = pickBestClaims(claims[prop] || claims.P6 || claims.P35);
    const qids = leaderClaims.map((c) => c.mainsnak?.datavalue?.value?.id).filter(Boolean);
    const labels = await resolveQidLabels(qids);
    if (labels.length > 0) {
      const val = labels[0];
      const map: Record<AppLanguage, string> = {
        en:
          intent.attribute === 'prime_minister'
            ? `The Prime Minister / head of government of **${entityLabel}** is **${val}**.`
            : `The President / head of state of **${entityLabel}** is **${val}**.`,
        rw:
          intent.attribute === 'prime_minister'
            ? `Minisitiri w’Intebe wa **${entityLabel}** ni **${val}**.`
            : `Perezida / umukuru w’igihugu wa **${entityLabel}** ni **${val}**.`,
        sw:
          intent.attribute === 'prime_minister'
            ? `Waziri Mkuu wa **${entityLabel}** ni **${val}**.`
            : `Rais / mkuu wa nchi wa **${entityLabel}** ni **${val}**.`,
        fr:
          intent.attribute === 'prime_minister'
            ? `Le Premier ministre de **${entityLabel}** est **${val}**.`
            : `Le président / chef d'État de **${entityLabel}** est **${val}**.`,
      };
      factLine = map[lang];
    }
  } else if (intent.attribute === 'population') {
    const popClaims = pickBestClaims(claims.P1082);
    const top = popClaims[0];
    const amt = top?.mainsnak?.datavalue?.value?.amount;
    if (amt) {
      const num = Number(String(amt).replace(/^\+/, ''));
      const pt = top?.qualifiers?.P585?.[0]?.datavalue?.value?.time;
      const year = pt ? formatWikidataDate(pt).slice(0, 4) : '';
      const yearSuffix = year ? ` (${year})` : '';
      if (Number.isFinite(num)) {
        const formatted = num.toLocaleString('en-US');
        const map: Record<AppLanguage, string> = {
          en: `The population of **${entityLabel}** is **${formatted}**${yearSuffix}.`,
          rw: `Umubare w’abaturage ba **${entityLabel}** ni **${formatted}**${yearSuffix}.`,
          sw: `Idadi ya watu wa **${entityLabel}** ni **${formatted}**${yearSuffix}.`,
          fr: `La population de **${entityLabel}** est de **${formatted}** habitants${yearSuffix}.`,
        };
        factLine = map[lang];
      }
    }
  } else if (intent.attribute === 'currency') {
    const curClaims = pickBestClaims(claims.P38);
    const qids = curClaims.map((c) => c.mainsnak?.datavalue?.value?.id).filter(Boolean);
    const labels = await resolveQidLabels(qids);
    if (labels.length > 0) {
      const val = labels.join(', ');
      const map: Record<AppLanguage, string> = {
        en: `The currency of **${entityLabel}** is the **${val}**.`,
        rw: `Ifaranga rikoreshwa muri **${entityLabel}** ni **${val}**.`,
        sw: `Sarafu inayotumika **${entityLabel}** ni **${val}**.`,
        fr: `La monnaie de **${entityLabel}** est : **${val}**.`,
      };
      factLine = map[lang];
    }
  } else if (intent.attribute === 'language') {
    const langClaims = pickBestClaims(claims.P37);
    const qids = langClaims.map((c) => c.mainsnak?.datavalue?.value?.id).filter(Boolean);
    const labels = await resolveQidLabels(qids);
    if (labels.length > 0) {
      const val = labels.join(', ');
      const map: Record<AppLanguage, string> = {
        en: `Official language(s) of **${entityLabel}**: **${val}**.`,
        rw: `Indimi zemewe mu gihugu cya **${entityLabel}**: **${val}**.`,
        sw: `Lugha rasmi za **${entityLabel}**: **${val}**.`,
        fr: `Langue(s) officielle(s) de **${entityLabel}** : **${val}**.`,
      };
      factLine = map[lang];
    }
  } else if (intent.attribute === 'founder') {
    const fClaims = pickBestClaims(claims.P112 || claims.P170 || claims.P169);
    const qids = fClaims.map((c) => c.mainsnak?.datavalue?.value?.id).filter(Boolean);
    const labels = await resolveQidLabels(qids);
    if (labels.length > 0) {
      const val = labels.join(', ');
      const map: Record<AppLanguage, string> = {
        en: `**${entityLabel}** was founded / created by **${val}**.`,
        rw: `**${entityLabel}** yashinzwe na **${val}**.`,
        sw: `**${entityLabel}** ilianzishwa / ilibuniwa na **${val}**.`,
        fr: `**${entityLabel}** a été fondé(e) / créé(e) par **${val}**.`,
      };
      factLine = map[lang];
    }
  } else if (intent.attribute === 'birthdate') {
    const dClaims = pickBestClaims(claims.P569 || claims.P571);
    const rawTime = dClaims[0]?.mainsnak?.datavalue?.value?.time;
    if (typeof rawTime === 'string') {
      const formattedDate = formatWikidataDate(rawTime);
      const map: Record<AppLanguage, string> = {
        en: `**${entityLabel}**: **${formattedDate}**.`,
        rw: `**${entityLabel}**: **${formattedDate}**.`,
        sw: `**${entityLabel}**: **${formattedDate}**.`,
        fr: `**${entityLabel}** : **${formattedDate}**.`,
      };
      factLine = map[lang];
    }
  } else if (intent.attribute === 'area') {
    const aClaims = pickBestClaims(claims.P2046);
    const amt = aClaims[0]?.mainsnak?.datavalue?.value?.amount;
    if (amt) {
      const num = Number(String(amt).replace(/^\+/, ''));
      if (Number.isFinite(num)) {
        const formatted = num.toLocaleString('en-US');
        const map: Record<AppLanguage, string> = {
          en: `The area of **${entityLabel}** is **${formatted} km²**.`,
          rw: `Ubuso bwa **${entityLabel}** ni **${formatted} km²**.`,
          sw: `Eneo la **${entityLabel}** ni **${formatted} km²**.`,
          fr: `La superficie de **${entityLabel}** est de **${formatted} km²**.`,
        };
        factLine = map[lang];
      }
    }
  } else if (intent.attribute === 'location') {
    const locClaims = pickBestClaims(claims.P17 || claims.P30);
    const qids = locClaims.map((c) => c.mainsnak?.datavalue?.value?.id).filter(Boolean);
    const labels = await resolveQidLabels(qids);
    const desc = entity.descriptions?.[lang]?.value || entity.descriptions?.en?.value || '';
    if (labels.length > 0 || desc) {
      const where = [desc, labels.join(', ')].filter(Boolean).join(' · ');
      factLine = `**${entityLabel}:** ${where}`;
    }
  }

  if (!factLine) return null;

  const nonWikiHits = (webVerify?.hits || []).filter((h) => !h.domain.includes('wikipedia.org'));
  const nonWikiDeepReads = (webVerify?.deepReads || []).filter((d) => !d.domain.includes('wikipedia.org'));

  // Only consult Wikipedia as a last resort if fewer than 3 primary open-web websites were found
  let bestSummary: WikiHit | null = null;
  let enFallbackWiki: WikiHit | null = null;
  if (nonWikiHits.length < 3) {
    const wikiContext = await queryWikipedia(wikiTitleForContext, lang === 'en' ? 'en' : lang, 2);
    const enContext = lang === 'en' ? wikiContext : await queryWikipedia(wikiTitleForContext, 'en', 2);
    const bestLocal = wikiContext[0] && wikiContext[0].extract.length >= 160 ? wikiContext[0] : null;
    const bestEnglish = enContext[0] && enContext[0].extract.length >= 75 ? enContext[0] : null;
    bestSummary = bestLocal || bestEnglish;
    enFallbackWiki = enContext[0] || null;
  }

  const sources: SelfEngineSource[] = [];
  const seenUris = new Set<string>();
  const pushSource = (title: string, uri: string) => {
    if (!uri || seenUris.has(uri) || sources.length >= MAX_VERIFICATION_WEBSITES) return;
    seenUris.add(uri);
    sources.push({ title, uri });
  };

  // Prioritize primary non-Wikipedia websites first
  for (const h of nonWikiHits) {
    pushSource(h.title, h.url);
  }
  pushSource(`Wikidata · ${entityLabel}`, sourceUri);
  // Only include Wikipedia backup links if fewer than 11 non-Wikipedia sources exist
  if (sources.length < 11) {
    if (bestSummary) {
      pushSource(bestSummary.title, bestSummary.url);
    }
    if (enFallbackWiki?.url) {
      pushSource(`${enFallbackWiki.title} - Wikipedia`, enFallbackWiki.url);
    }
  }

  // Build Cross-Website Analysis points before giving the Verified Answer (prioritize entity-relevant sites)
  const entityLower = intent.entity.toLowerCase();
  const analysisPoints: string[] = [];
  const usedDomains = new Set<string>();
  const isCleanFactSnippet = (txt: string) =>
    txt.length >= 35 &&
    !/%PDF-|\/FlateDecode|\bendobj\b|\/Type\/XRef|\uFFFD{2}/i.test(txt) &&
    !/\bcapital one\b|\bcapital electric\b|\bcapitol\b|\bsignon\b|\blog in to your\b/i.test(txt);

  for (const dr of nonWikiDeepReads) {
    if (usedDomains.has(dr.domain)) continue;
    const firstPara = (dr.extract.split('\n\n')[0] || dr.extract).trim().slice(0, 220);
    if (isCleanFactSnippet(firstPara) && firstPara.toLowerCase().includes(entityLower)) {
      usedDomains.add(dr.domain);
      analysisPoints.push(`- **${dr.domain}:** ${firstPara}`);
    }
    if (analysisPoints.length >= (lowBandwidth ? 2 : 3)) break;
  }
  const entityHits = nonWikiHits.filter((h) => `${h.title} ${h.snippet}`.toLowerCase().includes(entityLower));
  const fallbackHits = nonWikiHits.filter((h) => !`${h.title} ${h.snippet}`.toLowerCase().includes(entityLower));
  const rankedNonWikiHits = entityHits.length >= 2 ? entityHits : [...entityHits, ...fallbackHits];
  for (const h of rankedNonWikiHits) {
    if (analysisPoints.length >= (lowBandwidth ? 2 : 3)) break;
    if (usedDomains.has(h.domain) || !h.snippet || !isCleanFactSnippet(h.snippet)) continue;
    usedDomains.add(h.domain);
    analysisPoints.push(`- **${h.domain}:** ${h.snippet.slice(0, 220)}`);
  }

  const factWords = extractQueryKeywords(`${factLine} ${intent.attribute} ${intent.entity}`);
  const contextCandidates = [
    ...nonWikiHits.map((h) => h.snippet),
    ...nonWikiDeepReads.map((d) => (d.extract.split('\n\n')[0] || d.extract).trim()),
  ].filter((t) => t && t.length >= 35);

  let bestContext = '';
  let bestContextScore = -1;
  for (const cand of contextCandidates) {
    const low = cand.toLowerCase();
    const overlap = factWords.filter((w) => low.includes(w)).length;
    if (overlap > bestContextScore) {
      bestContextScore = overlap;
      bestContext = cand;
    }
  }

  let primaryContext =
    (bestContextScore >= 1 ? bestContext : '') ||
    nonWikiHits[0]?.snippet ||
    nonWikiDeepReads[0]?.extract?.split('\n\n')[0]?.trim() ||
    bestSummary?.extract ||
    '';

  let translatedAnalysis = analysisPoints.join('\n');
  if (lang !== 'en') {
    if (translatedAnalysis) {
      translatedAnalysis = await translateAnswerToLanguage(translatedAnalysis, lang, 'en');
    }
    if (primaryContext) {
      primaryContext = await translateAnswerToLanguage(primaryContext, lang, 'en');
    }
  }

  const analysisHeadings: Record<AppLanguage, string> = {
    en: '**Cross-Website Analysis:**',
    rw: '**Isesengura ku mbuga zitandukanye:**',
    sw: '**Uchambuzi wa Tovuti Mbalimbali:**',
    fr: '**Analyse multi-sites :**',
  };
  const answerHeadings: Record<AppLanguage, string> = {
    en: '**Verified Answer:**',
    rw: '**Igisubizo cyemejwe:**',
    sw: '**Jibu Lililothibitishwa:**',
    fr: '**Réponse vérifiée :**',
  };
  const formatVerifyBadge = (targetLang: AppLanguage, count: number): string => {
    const badges: Record<AppLanguage, string> = {
      en: `✓ Analyzed & verified across **${count} websites**`,
      rw: `✓ Byasuzumwe kandi bisesengurwa ku mbuga **${count}**`,
      sw: `✓ Imechambuliwa na kuthibitishwa kwenye tovuti **${count}**`,
      fr: `✓ Analysé et vérifié sur **${count} sites web**`,
    };
    return badges[targetLang];
  };

  const blocks: string[] = [];
  if (translatedAnalysis) {
    blocks.push(`${analysisHeadings[lang]}\n${translatedAnalysis}`);
  }
  blocks.push(
    primaryContext
      ? `${answerHeadings[lang]}\n${factLine}\n\n${primaryContext}`
      : `${answerHeadings[lang]}\n${factLine}`
  );
  const totalVerified = Math.max(sources.length, webVerify?.distinctDomainsCount || 0);
  blocks.push(formatVerifyBadge(lang, totalVerified));

  return {
    answer: blocks.join('\n\n'),
    sources,
    engine: 'self-knowledge',
  };
}

function extractCleanTopic(rawQuery: string, history: Array<{ role: string; text: string }> = []): string {
  let topic = rawQuery
    .trim()
    .replace(/\b(?:using\s+google\s+maps?|on\s+google\s+maps?|from\s+google\s+maps?|with\s+pictures?|and\s+give\s+images?)\b/gi, ' ')
    .replace(/[?!.]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  for (let pass = 0; pass < 3; pass++) {
    const next = topic
      .replace(
        /^(?:can you\s+|please\s+|could you\s+|would you\s+|tell me\s+|explain\s+|search\s+|find\s+|list\s+\d*\s*(?:ways|methods|steps|tips|examples|types|kinds|facts|reasons)?\s*(?:of|for|to|about)?\s*|name\s+\d*\s*(?:of\s+)?|give\s+(?:me\s+)?(?:an?\s+)?(?:images?|pictures?|photos?|list|examples?)\s*(?:of|for)?\s*|show\s+(?:me\s+)?(?:an?\s+)?(?:images?|pictures?|photos?)?\s*(?:of|for)?\s*|mention\s+\d*\s*|what is\s+|what are\s+|what was\s+|what were\s+|what does\s+|who is\s+|who was\s+|who are\s+|where is\s+|where are\s+|when was\s+|when did\s+|why is\s+|why does\s+|how does\s+|how do\s+|how to\s+|how many\s+|define\s+|definition of\s+|meaning of\s+|describe\s+|qu'est-ce que\s+|qui est\s+|où est\s+|parle-moi de\s+|explique\s+|ni iki\s+|ni nde\s+|sobanura\s+|mbwira ku\s+|rondora\s+|ni nini\s+|nani ni\s+|eleza\s+|nieleze kuhusu\s+|taja\s+|orodhesha\s+)/i,
        ''
      )
      .replace(
        /\s+(?:ni\s+nini|ni\s+iki|ni\s+nde|ni\s+mji\s+gani|c'est\s+quoi|qu'est-ce\s+que\s+c'est|what\s+is\s+it|mean|meaning|definition|explained|please)$/i,
        ''
      )
      .replace(/^(?:the|a|an|le|la|les|l'|un|une|des|about|kuhusu|ku|to)\s+/i, '')
      .trim();
    if (next === topic) break;
    topic = next;
  }

  // Handle very short follow-ups ("tell me more", "where is it") using last user turn
  if (
    topic.length < 3 ||
    /^(more|details|why|where|when|explain|continue|sobanura|zaidi|plus)$/i.test(topic)
  ) {
    const prevUser = [...history].reverse().find((h) => h.role === 'user' && h.text.trim().length > 3);
    if (prevUser) {
      return extractCleanTopic(prevUser.text, []);
    }
  }

  return topic || rawQuery.trim();
}

async function tryDictionaryLookup(rawQuery: string, topic: string, lang: AppLanguage): Promise<SelfEngineResult | null> {
  const isDefinitionQuery = /\b(define|definition|meaning|what does .+ mean)\b/i.test(rawQuery);
  if (!isDefinitionQuery) return null;

  const singleWord = topic.split(/\s+/)[0]?.replace(/[^A-Za-z-]/g, '');
  if (!singleWord || singleWord.length < 2) return null;

  const data = await fetchJsonWithTimeout(
    `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(singleWord.toLowerCase())}`,
    4000
  );
  const entry = Array.isArray(data) ? data[0] : null;
  const meanings = Array.isArray(entry?.meanings) ? entry.meanings : [];
  if (meanings.length === 0) return null;

  const lines: string[] = [];
  const phonetic = entry.phonetic ? ` *(${entry.phonetic})*` : '';
  lines.push(`**${entry.word}**${phonetic}`);

  for (const m of meanings.slice(0, 2)) {
    const def = m.definitions?.[0];
    if (def?.definition) {
      lines.push(`- **${m.partOfSpeech}:** ${def.definition}${def.example ? `\n  *Example: "${def.example}"*` : ''}`);
    }
  }

  if (lines.length <= 1) return null;

  const note =
    lang === 'en'
      ? ''
      : lang === 'fr'
        ? '*(Définition du dictionnaire anglais)*\n\n'
        : lang === 'sw'
          ? '*(Maana kutoka kamusi ya Kiingereza)*\n\n'
          : '*(Ibisobanuro mu nkoranyamagambo y’Icyongereza)*\n\n';

  return {
    answer: `${note}${lines.join('\n')}`,
    sources: [
      {
        title: `Dictionary · ${entry.word}`,
        uri: `https://en.wiktionary.org/wiki/${encodeURIComponent(singleWord.toLowerCase())}`,
      },
    ],
    engine: 'self-knowledge',
  };
}

interface WikiHit {
  title: string;
  extract: string;
  url: string;
  score: number;
}

function isDisambiguationPage(page: any): boolean {
  if (page?.pageprops?.disambiguation !== undefined) return true;
  const extract = String(page?.extract || '');
  return /\b(may refer to|can refer to|most commonly refers to|peut désigner|inaweza kumaanisha|bishobora kuvuga)\s*:/i.test(
    extract
  );
}

function scoreWikiCandidate(topic: string, title: string, extract: string, searchRank: number): number {
  const normTopic = topic.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  const normTitle = title.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();

  let score = Math.max(0, 12 - searchRank * 3);

  if (normTitle === normTopic) {
    score += 120;
  } else if (normTitle.startsWith(normTopic) || normTopic.startsWith(normTitle)) {
    score += 65;
  } else if (normTitle.includes(normTopic)) {
    score += 45;
  }

  const topicWords = normTopic.split(' ').filter((w) => w.length >= 2);
  if (topicWords.length > 0) {
    const titleWords = new Set(normTitle.split(' '));
    const matchedInTitle = topicWords.filter((w) => titleWords.has(w)).length;
    score += (matchedInTitle / topicWords.length) * 50;

    const extractLower = extract.toLowerCase();
    const matchedInExtract = topicWords.filter((w) => extractLower.includes(w)).length;
    score += (matchedInExtract / topicWords.length) * (topicWords.length >= 2 ? 60 : 20);
    if (topicWords.length >= 2 && matchedInExtract < topicWords.length && matchedInTitle < topicWords.length) {
      score -= 75;
    }
  }

  // Reward rich summaries, penalize tiny 1-line stubs so factual English articles beat 30-char stubs
  if (extract.length >= 160) score += 20;
  else if (extract.length < 85) score -= 25;

  return score;
}

async function queryWikipedia(
  topic: string,
  wikiLang: string,
  sentences: number,
  includeFullSections = false
): Promise<WikiHit[]> {
  const effectiveSentences = includeFullSections ? Math.max(sentences, 8) : sentences;
  const endpoint =
    `https://${wikiLang}.wikipedia.org/w/api.php?action=query&generator=search` +
    `&gsrsearch=${encodeURIComponent(topic)}&gsrlimit=4` +
    `&prop=extracts|info|pageprops&ppprop=disambiguation&inprop=url&exintro=1&explaintext=1&exlimit=max&exsentences=${effectiveSentences}` +
    `&format=json&origin=*`;

  const data = await fetchJsonWithTimeout(endpoint, 4500);
  const pagesObj = data?.query?.pages;
  if (!pagesObj || typeof pagesObj !== 'object') return [];

  const pages = Object.values(pagesObj) as any[];

  return pages
    .filter(
      (p) =>
        p &&
        (p.ns === 0 || p.ns === undefined) &&
        typeof p.title === 'string' &&
        !/^(Category|Template|Wikipedia|Portal|Help):/i.test(p.title) &&
        typeof p.extract === 'string' &&
        p.extract.trim().length > 35 &&
        !isDisambiguationPage(p)
    )
    .map((p) => {
      const title = String(p.title);
      const extract = String(p.extract).trim();
      const url =
        typeof p.fullurl === 'string' && p.fullurl
          ? p.fullurl
          : `https://${wikiLang}.wikipedia.org/wiki/${encodeURIComponent(title.replace(/\s+/g, '_'))}`;
      return {
        title,
        extract,
        url,
        score: scoreWikiCandidate(topic, title, extract, Number(p.index ?? 10)),
      };
    })
    .sort((a, b) => b.score - a.score);
}

interface DdgHit {
  heading: string;
  abstract: string;
  url: string;
  related: string[];
}

async function queryDuckDuckGo(topic: string): Promise<DdgHit | null> {
  const data = await fetchJsonWithTimeout(
    `https://api.duckduckgo.com/?q=${encodeURIComponent(topic)}&format=json&no_html=1&skip_disambig=1`,
    3800
  );
  if (!data) return null;

  const abstract = typeof data.AbstractText === 'string' ? data.AbstractText.trim() : '';
  const heading = typeof data.Heading === 'string' ? data.Heading.trim() : topic;
  const url = typeof data.AbstractURL === 'string' ? data.AbstractURL.trim() : '';
  const related: string[] = [];

  if (Array.isArray(data.RelatedTopics)) {
    for (const item of data.RelatedTopics) {
      if (typeof item?.Text === 'string' && item.Text.trim()) {
        related.push(item.Text.trim());
      } else if (Array.isArray(item?.Topics)) {
        for (const sub of item.Topics) {
          if (typeof sub?.Text === 'string' && sub.Text.trim()) {
            related.push(sub.Text.trim());
          }
        }
      }
      if (related.length >= 3) break;
    }
  }

  if (!abstract && related.length === 0) return null;
  return { heading, abstract, url, related };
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

  // 0. Understand Kinyarwanda (auto-detected even if UI language differs) & translate query for open-web lookup
  const bilingual = await detectAndTranslateQuery(query, language);
  const effectiveLang = bilingual.effectiveReplyLang;
  const searchQuery = bilingual.englishQuery || query;

  // 0b. ElieChat co-founder profile (strictly ONLY when asked who co-founded/created ElieChat)
  if (isElieChatCoFounderQuestion(query) || isElieChatCoFounderQuestion(searchQuery)) {
    return getElieChatCoFounderAnswer(effectiveLang);
  }

  // 0c. Simple greetings should get a natural direct reply instead of news search
  if (
    /^(?:hi|hello|hey|good\s+(?:morning|afternoon|evening)|muraho|mwiriwe|mwaramutse|amakuru(?:\s+yawe)?|habari|mambo|bonjour|salut|bonsoir)(?:\s+meta\s*ai|\s+test)?[!?.]*$/i.test(
      query.trim()
    )
  ) {
    const greetReplies: Record<AppLanguage, string> = {
      en: 'Hello! I am Meta AI inside ElieChat. Ask me any question—in English, Kinyarwanda, Swahili, or French—or upload an image and I will give you an accurate, verified answer.',
      rw: 'Muraho! Ndi Meta AI muri ElieChat. Mbaza ikibazo icyo ari cyo cyose—mu Kinyarwanda, Icyongereza, Igiswahili, cyangwa Igifaransa—cyangwa wohereze ifoto nguhe igisubizo cyizewe.',
      sw: 'Habari! Mimi ni Meta AI ndani ya ElieChat. Niulize swali lolote au pakia picha ili nikupatie jibu sahihi lililohakikiwa.',
      fr: 'Bonjour ! Je suis Meta AI dans ElieChat. Posez-moi n’importe quelle question ou envoyez une image pour obtenir une réponse vérifiée.',
    };
    return {
      answer: greetReplies[effectiveLang],
      sources: [],
      engine: 'self-local',
      effectiveLanguage: effectiveLang,
    };
  }

  // 1. Exact deterministic calculations, unit conversions, world clock, live FX, and live weather
  const toolDirect = await tryDeterministicOrLiveTool(query, effectiveLang);
  if (toolDirect) {
    return { ...toolDirect, effectiveLanguage: effectiveLang };
  }
  if (bilingual.wasTranslated) {
    const toolTranslated = await tryDeterministicOrLiveTool(searchQuery, effectiveLang);
    if (toolTranslated) {
      return { ...toolTranslated, effectiveLanguage: effectiveLang };
    }
  }

  // 1b. Picture-only requests: return relevant images + Google Map (if place/map) WITHOUT extra prose
  if (allowWebSearch && (isPictureOnlyRequest(query) || isPictureOnlyRequest(searchQuery))) {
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

  // 2. Direct website URL reading if user included a link in their question
  const pastedUrls = allowWebSearch ? extractUrlsFromText(query) : [];
  const effectiveSearchQuery =
    pastedUrls.length > 0
      ? searchQuery.replace(/https?:\/\/\S+/gi, '').trim() || pastedUrls[0]
      : searchQuery;
  if (pastedUrls.length > 0) {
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
        if (!seenLinkUris.has(h.url) && linkSources.length < MAX_VERIFICATION_WEBSITES) {
          seenLinkUris.add(h.url);
          linkSources.push({ title: h.title, uri: h.url });
        }
      }
      let body = `**${pageData.title}**\n${pageData.extract}`;
      if (effectiveLang !== 'en') {
        body = await translateAnswerToLanguage(body, effectiveLang, 'en');
      }
      return {
        answer: body,
        sources: linkSources,
        engine: 'self-knowledge',
        effectiveLanguage: effectiveLang,
      };
    }
  }

  // 3. Structured factual queries (capital, president/leader, population, currency, language, founder, date, area)
  const relIntent = detectRelationalIntent(query) || (bilingual.wasTranslated ? detectRelationalIntent(searchQuery) : null);
  if (relIntent) {
    const [wikidataFact, relMedia] = await Promise.all([
      queryWikidataFact(
        relIntent,
        effectiveLang,
        searchQuery,
        allowWebSearch,
        lowBandwidth,
        preFetchedWeb
      ),
      preFetchedMedia
        ? Promise.resolve(preFetchedMedia)
        : allowWebSearch
          ? gatherPicturesAndMapContext(searchQuery, { lowBandwidth })
          : Promise.resolve({ mapData: null, images: [] as MetaAiImage[] }),
    ]);
    if (wikidataFact) {
      const relSources = [...wikidataFact.sources];
      if (relMedia.mapData && !relSources.some((s) => s.uri === relMedia.mapData!.googleMapsUri)) {
        relSources.push({
          title: `Google Maps · ${relMedia.mapData.name}`,
          uri: relMedia.mapData.googleMapsUri,
        });
      }
      return {
        ...wikidataFact,
        sources: relSources,
        effectiveLanguage: effectiveLang,
        ...(relMedia.images.length > 0 ? { images: relMedia.images } : {}),
        ...(relMedia.mapData ? { mapData: relMedia.mapData } : {}),
      };
    }
  }

  const cleanLookupQuery =
    pastedUrls.length > 0
      ? (effectiveSearchQuery || pastedUrls[0].split('/').pop()?.replace(/[-_]/g, ' ') || searchQuery)
      : searchQuery;
  const topic = extractCleanTopic(cleanLookupQuery, bilingual.wasTranslated ? [] : history);
  const sentences = lowBandwidth ? 3 : 5;
  const isNewsOrRecent = /\b(news|latest|today|recent|update|breaking|amakuru|habari|actualit)\b/i.test(
    `${query} ${searchQuery}`
  );

  // 4. Multi-website open-web cross-verification (>10 non-Wikipedia websites across gov.rw, BBC, IGIHE, World Bank, UR, agriculture platforms, Google, Bing, DuckDuckGo)
  const dictPromise = tryDictionaryLookup(cleanLookupQuery, topic, effectiveLang);
  const ddgPromise = allowDuckDuckGo ? queryDuckDuckGo(topic) : Promise.resolve(null);
  const multiWebPromise: Promise<MultiWebsiteVerificationResult> = preFetchedWeb
    ? Promise.resolve(preFetchedWeb)
    : allowWebSearch
      ? verifyAcrossMultipleWebsites(cleanLookupQuery, {
          lowBandwidth,
          includeNews: true,
          deepReadPages: !lowBandwidth,
        })
      : Promise.resolve({ hits: [], deepReads: [], distinctDomainsCount: 0, verifiedDomains: [] });
  const mediaPromise = preFetchedMedia
    ? Promise.resolve(preFetchedMedia)
    : allowWebSearch
      ? gatherPicturesAndMapContext(cleanLookupQuery, { lowBandwidth })
      : Promise.resolve({ mapData: null, images: [] as MetaAiImage[] });

  const [dictHit, ddgHit, multiWeb, mediaCtx] = await Promise.all([
    dictPromise,
    ddgPromise,
    multiWebPromise,
    mediaPromise,
  ]);

  if (dictHit) {
    const dictSources = [...dictHit.sources];
    const seenDict = new Set(dictSources.map((s) => s.uri));
    for (const h of multiWeb.hits) {
      if (!seenDict.has(h.url) && dictSources.length < MAX_VERIFICATION_WEBSITES) {
        seenDict.add(h.url);
        dictSources.push({ title: h.title, uri: h.url });
      }
    }
    if (effectiveLang === 'rw') {
      const translatedDict = await translateAnswerToLanguage(dictHit.answer, 'rw', 'en');
      return { ...dictHit, answer: translatedDict, sources: dictSources, effectiveLanguage: effectiveLang };
    }
    return { ...dictHit, sources: dictSources, effectiveLanguage: effectiveLang };
  }

  const webHits = multiWeb.hits;
  const nonWikiWebHits = webHits.filter((w) => !w.domain.includes('wikipedia.org'));
  const nonWikiDeepReads = multiWeb.deepReads.filter((d) => !d.domain.includes('wikipedia.org'));
  const newsHits = nonWikiWebHits.filter((h) => h.engines?.includes('google-news'));

  const isPdfHit = (h: { url: string; title: string }) =>
    /\.(pdf|docx?|xlsx?|pptx?|zip)(\?|$)/i.test(h.url) ||
    /^PDF\b/i.test(h.title.trim()) ||
    /\b(?:resettlement plan|procurement plan|environmental and social|audit report)\b/i.test(h.title);

  const topicCoreWords = extractQueryKeywords(`${topic} ${searchQuery}`).filter(
    (w) =>
      !/^\d+$/.test(w) &&
      ![
        'list', 'explain', 'give', 'show', 'image', 'images', 'picture', 'pictures',
        'photo', 'photos', 'please', 'name', 'examples', 'types', 'kinds',
        'ways', 'way', 'methods', 'method', 'steps', 'step', 'tips', 'tip',
        'using', 'google', 'maps', 'map', 'control', 'treat', 'manage', 'prevent',
      ].includes(w)
  );
  const wantsListFormat =
    /\b(list|name|examples? of|types? of|kinds? of|what are the|mention|rondora|urutonde|vuga|taja|orodhesha|lister|liste)\b/i.test(
      `${query} ${searchQuery}`
    );
  const requestedCountMatch = `${query} ${searchQuery}`.match(/\b(?:list|name|give|mention|taja|vuga)\s+(\d{1,2})\b/i);
  const requestedListCount = requestedCountMatch ? Math.min(12, Math.max(1, Number(requestedCountMatch[1]))) : 0;

  const matchesQuestionTopic = (txt: string): boolean => {
    if (topicCoreWords.length === 0) return true;
    const low = txt.toLowerCase();
    const matched = topicCoreWords.filter((w) => low.includes(w)).length;
    return topicCoreWords.length <= 2
      ? matched >= topicCoreWords.length
      : matched >= Math.min(2, topicCoreWords.length);
  };

  const isSubstantiveSnippet = (h: { snippet: string; engines?: string[]; domain?: string }): boolean => {
    const s = (h.snippet || '').trim();
    if (s.length < 65) return false;
    if (!isNewsOrRecent && h.engines?.includes('google-news')) return false;
    if (h.domain === 'go.microsoft.com' || /\bPagination\b|\bFORM=PERE\b/i.test(s)) return false;
    if (/^\s*[^:]{2,40}:\s+.*\([A-Z][a-z]{2},\s+\d{1,2}\s+[A-Z][a-z]{2}\s+\d{4}/.test(s)) return false;
    return matchesQuestionTopic(s);
  };

  const substantiveNonWikiHits = nonWikiWebHits.filter(
    (h) => !isPdfHit(h) && isSubstantiveSnippet(h)
  );
  const hasSubstantiveDeepRead = nonWikiDeepReads.some(
    (d) => d.extract.length >= 120 && matchesQuestionTopic(d.extract)
  );
  const hasStrongNonWikiAnswer = hasSubstantiveDeepRead || substantiveNonWikiHits.length >= 1;

  // Consult encyclopedic backup if non-Wikipedia websites only returned news headlines/stubs or when list extraction benefits
  let primaryWiki: WikiHit[] = [];
  let englishWiki: WikiHit[] = [];
  if (!hasStrongNonWikiAnswer || wantsListFormat || nonWikiWebHits.length < 5) {
    const fallbackEntityTopic = topic
      .replace(/^(?:control|treat|treatment|manage|management|prevent|prevention|grow|growing|care)\s+(?:of|for)?\s*/i, '')
      .replace(/^(?:districts?|sectors?|provinces?|cities?|towns?|regions?|states?|countries?|capital|population|symptoms?|causes?|benefits?|steps?|types?|examples?|ways?)\s+(?:of|in|to)\s+/i, '')
      .trim();
    const wikiQueryTopic =
      fallbackEntityTopic.length >= 4 && fallbackEntityTopic !== topic
        ? fallbackEntityTopic
        : topic;
    const wikiPromises: Promise<WikiHit[]>[] = [
      queryWikipedia(wikiQueryTopic, effectiveLang, sentences, wantsListFormat),
    ];
    if (effectiveLang !== 'en') {
      wikiPromises.push(queryWikipedia(wikiQueryTopic, 'en', sentences, wantsListFormat));
    } else if (wikiQueryTopic !== topic) {
      wikiPromises.push(queryWikipedia(topic, 'en', sentences, wantsListFormat));
    }
    const wikiSets = await Promise.all(wikiPromises);
    primaryWiki = wikiSets[0] || [];
    englishWiki = wikiSets[1] || [];
  }

  // Select best encyclopedic backup if needed
  let chosenWiki: WikiHit[] = primaryWiki;
  let wikiIsEnglish = effectiveLang === 'en';
  if (effectiveLang !== 'en') {
    const topPrimary = primaryWiki[0];
    const topEnglish = englishWiki[0];
    if (!topPrimary || (topEnglish && topEnglish.score >= topPrimary.score + 30 && topPrimary.extract.length < 130)) {
      chosenWiki = englishWiki;
      wikiIsEnglish = true;
    }
  } else if (englishWiki.length > 0 && (!primaryWiki[0] || englishWiki[0].score > primaryWiki[0].score)) {
    chosenWiki = englishWiki;
  }

  const extractListAnswerFromText = (sourceText: string): string | null => {
    if (!wantsListFormat || !sourceText) return null;
    // 1. Match prose lists like "has seven districts: A, B, C, D, E, F and G." or "includes A, B, and C"
    const colonOrIncludeMatch = sourceText.match(
      /(?:districts?|provinces?|sectors?|states?|regions?|cities?|symptoms?|causes?|steps?|examples?|types?|include|consists?\s+of|composed\s+of|are|has\s+\w+\s+\w+)\s*(?::|include|such\s+as)\s*([^\n.]{12,260})/i
    );
    if (colonOrIncludeMatch?.[1]) {
      const rawItems = colonOrIncludeMatch[1]
        .replace(/\s+and\s+/gi, ', ')
        .split(/[,;]+/)
        .map((item) => item.replace(/^(?:the|and|or)\s+/i, '').trim())
        .filter((item) => item.length >= 2 && item.length <= 60);
      if (rawItems.length >= 3) {
        const sliced = requestedListCount > 0 ? rawItems.slice(0, requestedListCount) : rawItems.slice(0, 10);
        return sliced.map((item, idx) => `${idx + 1}. ${item}`).join('\n');
      }
    }
    // 2. Match bulleted or numbered lines already present
    const lineItems = sourceText
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => /^[-*•\d.]+\s+/.test(l))
      .map((l) => l.replace(/^[-*•\d.)]+\s+/, '').trim())
      .filter((l) => l.length >= 3);
    if (lineItems.length >= 2) {
      const sliced = requestedListCount > 0 ? lineItems.slice(0, requestedListCount) : lineItems.slice(0, 10);
      return sliced.map((item, idx) => `${idx + 1}. ${item}`).join('\n');
    }
    return null;
  };

  const sources: SelfEngineSource[] = [];
  const seenUrls = new Set<string>();
  const addSource = (title: string, uri: string) => {
    if (!uri || seenUrls.has(uri) || sources.length >= MAX_VERIFICATION_WEBSITES) return;
    seenUrls.add(uri);
    sources.push({ title, uri });
  };

  const topWiki = chosenWiki[0];
  const topWeb = webHits[0];

  const analysisHeadings: Record<AppLanguage, string> = {
    en: '**Cross-Website Analysis:**',
    rw: '**Isesengura ku mbuga zitandukanye:**',
    sw: '**Uchambuzi wa Tovuti Mbalimbali:**',
    fr: '**Analyse multi-sites :**',
  };
  const answerHeadings: Record<AppLanguage, string> = {
    en: '**Verified Answer:**',
    rw: '**Igisubizo cyemejwe:**',
    sw: '**Jibu Lililothibitishwa:**',
    fr: '**Réponse vérifiée :**',
  };
  const formatCountFooter = (targetLang: AppLanguage, count: number): string => {
    const map: Record<AppLanguage, string> = {
      en: `✓ Analyzed & verified across **${count} websites**`,
      rw: `✓ Byasuzumwe kandi bisesengurwa ku mbuga **${count}**`,
      sw: `✓ Imechambuliwa na kuthibitishwa kwenye tovuti **${count}**`,
      fr: `✓ Analysé et vérifié sur **${count} sites web**`,
    };
    return map[targetLang];
  };

  const wikiListReady = topWiki ? extractListAnswerFromText(topWiki.extract) : null;
  const shouldWebLead =
    hasStrongNonWikiAnswer &&
    !wikiListReady &&
    (substantiveNonWikiHits.length > 0 || hasSubstantiveDeepRead || (Boolean(topWeb) && isNewsOrRecent));

  if (shouldWebLead && webHits.length > 0) {
    const leadPool = substantiveNonWikiHits.length > 0 ? substantiveNonWikiHits : nonWikiWebHits.filter((h) => !isPdfHit(h));
    const leadNewsPool = newsHits.filter((h) => !isPdfHit(h));
    const primaryHit = (isNewsOrRecent
      ? leadNewsPool[0] || leadPool[0] || topWeb
      : leadPool[0] || topWeb)!;
    addSource(primaryHit.title, primaryHit.url);

    const isCleanInsightText = (txt: string): boolean => {
      const s = txt.trim();
      if (s.length < 40) return false;
      if (/^https?:\/\/\S+$/i.test(s)) return false;
      if (/there are \d+ articles, this page only displays/i.test(s)) return false;
      if (/this site uses cookies|to learn more about cookies/i.test(s)) return false;
      if (/%PDF-|\/FlateDecode|\bendobj\b|\/Type\/XRef|\uFFFD{2}/i.test(s)) return false;
      return matchesQuestionTopic(s);
    };

    const deepForPrimary = nonWikiDeepReads.find((d) => d.url === primaryHit.url) || multiWeb.deepReads.find((d) => d.url === primaryHit.url);
    const bestDeepMatch = nonWikiDeepReads.find((d) => isCleanInsightText(d.extract));
    const deepExtract =
      deepForPrimary &&
      deepForPrimary.extract.length > primaryHit.snippet.length &&
      isCleanInsightText(deepForPrimary.extract)
        ? deepForPrimary.extract
        : bestDeepMatch && bestDeepMatch.extract.length > primaryHit.snippet.length
          ? bestDeepMatch.extract
          : null;

    // 1) Cross-Website Analysis BEFORE giving the final verified answer
    const leadKeywords = new Set(extractQueryKeywords(deepExtract || primaryHit.snippet));
    const distinctInsights: Array<{ domain: string; text: string }> = [];
    const seenDomainsForBullets = new Set<string>();

    for (const dr of nonWikiDeepReads) {
      if (seenDomainsForBullets.has(dr.domain)) continue;
      const para =
        dr.extract
          .split('\n\n')
          .map((p) => p.trim())
          .find((p) => isCleanInsightText(p)) || '';
      if (!para) continue;
      const kws = extractQueryKeywords(para);
      const overlap = kws.filter((k) => leadKeywords.has(k)).length / Math.max(1, kws.length);
      if (dr.url === primaryHit.url || overlap < 0.78) {
        seenDomainsForBullets.add(dr.domain);
        kws.forEach((k) => leadKeywords.add(k));
        distinctInsights.push({ domain: dr.domain, text: para.slice(0, 260) });
      }
      if (distinctInsights.length >= (lowBandwidth ? 2 : 3)) break;
    }

    for (const h of substantiveNonWikiHits) {
      if (distinctInsights.length >= (lowBandwidth ? 3 : 4)) break;
      if (seenDomainsForBullets.has(h.domain) || !h.snippet || !isCleanInsightText(h.snippet)) continue;
      const kws = extractQueryKeywords(h.snippet);
      const overlap = kws.filter((k) => leadKeywords.has(k)).length / Math.max(1, kws.length);
      if (overlap < 0.82) {
        seenDomainsForBullets.add(h.domain);
        kws.forEach((k) => leadKeywords.add(k));
        distinctInsights.push({ domain: h.domain || h.title, text: h.snippet });
      }
    }

    // Ensure at least the primary hit and secondary hits appear in citations (>10 non-Wikipedia websites)
    for (const h of nonWikiWebHits) {
      if (h.url !== primaryHit.url) {
        addSource(h.title, h.url);
      }
    }
    if (sources.length < 11) {
      for (const h of webHits) {
        addSource(h.title, h.url);
      }
      if (topWiki && topWiki.score >= 45 && !seenUrls.has(topWiki.url)) {
        addSource(topWiki.title, topWiki.url);
      }
    }

    const baseVerifiedText = deepExtract || primaryHit.snippet;
    const formattedList = extractListAnswerFromText(baseVerifiedText);
    const wantsExplainOnly =
      !wantsListFormat &&
      /\b(explain|how does|how do|why does|why is|what is|describe|sobanura|eleza|explique|pourquoi)\b/i.test(
        `${query} ${searchQuery}`
      );
    const cleanLeadTitle = primaryHit.title.split(/\s*[|–—]\s*/)[0].trim();
    let analysisBody = distinctInsights.map((i) => `- **${i.domain}:** ${i.text}`).join('\n');
    let verifiedBody = formattedList
      ? formattedList
      : wantsExplainOnly
        ? `**${cleanLeadTitle}**\n${baseVerifiedText}`
        : `**${primaryHit.title}** (${primaryHit.domain})\n${baseVerifiedText}`;

    if (wantsListFormat && !formattedList) {
      const sentenceCandidates = [baseVerifiedText, ...distinctInsights.map((i) => i.text)]
        .join('. ')
        .split(/(?<=[.!?])\s+/)
        .map((s) => s.trim())
        .filter((s) => s.length >= 25 && s.length <= 220 && matchesQuestionTopic(s));
      const uniqueItems = Array.from(new Set(sentenceCandidates));
      if (uniqueItems.length >= 2) {
        const limit = requestedListCount > 0 ? requestedListCount : 5;
        verifiedBody = uniqueItems
          .slice(0, limit)
          .map((item, idx) => `${idx + 1}. ${item}`)
          .join('\n');
      } else if (distinctInsights.length >= 1) {
        const listBullets = [
          `1. ${primaryHit.snippet}`,
          ...distinctInsights
            .map((i, idx) => `${idx + 2}. ${i.text}`)
            .slice(0, requestedListCount > 1 ? requestedListCount - 1 : 4),
        ];
        verifiedBody = listBullets.join('\n');
      }
    }

    if (effectiveLang !== 'en') {
      if (analysisBody) {
        analysisBody = await translateAnswerToLanguage(analysisBody, effectiveLang, 'en');
      }
      verifiedBody = await translateAnswerToLanguage(verifiedBody, effectiveLang, 'en');
    }

    if (mediaCtx.mapData) {
      addSource(`Google Maps · ${mediaCtx.mapData.name}`, mediaCtx.mapData.googleMapsUri);
    }

    let finalAnswerText = '';
    if (wantsListFormat) {
      finalAnswerText = verifiedBody;
    } else if (wantsExplainOnly) {
      finalAnswerText = verifiedBody;
    } else {
      const blocks: string[] = [];
      if (analysisBody) {
        blocks.push(`${analysisHeadings[effectiveLang]}\n${analysisBody}`);
      }
      blocks.push(`${answerHeadings[effectiveLang]}\n${verifiedBody}`);
      const totalCount = Math.max(sources.length, multiWeb.distinctDomainsCount);
      blocks.push(formatCountFooter(effectiveLang, totalCount));
      finalAnswerText = blocks.join('\n\n');
    }

    return {
      answer: finalAnswerText,
      sources,
      engine: 'self-knowledge',
      effectiveLanguage: effectiveLang,
      ...(mediaCtx.images.length > 0 ? { images: mediaCtx.images } : {}),
      ...(mediaCtx.mapData ? { mapData: mediaCtx.mapData } : {}),
    };
  }

  // Verified encyclopedic + multi-website synthesis when open snippets lacked full prose or list items
  if (topWiki && topWiki.score >= 22) {
    for (const h of substantiveNonWikiHits) {
      addSource(h.title, h.url);
    }
    for (const h of nonWikiWebHits) {
      addSource(h.title, h.url);
    }
    addSource(`${topWiki.title} - Wikipedia`, topWiki.url);

    const wikiKws = new Set(extractQueryKeywords(topWiki.extract));
    const crossSitePoints: string[] = [];
    const usedBulletDomains = new Set<string>(['en.wikipedia.org', `${effectiveLang}.wikipedia.org`]);

    for (const dr of nonWikiDeepReads) {
      if (usedBulletDomains.has(dr.domain)) continue;
      addSource(dr.title, dr.url);
      const firstPara = (dr.extract.split('\n\n')[0] || dr.extract).slice(0, 260);
      if (!matchesQuestionTopic(firstPara)) continue;
      const kws = extractQueryKeywords(firstPara);
      const overlap = kws.filter((k) => wikiKws.has(k)).length / Math.max(1, kws.length);
      if (overlap < 0.78) {
        usedBulletDomains.add(dr.domain);
        crossSitePoints.push(`- **${dr.domain}:** ${firstPara}`);
      }
      if (crossSitePoints.length >= (lowBandwidth ? 1 : 2)) break;
    }

    if (!lowBandwidth) {
      for (const h of substantiveNonWikiHits) {
        if (crossSitePoints.length >= 3) break;
        if (usedBulletDomains.has(h.domain)) continue;
        usedBulletDomains.add(h.domain);
        addSource(h.title, h.url);
        crossSitePoints.push(`- **${h.domain}:** ${h.snippet}`);
      }
    }

    const cleanWikiProse = topWiki.extract
      .replace(/==+[^=]+==+/g, '\n')
      .replace(/\(\s*(?:US:\s*,\s*)?(?:UK:\s*[;,]?\s*)?(?:also\s+)?\)/gi, '')
      .replace(/\(\s*US:\s*,\s*UK:\s*;\s*/gi, '(')
      .replace(/\s{2,}/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
      .slice(0, 1100);
    const extractedList = wikiListReady || extractListAnswerFromText(cleanWikiProse);
    const wantsExplainOnly =
      !wantsListFormat &&
      /\b(explain|how does|how do|why does|why is|what is|describe|sobanura|eleza|explique|pourquoi)\b/i.test(
        `${query} ${searchQuery}`
      );

    let listBodyFromWiki = extractedList;
    if (wantsListFormat && !listBodyFromWiki) {
      const wikiSentences = cleanWikiProse
        .split(/(?<=[.!?])\s+/)
        .map((s) => s.trim())
        .filter((s) => s.length >= 25 && s.length <= 220);
      if (wikiSentences.length >= 2) {
        const limit = requestedListCount > 0 ? requestedListCount : 5;
        listBodyFromWiki = wikiSentences
          .slice(0, limit)
          .map((s, idx) => `${idx + 1}. ${s}`)
          .join('\n');
      }
    }

    let analysisBody = crossSitePoints.join('\n');
    let verifiedBody = listBodyFromWiki
      ? listBodyFromWiki
      : `**${topWiki.title}**\n${cleanWikiProse}`;

    if (effectiveLang !== 'en') {
      if (analysisBody) {
        analysisBody = await translateAnswerToLanguage(analysisBody, effectiveLang, 'en');
      }
      if (wikiIsEnglish) {
        verifiedBody = await translateAnswerToLanguage(verifiedBody, effectiveLang, 'en');
      }
    }

    for (const h of webHits) {
      addSource(h.title, h.url);
    }
    if (mediaCtx.mapData) {
      addSource(`Google Maps · ${mediaCtx.mapData.name}`, mediaCtx.mapData.googleMapsUri);
    }

    let finalWikiAnswer = '';
    if (wantsListFormat && listBodyFromWiki) {
      finalWikiAnswer = verifiedBody;
    } else if (wantsExplainOnly) {
      finalWikiAnswer = verifiedBody;
    } else {
      const blocks: string[] = [];
      if (analysisBody) {
        blocks.push(`${analysisHeadings[effectiveLang]}\n${analysisBody}`);
      }
      blocks.push(`${answerHeadings[effectiveLang]}\n${verifiedBody}`);
      blocks.push(formatCountFooter(effectiveLang, Math.max(sources.length, multiWeb.distinctDomainsCount)));
      finalWikiAnswer = blocks.join('\n\n');
    }

    return {
      answer: finalWikiAnswer,
      sources,
      engine: 'self-knowledge',
      effectiveLanguage: effectiveLang,
      ...(mediaCtx.images.length > 0 ? { images: mediaCtx.images } : {}),
      ...(mediaCtx.mapData ? { mapData: mediaCtx.mapData } : {}),
    };
  }

  if (ddgHit) {
    for (const h of nonWikiWebHits) {
      addSource(h.title, h.url);
    }
    if (ddgHit.url) addSource(ddgHit.heading || topic, ddgHit.url);
    for (const h of webHits) {
      addSource(h.title, h.url);
    }
    if (mediaCtx.mapData) {
      addSource(`Google Maps · ${mediaCtx.mapData.name}`, mediaCtx.mapData.googleMapsUri);
    }
    const lines: string[] = [];
    if (ddgHit.abstract) {
      lines.push(`**${ddgHit.heading || topic}**\n${ddgHit.abstract}`);
    }
    const cleanRelated = ddgHit.related.filter((r) => !/\bCategory$/i.test(r.trim()));
    if (cleanRelated.length > 0) {
      lines.push(cleanRelated.slice(0, 3).map((r) => `- ${r}`).join('\n'));
    }
    if (lines.length > 0) {
      let finalAnswer = lines.join('\n\n');
      if (effectiveLang !== 'en') {
        finalAnswer = await translateAnswerToLanguage(finalAnswer, effectiveLang, 'en');
      }
      return {
        answer: finalAnswer,
        sources,
        engine: 'self-knowledge',
        effectiveLanguage: effectiveLang,
        ...(mediaCtx.images.length > 0 ? { images: mediaCtx.images } : {}),
        ...(mediaCtx.mapData ? { mapData: mediaCtx.mapData } : {}),
      };
    }
  }

  if (mediaCtx.mapData || (wantsExplicitPictures(query) && mediaCtx.images.length > 0)) {
    if (mediaCtx.mapData) {
      addSource(`Google Maps · ${mediaCtx.mapData.name}`, mediaCtx.mapData.googleMapsUri);
    }
    for (const img of mediaCtx.images) {
      if (img.sourceUrl) addSource(img.sourceName || img.title, img.sourceUrl);
    }
    let mapText = mediaCtx.mapData
      ? `${answerHeadings[effectiveLang]}\n**${mediaCtx.mapData.name}**${mediaCtx.mapData.address ? `\n${mediaCtx.mapData.address}` : ''}`
      : `${answerHeadings[effectiveLang]}\n${topic}`;
    if (isPlantOrAgricultureQuery(query) && mediaCtx.images.length > 0 && !mediaCtx.mapData) {
      mapText = `${answerHeadings[effectiveLang]}\n${mediaCtx.images.map((i) => `- **${i.title}** (${i.sourceName || 'Photo'})`).join('\n')}`;
    }
    return {
      answer: mapText,
      sources,
      engine: 'self-knowledge',
      effectiveLanguage: effectiveLang,
      ...(mediaCtx.images.length > 0 ? { images: mediaCtx.images } : {}),
      ...(mediaCtx.mapData ? { mapData: mediaCtx.mapData } : {}),
    };
  }

  const noMatchAnswers: Record<AppLanguage, string> = {
    en: `I checked multiple web sources for **"${topic}"** without finding a verified exact match. Try asking with clearer keywords, a country fact (*capital of Rwanda*), plant care (*how to grow tomatoes* or *tomato blight symptoms & treatment*), weather (*weather in Kigali*), currency (*100 USD to RWF*), or a calculation.`,
    rw: `Nashakishije ku mbuga zitandukanye ku kijyanye na **"${topic}"** ariko sinabonye igisubizo gihuye neza. Gerageza ukoreshe amagambo asobanutse, amakuru ku bihingwa (*uko bahinga inyanya cyangwa indwara n'umuti*), ikirere (*Ikirere cy’i Kigali*), ivunjisha (*100 USD to RWF*), cyangwa imibare.`,
    sw: `Nilitafuta kwenye tovuti mbalimbali kuhusu **"${topic}"** lakini sikupata jibu la moja kwa moja. Jaribu kuuliza kwa maneno yaliyo wazi zaidi, kilimo (*jinsi ya kulima nyanya*), hali ya hewa (*weather in Kigali*), ubadilishaji fedha (*100 USD to RWF*), au hesabu.`,
    fr: `J’ai vérifié plusieurs sources web pour **"${topic}"** sans trouver de correspondance exacte vérifiée. Essayez avec des mots-clés plus précis, l’agriculture (*comment cultiver la tomate*), la météo (*météo à Kigali*), une conversion (*100 USD to RWF*) ou un calcul.`,
  };

  return {
    answer: noMatchAnswers[effectiveLang],
    sources: [],
    engine: 'self-local',
    effectiveLanguage: effectiveLang,
  };
}
