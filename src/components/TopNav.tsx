import React, { useState, useRef, useEffect } from 'react';
import { 
  MessageSquare, 
  Video, 
  Users, 
  PhoneCall, 
  ExternalLink, 
  Menu,
  Globe2,
  Globe,
  Bell,
  UserPlus,
  WifiOff,
  Check,
  ChevronDown
} from 'lucide-react';
import { User, ViewTab, ActiveCall, InAppNotification, AppLanguage } from '../types';
import { NotificationDropdown } from './NotificationDropdown';
import { DEFAULT_AVATAR } from '../utils/photoUpload';
import { LANGUAGE_OPTIONS, t } from '../utils/i18n';

interface TopNavProps {
  currentUser: User;
  activeTab: ViewTab;
  setActiveTab: (tab: ViewTab) => void;
  activeCalls: ActiveCall[];
  onOpenProfile: () => void;
  onOpenMultiTab: () => void;
  onOpenAuthModal?: () => void;
  isConnected: boolean;
  onlineCount: number;
  onToggleMobileSidebar?: () => void;
  isMobileSidebarOpen?: boolean;
  notifications?: InAppNotification[];
  onSelectNotification?: (notif: InAppNotification) => void;
  onOpenAllContacts?: () => void;
  contactsCount?: number;
  notificationPermission?: NotificationPermission | 'unsupported';
  onEnableDeviceAlerts?: () => void;
  language: AppLanguage;
  onChangeLanguage: (lang: AppLanguage) => void;
  onOpenMetaAi: () => void;
  isMetaAiOpen?: boolean;
}

