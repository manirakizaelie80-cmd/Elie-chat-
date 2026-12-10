import { isPlantOrAgricultureQuery } from './metaAiWebAndRw';

export interface MetaAiImage {
  title: string;
  url: string;
  sourceUrl?: string;
  sourceName?: string;
  authorName?: string;
  authorUrl?: string;
}

export interface MetaAiMapLocation {
  name: string;
  address?: string;
  lat: number;
  lng: number;
  placeId?: string;
  googleMapsUri: string;
  directionsUri?: string;
}

export function wantsExplicitPictures(query: string): boolean {
  return /\b(picture|pictures|photo|photos|image|images|pic|pics|give(?:\s+me)?\s+(?:an?\s+)?(?:image|picture|photo)|send(?:\s+me)?\s+(?:an?\s+)?(?:image|picture|photo)|show\s+(?:me\s+)?(?:an?\s+)?(?:image|picture|photo)?|look\s+like|looks\s+like|ifoto|amafoto|nyereka\s+(?:ifoto|amafoto|ishusho|amashusho)|mpa\s+(?:ifoto|amafoto|ishusho)|ishusho|amashusho|picha|photo\s+de|images?\s+de|montre)\b/i.test(
    query
  );
}

export function isPictureOnlyRequest(query: string): boolean {
  if (!wantsExplicitPictures(query)) return false;
  if (
    /\b(don'?t use words|do not use words|no words|without words|images? only|pictures? only|photos? only|only images?|only pictures?)\b/i.test(
      query
    )
  ) {
    return true;
  }
  const alsoAsksWords =
    /\b(explain|list|what is|what are|who is|why|how to|how do|how does|symptoms?|treatment|treat|cure|control|care|tell me about|describe|sobanura|vuga|rondora|eleza|orodhesha|taja|explique|comment|pourquoi)\b/i.test(
      query
    );
  return !alsoAsksWords;
}

export function wantsGoogleMapsQuery(query: string): boolean {
  return /\b(google maps?|on map|show map|map of|maps of|where is|where are|located|location of|directions? to|route to|how far|distance to|address of|coordinates|ikarita|aho biherereye|aho herereye|nyereka kuri map|nyereka ahantu|kuri map|o[uù] est|carte de|mahali|ramani)\b/i.test(
    query
  );
}

export function shouldFetchPicturesForQuery(query: string, lowBandwidth = false): boolean {
  if (wantsExplicitPictures(query)) return true;
  if (lowBandwidth) return false;
  if (wantsGoogleMapsQuery(query)) return true;
  if (
    isPlantOrAgricultureQuery(query) &&
    /\b(plant|crop|disease|symptom|symptoms|pest|blight|wilt|mosaic|armyworm|aphid|beetle|leaf|flower|fruit|grow|care|tree|igihingwa|indwara|udukoko)\b/i.test(
      query
    )
  ) {
    return true;
  }
  return false;
}

function cleanMediaSearchSubject(rawQuery: string): string {
  return rawQuery
    .replace(
      /\b(don'?t use words|do not use words|without words|no words|while you ask image|related to image|related to|show me|show|find|give me|give|send me|send|please provide|with|pictures? of|photos? of|images? of|pics? of|picture|photo|image|ifoto y'?|amafoto y'?|ishusho y'?|nyereka|mpa|kuri google maps?|on google maps?|using google maps?|google maps?|map of|where is|location of|directions? to|explain|list(?:\s+\d+)?|\d+\s+(?:ways|methods|steps|tips|types|examples)|(?:ways|methods|steps|tips)\s+to|how to grow|how to treat|how to control|to control|to treat|to grow|to manage|to prevent|symptoms of|treatment for|treatment and|pest control|pests|care for|and how|ni gute bahinga|ni gute|kandi bakirinda|please|only)\b/gi,
      ' '
    )
    .replace(/[?!.,]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 90);
}

