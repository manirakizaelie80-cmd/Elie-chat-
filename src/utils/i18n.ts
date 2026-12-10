import { AppLanguage } from '../types';

export interface LanguageOption {
  code: AppLanguage;
  shortLabel: string;
  name: string;
  nativeName: string;
  flag: string;
}

export const LANGUAGE_OPTIONS: LanguageOption[] = [
  { code: 'en', shortLabel: 'EN', name: 'English', nativeName: 'English', flag: '🇬🇧' },
  { code: 'rw', shortLabel: 'RW', name: 'Kinyarwanda', nativeName: 'Ikinyarwanda', flag: '🇷🇼' },
  { code: 'sw', shortLabel: 'SW', name: 'Swahili', nativeName: 'Kiswahili', flag: '🇹🇿' },
  { code: 'fr', shortLabel: 'FR', name: 'French', nativeName: 'Français', flag: '🇫🇷' },
];

const LANGUAGE_STORAGE_KEY = 'elie_chat_language';

export function getStoredLanguage(): AppLanguage {
  if (typeof window === 'undefined') return 'en';
  const saved = localStorage.getItem(LANGUAGE_STORAGE_KEY);
  if (saved === 'en' || saved === 'rw' || saved === 'sw' || saved === 'fr') {
    return saved;
  }
  return 'en';
}

export function saveStoredLanguage(lang: AppLanguage): void {
  if (typeof window === 'undefined') return;
  localStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
  document.documentElement.lang = lang;
}

export interface TranslationStrings {
  // TopNav
  online: string;
  cloudLive: string;
  offline: string;
  allChats: string;
  worldMap: string;
  globalStages: string;
  directChat: string;
  myContacts: string;
  activeCalls: string;
  registerSignIn: string;
  editProfile: string;
  crossDeviceTest: string;
  test: string;
  metaAi: string;
  metaAiTooltip: string;
  languageLabel: string;
  chooseLanguage: string;
  notifications: string;

  // Sidebar
  searchPlaceholder: string;
  knownContacts: string;
  viewAll: string;
  created: string;
  joined: string;
  invited: string;
  pendingGroupInvites: string;
  approve: string;
  liveCallsInProgress: string;
  join: string;
  channelsAndGroups: string;
  newBtn: string;
  all: string;
  owner: string;
  request: string;
  recentChats: string;
  allContacts: string;
  noRecentChats: string;
  myGroupsInContacts: string;
  directory: string;
  contacts: string;
  add: string;
  contactRequests: string;
  noContactsYet: string;
  noContactsHint: string;
  findByUsername: string;
  noContactsMatch: string;
  noRoomsMatch: string;
  inCall: string;
  away: string;
  privateAccount: string;
  member: string;
  from: string;

  // ChatArea
  voiceCall: string;
  videoCall: string;
  joinLiveStage: string;
  invite: string;
  details: string;
  loadEarlier: string;
  loadingEarlier: string;
  noMessagesYet: string;
  noMessagesHint: string;
  messageRoomPlaceholder: string;
  messagePeerPlaceholder: string;
  replyingTo: string;
  isTyping: string;
  areTyping: string;
  sendVoice: string;
  discard: string;
  liveMic: string;
  approveAndJoin: string;
  acceptAndJoin: string;
  decline: string;
  privateGroup: string;
  requestToJoin: string;
  pendingReview: string;
  save: string;
  groupLabel: string;
  privateLabel: string;
  liveStage: string;
  dropFilesHere: string;
  instantUploadHint: string;
  sendBtnTitle: string;

  // App Banners
  offlineMode: string;
  offlineModeDesc: string;
  dataReconnected: string;
  newMessagesCount: string;
  newContactRequestsCount: string;
  groupInvitesCount: string;
  viewMessage: string;
  viewRequests: string;
  enableMobileAlerts: string;
  dismiss: string;
  quotaSaver: string;
  quotaSaverDesc: string;
  retrySync: string;