export const TopNav: React.FC<TopNavProps> = ({
  currentUser,
  activeTab,
  setActiveTab,
  activeCalls,
  onOpenProfile,
  onOpenMultiTab,
  onOpenAuthModal,
  isConnected,
  onlineCount,
  onToggleMobileSidebar,
  notifications = [],
  onSelectNotification,
  onOpenAllContacts,
  contactsCount,
  notificationPermission,
  onEnableDeviceAlerts,
  language,
  onChangeLanguage,
  onOpenMetaAi,
  isMetaAiOpen = false,
}) => {
  const ongoingCallsCount = activeCalls.length;
  const [isNotifOpen, setIsNotifOpen] = useState(false);
  const [isLangOpen, setIsLangOpen] = useState(false);
  const desktopLangRef = useRef<HTMLDivElement | null>(null);
  const mobileLangRef = useRef<HTMLDivElement | null>(null);
  const unreadNotifCount = notifications.filter((n) => !n.read).length;
  const strings = t(language);
  const currentLangOption = LANGUAGE_OPTIONS.find((opt) => opt.code === language) || LANGUAGE_OPTIONS[0];

  useEffect(() => {
    if (!isLangOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      const inDesktop = desktopLangRef.current?.contains(target);
      const inMobile = mobileLangRef.current?.contains(target);
      if (!inDesktop && !inMobile) {
        setIsLangOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsLangOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [isLangOpen]);

  const renderLanguageDropdown = () => (
    <div className="absolute right-0 mt-2 w-56 bg-slate-900 border border-slate-700 rounded-xl shadow-2xl p-1.5 z-50">
      <div className="px-2.5 py-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400 border-b border-slate-800 mb-1 flex items-center justify-between">
        <span>{strings.chooseLanguage}</span>
        <span className="text-emerald-400">{currentLangOption.shortLabel}</span>
      </div>
      {LANGUAGE_OPTIONS.map((opt) => {
        const isSelected = language === opt.code;
        return (
          <button
            key={opt.code}
            type="button"
            onClick={() => {
              onChangeLanguage(opt.code);
              setIsLangOpen(false);
            }}
            className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs font-medium transition-colors ${
              isSelected
                ? 'bg-blue-600/25 text-white border border-blue-500/40'
                : 'text-slate-300 hover:bg-slate-800 hover:text-white border border-transparent'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-sm shrink-0">{opt.flag}</span>
              <div className="text-left truncate">
                <span className="block font-semibold leading-tight">{opt.name}</span>
                <span className="block text-[10px] text-slate-400 leading-tight">{opt.nativeName}</span>
              </div>
            </div>
            {isSelected ? (
              <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            ) : (
              <span className="text-[10px] font-bold text-slate-500 shrink-0">{opt.shortLabel}</span>
            )}
          </button>
        );
      })}
    </div>
  );

  return (
    <header className="border-b border-slate-800 bg-slate-950 shrink-0 select-none z-40 relative">
      {/* Primary Top Row */}
      <div className="h-14 px-2.5 sm:px-4 md:px-5 flex items-center justify-between gap-2">
        {/* Zone 1: Branding, Mobile Toggle & Real-Time Presence Indicator */}
        <div className="flex items-center gap-2 md:gap-3 min-w-0 shrink-0">
          {onToggleMobileSidebar && (
            <button
              onClick={onToggleMobileSidebar}
              className="md:hidden p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors shrink-0"
              title="Toggle Menu"
              aria-label="Toggle navigation menu"
            >
              <Menu className="w-5 h-5" />
            </button>
          )}

          <a 
            href="/" 
            onClick={(e) => { e.preventDefault(); setActiveTab('chats'); }}
            className="text-sm sm:text-base md:text-lg font-bold tracking-tight text-white hover:text-blue-400 transition-colors flex items-center gap-1.5 sm:gap-2 truncate shrink-0"
          >
            <span className="w-2.5 h-2.5 rounded-full bg-blue-500 animate-pulse shrink-0" />
            <span>Elie Chat</span>
          </a>

          {/* Real-Time Online Users & Network Status */}
          <div className="hidden sm:flex items-center gap-1.5 text-[11px] md:text-xs text-slate-400 pl-2 border-l border-slate-800 shrink-0">
            {isConnected ? (
              <div className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                <span className="font-semibold text-emerald-400 tabular-nums">
                  {onlineCount} {strings.online}
                </span>
                <span className="hidden xl:inline text-slate-600" aria-hidden="true">·</span>
                <span className="hidden xl:inline text-slate-400">{strings.cloudLive}</span>
              </div>
            ) : (
              <div className="flex items-center gap-1.5">
                <WifiOff className="w-3.5 h-3.5 text-amber-400" />
                <span className="text-amber-300 font-medium">{strings.offline}</span>
              </div>
            )}
          </div>
        </div>

        {/* Zone 2: Navigation Links (Desktop / Tablet, scrollable if tight so Zone 3 never clips) */}
        <nav className="hidden md:flex items-center justify-center gap-1 lg:gap-1.5 text-xs md:text-sm font-medium min-w-0 flex-1 overflow-x-auto no-scrollbar px-1">
          <button
            onClick={() => setActiveTab('chats')}
            className={`flex items-center gap-1.5 px-2.5 lg:px-3 py-1.5 rounded-md transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'chats'
                ? 'text-white bg-slate-800'
                : 'text-slate-400 hover:text-white hover:bg-slate-900'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span>{strings.allChats}</span>
          </button>

          <button
            onClick={() => setActiveTab('world-map')}
            className={`flex items-center gap-1.5 px-2.5 lg:px-3 py-1.5 rounded-md transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'world-map'
                ? 'text-blue-300 bg-blue-950/70 border border-blue-800'
                : 'text-slate-400 hover:text-white hover:bg-slate-900'
            }`}
          >
            <Globe2 className="w-3.5 h-3.5 text-blue-400" />
            <span className="hidden lg:inline">{strings.worldMap}</span>
          </button>

          <button
            onClick={() => setActiveTab('rooms')}
            className={`flex items-center gap-1.5 px-2.5 lg:px-3 py-1.5 rounded-md transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'rooms'
                ? 'text-white bg-slate-800'
                : 'text-slate-400 hover:text-white hover:bg-slate-900'
            }`}
          >
            <Video className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">{strings.globalStages}</span>
          </button>

          <button
            onClick={() => setActiveTab('direct')}
            className={`flex items-center gap-1.5 px-2.5 lg:px-3 py-1.5 rounded-md transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'direct'
                ? 'text-white bg-slate-800'
                : 'text-slate-400 hover:text-white hover:bg-slate-900'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">{strings.directChat}</span>
          </button>

          {onOpenAllContacts && (
            <button
              onClick={onOpenAllContacts}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-md transition-colors whitespace-nowrap text-slate-300 hover:text-white hover:bg-slate-800 border border-slate-800/80 hover:border-slate-700 bg-slate-900/50 shrink-0"
              title={strings.myContacts}
            >
              <Users className="w-3.5 h-3.5 text-blue-400" />
              <span className="hidden lg:inline">{strings.myContacts}</span>
              {contactsCount !== undefined && contactsCount > 0 && (
                <span className="px-1.5 py-0.2 text-[10px] font-bold rounded-full bg-blue-500/20 text-blue-300 border border-blue-500/30">
                  {contactsCount}
                </span>
              )}
            </button>
          )}

          {ongoingCallsCount > 0 && (
            <button
              onClick={() => setActiveTab('active-calls')}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md transition-colors whitespace-nowrap shrink-0 ${
                activeTab === 'active-calls'
                  ? 'text-emerald-400 bg-emerald-950/60 border border-emerald-800'
                  : 'text-emerald-400 hover:bg-slate-900'
              }`}
            >
              <PhoneCall className="w-3.5 h-3.5 animate-pulse" />
              <span>{strings.activeCalls} ({ongoingCallsCount})</span>
            </button>
          )}
        </nav>

        {/* Zone 3 (Top Right): Meta AI Info Finder, Active Language Switcher (sm+), Auth, Notifications & Profile */}
        <div className="flex items-center gap-1.5 md:gap-2 shrink-0">
          {/* Desktop/Tablet Meta AI Information Assistant Button (Top Right) */}
          <button
            type="button"
            onClick={onOpenMetaAi}
            title={strings.metaAiTooltip}
            className={`hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-all whitespace-nowrap border active:scale-95 ${
              isMetaAiOpen
                ? 'bg-gradient-to-r from-cyan-600/35 via-blue-600/35 to-purple-600/35 text-white border-cyan-400/80 shadow-md shadow-cyan-500/25'
                : 'bg-slate-900 hover:bg-slate-800 text-slate-100 border-cyan-500/50 hover:border-cyan-400/80 shadow-sm shadow-blue-500/15'
            }`}
          >
            <span className="w-4 h-4 rounded-full p-[1.5px] bg-gradient-to-tr from-cyan-400 via-blue-500 to-purple-500 flex items-center justify-center shrink-0">
              <span className="w-full h-full rounded-full bg-slate-950 flex items-center justify-center">
                <span className="w-1.5 h-1.5 rounded-full bg-cyan-400" />
              </span>
            </span>
            <span>{strings.metaAi}</span>
          </button>

          {/* Desktop/Tablet Active Language Switcher (Kinyarwanda / Swahili / English / French) */}
          <div className="relative hidden sm:block" ref={desktopLangRef}>
            <button
              type="button"
              onClick={() => setIsLangOpen((prev) => !prev)}
              title={strings.chooseLanguage}
              aria-expanded={isLangOpen}
              aria-label={strings.chooseLanguage}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-all whitespace-nowrap active:scale-95 ${
                isLangOpen
                  ? 'bg-blue-600/25 text-white border-blue-400/60'
                  : 'bg-slate-900 hover:bg-slate-800 text-slate-200 border-slate-700 hover:border-blue-500/50'
              }`}
            >
              <Globe className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span>{currentLangOption.flag}</span>
              <span>{currentLangOption.name}</span>
              <ChevronDown className={`w-3 h-3 text-slate-400 transition-transform ${isLangOpen ? 'rotate-180' : ''}`} />
            </button>

            {isLangOpen && renderLanguageDropdown()}
          </div>

          {/* Register / Sign In button */}
          {onOpenAuthModal && (
            <button
              onClick={onOpenAuthModal}
              className="flex items-center gap-1 px-2 sm:px-2.5 py-1.5 text-xs font-semibold text-white bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 rounded-lg shadow-sm shadow-blue-500/20 transition-all active:scale-95"
              title={strings.registerSignIn}
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">{strings.registerSignIn}</span>
            </button>
          )}

          {/* Notifications Bell */}
          <div className="relative">
            <button
              onClick={() => setIsNotifOpen(!isNotifOpen)}
              className={`p-1.5 rounded-lg transition-colors relative ${
                isNotifOpen 
                  ? 'bg-slate-800 text-white' 
                  : 'text-slate-400 hover:text-white hover:bg-slate-900'
              }`}
              title={strings.notifications}
            >
              <Bell className="w-4 h-4" />
              {unreadNotifCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 w-4 h-4 rounded-full bg-blue-600 text-white text-[9px] font-bold flex items-center justify-center animate-pulse">
                  {unreadNotifCount > 9 ? '9+' : unreadNotifCount}
                </span>
              )}
            </button>

            {isNotifOpen && (
              <NotificationDropdown
                isOpen={isNotifOpen}
                onClose={() => setIsNotifOpen(false)}
                notifications={notifications}
                currentUserId={currentUser.id}
                onSelectNotification={(notif) => {
                  if (onSelectNotification) onSelectNotification(notif);
                }}
                notificationPermission={notificationPermission}
                onEnableDeviceAlerts={onEnableDeviceAlerts}
              />
            )}
          </div>

          {/* Multi-Device Testing Helper */}
          <button
            onClick={onOpenMultiTab}
            title={strings.crossDeviceTest}
            className="hidden 2xl:flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-300 bg-slate-900 hover:bg-slate-800 border border-slate-700 rounded-lg transition-colors whitespace-nowrap"
          >
            <ExternalLink className="w-3.5 h-3.5 text-blue-400" />
            <span>{strings.crossDeviceTest}</span>
          </button>

          {/* User Profile Button */}
          <button
            onClick={onOpenProfile}
            className="flex items-center gap-2 p-1 md:px-2 md:py-1 rounded-lg hover:bg-slate-900 border border-transparent hover:border-slate-800 text-slate-200 transition-all cursor-pointer group"
            title={strings.editProfile}
          >
            <div className="relative shrink-0">
              {currentUser.avatar ? (
                <img
                  src={currentUser.avatar}
                  alt={currentUser.name}
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    (e.target as HTMLImageElement).src = DEFAULT_AVATAR;
                  }}
                  className="w-7 h-7 rounded-full object-cover border border-slate-700 group-hover:border-blue-500 transition-colors"
                />
              ) : (
                <div className="w-7 h-7 rounded-full bg-blue-600 text-white flex items-center justify-center text-xs font-semibold">
                  {currentUser.name[0] || 'U'}
                </div>
              )}
              <span
                className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-slate-950 ${
                  currentUser.status === 'online'
                    ? 'bg-emerald-500'
                    : currentUser.status === 'in-call'
                    ? 'bg-purple-500'
                    : currentUser.status === 'away'
                    ? 'bg-amber-500'
                    : 'bg-slate-500'
                }`}
              />
            </div>
            <div className="hidden lg:flex flex-col text-left truncate max-w-[110px]">
              <span className="text-xs font-medium text-slate-200 truncate group-hover:text-white flex items-center gap-1">
                {currentUser.name}
              </span>
              <span className="text-[10px] text-blue-400 group-hover:text-blue-300 truncate">
                {strings.editProfile}
              </span>
            </div>
          </button>
        </div>
      </div>

      {/* Mobile Top Action Strip (< 640px): Always displays Language Switcher & Top-Right Meta AI without clipping */}
      <div className="sm:hidden px-2.5 py-1.5 border-t border-slate-800/80 bg-slate-900/75 flex items-center justify-between gap-2">
        {/* Online indicator + Active Language Dropdown */}
        <div className="flex items-center gap-2 min-w-0">
          <div className="flex items-center gap-1 text-[10px] shrink-0">
            <span className={`w-2 h-2 rounded-full ${isConnected ? 'bg-emerald-500 animate-pulse' : 'bg-amber-400'}`} />
            <span className={isConnected ? 'text-emerald-400 font-semibold' : 'text-amber-300 font-medium'}>
              {isConnected ? `${onlineCount}` : strings.offline}
            </span>
          </div>

          <div className="relative" ref={mobileLangRef}>
            <button
              type="button"
              onClick={() => setIsLangOpen((prev) => !prev)}
              aria-expanded={isLangOpen}
              className="flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold bg-slate-950 border border-slate-700 hover:border-blue-500/50 text-slate-100 whitespace-nowrap active:scale-95"
            >
              <Globe className="w-3 h-3 text-emerald-400 shrink-0" />
              <span>{currentLangOption.flag}</span>
              <span>{currentLangOption.name}</span>
              <ChevronDown className={`w-3 h-3 text-slate-400 transition-transform ${isLangOpen ? 'rotate-180' : ''}`} />
            </button>

            {isLangOpen && (
              <div className="absolute left-0 mt-2 w-56 bg-slate-900 border border-slate-700 rounded-xl shadow-2xl p-1.5 z-50">
                <div className="px-2.5 py-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400 border-b border-slate-800 mb-1 flex items-center justify-between">
                  <span>{strings.chooseLanguage}</span>
                  <span className="text-emerald-400">{currentLangOption.shortLabel}</span>
                </div>
                {LANGUAGE_OPTIONS.map((opt) => {
                  const isSelected = language === opt.code;
                  return (
                    <button
                      key={opt.code}
                      type="button"
                      onClick={() => {
                        onChangeLanguage(opt.code);
                        setIsLangOpen(false);
                      }}
                      className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs font-medium transition-colors ${
                        isSelected
                          ? 'bg-blue-600/25 text-white border border-blue-500/40'
                          : 'text-slate-300 hover:bg-slate-800 hover:text-white border border-transparent'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-sm shrink-0">{opt.flag}</span>
                        <div className="text-left truncate">
                          <span className="block font-semibold leading-tight">{opt.name}</span>
                          <span className="block text-[10px] text-slate-400 leading-tight">{opt.nativeName}</span>
                        </div>
                      </div>
                      {isSelected ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      ) : (
                        <span className="text-[10px] font-bold text-slate-500 shrink-0">{opt.shortLabel}</span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Mobile Top-Right Meta AI Information Button */}
        <button
          type="button"
          onClick={onOpenMetaAi}
          className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-all whitespace-nowrap border active:scale-95 shrink-0 ${
            isMetaAiOpen
              ? 'bg-gradient-to-r from-cyan-600/35 via-blue-600/35 to-purple-600/35 text-white border-cyan-400/80 shadow-sm shadow-cyan-500/25'
              : 'bg-slate-950 hover:bg-slate-800 text-white border-cyan-500/50 shadow-sm shadow-blue-500/15'
          }`}
        >
          <span className="w-3.5 h-3.5 rounded-full p-[1.5px] bg-gradient-to-tr from-cyan-400 via-blue-500 to-purple-500 flex items-center justify-center shrink-0">
            <span className="w-full h-full rounded-full bg-slate-950 flex items-center justify-center">
              <span className="w-1.5 h-1.5 rounded-full bg-cyan-400" />
            </span>
          </span>
          <span>{strings.metaAi}</span>
        </button>
      </div>
    </header>
  );
};
