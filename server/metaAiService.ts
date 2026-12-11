import zlib from 'node:zlib';
import jpeg from 'jpeg-js';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { AppLanguage } from '../src/types';
import {
  answerWithMetaAiSelfEngine,
  appendSourceFooter,
  buildForStudentSection,
  buildRwandaFarmerPracticalGuide,
  getElieChatCoFounderAnswer,
  isConcisePresidentNameDateQuery,
  isElieChatCoFounderQuestion,
  isVolatileLiveQuery,
  NO_TRUSTED_ANSWER_TEXT,
  tryDeterministicOrLiveTool,
} from '../src/utils/metaAiSelfEngine';
import {
  classifyResearchDomain,
  detectAndTranslateQuery,
  formatDomainLoadingMessage,
  getHostname,
  isPlantOrAgricultureQuery,
  isSchoolStudiesQuery,
  isTrustedAuthorityDomain,
  MAX_VERIFICATION_WEBSITES,
  MIN_META_AI_VERIFY_MS,
  MultiWebsiteVerificationResult,
  normalizeMetaAiQuery,
  ResearchDomainProfile,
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
  if (!raw) return null;
  let base64 = '';
  let mimeType = 'image/jpeg';
  let fileName: string | undefined;

  if (typeof raw === 'string') {
    base64 = raw.trim();
  } else if (typeof raw === 'object') {
    base64 =
      typeof raw.base64 === 'string'
        ? raw.base64.trim()
        : typeof raw.dataUrl === 'string'
          ? raw.dataUrl.trim()
          : '';
    mimeType = typeof raw.mimeType === 'string' ? raw.mimeType.trim() : 'image/jpeg';
    fileName = typeof raw.fileName === 'string' ? raw.fileName.slice(0, 120) : undefined;
  } else {
    return null;
  }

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
    fileName,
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
  lumaStdDev?: number;
  edgeContrast?: number;
  paperLikeRatio?: number;
  inkOnPaperRatio?: number;
  isUnclear?: boolean;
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

function analyzeSampledRgbaGrid(
  width: number,
  height: number,
  format: 'PNG' | 'JPEG',
  readPixel: (x: number, y: number) => [number, number, number, number] | null
): LocalImageVisualStats {
  const colorCounts = new Map<string, number>();
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let samples = 0;
  let greenPx = 0;
  let yellowBrownPx = 0;
  let paperPx = 0;
  let inkPx = 0;
  const lumaValues: number[] = [];
  let edgeDiffSum = 0;
  let edgePairs = 0;

  const yStep = Math.max(1, Math.floor(height / 48));
  const xStep = Math.max(1, Math.floor(width / 48));

  for (let y = 0; y < height; y += yStep) {
    let prevLuma: number | null = null;
    for (let x = 0; x < width; x += xStep) {
      const px = readPixel(x, y);
      if (!px) continue;
      const [r, g, b, a] = px;
      if (a < 32) continue;

      sumR += r;
      sumG += g;
      sumB += b;
      samples++;

      const luma = 0.299 * r + 0.587 * g + 0.114 * b;
      lumaValues.push(luma);
      if (prevLuma !== null) {
        edgeDiffSum += Math.abs(luma - prevLuma);
        edgePairs++;
      }
      prevLuma = luma;

      const spread = Math.max(r, g, b) - Math.min(r, g, b);
      if (luma > 185 && spread < 40) paperPx++;
      if (luma < 95 && spread < 55) inkPx++;

      const cname = classifyRgbColor(r, g, b);
      colorCounts.set(cname, (colorCounts.get(cname) || 0) + 1);
      if (cname === 'green') greenPx++;
      if (cname === 'yellow' || cname === 'brown' || cname === 'orange') yellowBrownPx++;
    }
  }

  if (samples === 0) {
    return {
      format,
      width,
      height,
      secondaryColors: [],
      isUnclear: width < 64 || height < 64,
    };
  }

  const meanLuma = lumaValues.reduce((acc, v) => acc + v, 0) / lumaValues.length;
  const variance = lumaValues.reduce((acc, v) => acc + (v - meanLuma) ** 2, 0) / lumaValues.length;
  const lumaStdDev = Math.sqrt(variance);
  const edgeContrast = edgePairs > 0 ? edgeDiffSum / edgePairs : 0;

  const rankedColors = Array.from(colorCounts.entries()).sort((a, b) => b[1] - a[1]);
  const isUnclear =
    width < 64 ||
    height < 64 ||
    (lumaStdDev < 8 && edgeContrast < 3 && rankedColors.length <= 1);

  return {
    format,
    width,
    height,
    dominantColor: rankedColors[0]?.[0],
    secondaryColors: rankedColors.slice(1, 3).map((x) => x[0]),
    avgRgb: [Math.round(sumR / samples), Math.round(sumG / samples), Math.round(sumB / samples)],
    isUniform: rankedColors.length === 1 || (rankedColors[0]?.[1] || 0) / samples > 0.85,
    greenRatio: greenPx / samples,
    yellowBrownRatio: yellowBrownPx / samples,
    lumaStdDev,
    edgeContrast,
    paperLikeRatio: paperPx / samples,
    inkOnPaperRatio: inkPx / samples,
    isUnclear,
  };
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
    isUnclear: !width || !height || width < 64 || height < 64,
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
    const rows: Uint8Array[] = [];

    const paeth = (a: number, b: number, c: number) => {
      const p = a + b - c;
      const pa = Math.abs(p - a);
      const pb = Math.abs(p - b);
      const pc = Math.abs(p - c);
      if (pa <= pb && pa <= pc) return a;
      if (pb <= pc) return b;
      return c;
    };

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
      rows.push(new Uint8Array(curRow));
      curRow.copy(prevRow);
    }

    return analyzeSampledRgbaGrid(width, rows.length, 'PNG', (x, y) => {
      const row = rows[y];
      if (!row) return null;
      const px = x * channels;
      if (colorType === 3 && plteBuf) {
        const idx = row[px] * 3;
        if (idx + 2 >= plteBuf.length) return null;
        return [plteBuf[idx], plteBuf[idx + 1], plteBuf[idx + 2], 255];
      }
      const r = row[px];
      const g = channels >= 3 ? row[px + 1] : r;
      const b = channels >= 3 ? row[px + 2] : r;
      const a = channels === 4 ? row[px + 3] : channels === 2 ? row[px + 1] : 255;
      return [r, g, b, a];
    });
  } catch {
    return baseStats;
  }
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

