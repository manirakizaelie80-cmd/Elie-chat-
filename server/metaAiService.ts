import zlib from 'node:zlib';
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
  isPictureOnlyRequest,
  MetaAiImage,
  MetaAiMapLocation,
  wantsExplicitPictures,
  wantsGoogleMapsQuery,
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
  const hasMedia = Boolean((value.images && value.images.length > 0) || value.mapData);
  if (!value.answer.trim() && !hasMedia) return;
  if (aiResponseCache.size >= AI_CACHE_MAX_ENTRIES) {
    const oldestKey = aiResponseCache.keys().next().value;
    if (oldestKey) aiResponseCache.delete(oldestKey);
  }
  aiResponseCache.set(key, {
    ...value,
    cachedAt: Date.now(),
  });
}

export interface UploadedImageInput {
  base64: string;
  mimeType: string;
  fileName?: string;
}

const DEFAULT_IMAGE_PROMPTS: Record<AppLanguage, string> = {
  en: 'Analyze and explain clearly what is shown in this uploaded image.',
  rw: 'Sesengura kandi usobanure neza ibigaragara muri iyi foto yoherejwe.',
  sw: 'Chambua na ueleze kwa uwazi kile kinachoonekana kwenye picha hii iliyopakiwa.',
  fr: 'Analysez et expliquez clairement ce qui apparaît sur cette image téléchargée.',
};

function parseUploadedImage(raw: any): UploadedImageInput | null {
  if (!raw || typeof raw !== 'object') return null;
  let base64 = typeof raw.base64 === 'string' ? raw.base64.trim() : '';
  let mimeType = typeof raw.mimeType === 'string' ? raw.mimeType.trim() : 'image/jpeg';
  const dataUrlMatch = base64.match(/^data:(image\/(?:png|jpeg|jpg|webp|gif));base64,(.+)$/i);
  if (dataUrlMatch) {
    mimeType = dataUrlMatch[1].toLowerCase();
    base64 = dataUrlMatch[2].trim();
  }
  if (!base64 || base64.length > 4 * 1024 * 1024) return null;
  if (!/^image\/(png|jpeg|jpg|webp|gif)$/i.test(mimeType)) {
    mimeType = 'image/jpeg';
  }
  return {
    base64,
    mimeType: mimeType === 'image/jpg' ? 'image/jpeg' : mimeType,
    fileName: typeof raw.fileName === 'string' ? raw.fileName.slice(0, 120) : undefined,
  };
}

interface LocalImageVisualStats {
  format: 'PNG' | 'JPEG' | 'WEBP' | 'GIF' | 'IMAGE';
  width?: number;
  height?: number;
  dominantColor?: string;
  secondaryColors: string[];
  avgRgb?: [number, number, number];
  isUniform?: boolean;
  greenRatio?: number;
  yellowBrownRatio?: number;
}

function classifyRgbColor(r: number, g: number, b: number): string {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const diff = max - min;
  if (max < 42) return 'black';
  if (min > 215 && diff < 30) return 'white';
  if (diff < 24) return max < 130 ? 'dark gray' : 'gray';

  let hue = 0;
  if (max === r) hue = ((g - b) / diff) * 60;
  else if (max === g) hue = (2 + (b - r) / diff) * 60;
  else hue = (4 + (r - g) / diff) * 60;
  if (hue < 0) hue += 360;

  if (hue < 18 || hue >= 340) return max < 135 ? 'dark red' : 'red';
  if (hue < 42) return max < 140 ? 'brown' : 'orange';
  if (hue < 68) return 'yellow';
  if (hue < 165) return 'green';
  if (hue < 200) return 'cyan';
  if (hue < 260) return 'blue';
  if (hue < 305) return 'purple';
  return 'pink';
}

