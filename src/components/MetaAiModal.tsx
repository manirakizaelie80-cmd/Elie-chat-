import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  Send,
  Sparkles,
  ExternalLink,
  Copy,
  Check,
  Trash2,
  Loader2,
  AlertCircle,
  Globe,
  Search,
  Lock,
  Gauge,
  Image as ImageIcon,
} from 'lucide-react';
import { AppLanguage } from '../types';
import { LANGUAGE_OPTIONS, t } from '../utils/i18n';
import {
  MetaAiEntry,
  META_AI_SYNC_EVENT,
  clearMetaAiHistory,
  loadMetaAiHistory,
  saveMetaAiHistory,
  streamMetaAiQuestion,
} from '../utils/metaAiClient';
import {
  isLowBandwidthConnection,
  getLowDataModePreference,
  setLowDataModePreference,
} from '../utils/networkSaver';
import { MetaAiImageStrip, MetaAiMapCard } from './MetaAiMapCard';
import { compressMetaAiImageFile, UploadedMetaAiImage } from '../utils/metaAiImageUpload';

export type { MetaAiEntry, MetaAiSource, MetaAiImage, MetaAiMapLocation } from '../utils/metaAiClient';

interface MetaAiModalProps {
  isOpen: boolean;
  onClose: () => void;
  userId: string;
  language: AppLanguage;
  onChangeLanguage: (lang: AppLanguage) => void;
}

function renderFormattedText(text: string): React.ReactNode {
  const lines = text.split('\n');
  return lines.map((line, lineIdx) => {
    const trimmed = line.trim();
    if (!trimmed) {
      return <div key={lineIdx} className="h-2" />;
    }

    const parts = line.split(/(\*\*[^*]+\*\*)/g);
    const renderedParts = parts.map((part, pIdx) => {
      if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
        return (
          <strong key={pIdx} className="font-semibold text-white">
            {part.slice(2, -2)}
          </strong>
        );
      }
      return <React.Fragment key={pIdx}>{part}</React.Fragment>;
    });

    const isBullet = /^[-*•]\s+/.test(trimmed);
    const isNumbered = /^\d+\.\s+/.test(trimmed);

    if (isBullet || isNumbered) {
      return (
        <div key={lineIdx} className="pl-2 py-0.5 leading-relaxed text-slate-100">
          {renderedParts}
        </div>
      );
    }

    return (
      <p key={lineIdx} className="leading-relaxed text-slate-100">
        {renderedParts}
      </p>
    );
  });
}