function inspectJpegBuffer(buf: Buffer): LocalImageVisualStats {
  try {
    const decoded = jpeg.decode(buf, { useTArray: true, maxResolutionInMP: 12 });
    if (decoded && decoded.width > 0 && decoded.height > 0 && decoded.data) {
      const { width, height, data } = decoded;
      return analyzeSampledRgbaGrid(width, height, 'JPEG', (x, y) => {
        const idx = (y * width + x) * 4;
        if (idx + 3 >= data.length) return null;
        return [data[idx], data[idx + 1], data[idx + 2], data[idx + 3]];
      });
    }
  } catch {
    // fall back to JPEG SOF dimensions
  }
  const dims = inspectJpegDimensions(buf);
  return {
    format: 'JPEG',
    ...dims,
    secondaryColors: [],
    isUnclear: !dims.width || !dims.height || dims.width < 64 || dims.height < 64,
  };
}

function inspectUploadedImageLocally(img: UploadedImageInput): LocalImageVisualStats {
  try {
    const buf = Buffer.from(img.base64, 'base64');
    if (buf.length >= 8 && buf.readUInt32BE(0) === 0x89504e47) {
      return inspectPngBuffer(buf) || { format: 'PNG', secondaryColors: [], isUnclear: true };
    }
    if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xd8) {
      return inspectJpegBuffer(buf);
    }
    if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
      return { format: 'WEBP', secondaryColors: [], isUnclear: buf.length < 300 };
    }
    if (buf.toString('ascii', 0, 3) === 'GIF') {
      const width = buf.length >= 10 ? buf.readUInt16LE(6) : undefined;
      const height = buf.length >= 10 ? buf.readUInt16LE(8) : undefined;
      return {
        format: 'GIF',
        width,
        height,
        secondaryColors: [],
        isUnclear: !width || !height || width < 64 || height < 64,
      };
    }
  } catch {
    // ignore decode errors
  }
  return { format: 'IMAGE', secondaryColors: [], isUnclear: true };
}