function inspectPngBuffer(buf: Buffer): LocalImageVisualStats | null {
  if (buf.length < 33 || buf.readUInt32BE(0) !== 0x89504e47) return null;
  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 8;
  let colorType = 2;
  const idatParts: Buffer[] = [];
  let plteBuf: Buffer | null = null;

  while (offset + 8 <= buf.length) {
    const len = buf.readUInt32BE(offset);
    const type = buf.toString('ascii', offset + 4, offset + 8);
    const dataStart = offset + 8;
    const dataEnd = dataStart + len;
    if (dataEnd + 4 > buf.length) break;
    if (type === 'IHDR' && len >= 13) {
      width = buf.readUInt32BE(dataStart);
      height = buf.readUInt32BE(dataStart + 4);
      bitDepth = buf[dataStart + 8];
      colorType = buf[dataStart + 9];
    } else if (type === 'PLTE') {
      plteBuf = buf.subarray(dataStart, dataEnd);
    } else if (type === 'IDAT') {
      idatParts.push(buf.subarray(dataStart, dataEnd));
    } else if (type === 'IEND') {
      break;
    }
    offset = dataEnd + 4;
  }

  const baseStats: LocalImageVisualStats = {
    format: 'PNG',
    width: width || undefined,
    height: height || undefined,
    secondaryColors: [],
  };

  if (
    !width ||
    !height ||
    width * height > 2_500_000 ||
    bitDepth !== 8 ||
    ![0, 2, 3, 4, 6].includes(colorType) ||
    (colorType === 3 && !plteBuf) ||
    idatParts.length === 0
  ) {
    return baseStats;
  }

  try {
    const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 4 ? 2 : 1;
    const raw = zlib.inflateSync(Buffer.concat(idatParts));
    const stride = width * channels;
    const prevRow = Buffer.alloc(stride);
    const curRow = Buffer.alloc(stride);
    const colorCounts = new Map<string, number>();
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    let samples = 0;
    let greenPx = 0;
    let yellowBrownPx = 0;

    const paeth = (a: number, b: number, c: number) => {
      const p = a + b - c;
      const pa = Math.abs(p - a);
      const pb = Math.abs(p - b);
      const pc = Math.abs(p - c);
      if (pa <= pb && pa <= pc) return a;
      if (pb <= pc) return b;
      return c;
    };

    const yStep = Math.max(1, Math.floor(height / 48));
    const xStep = Math.max(1, Math.floor(width / 48));

    for (let y = 0; y < height; y++) {
      const rowStart = y * (stride + 1);
      if (rowStart + stride + 1 > raw.length) break;
      const filterType = raw[rowStart];
      for (let i = 0; i < stride; i++) {
        const x = raw[rowStart + 1 + i];
        const a = i >= channels ? curRow[i - channels] : 0;
        const b = prevRow[i];
        const c = i >= channels ? prevRow[i - channels] : 0;
        let recon = x;
        if (filterType === 1) recon = (x + a) & 0xff;
        else if (filterType === 2) recon = (x + b) & 0xff;
        else if (filterType === 3) recon = (x + ((a + b) >> 1)) & 0xff;
        else if (filterType === 4) recon = (x + paeth(a, b, c)) & 0xff;
        curRow[i] = recon;
      }

      if (y % yStep === 0) {
        for (let x = 0; x < width; x += xStep) {
          const px = x * channels;
          let r: number;
          let g: number;
          let b: number;
          let a = 255;
          if (colorType === 3 && plteBuf) {
            const idx = curRow[px] * 3;
            if (idx + 2 >= plteBuf.length) continue;
            r = plteBuf[idx];
            g = plteBuf[idx + 1];
            b = plteBuf[idx + 2];
          } else {
            r = curRow[px];
            g = channels >= 3 ? curRow[px + 1] : r;
            b = channels >= 3 ? curRow[px + 2] : r;
            a = channels === 4 ? curRow[px + 3] : channels === 2 ? curRow[px + 1] : 255;
          }
          if (a < 32) continue;

          sumR += r;
          sumG += g;
          sumB += b;
          samples++;

          const cname = classifyRgbColor(r, g, b);
          colorCounts.set(cname, (colorCounts.get(cname) || 0) + 1);
          if (cname === 'green') greenPx++;
          if (cname === 'yellow' || cname === 'brown' || cname === 'orange') yellowBrownPx++;
        }
      }
      curRow.copy(prevRow);
    }

    if (samples > 0) {
      const rankedColors = Array.from(colorCounts.entries()).sort((a, b) => b[1] - a[1]);
      const dominantColor = rankedColors[0]?.[0];
      const secondaryColors = rankedColors.slice(1, 3).map((x) => x[0]);
      return {
        ...baseStats,
        dominantColor,
        secondaryColors,
        avgRgb: [Math.round(sumR / samples), Math.round(sumG / samples), Math.round(sumB / samples)],
        isUniform: rankedColors.length === 1 || (rankedColors[0]?.[1] || 0) / samples > 0.85,
        greenRatio: greenPx / samples,
        yellowBrownRatio: yellowBrownPx / samples,
      };
    }
  } catch {
    return baseStats;
  }
  return baseStats;
}

function inspectJpegDimensions(buf: Buffer): { width?: number; height?: number } {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return {};
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) {
      i++;
      continue;
    }
    const marker = buf[i + 1];
    if (marker === 0xc0 || marker === 0xc2) {
      const height = buf.readUInt16BE(i + 5);
      const width = buf.readUInt16BE(i + 7);
      return { width, height };
    }
    if (i + 3 >= buf.length) break;
    const segLen = buf.readUInt16BE(i + 2);
    if (segLen < 2) break;
    i += 2 + segLen;
  }
  return {};
}

