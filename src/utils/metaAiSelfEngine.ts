import { AppLanguage } from '../types';

export interface SelfEngineSource {
  title: string;
  uri: string;
}

export interface SelfEngineResult {
  answer: string;
  sources: SelfEngineSource[];
  engine: 'self-local' | 'self-knowledge';
}

const CITY_TIMEZONES: Array<{ aliases: string[]; label: string; tz: string }> = [
  { aliases: ['kigali', 'rwanda'], label: 'Kigali, Rwanda', tz: 'Africa/Kigali' },
  { aliases: ['nairobi', 'kenya'], label: 'Nairobi, Kenya', tz: 'Africa/Nairobi' },
  { aliases: ['kampala', 'uganda'], label: 'Kampala, Uganda', tz: 'Africa/Kampala' },
  { aliases: ['dar es salaam', 'tanzania', 'dodoma'], label: 'Dar es Salaam, Tanzania', tz: 'Africa/Dar_es_Salaam' },
  { aliases: ['bujumbura', 'gitega', 'burundi'], label: 'Bujumbura, Burundi', tz: 'Africa/Bujumbura' },
  { aliases: ['kinshasa', 'congo', 'drc'], label: 'Kinshasa, DR Congo', tz: 'Africa/Kinshasa' },
  { aliases: ['lagos', 'abuja', 'nigeria'], label: 'Lagos, Nigeria', tz: 'Africa/Lagos' },
  { aliases: ['johannesburg', 'cape town', 'south africa'], label: 'Johannesburg, South Africa', tz: 'Africa/Johannesburg' },
  { aliases: ['cairo', 'egypt'], label: 'Cairo, Egypt', tz: 'Africa/Cairo' },
  { aliases: ['london', 'uk', 'england', 'britain'], label: 'London, UK', tz: 'Europe/London' },
  { aliases: ['paris', 'france'], label: 'Paris, France', tz: 'Europe/Paris' },
  { aliases: ['berlin', 'germany'], label: 'Berlin, Germany', tz: 'Europe/Berlin' },
  { aliases: ['brussels', 'belgium'], label: 'Brussels, Belgium', tz: 'Europe/Brussels' },
  { aliases: ['new york', 'nyc', 'washington', 'usa', 'america'], label: 'New York, USA', tz: 'America/New_York' },
  { aliases: ['los angeles', 'california', 'san francisco'], label: 'Los Angeles, USA', tz: 'America/Los_Angeles' },
  { aliases: ['toronto', 'canada'], label: 'Toronto, Canada', tz: 'America/Toronto' },
  { aliases: ['dubai', 'uae'], label: 'Dubai, UAE', tz: 'Asia/Dubai' },
  { aliases: ['tokyo', 'japan'], label: 'Tokyo, Japan', tz: 'Asia/Tokyo' },
  { aliases: ['beijing', 'shanghai', 'china'], label: 'Beijing, China', tz: 'Asia/Shanghai' },
  { aliases: ['delhi', 'mumbai', 'india'], label: 'New Delhi, India', tz: 'Asia/Kolkata' },
  { aliases: ['sydney', 'australia'], label: 'Sydney, Australia', tz: 'Australia/Sydney' },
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

// Safe arithmetic evaluator without eval/Function
function evaluateSafeMath(raw: string): number | null {
  let expr = raw
    .trim()
    .toLowerCase()
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/,/g, '');

  // Handle "X% of Y"
  const pctOfMatch = expr.match(/(-?\d+(?:\.\d+)?)\s*%\s*(?:of|ya|de|wa)\s*(-?\d+(?:\.\d+)?)/i);
  if (pctOfMatch) {
    const p = Number(pctOfMatch[1]);
    const base = Number(pctOfMatch[2]);
    if (Number.isFinite(p) && Number.isFinite(base)) {
      return Math.round((p / 100) * base * 1_000_000) / 1_000_000;
    }
  }

  // Strip natural prefixes like "what is", "calculate", "solve", "="
  expr = expr
    .replace(/^(?:what\s+is|calculate|compute|solve|eval|evaluate|combien\s+fait|calcule|hesabu|ni\s+angahe|bara)\s+/i, '')
    .replace(/[=?]+$/g, '')
    .trim();

  // Support sqrt(n)
  expr = expr.replace(/sqrt\(\s*([^()]+)\s*\)/gi, (_, inner) => {
    const val = evaluateSafeMath(inner);
    return val !== null && val >= 0 ? String(Math.sqrt(val)) : 'NaN';
  });

  if (!/^[0-9+\-*/().\s^%]+$/.test(expr) || !/\d/.test(expr)) {
    return null;
  }

  // Convert trailing percentages like 50% -> (50/100)
  expr = expr.replace(/(\d+(?:\.\d+)?)%/g, '($1/100)');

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

function tryInstantLocalAnswer(query: string, lang: AppLanguage): SelfEngineResult | null {
  const q = query.trim();
  const lower = q.toLowerCase().replace(/[!?.,]+$/g, '').trim();

  // 1. Math expressions
  const mathResult = evaluateSafeMath(q);
  if (mathResult !== null) {
    const formatted = Number.isInteger(mathResult)
      ? mathResult.toLocaleString('en-US')
      : String(mathResult);
    const answers: Record<AppLanguage, string> = {
      en: `**Result:** ${formatted}`,
      rw: `**Igisubizo:** ${formatted}`,
      sw: `**Jibu:** ${formatted}`,
      fr: `**Résultat :** ${formatted}`,
    };
    return { answer: answers[lang], sources: [], engine: 'self-local' };
  }

  // 2. Greetings & Identity
  const greetingPattern =
    /^(hi|hello|hey|good morning|good afternoon|good evening|muraho|mwaramutse|mwiriwe|amakuru|habari|jambo|mambo|sasa|hujambo|bonjour|salut|bonsoir|coucou)(\s+(meta\s*ai|ai|there|friend))?$/i;
  if (greetingPattern.test(lower)) {
    const answers: Record<AppLanguage, string> = {
      en: 'Hello! I am **Meta AI** inside Elie Chat. Ask me about world facts, people, places, science, weather, time zones, math, or how to use Elie Chat — I work even on low internet without requiring an API key.',
      rw: 'Muraho! Ndi **Meta AI** muri Elie Chat. Mbaza ku makuru yo ku isi, abantu, ahantu, ubumenyi, ikirere, amasaha, imibare, cyangwa uko bakoresha Elie Chat — nkora neza no kuri interineti nke nta API key ikenewe.',
      sw: 'Habari! Mimi ni **Meta AI** ndani ya Elie Chat. Niulize kuhusu taarifa za dunia, watu, maeneo, sayansi, hali ya hewa, saa za dunia, hesabu, au matumizi ya Elie Chat — ninafanya kazi hata kwenye mtandao mdogo bila kuhitaji API key.',
      fr: 'Bonjour ! Je suis **Meta AI** dans Elie Chat. Posez-moi des questions sur le monde, les sciences, la météo, l’heure, les calculs ou Elie Chat — je fonctionne même avec une faible connexion et sans clé API.',
    };
    return { answer: answers[lang], sources: [], engine: 'self-local' };
  }

  const thanksPattern = /^(thanks|thank you|thx|murakoze|urakoze|asante|asanteni|merci|merci beaucoup)$/i;
  if (thanksPattern.test(lower)) {
    const answers: Record<AppLanguage, string> = {
      en: 'You’re welcome! Let me know anytime you need quick information.',
      rw: 'Murakoze namwe! Umbaze igihe cyose ukeneye amakuru yihuse.',
      sw: 'Karibu sana! Niulize wakati wowote unapohitaji taarifa za haraka.',
      fr: 'Avec plaisir ! N’hésitez pas si vous avez besoin d’autres informations.',
    };
    return { answer: answers[lang], sources: [], engine: 'self-local' };
  }

  const identityPattern =
    /^(who are you|what are you|what can you do|uri nde|ukora iki|wewe ni nani|unafanya nini|qui es[- ]tu|que peux[- ]tu faire)$/i;
  if (identityPattern.test(lower)) {
    const answers: Record<AppLanguage, string> = {
      en: 'I am **Meta AI** inside Elie Chat — your private assistant. Only you can see your Meta AI questions and answers.\n\n- **Topics:** History, countries, science, technology, biographies, definitions\n- **Live utilities:** Weather by city, world time zones, and math calculations\n- **Languages:** English, Kinyarwanda, Swahili, and French',
      rw: 'Ndi **Meta AI** yo muri Elie Chat — umufasha wawe wihariye. Wowe wenyine ni wowe ubona ibyo wabajije.\n\n- **Ibyo nsubiza:** Amateka, ibihugu, ubumenyi, ikoranabuhanga, ibisobanuro\n- **Ibindi:** Ikirere cy’umujyi, amasaha ku isi, n’imibare\n- **Indimi:** Ikinyarwanda, Icyongereza, Igiswahili, n’Igifaransa',
      sw: 'Mimi ni **Meta AI** ndani ya Elie Chat — msaidizi wako wa faragha. Ni wewe pekee unayeona maswali na majibu yako.\n\n- **Mada:** Historia, nchi, sayansi, teknolojia, maelezo ya maneno\n- **Huduma:** Hali ya hewa ya miji, saa za dunia, na hesabu\n- **Lugha:** Kiswahili, Kinyarwanda, Kiingereza, na Kifaransa',
      fr: 'Je suis **Meta AI** dans Elie Chat — votre assistant privé. Vous seul voyez vos questions et réponses.\n\n- **Sujets :** Histoire, pays, sciences, technologie, définitions\n- **Outils :** Météo par ville, fuseaux horaires et calculs\n- **Langues :** Français, Kinyarwanda, Swahili et Anglais',
    };
    return { answer: answers[lang], sources: [], engine: 'self-local' };
  }

  // 3. Date & Time / World Clock
  const isTimeOrDateQuery =
    /\b(what time|current time|time in|date today|today'?s date|what day is it|isaha|amasaha|saa ngapi|tarehe|quelle heure|quel jour|date d'aujourd'hui)\b/i.test(
      lower
    );
  if (isTimeOrDateQuery) {
    const matchedCity = CITY_TIMEZONES.find((c) =>
      c.aliases.some((alias) => lower.includes(alias))
    );
    const now = new Date();
    const locale = LOCALE_MAP[lang] || 'en-US';
    const targetTz = matchedCity?.tz;
    const formatted = new Intl.DateTimeFormat(locale, {
      dateStyle: 'full',
      timeStyle: 'short',
      ...(targetTz ? { timeZone: targetTz } : {}),
    }).format(now);

    const label = matchedCity ? matchedCity.label : 'Local Time';
    const answers: Record<AppLanguage, string> = {
      en: `**${label}:** ${formatted}`,
      rw: `**Igihe (${label}):** ${formatted}`,
      sw: `**Wakati (${label}):** ${formatted}`,
      fr: `**Heure (${label}) :** ${formatted}`,
    };
    return { answer: answers[lang], sources: [], engine: 'self-local' };
  }

  // 4. Elie Chat App Help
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

function extractCleanTopic(rawQuery: string, history: Array<{ role: string; text: string }> = []): string {
  let topic = rawQuery.trim();

  // Strip common question wrappers (leading and trailing) in EN / FR / SW / RW
  topic = topic
    .replace(/[?!.]+$/g, '')
    .replace(
      /^(?:can you\s+|please\s+|could you\s+|tell me\s+|explain\s+|search\s+|find\s+|what is\s+|what are\s+|what was\s+|who is\s+|who was\s+|where is\s+|when was\s+|why is\s+|how does\s+|how do\s+|how to\s+|define\s+|meaning of\s+|qu'est-ce que\s+|qui est\s+|où est\s+|parle-moi de\s+|explique\s+|ni iki\s+|ni nde\s+|sobanura\s+|mbwira ku\s+|ni nini\s+|nani ni\s+|eleza\s+|nieleze kuhusu\s+)/i,
      ''
    )
    .replace(
      /\s+(?:ni\s+nini|ni\s+iki|ni\s+nde|c'est\s+quoi|qu'est-ce\s+que\s+c'est|what\s+is\s+it|meaning|definition|explained)$/i,
      ''
    )
    .replace(/^(?:the|a|an|le|la|les|l'|un|une|des|about|kuhusu|ku)\s+/i, '')
    .trim();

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

async function fetchJsonWithTimeout(url: string, timeoutMs = 4500): Promise<any | null> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctl.signal,
      headers: {
        Accept: 'application/json',
      },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function tryLiveWeather(query: string, lang: AppLanguage): Promise<SelfEngineResult | null> {
  const weatherMatch = query.match(
    /(?:weather|temperature|forecast|rain|climate|ikirere|ubushyuhe|hali ya hewa|joto|météo|température)\s*(?:in|at|for|of|i|ya|kwa|à|en|au)?\s*([A-Za-zÀ-ÿ\s-]{2,40})/i
  );
  if (!weatherMatch) return null;

  const cityRaw = weatherMatch[1]
    .replace(/\b(today|now|tomorrow|currently|ubu|leo|aujourd'hui|maintenant)\b/gi, '')
    .trim();
  if (!cityRaw || cityRaw.length < 2) return null;

  const geo = await fetchJsonWithTimeout(
    `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(cityRaw)}&count=1&language=${lang === 'fr' ? 'fr' : 'en'}&format=json`,
    4000
  );
  const place = geo?.results?.[0];
  if (!place) return null;

  const forecast = await fetchJsonWithTimeout(
    `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&current=temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code&timezone=auto`,
    4000
  );
  const curr = forecast?.current;
  if (!curr || typeof curr.temperature_2m !== 'number') return null;

  const placeLabel = [place.name, place.country].filter(Boolean).join(', ');
  const condition = describeWeatherCode(Number(curr.weather_code ?? 0), lang);
  const temp = `${curr.temperature_2m}°C`;
  const wind = `${curr.wind_speed_10m ?? 0} km/h`;
  const humidity = `${curr.relative_humidity_2m ?? 0}%`;

  const answers: Record<AppLanguage, string> = {
    en: `**Live Weather · ${placeLabel}**\n- **Condition:** ${condition}\n- **Temperature:** ${temp}\n- **Humidity:** ${humidity}\n- **Wind:** ${wind}`,
    rw: `**Ikirere muri ${placeLabel}**\n- **Uko bimeze:** ${condition}\n- **Ubushyuhe:** ${temp}\n- **Ubuhehere:** ${humidity}\n- **Umuyaga:** ${wind}`,
    sw: `**Hali ya Hewa · ${placeLabel}**\n- **Hali:** ${condition}\n- **Joto:** ${temp}\n- **Unyevu:** ${humidity}\n- **Upepo:** ${wind}`,
    fr: `**Météo en direct · ${placeLabel}**\n- **Temps :** ${condition}\n- **Température :** ${temp}\n- **Humidité :** ${humidity}\n- **Vent :** ${wind}`,
  };

  return {
    answer: answers[lang],
    sources: [{ title: `Open-Meteo · ${placeLabel}`, uri: 'https://open-meteo.com/' }],
    engine: 'self-knowledge',
  };
}

interface WikiHit {
  title: string;
  extract: string;
  url: string;
}

async function queryWikipedia(topic: string, wikiLang: string, sentences: number): Promise<WikiHit[]> {
  const endpoint =
    `https://${wikiLang}.wikipedia.org/w/api.php?action=query&generator=search` +
    `&gsrsearch=${encodeURIComponent(topic)}&gsrlimit=3` +
    `&prop=extracts|info&inprop=url&exintro=1&explaintext=1&exsentences=${sentences}` +
    `&format=json&origin=*`;

  const data = await fetchJsonWithTimeout(endpoint, 4500);
  const pagesObj = data?.query?.pages;
  if (!pagesObj || typeof pagesObj !== 'object') return [];

  const pages = Object.values(pagesObj) as any[];
  pages.sort((a, b) => (a.index ?? 99) - (b.index ?? 99));

  return pages
    .filter((p) => p && typeof p.title === 'string' && typeof p.extract === 'string' && p.extract.trim().length > 25)
    .map((p) => ({
      title: String(p.title),
      extract: String(p.extract).trim(),
      url:
        typeof p.fullurl === 'string' && p.fullurl
          ? p.fullurl
          : `https://${wikiLang}.wikipedia.org/wiki/${encodeURIComponent(String(p.title).replace(/\s+/g, '_'))}`,
    }));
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
}): Promise<SelfEngineResult> {
  const {
    query,
    language,
    history = [],
    lowBandwidth = false,
    allowDuckDuckGo = false,
  } = params;

  const instant = tryInstantLocalAnswer(query, language);
  if (instant) return instant;

  const weather = await tryLiveWeather(query, language);
  if (weather) return weather;

  const topic = extractCleanTopic(query, history);
  const sentences = lowBandwidth ? 3 : 5;

  // Query preferred-language Wikipedia AND English Wikipedia (for strong factual coverage)
  const wikiPromises: Promise<WikiHit[]>[] = [
    queryWikipedia(topic, language, sentences),
  ];
  if (language !== 'en') {
    wikiPromises.push(queryWikipedia(topic, 'en', sentences));
  }

  const ddgPromise =
    allowDuckDuckGo && !lowBandwidth
      ? queryDuckDuckGo(topic)
      : Promise.resolve(null);

  const [wikiSets, ddgHit] = await Promise.all([
    Promise.all(wikiPromises),
    ddgPromise,
  ]);

  const primaryWiki = wikiSets[0] || [];
  const englishWiki = wikiSets[1] || [];
  const chosenHits = primaryWiki.length > 0 ? primaryWiki : englishWiki;

  const sources: SelfEngineSource[] = [];
  const seenUrls = new Set<string>();
  const addSource = (title: string, uri: string) => {
    if (!uri || seenUrls.has(uri) || sources.length >= 4) return;
    seenUrls.add(uri);
    sources.push({ title, uri });
  };

  if (chosenHits.length > 0) {
    const top = chosenHits[0];
    addSource(top.title, top.url);

    const blocks: string[] = [];
    blocks.push(`**${top.title}**\n${top.extract}`);

    // Add concise extra context if DDG or a second Wiki result gives complementary info
    if (ddgHit && ddgHit.abstract && !top.extract.includes(ddgHit.abstract.slice(0, 40))) {
      if (ddgHit.url) addSource(ddgHit.heading || topic, ddgHit.url);
      if (!lowBandwidth) {
        blocks.push(ddgHit.abstract);
      }
    }

    if (!lowBandwidth && chosenHits.length > 1) {
      const relatedBullets = chosenHits.slice(1, 3).map((h) => {
        addSource(h.title, h.url);
        const firstSentence = h.extract.split(/(?<=[.!?])\s+/)[0] || h.extract;
        return `- **${h.title}:** ${firstSentence}`;
      });
      if (relatedBullets.length > 0) {
        const relatedLabel: Record<AppLanguage, string> = {
          en: '**Related Topics:**',
          rw: '**Ibindi bijyanye:**',
          sw: '**Mada Zinazohusiana:**',
          fr: '**Sujets liés :**',
        };
        blocks.push(`${relatedLabel[language]}\n${relatedBullets.join('\n')}`);
      }
    }

    // If article matched in English while user chose rw/sw/fr, label clearly
    if (primaryWiki.length === 0 && language !== 'en') {
      const note: Record<AppLanguage, string> = {
        en: '',
        rw: '*(Incamake y’amakuru mu Cyongereza)*\n\n',
        sw: '*(Muhtasari wa taarifa kwa Kiingereza)*\n\n',
        fr: '*(Résumé depuis la source encyclopédique anglaise)*\n\n',
      };
      return {
        answer: `${note[language]}${blocks.join('\n\n')}`,
        sources,
        engine: 'self-knowledge',
      };
    }

    return {
      answer: blocks.join('\n\n'),
      sources,
      engine: 'self-knowledge',
    };
  }

  if (ddgHit) {
    if (ddgHit.url) addSource(ddgHit.heading || topic, ddgHit.url);
    const lines: string[] = [];
    if (ddgHit.abstract) {
      lines.push(`**${ddgHit.heading || topic}**\n${ddgHit.abstract}`);
    }
    if (ddgHit.related.length > 0) {
      lines.push(ddgHit.related.slice(0, 3).map((r) => `- ${r}`).join('\n'));
    }
    if (lines.length > 0) {
      return {
        answer: lines.join('\n\n'),
        sources,
        engine: 'self-knowledge',
      };
    }
  }

  // Fallback helpful answer if no public encyclopedia entry matched
  const noMatchAnswers: Record<AppLanguage, string> = {
    en: `I searched for **"${topic}"** without finding a direct article match. Try asking with a clearer keyword, city weather (e.g. *weather in Kigali*), time zone, or math calculation!`,
    rw: `Nashakishije **"${topic}"** ariko sinabonye inyandiko ihura neza. Gerageza ukoreshe ijambo risobanutse, ikirere cy’umujyi (urugero: *weather in Kigali*), amasaha, cyangwa imibare.`,
    sw: `Nilitafuta **"${topic}"** lakini sikupata makala ya moja kwa moja. Jaribu kuuliza kwa neno wazi zaidi, hali ya hewa ya mji (mfano *weather in Kigali*), saa, au hesabu.`,
    fr: `J’ai recherché **"${topic}"** sans trouver d’article direct. Essayez avec un mot-clé plus précis, la météo d’une ville (ex. *météo à Kigali*), l’heure ou un calcul.`,
  };

  return {
    answer: noMatchAnswers[language],
    sources: [],
    engine: 'self-local',
  };
}