export const MetaAiModal: React.FC<MetaAiModalProps> = ({
  isOpen,
  onClose,
  userId,
  language,
  onChangeLanguage,
}) => {
  const strings = t(language);
  const [entries, setEntries] = useState<MetaAiEntry[]>(() => loadMetaAiHistory(userId));
  const [query, setQuery] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [statusText, setStatusText] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [lowDataActive, setLowDataActive] = useState<boolean>(() => isLowBandwidthConnection());
  const [pendingImage, setPendingImage] = useState<UploadedMetaAiImage | null>(null);
  const [imageCompressing, setImageCompressing] = useState(false);

  const feedEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const isStreamingLocallyRef = useRef(false);
  const pendingSaveUserIdRef = useRef<string | null>(null);

  // Reload strictly scoped per-user Meta AI history when the logged-in user changes
  useEffect(() => {
    abortControllerRef.current?.abort();
    isStreamingLocallyRef.current = false;
    pendingSaveUserIdRef.current = null;
    setIsLoading(false);
    setErrorMsg(null);
    setPendingImage(null);
    setEntries(loadMetaAiHistory(userId));
  }, [userId]);

  // Persist finalized Meta AI history after render commit rather than inside a setState updater
  useEffect(() => {
    const userIdToSave = pendingSaveUserIdRef.current;
    if (!userIdToSave || userIdToSave !== userId) return;
    pendingSaveUserIdRef.current = null;
    saveMetaAiHistory(entries, userIdToSave);
  }, [entries, userId]);

  // Sync with in-app Meta AI chat history for this user only
  useEffect(() => {
    const handleSync = (event: Event) => {
      if (isStreamingLocallyRef.current) return;
      const evtUserId = (event as CustomEvent<{ userId?: string }>)?.detail?.userId;
      if (evtUserId && evtUserId !== userId) return;
      setEntries(loadMetaAiHistory(userId));
    };
    window.addEventListener(META_AI_SYNC_EVENT, handleSync);
    return () => window.removeEventListener(META_AI_SYNC_EVENT, handleSync);
  }, [userId]);

  useEffect(() => {
    if (!isOpen) return;
    if (!isStreamingLocallyRef.current) {
      setEntries(loadMetaAiHistory(userId));
    }
    feedEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    const focusTimer = setTimeout(() => inputRef.current?.focus(), 80);
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleEsc);
    return () => {
      clearTimeout(focusTimer);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [isOpen, onClose, userId]);

  useEffect(() => {
    if (isOpen) {
      feedEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [entries, isOpen]);

  if (!isOpen) return null;

  const handleSelectImageFile = async (file: File) => {
    setErrorMsg(null);
    setImageCompressing(true);
    try {
      const compressed = await compressMetaAiImageFile(file);
      setPendingImage(compressed);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not process the selected image.');
    } finally {
      setImageCompressing(false);
    }
  };

  const submitQuestion = async (promptText: string) => {
    const clean = promptText.trim();
    const activeImage = pendingImage;
    if ((!clean && !activeImage) || isLoading) return;

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setErrorMsg(null);
    const now = Date.now();
    const userEntry: MetaAiEntry = {
      id: `ai-u-${now}`,
      role: 'user',
      text: clean,
      language,
      ...(activeImage ? { userImageUrl: activeImage.dataUrl } : {}),
      timestamp: now,
    };
    const assistantId = `ai-a-${now + 1}`;
    const streamingEntry: MetaAiEntry = {
      id: assistantId,
      role: 'assistant',
      text: '',
      language,
      timestamp: now + 1,
      isStreaming: true,
    };

    const priorHistory = entries
      .filter((e) => !e.isStreaming && e.text.trim())
      .slice(-8)
      .map((e) => ({ role: e.role, text: e.text }));

    const optimisticEntries = [...entries, userEntry, streamingEntry];
    isStreamingLocallyRef.current = true;
    setEntries(optimisticEntries);
    setQuery('');
    setPendingImage(null);
    setStatusText(strings.metaAiStreaming);
    setIsLoading(true);

    await streamMetaAiQuestion({
      userId,
      query: clean,
      language,
      history: priorHistory,
      image: activeImage,
      signal: controller.signal,
      onStatus: (msg) => {
        setStatusText(msg);
      },
      onChunk: (_delta, accumulated) => {
        setEntries((prev) =>
          prev.map((item) =>
            item.id === assistantId ? { ...item, text: accumulated, isStreaming: true } : item
          )
        );
      },
      onDone: (finalAnswer, sources, media) => {
        isStreamingLocallyRef.current = false;
        setIsLoading(false);
        setStatusText('');
        pendingSaveUserIdRef.current = userId;
        setEntries((prev) =>
          prev.map((item) =>
            item.id === assistantId
              ? {
                  ...item,
                  text: finalAnswer,
                  sources,
                  images: media?.images,
                  mapData: media?.mapData,
                  isStreaming: false,
                }
              : item
          )
        );
      },
      onError: (errText) => {
        isStreamingLocallyRef.current = false;
        setIsLoading(false);
        setStatusText('');
        setErrorMsg(errText);
        pendingSaveUserIdRef.current = userId;
        setEntries((prev) => prev.filter((item) => item.id !== assistantId));
      },
    });
  };

  const handleCopy = (id: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedId(id);
    setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 1800);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/65 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full sm:w-[440px] md:w-[490px] h-full bg-slate-950 border-l border-slate-800 shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Header */}
        <div className="px-4 py-3 border-b border-slate-800 bg-slate-900/90 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-full p-[2.5px] bg-gradient-to-tr from-cyan-400 via-blue-500 to-purple-500 shadow-md shadow-blue-500/25 shrink-0">
              <div className="w-full h-full rounded-full bg-slate-950 flex items-center justify-center">
                <span className="w-3.5 h-3.5 rounded-full bg-gradient-to-tr from-cyan-400 to-purple-500 animate-pulse" />
              </div>
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <h2 className="text-sm font-bold text-white tracking-tight truncate">
                  {strings.metaAiTitle}
                </h2>
                <span className="px-2 py-0.5 text-[10px] font-semibold rounded-full bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                  {strings.metaAiBadge}
                </span>
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-medium rounded-full bg-slate-800 text-slate-300 border border-slate-700">
                  <Lock className="w-2.5 h-2.5 text-emerald-400" />
                  {strings.metaAiPrivateBadge}
                </span>
              </div>
              <p className="text-[11px] text-slate-400 truncate">
                {strings.metaAiSubtitle}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {entries.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  abortControllerRef.current?.abort();
                  isStreamingLocallyRef.current = false;
                  setIsLoading(false);
                  setEntries([]);
                  setErrorMsg(null);
                  clearMetaAiHistory(userId);
                }}
                title={strings.metaAiClear}
                className="p-1.5 rounded-lg text-slate-400 hover:text-red-400 hover:bg-slate-800 transition-colors flex items-center gap-1 text-xs"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
              aria-label="Close Meta AI"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Active 4-Language Switcher Bar + Low-Data Toggle */}
        <div className="px-4 py-2.5 border-b border-slate-800/80 bg-slate-900/50 shrink-0">
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1">
              <Globe className="w-3 h-3 text-cyan-400" />
              {strings.metaAiResponseLang}
            </span>
            <button
              type="button"
              onClick={() => {
                const currentPref = getLowDataModePreference();
                const nextPref = lowDataActive ? (currentPref === 'on' ? 'off' : 'on') : 'on';
                setLowDataModePreference(nextPref);
                setLowDataActive(isLowBandwidthConnection());
              }}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold border transition-colors ${
                lowDataActive
                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                  : 'bg-slate-900 text-slate-400 border-slate-700 hover:text-slate-200'
              }`}
              title="Optimize data usage for <= 5 Mbps connections"
            >
              <Gauge className="w-3 h-3" />
              <span>{lowDataActive ? 'Low Data ≤5MB: ON' : 'Low Data ≤5MB'}</span>
            </button>
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {LANGUAGE_OPTIONS.map((opt) => {
              const isActive = language === opt.code;
              return (
                <button
                  key={opt.code}
                  type="button"
                  onClick={() => onChangeLanguage(opt.code)}
                  className={`px-2 py-1.5 rounded-lg text-[11px] font-semibold transition-all flex items-center justify-center gap-1 border ${
                    isActive
                      ? 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white border-blue-400/60 shadow-sm shadow-blue-500/25'
                      : 'bg-slate-900 text-slate-300 border-slate-800 hover:border-slate-700 hover:text-white'
                  }`}
                >
                  <span>{opt.flag}</span>
                  <span className="truncate">{opt.name}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Conversation Feed */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {entries.length === 0 ? (
            <div className="py-6 flex flex-col items-center text-center space-y-4">
              <div className="w-16 h-16 rounded-full p-[3px] bg-gradient-to-tr from-cyan-400 via-blue-500 to-purple-600 shadow-lg shadow-blue-500/20">
                <div className="w-full h-full rounded-full bg-slate-950 flex items-center justify-center">
                  <Sparkles className="w-7 h-7 text-cyan-400" />
                </div>
              </div>
              <div className="space-y-1.5 max-w-sm">
                <h3 className="text-base font-bold text-white">
                  {strings.metaAiWelcomeTitle}
                </h3>
                <p className="text-xs text-slate-400 leading-relaxed">
                  {strings.metaAiWelcomeBody}
                </p>
              </div>

              <div className="w-full space-y-2 pt-2">
                {strings.metaAiSuggestions.map((suggestion, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => submitQuestion(suggestion)}
                    className="w-full text-left px-3.5 py-2.5 rounded-xl bg-slate-900/90 hover:bg-slate-800 border border-slate-800 hover:border-cyan-500/40 text-xs text-slate-200 transition-all flex items-center justify-between gap-2 group"
                  >
                    <span className="leading-snug">{suggestion}</span>
                    <Search className="w-3.5 h-3.5 text-slate-500 group-hover:text-cyan-400 shrink-0" />
                  </button>
                ))}
              </div>
            </div>
          ) : (
            entries.map((entry) => {
              const isUser = entry.role === 'user';
              return (
                <div
                  key={entry.id}
                  className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[92%] rounded-2xl px-3.5 py-2.5 text-xs ${
                      isUser
                        ? 'bg-blue-600 text-white rounded-br-none'
                        : 'bg-slate-900 border border-slate-800 text-slate-100 rounded-bl-none space-y-2.5'
                    }`}
                  >
                    {!isUser && (
                      <div className="flex items-center justify-between gap-2 pb-1 border-b border-slate-800/80">
                        <span className="flex items-center gap-1.5 text-[11px] font-semibold text-cyan-300">
                          <span className="w-2 h-2 rounded-full bg-gradient-to-tr from-cyan-400 to-purple-500" />
                          {strings.metaAiTitle}
                        </span>
                        <span className="text-[10px] text-slate-500 uppercase font-semibold">
                          {entry.language}
                        </span>
                      </div>
                    )}

                    <div className="space-y-1.5">
                      {isUser ? (
                        <>
                          {entry.userImageUrl && (
                            <img
                              src={entry.userImageUrl}
                              alt="Uploaded"
                              className="max-h-44 rounded-xl object-contain border border-blue-400/30 bg-slate-950/30"
                            />
                          )}
                          {entry.text && (
                            <p className="whitespace-pre-wrap leading-relaxed">{entry.text}</p>
                          )}
                        </>
                      ) : entry.text ? (
                        <div>
                          {renderFormattedText(entry.text)}
                          {entry.isStreaming && (
                            <span className="inline-block w-1.5 h-3.5 ml-1 bg-cyan-400 animate-pulse align-middle rounded-sm" />
                          )}
                        </div>
                      ) : entry.isStreaming ? (
                        <div className="flex items-center gap-2 text-cyan-300 py-0.5">
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-400 shrink-0" />
                          <span>{statusText || strings.metaAiStreaming}</span>
                        </div>
                      ) : null}
                    </div>

                    {!isUser && entry.mapData && (
                      <MetaAiMapCard mapData={entry.mapData} />
                    )}

                    {!isUser && entry.images && entry.images.length > 0 && (
                      <MetaAiImageStrip images={entry.images} />
                    )}

                    {/* Grounding Sources (single line) */}
                    {!isUser && entry.sources && entry.sources.length > 0 && (
                      <div className="pt-2 border-t border-slate-800/80 flex items-center gap-2 min-w-0">
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 shrink-0 whitespace-nowrap">
                          {strings.metaAiSources} ({entry.sources.length}):
                        </span>
                        <div className="flex items-center gap-1.5 flex-nowrap overflow-x-auto min-w-0 pb-0.5 [scrollbar-width:thin]">
                          {entry.sources.map((src, sIdx) => {
                            let host = '';
                            try {
                              host = new URL(src.uri).hostname.replace(/^www\./, '');
                            } catch {
                              host = '';
                            }
                            return (
                              <a
                                key={sIdx}
                                href={src.uri}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-950 hover:bg-slate-800 border border-slate-800 hover:border-cyan-500/40 text-[10px] text-cyan-300 shrink-0 whitespace-nowrap transition-colors"
                                title={`${src.title}${host ? ` (${host})` : ''}`}
                              >
                                <span>{host || src.title}</span>
                                <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                              </a>
                            );
                          })}
                        </div>
                      </div>
                    )}

                        {!isUser && !entry.isStreaming && entry.text && (
                          <div className="pt-1.5 flex items-center gap-2 flex-wrap">
                            <button
                              type="button"
                              onClick={() => handleCopy(entry.id, entry.text)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-[10px] font-medium text-slate-300 transition-colors"
                            >
                              {copiedId === entry.id ? (
                                <>
                                  <Check className="w-3 h-3 text-emerald-400" />
                                  <span className="text-emerald-300">{strings.metaAiCopied}</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3 h-3" />
                                  <span>{strings.metaAiCopy}</span>
                                </>
                              )}
                            </button>
                          </div>
                        )}
                  </div>
                </div>
              );
            })
          )}

          {errorMsg && (
            <div className="rounded-xl bg-red-950/60 border border-red-500/40 p-3 text-xs text-red-200 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <p className="leading-relaxed">{errorMsg}</p>
            </div>
          )}

          <div ref={feedEndRef} />
        </div>

        {/* Input Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitQuestion(query);
          }}
          className="p-3 border-t border-slate-800 bg-slate-900/80 shrink-0 space-y-2"
        >
          {pendingImage && (
            <div className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-slate-950 border border-cyan-500/40">
              <div className="flex items-center gap-2.5 min-w-0">
                <img
                  src={pendingImage.dataUrl}
                  alt={pendingImage.fileName}
                  className="w-10 h-10 rounded-lg object-cover border border-slate-700 shrink-0"
                />
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-slate-200 truncate">{pendingImage.fileName}</p>
                  <p className="text-[10px] text-cyan-400">Image attached — ask your question or tap Ask</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPendingImage(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors shrink-0"
                aria-label="Remove attached image"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) {
                handleSelectImageFile(file);
              }
            }}
          />

          <div className="flex items-end gap-2 bg-slate-950 border border-slate-800 focus-within:border-cyan-500 rounded-xl p-2 transition-colors">
            <button
              type="button"
              disabled={isLoading || imageCompressing}
              onClick={() => fileInputRef.current?.click()}
              title="Upload image with question"
              className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-slate-900/80 border border-slate-800 hover:border-cyan-500/40 text-slate-300 hover:text-cyan-300 transition-colors shrink-0 disabled:opacity-50 text-[11px] font-medium"
              aria-label="Upload image"
            >
              {imageCompressing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-400" />
              ) : (
                <ImageIcon className="w-3.5 h-3.5 text-cyan-400" />
              )}
              <span>{strings.metaAiUploadImageLabel}</span>
            </button>
            <textarea
              ref={inputRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onPaste={(e) => {
                const items = e.clipboardData?.items;
                if (!items) return;
                for (let i = 0; i < items.length; i++) {
                  if (items[i].type.startsWith('image/')) {
                    const file = items[i].getAsFile();
                    if (file) {
                      e.preventDefault();
                      handleSelectImageFile(file);
                      break;
                    }
                  }
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  submitQuestion(query);
                }
              }}
              placeholder={strings.metaAiPlaceholder}
              rows={1}
              className="flex-1 bg-transparent text-xs text-slate-100 placeholder-slate-500 resize-none focus:outline-none max-h-28 py-1 leading-relaxed"
            />
            <button
              type="submit"
              disabled={(!query.trim() && !pendingImage) || isLoading || imageCompressing}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all shrink-0 ${
                (query.trim() || pendingImage) && !isLoading && !imageCompressing
                  ? 'bg-gradient-to-r from-cyan-500 via-blue-600 to-purple-600 text-white hover:brightness-110 shadow-md shadow-blue-500/25 active:scale-95'
                  : 'bg-slate-800 text-slate-500 cursor-not-allowed'
              }`}
            >
              {isLoading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Send className="w-3.5 h-3.5" />
              )}
              <span>{strings.metaAiAskBtn}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