  // Meta AI Panel
  metaAiTitle: string;
  metaAiBadge: string;
  metaAiSubtitle: string;
  metaAiWelcomeTitle: string;
  metaAiWelcomeBody: string;
  metaAiPlaceholder: string;
  metaAiAskBtn: string;
  metaAiSearching: string;
  metaAiSources: string;
  metaAiClear: string;
  metaAiSendToChat: string;
  metaAiSentToChat: string;
  metaAiCopy: string;
  metaAiCopied: string;
  metaAiResponseLang: string;
  metaAiChatSubtitle: string;
  askMetaAiInline: string;
  metaAiTypingPrompt: string;
  metaAiInlineCardTitle: string;
  metaAiDismissCard: string;
  metaAiStreaming: string;
  metaAiVerifyingWeb: string;
  metaAiPrivateBadge: string;
  metaAiUploadImageLabel: string;
  metaAiSuggestions: string[];
}

export const TRANSLATIONS: Record<AppLanguage, TranslationStrings> = {
  en: {
    online: 'online',
    cloudLive: 'Cloud Live',
    offline: 'Offline',
    allChats: 'All Chats',
    worldMap: 'World Map',
    globalStages: 'Global Stages',
    directChat: 'Direct (1-on-1)',
    myContacts: 'My Contacts',
    activeCalls: 'Active Calls',
    registerSignIn: 'Register / Sign In',
    editProfile: 'Edit Profile',
    crossDeviceTest: 'Cross-Device Test',
    test: 'Test',
    metaAi: 'Meta AI',
    metaAiTooltip: 'Ask Meta AI to find real-time information',
    languageLabel: 'Language',
    chooseLanguage: 'Choose Language',
    notifications: 'Notifications',

    searchPlaceholder: 'Search channels, groups & peers...',
    knownContacts: 'Known Contacts',
    viewAll: 'View all',
    created: 'Created',
    joined: 'Joined',
    invited: 'Invited',
    pendingGroupInvites: 'Pending Group Invitations',
    approve: 'Approve',
    liveCallsInProgress: 'Live Calls In Progress',
    join: 'Join',
    channelsAndGroups: 'Channels & Groups',
    newBtn: 'New',
    all: 'All',
    owner: 'Owner',
    request: 'Request',
    recentChats: 'Recent Chats',
    allContacts: 'All Contacts',
    noRecentChats: 'No recent direct chats yet',
    myGroupsInContacts: 'My Groups in Contacts',
    directory: 'Directory',
    contacts: 'Contacts',
    add: 'Add',
    contactRequests: 'Contact Requests',
    noContactsYet: 'No contacts yet',
    noContactsHint: 'Your Elie Chat is private. Find and connect with people you know using their unique @username.',
    findByUsername: 'Find by @Username',
    noContactsMatch: 'No contacts match search.',
    noRoomsMatch: 'No rooms match filter',
    inCall: 'In Call',
    away: 'Away',
    privateAccount: 'Private Account',
    member: 'Member',
    from: 'From',

    voiceCall: 'Voice Call',
    videoCall: 'Video Call',
    joinLiveStage: 'Join Live Stage',
    invite: 'Invite',
    details: 'Details',
    loadEarlier: '↑ Load earlier messages',
    loadingEarlier: 'Loading earlier messages...',
    noMessagesYet: 'No messages yet',
    noMessagesHint: 'Send a real-time message, attach an image, record a voice note, or start a voice/video call!',
    messageRoomPlaceholder: 'Message #',
    messagePeerPlaceholder: 'Message ',
    replyingTo: 'Replying to',
    isTyping: 'is typing...',
    areTyping: 'are typing...',
    sendVoice: 'Send Voice',
    discard: 'Discard',
    liveMic: 'Live Mic',
    approveAndJoin: 'Approve & Join',
    acceptAndJoin: 'Accept & Join',
    decline: 'Decline',
    privateGroup: 'Private Group',
    requestToJoin: 'Request to Join Group',
    pendingReview: 'Your join request is pending review by an authorized administrator.',
    save: 'Save',
    groupLabel: 'Group',
    privateLabel: 'Private',
    liveStage: 'Live Stage',
    dropFilesHere: 'Drop photos or files here',
    instantUploadHint: 'Instant upload & preview',
    sendBtnTitle: 'Send message (Enter)',

    offlineMode: 'Offline Mode:',
    offlineModeDesc: 'Mobile data or Wi-Fi is off. Cached conversations remain visible, and large uploads will auto-resume when data turns back on.',
    dataReconnected: 'Data Reconnected:',
    newMessagesCount: 'new message(s)',
    newContactRequestsCount: 'new contact request(s)',
    groupInvitesCount: 'group invite(s)',
    viewMessage: 'View Message',
    viewRequests: 'View Requests',
    enableMobileAlerts: 'Enable Mobile Alerts',
    dismiss: 'Dismiss',
    quotaSaver: 'Free Quota Saver Mode Active:',
    quotaSaverDesc: 'Daily Firestore read/write limit reached. Your local contacts, rooms, and cached messages remain accessible offline.',
    retrySync: 'Retry Sync',

    metaAiTitle: 'Meta AI',
    metaAiBadge: 'Info Search',
    metaAiSubtitle: 'Find verified information, summaries & answers in your language',
    metaAiWelcomeTitle: 'Ask Meta AI anything',
    metaAiWelcomeBody: 'Search up-to-date facts, explanations, news, study help, or local information. Answers appear in your selected language.',
    metaAiPlaceholder: 'Ask Meta AI a question or upload an image...',
    metaAiAskBtn: 'Ask',
    metaAiSearching: 'Searching information...',
    metaAiSources: 'Sources',
    metaAiClear: 'Clear',
    metaAiSendToChat: 'Share to chat',
    metaAiSentToChat: 'Shared!',
    metaAiCopy: 'Copy',
    metaAiCopied: 'Copied',
    metaAiResponseLang: 'Response language',
    metaAiChatSubtitle: 'Ask a question or tap @meta in any chat',
    askMetaAiInline: 'Ask Meta AI (@meta)',
    metaAiTypingPrompt: 'Type a message or @meta <question>...',
    metaAiInlineCardTitle: 'Meta AI Answer',
    metaAiDismissCard: 'Close',
    metaAiStreaming: 'Searching Google & 10+ websites...',
    metaAiVerifyingWeb: 'Analyzing & verifying facts across 10+ websites...',
    metaAiPrivateBadge: 'Private · Only you',
    metaAiUploadImageLabel: 'Upload',
    metaAiSuggestions: [
      'Latest global tech & science news today',
      'What are the top universities in Rwanda & East Africa?',
      'Explain how solar panels work simply',
      'Healthy daily nutrition & hydration tips',
    ],
  },

  rw: {
    online: 'ku murongo',
    cloudLive: 'Biri kuri Cloud',
    offline: 'Nta murongo',
    allChats: 'Ibiganiro Byose',
    worldMap: 'Ikarita y’Isi',
    globalStages: 'Ibigo by’Isi',
    directChat: 'Ibiganiro Bwite',
    myContacts: 'Abantu Banzwi',
    activeCalls: 'Amahamagara Ariho',
    registerSignIn: 'Iyandikishe / Injira',
    editProfile: 'Hindura Umwirondoro',
    crossDeviceTest: 'Gerageza ku Bindi Bikoresho',
    test: 'Gerageza',
    metaAi: 'Meta AI',
    metaAiTooltip: 'Baza Meta AI gushaka amakuru yizewe',
    languageLabel: 'Ururimi',
    chooseLanguage: 'Hitamo Ururimi',
    notifications: 'Amenyesha',

    searchPlaceholder: 'Shakisha imiyoboro, amatsinda & inshuti...',
    knownContacts: 'Inshuti Zizwi',
    viewAll: 'Reba bose',
    created: 'Byaremwe',
    joined: 'Winjiyemo',
    invited: 'Watumiwe',
    pendingGroupInvites: 'Ubutumire mu Matsinda',
    approve: 'Emeza',
    liveCallsInProgress: 'Amahamagara Ari Kuba',
    join: 'Injira',
    channelsAndGroups: 'Imiyoboro & Amatsinda',
    newBtn: 'Gishya',
    all: 'Byose',
    owner: 'Nyiracyo',
    request: 'Saba',
    recentChats: 'Ibiganiro Biheruka',
    allContacts: 'Inshuti Zose',
    noRecentChats: 'Nta biganiro bwite biratangira',
    myGroupsInContacts: 'Amatsinda Yanjye',
    directory: 'Urutonde',
    contacts: 'Inshuti',
    add: 'Ongeraho',
    contactRequests: 'Abagusabye Ubucuti',
    noContactsYet: 'Nta nshuti uragira',
    noContactsHint: 'Elie Chat yawe irarinzwe. Shakisha inshuti ukoresheje @izina ryazo ryihariye.',
    findByUsername: 'Shakisha na @Username',
    noContactsMatch: 'Nta nshuti ihura n’ishakisha.',
    noRoomsMatch: 'Nta cyumba gihura n’ishakisha',
    inCall: 'Ari mu ihamagara',
    away: 'Ntari hafi',
    privateAccount: 'Konti Bwite',
    member: 'Umunyamuryango',
    from: 'Kuva kwa',

    voiceCall: 'Guhamagara mu Jwi',
    videoCall: 'Guhamagara na Video',
    joinLiveStage: 'Injira mu Kiganiro',
    invite: 'Tumira',
    details: 'Ibisobanuro',
    loadEarlier: '↑ Reba ubutumwa bwa kera',
    loadingEarlier: 'Gushaka ubutumwa bwa kera...',
    noMessagesYet: 'Nta butumwa buratangwa',
    noMessagesHint: 'Ohereza ubutumwa, ifoto, ijwi ryafashwe, cyangwa utangire guhamagara mu jwi cyangwa video!',
    messageRoomPlaceholder: 'Andika muri #',
    messagePeerPlaceholder: 'Andikira ',
    replyingTo: 'Gusubiza',
    isTyping: 'ari kwandika...',
    areTyping: 'bari kwandika...',
    sendVoice: 'Ohereza Ijwi',
    discard: 'Siba',
    liveMic: 'Mikoro Iriho',
    approveAndJoin: 'Emeza & Winjire',
    acceptAndJoin: 'Emera & Winjire',
    decline: 'Hakana',
    privateGroup: 'Itsinda Ryihariye',
    requestToJoin: 'Saba Kwinjira mu Itsinda',
    pendingReview: 'Ubusabe bwawe burategereje kwemezwa n’umuyobozi w’itsinda.',
    save: 'Bika',
    groupLabel: 'Itsinda',
    privateLabel: 'Ryihariye',
    liveStage: 'Ikiganiro Imbonankubone',
    dropFilesHere: 'Shyira hano amafoto cyangwa inyandiko',
    instantUploadHint: 'Kohereza no kureba ako kanya',
    sendBtnTitle: 'Ohereza ubutumwa (Enter)',

    offlineMode: 'Nta Murongo wa Interineti:',
    offlineModeDesc: 'Interineti ya telefone cyangwa Wi-Fi irafunze. Ibiganiro bibitse birakomeza kugaragara, kandi kohereza dosiye nini bizakomeza interineti igarutse.',
    dataReconnected: 'Interineti Yagarutse:',
    newMessagesCount: 'ubutumwa bushya',
    newContactRequestsCount: 'ubusabe bushya bw’ubucuti',
    groupInvitesCount: 'ubutumire mu matsinda',
    viewMessage: 'Reba Ubutumwa',
    viewRequests: 'Reba Ubusabe',
    enableMobileAlerts: 'Fungura Amenyesha',
    dismiss: 'Funga',
    quotaSaver: 'Uburyo bwo Kuzigama Quota:',
    quotaSaverDesc: 'Umubare wa buri munsi wa Firestore wagezweho. Inshuti zawe n’ubutumwa bubitse birakomeza kugaragara.',
    retrySync: 'Ongera ugerageze',

    metaAiTitle: 'Meta AI',
    metaAiBadge: 'Shaka Amakuru',
    metaAiSubtitle: 'Shaka amakuru yizewe n’ibisubizo mu Kinyarwanda',
    metaAiWelcomeTitle: 'Baza Meta AI ikibazo cyose',
    metaAiWelcomeBody: 'Shakisha amakuru agezweho, ubusobanuro, amasomo, cyangwa amakuru yo hirya no hino ku isi mu Kinyarwanda.',
    metaAiPlaceholder: 'Baza Meta AI ikibazo cyangwa wohereze ifoto...',
    metaAiAskBtn: 'Baza',
    metaAiSearching: 'Ndacyashakisha amakuru...',
    metaAiSources: 'Inkomoko y’amakuru',
    metaAiClear: 'Siba',
    metaAiSendToChat: 'Ohereza mu kiganiro',
    metaAiSentToChat: 'Byoherejwe!',
    metaAiCopy: 'Koporora',
    metaAiCopied: 'Byakoporowe',
    metaAiResponseLang: 'Ururimi rw’igisubizo',
    metaAiChatSubtitle: 'Baza ikibazo cyangwa wandike @meta mu kiganiro',
    askMetaAiInline: 'Baza Meta AI (@meta)',
    metaAiTypingPrompt: 'Andika ubutumwa cyangwa @meta <ikibazo>...',
    metaAiInlineCardTitle: 'Igisubizo cya Meta AI',
    metaAiDismissCard: 'Funga',
    metaAiStreaming: 'Ndashakisha kuri Google n’imbuga zirenga 10...',
    metaAiVerifyingWeb: 'Ndasuzuma kandi nsesengura ku mbuga zirenga 10...',
    metaAiPrivateBadge: 'Ibanga · Wowe wenyine',
    metaAiUploadImageLabel: 'Ifoto',
    metaAiSuggestions: [
      'Amakuru mashya y’ikoranabuhanga ku isi uyu munsi',
      'Za kaminuza zikomeye mu Rwanda no muri Afurika y’Iburasirazuba',
      'Sobanura mu buryo bworoshye uko imirasire y’izuba itanga amashanyarazi',
      'Inama z’imirire myiza no kunywa amazi buri munsi',
    ],
  },

  sw: {
    online: 'mtandaoni',
    cloudLive: 'Mtandao Uko Hai',
    offline: 'Nje ya Mtandao',
    allChats: 'Mazungumzo Yote',
    worldMap: 'Ramani ya Dunia',
    globalStages: 'Majukwaa ya Dunia',
    directChat: 'Binafsi (1-kwa-1)',
    myContacts: 'Anwani Zangu',
    activeCalls: 'Simu Zinazoendelea',
    registerSignIn: 'Jisajili / Ingia',
    editProfile: 'Hariri Wasifu',
    crossDeviceTest: 'Jaribu Kifaa Kingine',
    test: 'Jaribu',
    metaAi: 'Meta AI',
    metaAiTooltip: 'Uliza Meta AI kutafuta taarifa za kuaminika',
    languageLabel: 'Lugha',
    chooseLanguage: 'Chagua Lugha',
    notifications: 'Arifa',

    searchPlaceholder: 'Tafuta vyumba, vikundi & marafiki...',
    knownContacts: 'Marafiki Wanaojulikana',
    viewAll: 'Tazama wote',
    created: 'Umeunda',
    joined: 'Umejiunga',
    invited: 'Umealikwa',
    pendingGroupInvites: 'Mialiko ya Vikundi',
    approve: 'Kubali',
    liveCallsInProgress: 'Simu Zinazoendelea',
    join: 'Jiunge',
    channelsAndGroups: 'Njia & Vikundi',
    newBtn: 'Mpya',
    all: 'Zote',
    owner: 'Mmiliki',
    request: 'Omba',
    recentChats: 'Mazungumzo ya Hivi Karibuni',
    allContacts: 'Anwani Zote',
    noRecentChats: 'Bado hakuna mazungumzo ya moja kwa moja',
    myGroupsInContacts: 'Vikundi Vyangu',
    directory: 'Orodha',
    contacts: 'Anwani',
    add: 'Ongeza',
    contactRequests: 'Maombi ya Urafiki',
    noContactsYet: 'Bado huna anwani',
    noContactsHint: 'Elie Chat yako ni ya faragha. Tafuta na ungana na watu unaowajua ukitumia @jina lao la kipekee.',
    findByUsername: 'Tafuta kwa @Username',
    noContactsMatch: 'Hakuna anwani inayolingana.',
    noRoomsMatch: 'Hakuna chumba kinacholingana',
    inCall: 'Yupo Kwenye Simu',
    away: 'Hayupo Karibu',
    privateAccount: 'Akaunti Binafsi',
    member: 'Mwanachama',
    from: 'Kutoka kwa',

    voiceCall: 'Simu ya Sauti',
    videoCall: 'Simu ya Video',
    joinLiveStage: 'Jiunge Moja kwa Moja',
    invite: 'Alika',
    details: 'Maelezo',
    loadEarlier: '↑ Pakia ujumbe wa awali',
    loadingEarlier: 'Inapakia ujumbe wa awali...',
    noMessagesYet: 'Bado hakuna ujumbe',
    noMessagesHint: 'Tuma ujumbe, picha, ujumbe wa sauti, au anza simu ya sauti au video!',
    messageRoomPlaceholder: 'Andika ujumbe #',
    messagePeerPlaceholder: 'Andika ujumbe kwa ',
    replyingTo: 'Ukijibu',
    isTyping: 'anaandika...',
    areTyping: 'wanaandika...',
    sendVoice: 'Tuma Sauti',
    discard: 'Futa',
    liveMic: 'Maiki Iko Hai',
    approveAndJoin: 'Kubali & Jiunge',
    acceptAndJoin: 'Kubali & Jiunge',
    decline: 'Kataa',
    privateGroup: 'Kikundi cha Faragha',
    requestToJoin: 'Omba Kujiunga na Kikundi',
    pendingReview: 'Ombi lako linasubiri idhini ya msimamizi wa kikundi.',
    save: 'Hifadhi',
    groupLabel: 'Kikundi',
    privateLabel: 'Faragha',
    liveStage: 'Jukwaa la Moja kwa Moja',
    dropFilesHere: 'Weka picha au faili hapa',
    instantUploadHint: 'Upakiaji wa papo hapo na mwonekano',
    sendBtnTitle: 'Tuma ujumbe (Enter)',

    offlineMode: 'Hali ya Nje ya Mtandao:',
    offlineModeDesc: 'Data ya simu au Wi-Fi imezimwa. Mazungumzo yaliyohifadhiwa yanaonekana, na faili kubwa zitaendelea kupakia mtandao ukirudi.',
    dataReconnected: 'Mtandao Umerudi:',
    newMessagesCount: 'ujumbe mpya',
    newContactRequestsCount: 'maombi mapya ya anwani',
    groupInvitesCount: 'mialiko ya vikundi',
    viewMessage: 'Tazama Ujumbe',
    viewRequests: 'Tazama Maombi',
    enableMobileAlerts: 'Washa Arifa za Simu',
    dismiss: 'Funga',
    quotaSaver: 'Hali ya Kuokoa Quota:',
    quotaSaverDesc: 'Kikomo cha Firestore cha kila siku kimefikiwa. Anwani na ujumbe wako uliohifadhiwa unaendelea kupatikana.',
    retrySync: 'Jaribu Tena',

    metaAiTitle: 'Meta AI',
    metaAiBadge: 'Tafuta Taarifa',
    metaAiSubtitle: 'Pata taarifa sahihi, muhtasari na majibu kwa Kiswahili',
    metaAiWelcomeTitle: 'Uliza Meta AI chochote',
    metaAiWelcomeBody: 'Tafuta habari mpya, maelezo ya masomo, sayansi, biashara au taarifa za eneo lako kwa Kiswahili.',
    metaAiPlaceholder: 'Uliza Meta AI swali au pakia picha...',
    metaAiAskBtn: 'Uliza',
    metaAiSearching: 'Inatafuta taarifa...',
    metaAiSources: 'Vyanzo vya taarifa',
    metaAiClear: 'Futa',
    metaAiSendToChat: 'Tuma kwenye gumzo',
    metaAiSentToChat: 'Imetumwa!',
    metaAiCopy: 'Nakili',
    metaAiCopied: 'Imenakiliwa',
    metaAiResponseLang: 'Lugha ya majibu',
    metaAiChatSubtitle: 'Uliza swali au andika @meta katika gumzo lolote',
    askMetaAiInline: 'Uliza Meta AI (@meta)',
    metaAiTypingPrompt: 'Andika ujumbe au @meta <swali>...',
    metaAiInlineCardTitle: 'Jibu la Meta AI',
    metaAiDismissCard: 'Funga',
    metaAiStreaming: 'Inakagua Google na tovuti zaidi ya 10...',
    metaAiVerifyingWeb: 'Inachambua na kuhakiki taarifa kutoka tovuti zaidi ya 10...',
    metaAiPrivateBadge: 'Faragha · Wewe tu',
    metaAiUploadImageLabel: 'Picha',
    metaAiSuggestions: [
      'Habari mpya za teknolojia na sayansi duniani leo',
      'Vyuo vikuu bora Afrika Mashariki na Rwanda',
      'Eleza kwa urahisi jinsi paneli za jua zinavyofanya kazi',
      'Vidokezo vya lishe bora na unywaji wa maji kila siku',
    ],
  },

  fr: {
    online: 'en ligne',
    cloudLive: 'Cloud Actif',
    offline: 'Hors ligne',
    allChats: 'Discussions',
    worldMap: 'Carte du Monde',
    globalStages: 'Salons Globaux',
    directChat: 'Direct (1-à-1)',
    myContacts: 'Mes Contacts',
    activeCalls: 'Appels Actifs',
    registerSignIn: 'S’inscrire / Connexion',
    editProfile: 'Modifier le Profil',
    crossDeviceTest: 'Test Multi-Appareils',
    test: 'Test',
    metaAi: 'Meta AI',
    metaAiTooltip: 'Demander à Meta AI de rechercher des informations',
    languageLabel: 'Langue',
    chooseLanguage: 'Choisir la langue',
    notifications: 'Notifications',

    searchPlaceholder: 'Rechercher salons, groupes et contacts...',
    knownContacts: 'Contacts Connus',
    viewAll: 'Tout voir',
    created: 'Créés',
    joined: 'Rejoints',
    invited: 'Invité',
    pendingGroupInvites: 'Invitations aux Groupes',
    approve: 'Accepter',
    liveCallsInProgress: 'Appels en Cours',
    join: 'Rejoindre',
    channelsAndGroups: 'Salons & Groupes',
    newBtn: 'Nouveau',
    all: 'Tous',
    owner: 'Créateur',
    request: 'Demander',
    recentChats: 'Discussions Récentes',
    allContacts: 'Tous les Contacts',
    noRecentChats: 'Aucune discussion directe récente',
    myGroupsInContacts: 'Mes Groupes',
    directory: 'Répertoire',
    contacts: 'Contacts',
    add: 'Ajouter',
    contactRequests: 'Demandes de Contact',
    noContactsYet: 'Aucun contact pour le moment',
    noContactsHint: 'Votre compte Elie Chat est privé. Recherchez des personnes connues grâce à leur @identifiant unique.',
    findByUsername: 'Chercher par @Pseudo',
    noContactsMatch: 'Aucun contact trouvé.',
    noRoomsMatch: 'Aucun salon correspondant',
    inCall: 'En Appel',
    away: 'Absent',
    privateAccount: 'Compte Privé',
    member: 'Membre',
    from: 'De',

    voiceCall: 'Appel Vocal',
    videoCall: 'Appel Vidéo',
    joinLiveStage: 'Rejoindre le Direct',
    invite: 'Inviter',
    details: 'Détails',
    loadEarlier: '↑ Charger les anciens messages',
    loadingEarlier: 'Chargement des messages...',
    noMessagesYet: 'Aucun message pour l’instant',
    noMessagesHint: 'Envoyez un message instantané, une photo, un vocal ou lancez un appel audio/vidéo !',
    messageRoomPlaceholder: 'Message dans #',
    messagePeerPlaceholder: 'Message à ',
    replyingTo: 'Réponse à',
    isTyping: 'est en train d’écrire...',
    areTyping: 'sont en train d’écrire...',
    sendVoice: 'Envoyer Vocal',
    discard: 'Annuler',
    liveMic: 'Micro Actif',
    approveAndJoin: 'Accepter & Rejoindre',
    acceptAndJoin: 'Accepter & Rejoindre',
    decline: 'Refuser',
    privateGroup: 'Groupe Privé',
    requestToJoin: 'Demander à Rejoindre',
    pendingReview: 'Votre demande est en attente de validation par un administrateur.',
    save: 'Enregistrer',
    groupLabel: 'Groupe',
    privateLabel: 'Privé',
    liveStage: 'Scène Live',
    dropFilesHere: 'Déposez vos photos ou fichiers ici',
    instantUploadHint: 'Envoi et aperçu instantanés',
    sendBtnTitle: 'Envoyer le message (Entrée)',

    offlineMode: 'Mode Hors Ligne :',
    offlineModeDesc: 'Données mobiles ou Wi-Fi coupés. Vos conversations restent visibles et les gros fichiers reprendront automatiquement à la reconnexion.',
    dataReconnected: 'Connexion Rétablie :',
    newMessagesCount: 'nouveau(x) message(s)',
    newContactRequestsCount: 'demande(s) de contact',
    groupInvitesCount: 'invitation(s) de groupe',
    viewMessage: 'Voir le Message',
    viewRequests: 'Voir Demandes',
    enableMobileAlerts: 'Activer Alertes Mobiles',
    dismiss: 'Fermer',
    quotaSaver: 'Mode Économie de Quota Actif :',
    quotaSaverDesc: 'Limite quotidienne Firestore atteinte. Vos contacts et messages en cache restent disponibles hors ligne.',
    retrySync: 'Réessayer',

    metaAiTitle: 'Meta AI',
    metaAiBadge: 'Recherche Info',
    metaAiSubtitle: 'Trouvez des informations vérifiées et des réponses en français',
    metaAiWelcomeTitle: 'Demandez n’importe quoi à Meta AI',
    metaAiWelcomeBody: 'Recherchez des faits récents, des explications, l’actualité ou de l’aide pour vos études en français.',
    metaAiPlaceholder: 'Posez une question à Meta AI ou importez une image...',
    metaAiAskBtn: 'Chercher',
    metaAiSearching: 'Recherche en cours...',
    metaAiSources: 'Sources',
    metaAiClear: 'Effacer',
    metaAiSendToChat: 'Partager au chat',
    metaAiSentToChat: 'Partagé !',
    metaAiCopy: 'Copier',
    metaAiCopied: 'Copié',
    metaAiResponseLang: 'Langue de réponse',
    metaAiChatSubtitle: 'Posez une question ou tapez @meta dans un salon',
    askMetaAiInline: 'Demander à Meta AI (@meta)',
    metaAiTypingPrompt: 'Message ou @meta <question>...',
    metaAiInlineCardTitle: 'Réponse Meta AI',
    metaAiDismissCard: 'Fermer',
    metaAiStreaming: 'Recherche sur Google et plus de 10 sites web...',
    metaAiVerifyingWeb: 'Analyse et vérification sur plus de 10 sites web...',
    metaAiPrivateBadge: 'Privé · Vous seul',
    metaAiUploadImageLabel: 'Image',
    metaAiSuggestions: [
      'Dernières actualités tech et scientifiques aujourd’hui',
      'Meilleures universités au Rwanda et en Afrique de l’Est',
      'Expliquer simplement comment fonctionnent les panneaux solaires',
      'Conseils pratiques pour une alimentation saine au quotidien',
    ],
  },
};

export function t(lang: AppLanguage): TranslationStrings {
  return TRANSLATIONS[lang] || TRANSLATIONS.en;
}
