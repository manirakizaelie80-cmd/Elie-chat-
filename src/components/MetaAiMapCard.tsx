import React, { useEffect, useState } from 'react';
import {
  APIProvider,
  Map as GoogleMap,
  AdvancedMarker,
  Pin,
  InfoWindow,
} from '@vis.gl/react-google-maps';
import { MapPin, Navigation, ExternalLink } from 'lucide-react';
import type { MetaAiImage, MetaAiMapLocation } from '../utils/metaAiClient';

interface MetaAiMapCardProps {
  mapData: MetaAiMapLocation;
}

export const MetaAiMapCard: React.FC<MetaAiMapCardProps> = ({ mapData }) => {
  const apiKey = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();
  const [infoOpen, setInfoOpen] = useState(true);
  const [mapUnavailable, setMapUnavailable] = useState(false);

  useEffect(() => {
    const onQuota = () => setMapUnavailable(true);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, []);

  const position = { lat: mapData.lat, lng: mapData.lng };

  return (
    <div className="rounded-xl overflow-hidden border border-slate-700/80 bg-slate-950/90 space-y-0">
      <div className="px-3 py-2 bg-slate-900/90 border-b border-slate-800 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <MapPin className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
          <div className="min-w-0">
            <p className="text-[11px] font-semibold text-white truncate">{mapData.name}</p>
            {mapData.address && (
              <p className="text-[10px] text-slate-400 truncate">{mapData.address}</p>
            )}
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {mapData.directionsUri && (
            <a
              href={mapData.directionsUri}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-[10px] font-medium text-emerald-300 border border-slate-700 transition-colors"
            >
              <Navigation className="w-2.5 h-2.5" />
              <span>Directions</span>
            </a>
          )}
          <a
            href={mapData.googleMapsUri}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-cyan-500/15 hover:bg-cyan-500/25 text-[10px] font-medium text-cyan-300 border border-cyan-500/35 transition-colors"
          >
            <span>Google Maps</span>
            <ExternalLink className="w-2.5 h-2.5" />
          </a>
        </div>
      </div>

      {apiKey && !mapUnavailable ? (
        <div className="w-full h-48 sm:h-52 relative bg-slate-900">
          <APIProvider apiKey={apiKey}>
            <GoogleMap
              defaultCenter={position}
              center={position}
              defaultZoom={14}
              mapId="DEMO_MAP_ID"
              gestureHandling="cooperative"
              disableDefaultUI={false}
              internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
              className="w-full h-full"
            >
              <AdvancedMarker
                position={position}
                title={mapData.name}
                onClick={() => setInfoOpen((prev) => !prev)}
              >
                <Pin background="#06b6d4" borderColor="#083344" glyphColor="#ffffff" />
              </AdvancedMarker>
              {infoOpen && (
                <InfoWindow position={position} onCloseClick={() => setInfoOpen(false)}>
                  <div className="text-slate-900 text-xs max-w-[190px] space-y-0.5">
                    <p className="font-semibold leading-tight">{mapData.name}</p>
                    {mapData.address && (
                      <p className="text-[11px] text-slate-600 leading-snug">{mapData.address}</p>
                    )}
                  </div>
                </InfoWindow>
              )}
            </GoogleMap>
          </APIProvider>
        </div>
      ) : (
        <div className="px-3 py-3 text-[11px] text-slate-300 flex items-center justify-between gap-2 bg-slate-900/40">
          <span>
            Coordinates: {mapData.lat.toFixed(5)}, {mapData.lng.toFixed(5)}
          </span>
          <a
            href={mapData.googleMapsUri}
            target="_blank"
            rel="noopener noreferrer"
            className="text-cyan-300 hover:underline font-medium shrink-0"
          >
            Open interactive map →
          </a>
        </div>
      )}
    </div>
  );
};

interface MetaAiImageStripProps {
  images: MetaAiImage[];
}

export const MetaAiImageStrip: React.FC<MetaAiImageStripProps> = ({ images }) => {
  const [failedUrls, setFailedUrls] = useState<Record<string, boolean>>({});
  const visibleImages = images.filter((img) => img.url && !failedUrls[img.url]);
  if (visibleImages.length === 0) return null;

  return (
    <div className="pt-1 flex items-stretch gap-2 overflow-x-auto pb-1 [scrollbar-width:thin]">
      {visibleImages.map((img, idx) => (
        <div
          key={`${img.url}-${idx}`}
          className="w-40 shrink-0 rounded-xl overflow-hidden border border-slate-800 bg-slate-950 flex flex-col"
        >
          <a
            href={img.sourceUrl || img.url}
            target="_blank"
            rel="noopener noreferrer"
            className="block w-full h-24 bg-slate-900 overflow-hidden"
            title={img.title}
          >
            <img
              src={img.url}
              alt={img.title}
              loading="lazy"
              onError={() => setFailedUrls((prev) => ({ ...prev, [img.url]: true }))}
              className="w-full h-full object-cover hover:scale-105 transition-transform duration-200"
            />
          </a>
          <div className="p-1.5 space-y-0.5 min-w-0">
            <p className="text-[10px] font-medium text-slate-200 truncate" title={img.title}>
              {img.title}
            </p>
            <div className="flex items-center justify-between gap-1 text-[9px] text-slate-400">
              <span className="truncate">{img.sourceName || 'Web Photo'}</span>
              {img.authorName && (
                img.authorUrl ? (
                  <a
                    href={img.authorUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="truncate text-cyan-400 hover:underline max-w-[70px]"
                    title={`Photo by ${img.authorName}`}
                  >
                    {img.authorName}
                  </a>
                ) : (
                  <span className="truncate max-w-[70px]" title={img.authorName}>
                    {img.authorName}
                  </span>
                )
              )}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
};