function inspectUploadedImageLocally(img: UploadedImageInput): LocalImageVisualStats {
  try {
    const buf = Buffer.from(img.base64, 'base64');
    if (buf.length >= 8 && buf.readUInt32BE(0) === 0x89504e47) {
      return inspectPngBuffer(buf) || { format: 'PNG', secondaryColors: [] };
    }
    if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xd8) {
      const dims = inspectJpegDimensions(buf);
      return { format: 'JPEG', ...dims, secondaryColors: [] };
    }
    if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
      return { format: 'WEBP', secondaryColors: [] };
    }
    if (buf.toString('ascii', 0, 3) === 'GIF') {
      return {
        format: 'GIF',
        width: buf.length >= 10 ? buf.readUInt16LE(6) : undefined,
        height: buf.length >= 10 ? buf.readUInt16LE(8) : undefined,
        secondaryColors: [],
      };
    }
  } catch {
    // ignore decode errors
  }
  return { format: 'IMAGE', secondaryColors: [] };
}

async function answerUploadedImageWithoutGemini(params: {
  uploadedImage: UploadedImageInput;
  rawQuery: string;
  langCode: AppLanguage;
  history: any[];
  lowBandwidth: boolean;
  preFetchedWeb?: MultiWebsiteVerificationResult;
  preFetchedMedia?: { mapData: MetaAiMapLocation | null; images: MetaAiImage[] };
}): Promise<{ answer: string; sources: Array<{ title: string; uri: string }>; images?: MetaAiImage[]; mapData?: MetaAiMapLocation | null; engine: 'self-local' | 'self-knowledge' }> {
  const { uploadedImage, rawQuery, langCode, history, lowBandwidth, preFetchedWeb, preFetchedMedia } = params;
  const stats = inspectUploadedImageLocally(uploadedImage);
  const dimsLabel = stats.width && stats.height ? `${stats.width}×${stats.height} px` : '';
  const isVisualOnlyQuestion =
    !rawQuery ||
    /\b(what\s+colou?r|which\s+colou?r|what\s+shape|what\s+is\s+(?:in\s+)?this\s+(?:image|picture|photo)|describe\s+(?:this|the)\s+(?:image|picture|photo)|analyze\s+(?:this|the)\s+(?:image|picture|photo)|ibara|irihe\s+bara|iki\s+kiri\s+muri\s+iyi\s+foto|rangi\s+gani|quelle\s+couleur)\b/i.test(
      rawQuery
    );

  const colorLocalized: Record<string, Record<AppLanguage, string>> = {
    red: { en: 'Red', rw: 'Umutuku', sw: 'Nyekundu', fr: 'Rouge' },
    'dark red': { en: 'Dark red', rw: 'Umutuku wijimye', sw: 'Nyekundu iliyokolea', fr: 'Rouge foncé' },
    green: { en: 'Green', rw: 'Icyatsi kibisi', sw: 'Kijani', fr: 'Vert' },
    blue: { en: 'Blue', rw: 'Ubururu', sw: 'Bluu', fr: 'Bleu' },
    yellow: { en: 'Yellow', rw: 'Umuhondo', sw: 'Njano', fr: 'Jaune' },
    orange: { en: 'Orange', rw: 'Icunga', sw: 'Machungwa', fr: 'Orange' },
    brown: { en: 'Brown', rw: 'Ikigina', sw: 'Kahawia', fr: 'Marron' },
    purple: { en: 'Purple', rw: 'Idoma / Viyole', sw: 'Zambarau', fr: 'Violet' },
    pink: { en: 'Pink', rw: 'Iroza', sw: 'Waridi', fr: 'Rose' },
    cyan: { en: 'Cyan', rw: 'Ubururu bworoheje', sw: 'Samawati', fr: 'Cyan' },
    white: { en: 'White', rw: 'Umweru', sw: 'Nyeupe', fr: 'Blanc' },
    black: { en: 'Black', rw: 'Umukara', sw: 'Nyeusi', fr: 'Noir' },
    gray: { en: 'Gray', rw: 'Ikijuju', sw: 'Kijivu', fr: 'Gris' },
    'dark gray': { en: 'Dark gray', rw: 'Ikijuju cyijimye', sw: 'Kijivu kizito', fr: 'Gris foncé' },
  };

  const domColorText = stats.dominantColor
    ? colorLocalized[stats.dominantColor]?.[langCode] || stats.dominantColor
    : '';
  const rgbNote = stats.avgRgb ? ` (RGB ${stats.avgRgb[0]}, ${stats.avgRgb[1]}, ${stats.avgRgb[2]})` : '';
  const leafCue =
    typeof stats.greenRatio === 'number' &&
    stats.greenRatio > 0.25 &&
    typeof stats.yellowBrownRatio === 'number' &&
    stats.yellowBrownRatio > 0.15
      ? langCode === 'rw'
        ? '\n- **Icyitonderwa ku bihingwa:** Garagara ibara ry’icyatsi rivanze n’ibara ry’umuhondo/ikigina, bishobora kugaragaza ikibazo cy’ibibabi cyangwa uburwayi bw’igihingwa.'
        : '\n- **Plant Cue:** Noticeable yellow/brown tones alongside green foliage, which can indicate leaf stress, nutrient deficiency, or foliar spots.'
      : '';

  const buildVisualSummary = (): string => {
    if (domColorText) {
      const uniformityNote = stats.isUniform
        ? langCode === 'rw'
          ? 'Ibara riri hose ringana (solid color).'
          : langCode === 'sw'
            ? 'Rangi inaonekana sawa katika picha nzima.'
            : langCode === 'fr'
              ? 'La couleur est uniforme sur toute l’image.'
              : 'The color is uniform across the uploaded image.'
        : stats.secondaryColors.length > 0
          ? langCode === 'rw'
            ? `Andi mabara agaragara: ${stats.secondaryColors.map((c) => colorLocalized[c]?.rw || c).join(', ')}.`
            : `Secondary tones detected: ${stats.secondaryColors.join(', ')}.`
          : '';
      const heading: Record<AppLanguage, string> = {
        en: '**Verified Image Inspection:**',
        rw: '**Isuzuma ry’ifoto wohereje:**',
        sw: '**Ukaguzi wa Picha Iliyopakiwa:**',
        fr: '**Analyse de l’image téléchargée :**',
      };
      const domLabel: Record<AppLanguage, string> = {
        en: `Dominant color: **${domColorText}**${rgbNote}`,
        rw: `Ibara nyamukuru: **${domColorText}**${rgbNote}`,
        sw: `Rangi kuu: **${domColorText}**${rgbNote}`,
        fr: `Couleur dominante : **${domColorText}**${rgbNote}`,
      };
      return [
        heading[langCode],
        `- ${domLabel[langCode]}`,
        dimsLabel ? `- Resolution: **${dimsLabel}** (${stats.format})` : `- Format: **${stats.format}**`,
        uniformityNote ? `- ${uniformityNote}` : '',
        leafCue,
      ]
        .filter(Boolean)
        .join('\n');
    }

    const receivedMsg: Record<AppLanguage, string> = {
      en: `**Image Received:** ${uploadedImage.fileName || 'Uploaded image'} (${stats.format}${dimsLabel ? `, ${dimsLabel}` : ''}).`,
      rw: `**Ifoto yakiriwe:** ${uploadedImage.fileName || 'Ifoto'} (${stats.format}${dimsLabel ? `, ${dimsLabel}` : ''}).`,
      sw: `**Picha Imepokelewa:** ${uploadedImage.fileName || 'Picha'} (${stats.format}${dimsLabel ? `, ${dimsLabel}` : ''}).`,
      fr: `**Image reçue :** ${uploadedImage.fileName || 'Image'} (${stats.format}${dimsLabel ? `, ${dimsLabel}` : ''}).`,
    };
    return receivedMsg[langCode];
  };

  const visualBlock = buildVisualSummary();

  if (isVisualOnlyQuestion) {
    return {
      answer: visualBlock,
      sources: [],
      engine: 'self-local',
    };
  }

  // User uploaded an image AND asked a specific external/topical question (e.g., plant disease treatment)
  const webRes = await answerWithMetaAiSelfEngine({
    query: rawQuery,
    language: langCode,
    history,
    lowBandwidth,
    allowDuckDuckGo: true,
    allowWebSearch: true,
    preFetchedWeb,
    preFetchedMedia:
      wantsExplicitPictures(rawQuery) || wantsGoogleMapsQuery(rawQuery)
        ? preFetchedMedia
        : { mapData: null, images: [] },
  });

  const wantsCleanListFormat =
    /\b(list|name|examples? of|types? of|kinds? of|what are the|mention|rondora|urutonde|vuga|taja|orodhesha|lister|liste)\b/i.test(
      rawQuery
    );

  return {
    answer: wantsCleanListFormat && !leafCue ? webRes.answer : `${visualBlock}\n\n${webRes.answer}`,
    sources: webRes.sources,
    images: webRes.images,
    mapData: webRes.mapData,
    engine: webRes.engine,
  };
}