async function fetchJsonSafe(url: string, init?: RequestInit, timeoutMs = 2800): Promise<any | null> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...(init?.headers as Record<string, string> | undefined),
    };
    if (typeof window === 'undefined' && !headers['User-Agent']) {
      headers['User-Agent'] = 'ElieChatMetaAI/1.0 (https://elie-chat-delta.vercel.app)';
    }
    const res = await fetch(url, { ...init, headers, signal: ctl.signal });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function isCleanPhotoUrl(url: string): boolean {
  if (!url || !/^https?:\/\//i.test(url)) return false;
  if (/\.(svg|pdf|ogg|ogv|webm|mp4|tif|tiff)(\?|$)/i.test(url)) return false;
  return true;
}

function getServerGoogleMapsApiKey(): string {
  if (typeof process === 'undefined' || !process.env) return '';
  return (
    process.env.GOOGLE_MAPS_API_KEY ||
    process.env.VITE_GOOGLE_MAPS_API_KEY ||
    ''
  ).trim();
}

export async function searchGoogleMapsPlaceServer(
  query: string
): Promise<{ mapData: MetaAiMapLocation | null; placePhotos: MetaAiImage[] }> {
  const apiKey = getServerGoogleMapsApiKey();
  const cleanPlaceQuery = cleanMediaSearchSubject(query) || query.trim();
  if (!apiKey || !cleanPlaceQuery || typeof window !== 'undefined') {
    return { mapData: null, placePhotos: [] };
  }

  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 3200);
    let placeRes: Response;
    try {
      placeRes = await fetch('https://places.googleapis.com/v1/places:searchText', {
        method: 'POST',
        signal: ctl.signal,
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': apiKey,
          'X-Goog-FieldMask':
            'places.id,places.displayName,places.formattedAddress,places.location,places.googleMapsUri,places.googleMapsLinks,places.photos',
          'X-Goog-Maps-Solution-ID': 'gmp_mcp_codeassist_v1_aistudio',
        },
        body: JSON.stringify({
          textQuery: cleanPlaceQuery,
          pageSize: 1,
          languageCode: 'en',
        }),
      });
    } finally {
      clearTimeout(timer);
    }

    // Halt without auto-retrying on 429, 403, or 400 per Google Maps Places API guardrails
    if (!placeRes.ok) {
      return { mapData: null, placePhotos: [] };
    }

    const data = await placeRes.json().catch(() => null);
    const place = Array.isArray(data?.places) ? data.places[0] : null;
    if (!place || typeof place.location?.latitude !== 'number' || typeof place.location?.longitude !== 'number') {
      return { mapData: null, placePhotos: [] };
    }

    const lat = place.location.latitude;
    const lng = place.location.longitude;
    const name = place.displayName?.text || cleanPlaceQuery;
    const googleMapsUri =
      place.googleMapsUri ||
      place.googleMapsLinks?.placeUri ||
      `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${lat},${lng}`)}`;
    const directionsUri =
      place.googleMapsLinks?.directionsUri ||
      `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${lat},${lng}`)}`;

    const mapData: MetaAiMapLocation = {
      name,
      address: place.formattedAddress || undefined,
      lat,
      lng,
      placeId: place.id || undefined,
      googleMapsUri,
      directionsUri,
    };

    const rawPhotos = Array.isArray(place.photos) ? place.photos.slice(0, 2) : [];
    const resolvedPhotos = await Promise.all(
      rawPhotos.map(async (p: any): Promise<MetaAiImage | null> => {
        if (!p?.name) return null;
        const mediaJson = await fetchJsonSafe(
          `https://places.googleapis.com/v1/${p.name}/media?maxHeightPx=480&maxWidthPx=720&skipHttpRedirect=true`,
          {
            headers: {
              'X-Goog-Api-Key': apiKey,
              'X-Goog-Maps-Solution-ID': 'gmp_mcp_codeassist_v1_aistudio',
            },
          },
          2600
        );
        const photoUri = mediaJson?.photoUri;
        if (!photoUri || !isCleanPhotoUrl(photoUri)) return null;
        const attr = Array.isArray(p.authorAttributions) ? p.authorAttributions[0] : null;
        const authorUrl =
          typeof attr?.uri === 'string' && attr.uri.startsWith('//')
            ? `https:${attr.uri}`
            : attr?.uri;
        return {
          title: name,
          url: photoUri,
          sourceUrl: googleMapsUri,
          sourceName: 'Google Maps',
          authorName: attr?.displayName || undefined,
          authorUrl: authorUrl || undefined,
        };
      })
    );

    return {
      mapData,
      placePhotos: resolvedPhotos.filter((x): x is MetaAiImage => Boolean(x)),
    };
  } catch {
    return { mapData: null, placePhotos: [] };
  }
}