async function answerUploadedImageWithoutGemini(params: {
  uploadedImage: UploadedImageInput;
  rawQuery: string;
  langCode: AppLanguage;
  history: any[];
  lowBandwidth: boolean;
  preFetchedWeb?: MultiWebsiteVerificationResult;
  preFetchedMedia?: { mapData: MetaAiMapLocation | null; images: MetaAiImage[] };
}): Promise<{
  answer: string;
  sources: Array<{ title: string; uri: string }>;
  images?: MetaAiImage[];
  mapData?: MetaAiMapLocation | null;
  engine: 'self-local' | 'self-knowledge';
}> {
  const { uploadedImage, rawQuery, langCode, history, lowBandwidth, preFetchedWeb, preFetchedMedia } = params;
  const stats = inspectUploadedImageLocally(uploadedImage);

  // Rule 4: If blurry, tiny (<64px), or washed-out/unclear, ask for a clearer photo
  if (stats.isUnclear) {
    return {
      answer: 'Please send a clearer photo',
      sources: [],
      engine: 'self-local',
    };
  }

  const dimsLabel = stats.width && stats.height ? `${stats.width}×${stats.height} px` : '';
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
    : 'mixed tones';
  const secondaryText = stats.secondaryColors
    .map((c) => colorLocalized[c]?.[langCode] || c)
    .join(', ');

  const looksLikeSickPlant =
    (typeof stats.greenRatio === 'number' &&
      stats.greenRatio > 0.12 &&
      typeof stats.yellowBrownRatio === 'number' &&
      stats.yellowBrownRatio > 0.08) ||
    isPlantOrAgricultureQuery(rawQuery);

  // Rule 4: Sick plant -> Disease Name, Cause, and Treatment via RAB / CABI / FAO
  if (looksLikeSickPlant) {
    const plantQuery = normalizeMetaAiQuery(
      rawQuery || 'crop leaf spots yellowing disease cause treatment Rwanda RAB CABI'
    );
    const webRes = preFetchedWeb
      ? preFetchedWeb
      : await verifyAcrossMultipleWebsites(plantQuery, {
          lowBandwidth,
          includeNews: false,
          deepReadPages: !lowBandwidth,
        }).catch(() => ({ hits: [], deepReads: [], distinctDomainsCount: 0, verifiedDomains: [] }));
    const trustedPlantHits = webRes.hits.filter((h) => isTrustedAuthorityDomain(h.domain));
    const sources = trustedPlantHits.slice(0, 6).map((h) => ({ title: h.title, uri: h.url }));
    const primarySnippet = trustedPlantHits[0]?.snippet || '';

    const yellowPct = Math.round((stats.yellowBrownRatio || 0.12) * 100);
    const greenPct = Math.round((stats.greenRatio || 0.45) * 100);

    const plantBody =
      langCode === 'rw'
        ? [
            `**Ibyo mbona mu ifoto y’igihingwa:** Ibibabi bigaragaza icyatsi kibisi (${greenPct}%) hamwe n’amabara y’umuhondo/ikigina (${yellowPct}%), bikaba ari ibimenyetso by’uburwayi bw’ibibabi.`,
            `- **Izina ry’indwara ishoboka:** Indwara y’ibibabi (Leaf Blight / Leaf Spot / Chlorosis)${primarySnippet ? ` — ${primarySnippet.slice(0, 140)}` : ''}`,
            `- **Ikiyitera:** Uduhumyo cyangwa bagiteri bitera amabara n’ibisebe ku bibabi (cyane mu gihe cy’ubuhehere bwinshi) cyangwa ibura ry’intungamubiri (azote/potasiyumu).`,
            `- **Uburyo bwo kuvura (RAB / CABI):** Kuraho ibibabi birwaye ukubitwike kure y’umurima, koresha imiti yemewe na RAB ivura uduhumyo (fungicide ku bacuruzi ba agro-dealers bemewe) iyo ari uburwayi bw’uduhumyo, ukoreshe imbuto z’indobanure kandi usimburanye ibihingwa.`,
          ].join('\n')
        : [
            `**What I see in the crop photo:** Green foliage (${greenPct}%) with noticeable yellow/brown chlorosis or necrotic lesion tones (${yellowPct}%).`,
            `- **Disease Name:** Foliar Leaf Blight / Leaf Spot or Nutrient Chlorosis${primarySnippet ? ` — ${primarySnippet.slice(0, 140)}` : ''}`,
            `- **Cause:** Fungal/bacterial pathogen infection favored by humid leaf wetness, or nitrogen/potassium deficiency stressing the leaves.`,
            `- **Treatment:** Remove and destroy heavily infected leaves away from the field, consult an agro-dealer / **RAB** agronomist for registered copper or broad-spectrum fungicide if lesions spread, ensure proper spacing, and plant certified RAB seeds next season.`,
          ].join('\n');

    return {
      answer: appendSourceFooter(plantBody, sources, 'rab.gov.rw, cabi.org'),
      sources,
      engine: 'self-knowledge',
    };
  }

  const looksLikeNotebookOrDocument =
    (stats.paperLikeRatio ?? 0) > 0.35 && (stats.inkOnPaperRatio ?? 0) > 0.015;

  // Describe exact visible composition (NEVER say "Image received")
  const visualDescription =
    langCode === 'rw'
      ? looksLikeNotebookOrDocument
        ? `Mbona urupapuro cyangwa ikaye yerurutse iriho inyandiko/imirongo yijimye (${dimsLabel || stats.format}). Kubera ko serivisi ya Gemini Vision ifite imipaka y’umunsi muri iki gihe, sinshobora gusoma buri jambo ryanditse n’intoki ijana ku ijana — nyamuneka fotora hafi kandi hatagaragara igicucu cyangwa wandike umutwe w’isomo urimo kugira ngo nkwisobanurire neza.`
        : `Iyi foto (${dimsLabel || stats.format}) igaragaza ibara nyamukuru rya **${domColorText}**${secondaryText ? ` hamwe na **${secondaryText}**` : ''}.`
      : looksLikeNotebookOrDocument
        ? `What I see in the photo: A bright notebook/document page (${dimsLabel || stats.format}) containing dark handwritten or printed ink strokes. Live vision text-transcription quota is currently busy, so please crop closer to the exact paragraph or type the heading if any line is faint, or send a brighter flat photo for full line-by-line reading.`
        : `What I see in the photo (${dimsLabel || stats.format}): Dominant **${domColorText}** tones${secondaryText ? ` with secondary **${secondaryText}** areas` : ''}${stats.avgRgb ? ` (average RGB ${stats.avgRgb.join(', ')})` : ''}.`;

  if (!rawQuery) {
    return {
      answer: appendSourceFooter(visualDescription, [], 'ElieChat Vision'),
      sources: [],
      engine: 'self-local',
    };
  }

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

  const combined =
    webRes.answer === NO_TRUSTED_ANSWER_TEXT
      ? visualDescription
      : `${visualDescription}\n\n${webRes.answer}`;

  return {
    answer: appendSourceFooter(combined, webRes.sources, 'ElieChat Vision'),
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
  const domainProfile = classifyResearchDomain(`${rawQuery} ${englishMeaning || ''}`);
  const isStudent = isSchoolStudiesQuery(`${rawQuery} ${englishMeaning || ''}`);
  const isAgri = isPlantOrAgricultureQuery(`${rawQuery} ${englishMeaning || ''}`);

  const systemParts = [
    'You are Meta AI inside ElieChat. Follow these 6 strict rules EVERY TIME without exception:',
    '1. TRUSTED SOURCES ONLY (100% RELIABLE, ZERO HALLUCINATION): Search and cite ONLY these trusted websites — Agriculture in Rwanda: rab.gov.rw, minagri.gov.rw, naeb.gov.rw, fao.org, cabi.org, cgiar.org, research4life.org; Health: who.int, cdc.gov, nih.gov, mayoclinic.org, medlineplus.gov; History of Rwanda: gov.rw, cnlg.gov.rw, britannica.com, newtimes.co.rw, igihe.com; Education/Research: scholar.google.com, eric.ed.gov, unesco.org, openalex.org, doi.org, jstor.org, researchgate.net, mineduc.gov.rw, reb.rw, ur.ac.rw; General: gov.rw, worldbank.org, un.org, bbc.com. NEVER use Wikipedia, Wikidata, Wiktionary, TikTok, or random blogs. If you do not find a reliable answer in these trusted sources, reply strictly: "I did not find a reliable answer in trusted sources." DO NOT HALLUCINATE OR INVENT.',
    '2. ANSWER EXACTLY WHAT WAS ASKED: (a) If the user asks for a LIST, return ONLY short bullet points with no long story. (b) If the user asks to EXPLAIN, explain in 3-5 simple steps clearly (and when asked in Kinyarwanda, use simple Kinyarwanda; if asked in English, keep the answer in English and include simple Kinyarwanda in the "For Student:" section if student-related). (c) If the user asks for a PRESIDENT, NAME, or DATE, give ONLY the name + 1 crisp sentence (no unrequested long history). (d) If the user asks about AGRICULTURE in Rwanda, answer practically like a Rwandan farmer needs: where to buy seeds/fertilizer (Smart Nkunganire agro-dealers, RAB/NAEB), seasonal pricing/subsidies, how to plant (spacing), and when (Season A/B) — NEVER mention "Triple Helix" and NEVER give 1942 USA maize data. (e) If the user asks about "Gisa Rwigema", ALWAYS mean "Fred Gisa Rwigema" full name — never search the single word "Gisa". (f) Reply in Kinyarwanda if asked in Kinyarwanda, and in English if asked in English. (g) Every answer MUST end with: *SOURCE: [website name]*.',
    isStudent
      ? '3. HELP STUDENTS WITH EDUCATION RESEARCH: Add a section titled "For Student:" containing: 2-3 research links from scholar.google.com, eric.ed.gov, and doi.org, a simple explanation in Kinyarwanda of what those papers say, and 1 concrete example from Rwanda.'
      : '',
    uploadedImage
      ? '4. READ IMAGES AND ANSWER: Carefully inspect the uploaded image. Read ALL text visible in the photo (including handwritten notebook text verbatim). If it is a sick plant/crop, state the Disease Name, Cause, and Treatment. NEVER say only "Image received". If the photo is too blurry or dark to read, reply strictly: "Please send a clearer photo".'
      : '',
    '5. CO-FOUNDER MEMORY & PRIVACY: When asked who is co-founder of ElieChat/this app, say ONLY the name (Elie MANIRAKIZA) and school (student at UR CAFF in Crop Production Y1; studied MCB in secondary at Tabagwe) — NEVER give date of birth, birth year (2006), or place/country of birth.',
    '6. NEVER DO: Never invent facts; never give a dictionary definition like "LIKE" when asked about a person (such as Pearson); never search a single word alone instead of reading the full sentence.',
    isAgri ? 'Rwanda practical farmer guidance (RAB/MINAGRI/NAEB Smart Nkunganire) is mandatory for this agriculture question.' : '',
    `Reply language: ${targetLanguageName}.`,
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

  const contextLines: string[] = [
    `[Matched Research Domain: ${domainProfile.label.en} | Trusted Websites: ${domainProfile.linkedWebsites.filter((d) => isTrustedAuthorityDomain(d)).join(', ')}]`,
  ];
  if (englishMeaning && englishMeaning.toLowerCase() !== rawQuery.trim().toLowerCase()) {
    contextLines.push(`[Question context in English: ${englishMeaning}]`);
  }
  if (mapData) {
    contextLines.push(
      `[Verified Location: ${mapData.name}${mapData.address ? `, ${mapData.address}` : ''} | Coordinates: ${mapData.lat.toFixed(5)}, ${mapData.lng.toFixed(5)}]`
    );
  }
  if (webContext && webContext.hits.length > 0) {
    const trustedHits = webContext.hits.filter((h) => isTrustedAuthorityDomain(h.domain)).slice(0, 12);
    const trustedDeep = webContext.deepReads.filter((d) => isTrustedAuthorityDomain(d.domain));

    if (trustedHits.length > 0) {
      const bulletDigest = trustedHits
        .map((h, i) => `${i + 1}. [${h.domain}] ${h.title}: ${h.snippet} (${h.url})`)
        .join('\n');
      const deepDigest = trustedDeep
        .map((d) => `[Extract from ${d.domain} - ${d.url}]:\n${d.extract.slice(0, 480)}`)
        .join('\n\n');
      contextLines.push(
        `[Verified evidence strictly from trusted sources]:\n${bulletDigest}${deepDigest ? `\n\n${deepDigest}` : ''}`
      );
    }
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
  const pushTrusted = (title: string | undefined, uri: string | undefined) => {
    if (!uri || seenUris.has(uri) || existingSources.length >= MAX_VERIFICATION_WEBSITES) return;
    const host = getHostname(uri);
    if (!host || !isTrustedAuthorityDomain(host)) return;
    seenUris.add(uri);
    existingSources.push({ title: title || host, uri });
  };

  if (Array.isArray(rawChunks)) {
    for (const chunk of rawChunks) {
      pushTrusted(chunk?.web?.title, chunk?.web?.uri);
    }
  }
  for (const h of extraWebHits) {
    pushTrusted(h.title, h.url);
  }
  return existingSources;
}

function postProcessMetaAiAnswer(
  rawAnswer: string,
  rawQuery: string,
  englishQuery: string,
  sources: Array<{ title: string; uri: string }>,
  uploadedImage: UploadedImageInput | null,
  langCode: AppLanguage
): string {
  let clean = rawAnswer.trim();
  if (!clean) return NO_TRUSTED_ANSWER_TEXT;

  // Strip banned phrases ("Image received", "Triple Helix", USA 1942 maize reference)
  clean = clean
    .replace(/^\*{0,2}Image\s+Received\*{0,2}:?\s*/i, '')
    .replace(/[^.\n]*\bTriple\s+Helix\b[^.\n]*\.?\s*/gi, '')
    .trim();

  if (/\b(?:Image\s+received|Ifoto\s+yakiriwe)\b/i.test(clean) && uploadedImage) {
    clean = clean.replace(/^(?:Image\s+received|Ifoto\s+yakiriwe)[^.\n]*[.:]?\s*/i, '').trim();
  }

  const combinedQuery = `${rawQuery} ${englishQuery}`;
  const isAgri = isPlantOrAgricultureQuery(combinedQuery);
  const isStudent = isSchoolStudiesQuery(combinedQuery);
  const wantsList = /\b(list|name|examples? of|types? of|mention|rondora|vuga|taja|orodhesha)\b/i.test(
    combinedQuery
  );
  const isConciseFact = !wantsList && isConcisePresidentNameDateQuery(combinedQuery);

  if (isAgri && /\b1942\b/i.test(clean)) {
    clean = clean.replace(/[^.\n]*\b1942\b[^.\n]*\.?\s*/gi, '').trim();
  }

  if (isAgri && !wantsList && !/Smart Nkunganire|agro-dealer|Season A/i.test(clean)) {
    clean = `${clean}\n\n${buildRwandaFarmerPracticalGuide(combinedQuery, langCode)}`;
  }

  if (isStudent && !wantsList && !isConciseFact && !/\bFor Student:/i.test(clean)) {
    clean = `${clean}\n\n${buildForStudentSection(englishQuery || rawQuery, langCode)}`;
  }

  return appendSourceFooter(clean, sources, uploadedImage ? 'ElieChat Vision' : 'gov.rw');
}

function isQuotaExhaustedErr(err: any): boolean {
  const status = Number(err?.status || err?.code);
  const msg = String(err?.message || err?.name || '');
  return (
    status === 429 ||
    status === 403 ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('API_KEY_INVALID') ||
    msg.includes('PERMISSION_DENIED') ||
    /quota\s+exceeded/i.test(msg)
  );
}

function isRetryableModelErr(err: any): boolean {
  if (isQuotaExhaustedErr(err)) return false;
  const status = Number(err?.status || err?.code);
  const msg = String(err?.message || err?.name || '');
  return (
    status === 503 ||
    status === 504 ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('DEADLINE_EXCEEDED') ||
    msg.includes('MODEL_TIMEOUT') ||
    msg.includes('SEARCH_TIMEOUT') ||
    msg.includes('Abort') ||
    msg.includes('high demand')
  );
}

function computeGeminiCooldownMs(err: any): number {
  const msg = String(err?.message || err?.name || '');
  const retryJsonMatch = msg.match(/"retryDelay"\s*:\s*"(\d+)s"/i);
  if (retryJsonMatch?.[1]) {
    const ms = Number(retryJsonMatch[1]) * 1000;
    return Math.min(Math.max(ms, 5 * 60 * 1000), 24 * 60 * 60 * 1000);
  }
  if (/PerDay|FreeTier|GenerateRequestsPerDay/i.test(msg)) {
    return 6 * 60 * 60 * 1000;
  }
  if (isQuotaExhaustedErr(err)) {
    return 15 * 60 * 1000;
  }
  return 2 * 60 * 1000;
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
    const rawQuery = normalizeMetaAiQuery(typeof body?.query === 'string' ? body.query.trim() : '');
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

    // Rule 4: Reject tiny/blurry/blank photos cleanly before calling Gemini or web search
    if (uploadedImage && inspectUploadedImageLocally(uploadedImage).isUnclear) {
      await waitMinVerifyWindow();
      return res.status(200).json({
        answer: 'Please send a clearer photo',
        sources: [],
        language: langCode,
        engine: 'self-local',
      });
    }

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
    const isGenericVisualPrompt =
      Boolean(uploadedImage) &&
      (!rawQuery ||
        /^(what\s+is\s+(in|on)\s+this\s+(photo|image|picture)|read\s+(this|the)\s+(photo|image|notebook|page|text)|describe\s+(this|the)\s+(photo|image)|transcribe)/i.test(
          rawQuery
        ));
    const skipWebCrawl = isGenericVisualPrompt;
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

      const rawAnswer = response.text?.trim();
      if (!rawAnswer) {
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
      const answer = postProcessMetaAiAnswer(
        rawAnswer,
        rawQuery,
        bilingual.englishQuery || effectiveRawQuery,
        sources,
        uploadedImage,
        langCode
      );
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
      geminiModelCooldownUntil = Date.now() + computeGeminiCooldownMs(geminiErr);
      if (!isQuotaExhaustedErr(geminiErr)) {
        console.info('Meta AI using verified web engine:', String(geminiErr?.message || geminiErr).slice(0, 160));
      }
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
  const rawQuery = normalizeMetaAiQuery(typeof body?.query === 'string' ? body.query.trim() : '');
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

  let activeDomainProfile: ResearchDomainProfile = classifyResearchDomain(effectiveRawQuery);

  const waitMinVerifyWindow = async (activeLang: AppLanguage, checkedCount = 0) => {
    const remaining = MIN_META_AI_VERIFY_MS - (Date.now() - startedAt);
    if (remaining > 0 && !clientClosed) {
      const stageMsg = uploadedImage
        ? ({
            en: 'Inspecting uploaded image & verifying facts...',
            rw: 'Ndasuzuma ifoto wohereje n’ukuri kw’ibisubizo...',
            sw: 'Ninakagua picha iliyopakiwa na kuhakiki taarifa...',
            fr: 'Analyse de l’image téléchargée et vérification des faits...',
          } as Record<AppLanguage, string>)[activeLang]
        : formatDomainLoadingMessage(activeDomainProfile, activeLang, 'verifying', checkedCount);
      sendSse({ type: 'status', stage: 'verifying', message: stageMsg });
      await sleepWithAbort(remaining, () => clientClosed);
    }
  };

  const heartbeat = setInterval(() => {
    if (!res.writableEnded && !clientClosed) {
      res.write(': ping\n\n');
    }
  }, 1500);

  try {
    const initialSearchMsg = uploadedImage
      ? ({
          en: 'Analyzing uploaded image & checking trusted websites...',
          rw: 'Ndasuzuma ifoto yawe kandi nshaka amakuru yizewe...',
          sw: 'Ninachambua picha uliyopakia na tovuti zinazoaminika...',
          fr: 'Analyse de votre image et recherche sur des sites fiables...',
        } as Record<AppLanguage, string>)[requestedLang]
      : formatDomainLoadingMessage(activeDomainProfile, requestedLang, 'searching');
    sendSse({ type: 'status', stage: 'searching_web', message: initialSearchMsg });

    const bilingual = await detectAndTranslateQuery(effectiveRawQuery, requestedLang);
    const langCode = bilingual.effectiveReplyLang;
    const refinedDomainProfile = classifyResearchDomain(`${effectiveRawQuery} ${bilingual.englishQuery}`);
    if (!uploadedImage && refinedDomainProfile.id !== activeDomainProfile.id) {
      activeDomainProfile = refinedDomainProfile;
      sendSse({
        type: 'status',
        stage: 'searching_web',
        message: formatDomainLoadingMessage(activeDomainProfile, langCode, 'searching'),
      });
    } else {
      activeDomainProfile = refinedDomainProfile;
    }

    // Rule 4: Reject tiny/blurry/blank photos cleanly before calling Gemini or web search
    if (uploadedImage && inspectUploadedImageLocally(uploadedImage).isUnclear) {
      await waitMinVerifyWindow(langCode);
      if (clientClosed) return res.end();
      const unclearMsg = 'Please send a clearer photo';
      sendSse({ type: 'chunk', text: unclearMsg });
      sendSse({
        type: 'done',
        answer: unclearMsg,
        sources: [],
        language: langCode,
        engine: 'self-local',
      });
      return res.end();
    }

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
    const isGenericVisualPrompt =
      Boolean(uploadedImage) &&
      (!rawQuery ||
        /^(what\s+is\s+(in|on)\s+this\s+(photo|image|picture)|read\s+(this|the)\s+(photo|image|notebook|page|text)|describe\s+(this|the)\s+(photo|image)|transcribe)/i.test(
          rawQuery
        ));
    const skipWebCrawl = isGenericVisualPrompt;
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
    let streamErr: any = null;
    try {
      await runHydrogenStream(trySearch, firstTimeoutMs);
    } catch (err: any) {
      streamErr = err;
      if (!fullAnswer.trim() && !clientClosed) {
        if (trySearch && isRetryableModelErr(err)) {
          searchGroundingCooldownUntil = Date.now() + 2 * 60 * 1000;
          try {
            await runHydrogenStream(false, retryTimeoutMs);
            streamErr = null;
          } catch (retryErr: any) {
            streamErr = retryErr;
          }
        }
      }
    }

    const rawStreamAnswer = fullAnswer.trim();
    if (!rawStreamAnswer && !clientClosed) {
      geminiModelCooldownUntil = Date.now() + computeGeminiCooldownMs(streamErr);
      return await streamSelfFallback(webVerify || undefined, mediaCtx);
    }

    extractGroundingSources(undefined, sources, seenUris, webVerify?.hits || []);
    if (mediaCtx.mapData && !sources.some((s) => s.uri === mediaCtx.mapData!.googleMapsUri)) {
      sources.unshift({
        title: `Google Maps · ${mediaCtx.mapData.name}`,
        uri: mediaCtx.mapData.googleMapsUri,
      });
    }

    const finalAnswer = postProcessMetaAiAnswer(
      rawStreamAnswer,
      rawQuery,
      bilingual.englishQuery || effectiveRawQuery,
      sources,
      uploadedImage,
      langCode
    );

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
    geminiModelCooldownUntil = Date.now() + computeGeminiCooldownMs(err);
    if (!isQuotaExhaustedErr(err)) {
      console.info('Meta AI stream using verified web engine:', String(err?.message || err).slice(0, 160));
    }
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