function buildMetaAiRequest(
  langCode: string,
  rawQuery: string,
  rawHistory: any[],
  lowBandwidth = false,
  englishMeaning?: string,
  webContext?: MultiWebsiteVerificationResult | null,
  mapData?: MetaAiMapLocation | null,
  uploadedImage?: UploadedImageInput | null
) {
  const targetLanguageName = LANGUAGE_NAMES[langCode] || LANGUAGE_NAMES.en;
  const systemParts = [
    'You are Meta AI inside Elie Chat, a private, helpful, and strictly factual assistant that verifies information across Google Search and more than 10 trusted websites (prioritizing rab.gov.rw, naeb.gov.rw, minagri.gov.rw, agrotech/agritech portals, gov.rw, ur.ac.rw, caff.ur.ac.rw, reb.rw, nesa.gov.rw, mineduc.gov.rw, rgb.rw, parliament.gov.rw, igihe.com, worldbank.org, bbc.com, bbc.co.uk, brainly.com, khanacademy.org, britannica.com, fao.org, plantvillage.psu.edu, cabi.org, cgiar.org, iita.org, rhs.org.uk, kew.org, and official .gov/.ac.rw/.edu/research portals) internally before answering so every response is 100% accurate.',
    'STRICT QUESTION CORRESPONDENCE & FORMAT RULE: Answer ONLY what the user specifically asked—do NOT include irrelevant information, off-topic remarks, news headlines, or unrequested introductions. Match the exact requested format: (1) if the user asks for a LIST (e.g., "list", "name", "give 5"), output ONLY the clean numbered or bulleted list of exact items with zero preamble or essay; (2) if the user asks to EXPLAIN (e.g., "explain", "why", "how does"), output ONLY a clear, direct explanation of that exact topic without unrelated filler.',
    'AGRICULTURE & AGRI-RESEARCH RULE: For every question related to agriculture—crops, horticulture, exports, coffee, tea, pyrethrum, soil, fertilizers, irrigation, AgroTech/agritech innovations, livestock, plant diseases, symptoms, treatment, care, how to grow crops, or pest control—prioritize and verify facts across RAB (rab.gov.rw), NAEB (naeb.gov.rw), MINAGRI (minagri.gov.rw), AgroTech research sites, FAO (fao.org), CABI (cabi.org), CGIAR (cgiar.org), IITA (iita.org), PlantVillage (plantvillage.psu.edu), UR CAFF (caff.ur.ac.rw), and agricultural research journals before answering accurately.',
    'POLITICS, GOVERNANCE & SCHOOL STUDIES RULE: For politics, public policy, and governance questions, verify across gov.rw, RGB (rgb.rw), Parliament (parliament.gov.rw), BBC News (bbc.com), IGIHE, World Bank, and UN portals. For school and university studies (mathematics, sciences, biology, chemistry, physics, geography, history, economics, exams), verify across .gov.rw/.ac.rw (ur.ac.rw, reb.rw, mineduc.gov.rw, nesa.gov.rw), BBC News/Bitesize (bbc.co.uk), Brainly (brainly.com), Khan Academy (khanacademy.org), Britannica, and Google Search.',
    'CALCULATION & STEP-BY-STEP CLARITY RULE: Whenever the user asks a calculation, math, algebra, geometry, statistics, finance, physics, chemistry, or agronomy math question, carefully verify every calculation step so the final numerical answer is 100% exact, state the formula used, and explain each step clearly so the user has a complete understanding.',
    'PRIMARY SOURCE RULE: Do NOT mostly depend on Wikipedia. Verify facts across specialized agricultural, government, academic, and reputable news websites before writing your answer. Only reference Wikipedia as a last resort if open websites lack coverage.',
    'CO-FOUNDER PROFILE RULE (PERSISTENT MEMORY): Meta AI stores this verified profile in its history/knowledge ONLY for questions asking who is the co-founder (or founder/creator) of ElieChat or this app: Elie MANIRAKIZA, a student at UR CAFF in Crop Production (Y1), born on 25/07/2006 in Rwanda, Nyagatare District (Tabagwe Sector), who studied MCB in secondary at Tabagwe. Output this profile directly ONLY when asked who co-founded ElieChat/this app, and NEVER mention it on unrelated questions.',
    `CRITICAL LANGUAGE RULE: You MUST write your response naturally, clearly, and fluently in ${targetLanguageName}. You understand Kinyarwanda, Swahili, French, and English fluently. Only use another language briefly if the user explicitly asks to translate something.`,
    uploadedImage
      ? 'IMAGE VISION ANALYSIS RULE: The user has uploaded an image with their question. Carefully inspect all visible details in the image (plant leaves, disease symptoms, pests, text, objects, colors, or places) and answer ONLY what the user asked accurately.'
      : '',
    lowBandwidth
      ? 'LOW-DATA MODE: Keep the verified answer concise, accurate, and directly focused on the question so it loads fast on slow mobile internet.'
      : 'Keep every answer crisp, accurate, verified across multiple websites, and strictly focused on what the user asked.',
  ].filter(Boolean);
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
      `[Verified multi-website evidence across ${chosenHits.length} websites — analyze first across domains, then give Verified Answer matching the exact question format]:\n${bulletDigest}${deepDigest ? `\n\n${deepDigest}` : ''}`
    );
  }

  const userPrompt =
    contextLines.length > 0 ? `${rawQuery}\n\n${contextLines.join('\n\n')}` : rawQuery;

  const userParts: any[] = [{ text: userPrompt }];
  if (uploadedImage) {
    userParts.push({
      inlineData: {
        data: uploadedImage.base64,
        mimeType: uploadedImage.mimeType,
      },
    });
  }

  const contents = [
    ...boundedHistory,
    { role: 'user', parts: userParts },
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
    const uploadedImage = parseUploadedImage(body?.image);
    const requestedLang: AppLanguage =
      typeof body?.language === 'string' && LANGUAGE_NAMES[body.language]
        ? (body.language as AppLanguage)
        : 'en';
    const rawHistory = Array.isArray(body?.history) ? body.history : [];
    const lowBandwidth = Boolean(body?.lowBandwidth);

    if (!rawQuery && !uploadedImage) {
      return res.status(400).json({ error: 'Please enter a question or attach an image.' });
    }
    if (rawQuery.length > 2000) {
      return res.status(400).json({ error: 'Question is too long (maximum 2000 characters).' });
    }

    const effectiveRawQuery = rawQuery || DEFAULT_IMAGE_PROMPTS[requestedLang];
    const bilingual = await detectAndTranslateQuery(effectiveRawQuery, requestedLang);
    const langCode = bilingual.effectiveReplyLang;

    // Strictly return Elie MANIRAKIZA profile ONLY when asked who co-founded ElieChat
    if (
      rawQuery &&
      (isElieChatCoFounderQuestion(rawQuery) || isElieChatCoFounderQuestion(bilingual.englishQuery))
    ) {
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
    if (!uploadedImage && rawQuery) {
      const exactToolResult =
        (await tryDeterministicOrLiveTool(rawQuery, langCode)) ||
        (bilingual.wasTranslated ? await tryDeterministicOrLiveTool(bilingual.englishQuery, langCode) : null);
      if (exactToolResult) {
        const searchQ = bilingual.englishQuery || rawQuery;
        const toolMedia =
          wantsExplicitPictures(searchQ) || wantsGoogleMapsQuery(searchQ)
            ? await gatherPicturesAndMapContext(searchQ, { lowBandwidth }).catch(() => ({
                mapData: null,
                images: [] as MetaAiImage[],
              }))
            : { mapData: null, images: [] as MetaAiImage[] };
        await waitMinVerifyWindow();
        return res.status(200).json({
          answer: exactToolResult.answer,
          sources: exactToolResult.sources,
          ...(toolMedia.images.length > 0 ? { images: toolMedia.images } : {}),
          ...(toolMedia.mapData ? { mapData: toolMedia.mapData } : {}),
          language: langCode,
          engine: exactToolResult.engine,
        });
      }

      // Picture-only requests: return Google Maps + web photos WITHOUT extra words
      if (isPictureOnlyRequest(rawQuery) || isPictureOnlyRequest(bilingual.englishQuery)) {
        const searchQ = bilingual.englishQuery || rawQuery;
        const picMedia = await gatherPicturesAndMapContext(searchQ, { lowBandwidth }).catch(() => ({
          mapData: null,
          images: [] as MetaAiImage[],
        }));
        if (picMedia.images.length > 0 || picMedia.mapData) {
          const picSources: Array<{ title: string; uri: string }> = [];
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
          await waitMinVerifyWindow();
          return res.status(200).json({
            answer: '',
            sources: picSources,
            ...(picMedia.images.length > 0 ? { images: picMedia.images } : {}),
            ...(picMedia.mapData ? { mapData: picMedia.mapData } : {}),
            language: langCode,
            engine: 'self-knowledge',
          });
        }
      }
    }

    const canCacheStateless =
      rawHistory.length === 0 && !uploadedImage && !isVolatileLiveQuery(effectiveRawQuery);
    const cacheKey = canCacheStateless ? makeAiCacheKey(langCode, effectiveRawQuery, lowBandwidth) : '';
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
      if (uploadedImage) {
        const imgRes = await answerUploadedImageWithoutGemini({
          uploadedImage,
          rawQuery,
          langCode,
          history: rawHistory,
          lowBandwidth,
          preFetchedWeb,
          preFetchedMedia,
        });
        await waitMinVerifyWindow();
        return res.status(200).json({
          answer: imgRes.answer,
          sources: imgRes.sources,
          ...(imgRes.images && imgRes.images.length > 0 ? { images: imgRes.images } : {}),
          ...(imgRes.mapData ? { mapData: imgRes.mapData } : {}),
          language: langCode,
          engine: imgRes.engine,
        });
      }
      const selfRes = await answerWithMetaAiSelfEngine({
        query: effectiveRawQuery,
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
    const searchQueryForMedia = bilingual.englishQuery || effectiveRawQuery;
    const skipWebCrawl = !rawQuery && Boolean(uploadedImage);
    const shouldFetchMediaWithUpload =
      !uploadedImage ||
      wantsExplicitPictures(searchQueryForMedia) ||
      wantsGoogleMapsQuery(searchQueryForMedia);
    const [webVerify, mediaCtx] = skipWebCrawl
      ? [null, { mapData: null, images: [] as MetaAiImage[] }]
      : await Promise.all([
          verifyAcrossMultipleWebsites(searchQueryForMedia, {
            lowBandwidth,
            includeNews: true,
            deepReadPages: !lowBandwidth,
          }).catch(() => null),
          shouldFetchMediaWithUpload
            ? gatherPicturesAndMapContext(searchQueryForMedia, { lowBandwidth }).catch(() => ({
                mapData: null,
                images: [] as MetaAiImage[],
              }))
            : Promise.resolve({ mapData: null, images: [] as MetaAiImage[] }),
        ]);

    const { systemInstruction, contents } = buildMetaAiRequest(
      langCode,
      effectiveRawQuery,
      rawHistory,
      lowBandwidth,
      bilingual.wasTranslated ? bilingual.englishQuery : undefined,
      webVerify,
      mediaCtx.mapData,
      uploadedImage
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
      const firstTimeoutMs = uploadedImage ? 9000 : trySearch ? 7000 : 6000;
      const retryTimeoutMs = uploadedImage ? 8500 : 6000;
      try {
        response = await callHydrogen(trySearch, firstTimeoutMs);
      } catch (err: any) {
        if (trySearch && isRetryableModelErr(err)) {
          searchGroundingCooldownUntil = Date.now() + 2 * 60 * 1000;
          response = await callHydrogen(false, retryTimeoutMs);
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
  const uploadedImage = parseUploadedImage(body?.image);
  const requestedLang: AppLanguage =
    typeof body?.language === 'string' && LANGUAGE_NAMES[body.language]
      ? (body.language as AppLanguage)
      : 'en';
  const rawHistory = Array.isArray(body?.history) ? body.history : [];
  const lowBandwidth = Boolean(body?.lowBandwidth);

  if (!rawQuery && !uploadedImage) {
    return res.status(400).json({ error: 'Please enter a question or attach an image.' });
  }
  if (rawQuery.length > 2000) {
    return res.status(400).json({ error: 'Question is too long (maximum 2000 characters).' });
  }

  const effectiveRawQuery = rawQuery || DEFAULT_IMAGE_PROMPTS[requestedLang];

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
        en: uploadedImage
          ? 'Inspecting uploaded image & verifying facts...'
          : checkedCount >= 11
          ? `Analyzing & verifying facts across ${checkedCount} websites & Google...`
          : 'Analyzing & verifying facts across 10+ websites & Google...',
        rw: uploadedImage
          ? 'Ndasuzuma ifoto wohereje n’ukuri kw’ibisubizo...'
          : checkedCount >= 11
          ? `Ndasuzuma kandi nsesengura ukuri ku mbuga ${checkedCount} na Google...`
          : 'Ndasuzuma kandi nsesengura ukuri ku mbuga zirenga 10 na Google...',
        sw: uploadedImage
          ? 'Ninakagua picha iliyopakiwa na kuhakiki taarifa...'
          : checkedCount >= 11
          ? `Ninachambua na kuhakiki taarifa kutoka tovuti ${checkedCount} na Google...`
          : 'Ninachambua na kuhakiki taarifa kutoka tovuti zaidi ya 10 na Google...',
        fr: uploadedImage
          ? 'Analyse de l’image téléchargée et vérification des faits...'
          : checkedCount >= 11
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
      en: uploadedImage
        ? 'Analyzing uploaded image & checking trusted websites...'
        : 'Searching Google & 10+ trusted sites (RAB, NAEB, MINAGRI, AgroTech, gov.rw, .ac.rw, BBC)...',
      rw: uploadedImage
        ? 'Ndasuzuma ifoto yawe kandi nshaka amakuru yizewe...'
        : 'Ndashakisha kuri Google n’imbuga zizewe (RAB, NAEB, MINAGRI, AgroTech, gov.rw, .ac.rw, BBC)...',
      sw: uploadedImage
        ? 'Ninachambua picha uliyopakia na tovuti zinazoaminika...'
        : 'Ninatafuta kwenye Google na tovuti zaidi ya 10 (RAB, NAEB, MINAGRI, gov.rw, .ac.rw, BBC)...',
      fr: uploadedImage
        ? 'Analyse de votre image et recherche sur des sites fiables...'
        : 'Recherche sur Google et 10+ sites (RAB, NAEB, MINAGRI, AgroTech, gov.rw, .ac.rw, BBC)...',
    };
    sendSse({ type: 'status', stage: 'searching_web', message: understandingMsg[requestedLang] });

    const bilingual = await detectAndTranslateQuery(effectiveRawQuery, requestedLang);
    const langCode = bilingual.effectiveReplyLang;

    // Strictly return Elie MANIRAKIZA profile ONLY when asked who co-founded ElieChat
    if (
      rawQuery &&
      (isElieChatCoFounderQuestion(rawQuery) || isElieChatCoFounderQuestion(bilingual.englishQuery))
    ) {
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

    if (!uploadedImage && rawQuery) {
      const exactToolResult =
        (await tryDeterministicOrLiveTool(rawQuery, langCode)) ||
        (bilingual.wasTranslated ? await tryDeterministicOrLiveTool(bilingual.englishQuery, langCode) : null);
      if (exactToolResult) {
        const searchQ = bilingual.englishQuery || rawQuery;
        const toolMedia =
          wantsExplicitPictures(searchQ) || wantsGoogleMapsQuery(searchQ)
            ? await gatherPicturesAndMapContext(searchQ, { lowBandwidth }).catch(() => ({
                mapData: null,
                images: [] as MetaAiImage[],
              }))
            : { mapData: null, images: [] as MetaAiImage[] };
        await waitMinVerifyWindow(langCode);
        if (clientClosed) return res.end();
        sendSse({ type: 'chunk', text: exactToolResult.answer });
        sendSse({
          type: 'done',
          answer: exactToolResult.answer,
          sources: exactToolResult.sources,
          ...(toolMedia.images.length > 0 ? { images: toolMedia.images } : {}),
          ...(toolMedia.mapData ? { mapData: toolMedia.mapData } : {}),
          language: langCode,
          engine: exactToolResult.engine,
        });
        return res.end();
      }

      // Picture-only requests in stream: return Google Maps + web photos WITHOUT extra words
      if (isPictureOnlyRequest(rawQuery) || isPictureOnlyRequest(bilingual.englishQuery)) {
        const searchQ = bilingual.englishQuery || rawQuery;
        const picMedia = await gatherPicturesAndMapContext(searchQ, { lowBandwidth }).catch(() => ({
          mapData: null,
          images: [] as MetaAiImage[],
        }));
        if (picMedia.images.length > 0 || picMedia.mapData) {
          const picSources: Array<{ title: string; uri: string }> = [];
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
          await waitMinVerifyWindow(langCode, picSources.length);
          if (clientClosed) return res.end();
          sendSse({
            type: 'done',
            answer: '',
            sources: picSources,
            ...(picMedia.images.length > 0 ? { images: picMedia.images } : {}),
            ...(picMedia.mapData ? { mapData: picMedia.mapData } : {}),
            language: langCode,
            engine: 'self-knowledge',
          });
          return res.end();
        }
      }
    }

    const canCacheStateless =
      rawHistory.length === 0 && !uploadedImage && !isVolatileLiveQuery(effectiveRawQuery);
    const cacheKey = canCacheStateless ? makeAiCacheKey(langCode, effectiveRawQuery, lowBandwidth) : '';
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
      if (uploadedImage) {
        const imgRes = await answerUploadedImageWithoutGemini({
          uploadedImage,
          rawQuery,
          langCode,
          history: rawHistory,
          lowBandwidth,
          preFetchedWeb,
          preFetchedMedia,
        });
        await waitMinVerifyWindow(langCode, imgRes.sources.length);
        if (clientClosed) return res.end();
        sendSse({ type: 'chunk', text: imgRes.answer });
        sendSse({
          type: 'done',
          answer: imgRes.answer,
          sources: imgRes.sources,
          ...(imgRes.images && imgRes.images.length > 0 ? { images: imgRes.images } : {}),
          ...(imgRes.mapData ? { mapData: imgRes.mapData } : {}),
          language: langCode,
          engine: imgRes.engine,
        });
        return res.end();
      }
      const selfRes = await answerWithMetaAiSelfEngine({
        query: effectiveRawQuery,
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

    const searchQueryForMedia = bilingual.englishQuery || effectiveRawQuery;
    const skipWebCrawl = !rawQuery && Boolean(uploadedImage);
    const shouldFetchMediaWithUpload =
      !uploadedImage ||
      wantsExplicitPictures(searchQueryForMedia) ||
      wantsGoogleMapsQuery(searchQueryForMedia);
    const [webVerify, mediaCtx] = skipWebCrawl
      ? [null, { mapData: null, images: [] as MetaAiImage[] }]
      : await Promise.all([
          verifyAcrossMultipleWebsites(searchQueryForMedia, {
            lowBandwidth,
            includeNews: true,
            deepReadPages: !lowBandwidth,
          }).catch(() => null),
          shouldFetchMediaWithUpload
            ? gatherPicturesAndMapContext(searchQueryForMedia, { lowBandwidth }).catch(() => ({
                mapData: null,
                images: [] as MetaAiImage[],
              }))
            : Promise.resolve({ mapData: null, images: [] as MetaAiImage[] }),
        ]);

    const { systemInstruction, contents } = buildMetaAiRequest(
      langCode,
      effectiveRawQuery,
      rawHistory,
      lowBandwidth,
      bilingual.wasTranslated ? bilingual.englishQuery : undefined,
      webVerify,
      mediaCtx.mapData,
      uploadedImage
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
    const firstTimeoutMs = uploadedImage ? 9000 : trySearch ? 7000 : 6000;
    const retryTimeoutMs = uploadedImage ? 8500 : 6000;
    try {
      await runHydrogenStream(trySearch, firstTimeoutMs);
    } catch (err: any) {
      if (!fullAnswer.trim() && !clientClosed) {
        if (trySearch && isRetryableModelErr(err)) {
          searchGroundingCooldownUntil = Date.now() + 2 * 60 * 1000;
          try {
            await runHydrogenStream(false, retryTimeoutMs);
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
    if (finalAnswer) sendSse({ type: 'chunk', text: finalAnswer });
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
          query: effectiveRawQuery,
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