export async function searchOpenStreetMapPlace(query: string): Promise<MetaAiMapLocation | null> {
  const cleanPlaceQuery = cleanMediaSearchSubject(query) || query.trim();
  if (!cleanPlaceQuery) return null;

  const data = await fetchJsonSafe(
    `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(cleanPlaceQuery)}`,
    undefined,
    2800
  );
  const first = Array.isArray(data) ? data[0] : null;
  if (!first) return null;

  const lat = Number(first.lat);
  const lng = Number(first.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

  const label = first.name || cleanPlaceQuery;
  return {
    name: label,
    address: first.display_name || undefined,
    lat,
    lng,
    googleMapsUri: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${lat},${lng}`)}`,
    directionsUri: `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(`${lat},${lng}`)}`,
  };
}

async function searchINaturalistImages(subject: string): Promise<MetaAiImage[]> {
  if (!subject) return [];
  const data = await fetchJsonSafe(
    `https://api.inaturalist.org/v1/taxa?q=${encodeURIComponent(subject)}&per_page=4`,
    undefined,
    2600
  );
  const results = Array.isArray(data?.results) ? data.results : [];
  const out: MetaAiImage[] = [];
  for (const item of results) {
    const imgUrl = item?.default_photo?.medium_url || item?.default_photo?.url;
    if (!imgUrl || !isCleanPhotoUrl(imgUrl)) continue;
    const title = item.preferred_common_name
      ? `${item.preferred_common_name} (${item.name})`
      : item.name || subject;
    out.push({
      title,
      url: imgUrl,
      sourceUrl: `https://www.inaturalist.org/taxa/${item.id}`,
      sourceName: 'iNaturalist',
      authorName: item?.default_photo?.attribution || undefined,
    });
    if (out.length >= 2) break;
  }
  return out;
}

async function searchOpenverseImages(subject: string): Promise<MetaAiImage[]> {
  if (!subject) return [];
  const data = await fetchJsonSafe(
    `https://api.openverse.org/v1/images/?q=${encodeURIComponent(subject)}&page_size=5`,
    undefined,
    2600
  );
  const results = Array.isArray(data?.results) ? data.results : [];
  const out: MetaAiImage[] = [];
  for (const item of results) {
    const imgUrl = item?.thumbnail || item?.url;
    if (!imgUrl || !isCleanPhotoUrl(imgUrl)) continue;
    out.push({
      title: String(item.title || subject).slice(0, 90),
      url: imgUrl,
      sourceUrl: item.foreign_landing_url || item.url,
      sourceName: item.source ? `Openverse (${item.source})` : 'Openverse',
      authorName: item.creator || undefined,
      authorUrl: item.creator_url || undefined,
    });
    if (out.length >= 2) break;
  }
  return out;
}

async function searchWikimediaCommonsImages(subject: string): Promise<MetaAiImage[]> {
  if (!subject) return [];
  const data = await fetchJsonSafe(
    `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(subject)}&gsrnamespace=6&gsrlimit=6&prop=imageinfo&iiprop=url|extmetadata&iiurlwidth=640&format=json&origin=*`,
    undefined,
    2600
  );
  const pages = data?.query?.pages ? (Object.values(data.query.pages) as any[]) : [];
  const out: MetaAiImage[] = [];
  for (const p of pages) {
    const info = Array.isArray(p?.imageinfo) ? p.imageinfo[0] : null;
    const imgUrl = info?.thumburl || info?.url;
    if (!imgUrl || !isCleanPhotoUrl(imgUrl)) continue;
    const title = String(p.title || subject).replace(/^File:/i, '').replace(/\.[a-z0-9]+$/i, '');
    if (/\(IA\s|CAT\d{5,}|SER\d{5,}|progress report|pest reporter|proceedings|bulletin|annual report/i.test(title)) {
      continue;
    }
    out.push({
      title: title.slice(0, 90),
      url: imgUrl,
      sourceUrl: info?.descriptionurl || `https://commons.wikimedia.org/wiki/${encodeURIComponent(p.title || '')}`,
      sourceName: 'Wikimedia Commons',
    });
    if (out.length >= 2) break;
  }
  return out;
}

export async function gatherPicturesAndMapContext(
  query: string,
  options?: { lowBandwidth?: boolean }
): Promise<{
  mapData: MetaAiMapLocation | null;
  images: MetaAiImage[];
}> {
  const lowBandwidth = Boolean(options?.lowBandwidth);
  const needMap = wantsGoogleMapsQuery(query);
  const needPictures = shouldFetchPicturesForQuery(query, lowBandwidth);

  if (!needMap && !needPictures) {
    return { mapData: null, images: [] };
  }

  const subject = cleanMediaSearchSubject(query) || query.trim();
  const isAgri = isPlantOrAgricultureQuery(query);
  const looksLikePlacePictureQuery =
    wantsExplicitPictures(query) &&
    !isAgri &&
    /\b(in\s+[a-z]+|rwanda|kigali|nyagatare|tabagwe|province|district|sector|city|town|village|country|university|college|campus|school|hospital|hotel|park|lake|river|mountain|building|stadium|airport|museum|market|caff|ur)\b/i.test(
      query
    );

  const [placesRes, osmPlace, inatImgs, openverseImgs, commonsImgs] = await Promise.all([
    needMap || looksLikePlacePictureQuery
      ? searchGoogleMapsPlaceServer(subject)
      : Promise.resolve({ mapData: null, placePhotos: [] }),
    needMap ? searchOpenStreetMapPlace(subject) : Promise.resolve(null),
    needPictures && (isAgri || wantsExplicitPictures(query)) ? searchINaturalistImages(subject) : Promise.resolve([]),
    needPictures ? searchOpenverseImages(subject) : Promise.resolve([]),
    needPictures ? searchWikimediaCommonsImages(subject) : Promise.resolve([]),
  ]);

  const mapData = needMap ? placesRes.mapData || osmPlace : null;

  const combinedImages: MetaAiImage[] = [];
  const seenImgUrls = new Set<string>();
  const pushImg = (img: MetaAiImage) => {
    if (!img?.url || seenImgUrls.has(img.url) || combinedImages.length >= 4) return;
    seenImgUrls.add(img.url);
    combinedImages.push(img);
  };

  for (const img of placesRes.placePhotos) pushImg(img);
  for (const img of inatImgs) pushImg(img);
  for (const img of commonsImgs) pushImg(img);
  for (const img of openverseImgs) pushImg(img);

  if (needPictures && combinedImages.length === 0) {
    const contentWords = subject.split(/\s+/).filter((w) => w.length >= 3 && !/^\d+$/.test(w));
    const shortSubject = contentWords.slice(-2).join(' ');
    if (shortSubject && shortSubject !== subject) {
      const [fbCommons, fbOpenverse] = await Promise.all([
        searchWikimediaCommonsImages(shortSubject),
        searchOpenverseImages(shortSubject),
      ]);
      for (const img of fbCommons) pushImg(img);
      for (const img of fbOpenverse) pushImg(img);
    }
  }

  return {
    mapData,
    images: needPictures ? combinedImages : [],
  };
}
