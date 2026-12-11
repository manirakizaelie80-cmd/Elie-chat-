import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  CACHE_SIZE_UNLIMITED,
  doc,
  getDocFromServer,
} from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import firebaseConfig from '../firebase-applet-config.json';

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

let firestoreDb;
try {
  firestoreDb = initializeFirestore(
    app,
    {
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
        cacheSizeBytes: CACHE_SIZE_UNLIMITED,
      }),
    },
    firebaseConfig.firestoreDatabaseId
  );
} catch {
  // If already initialized (e.g. across reloads), gracefully fallback to existing instance
  firestoreDb = getFirestore(app, firebaseConfig.firestoreDatabaseId);
}

export const db = firestoreDb;
export const auth = getAuth(app);
export const storage = getStorage(app);

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export interface QuotaStatus {
  isQuotaExhausted: boolean;
  message: string;
  timestamp?: number;
  cooldownUntil?: number;
}

const QUOTA_COOLDOWN_MS = 15 * 60 * 1000; // 15-minute pause before auto-allowing background writes again
const QUOTA_STORAGE_KEY = 'elie_firestore_quota_pause_until_v2';
const CONN_CHECKED_STORAGE_KEY = 'elie_fb_conn_checked_at_v2';
const CONN_CHECK_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours to conserve daily read quota

export function isFirebaseSessionAuthenticated(expectedUserId?: string): boolean {
  const uid = auth.currentUser?.uid;
  if (!uid) return false;
  if (expectedUserId && uid !== expectedUserId) return false;
  return true;
}

type QuotaListener = (status: QuotaStatus) => void;
const quotaListeners = new Set<QuotaListener>();

function loadInitialQuotaStatus(): QuotaStatus {
  try {
    const raw = localStorage.getItem(QUOTA_STORAGE_KEY);
    if (raw) {
      const until = Number(raw);
      if (Number.isFinite(until) && until > Date.now()) {
        return {
          isQuotaExhausted: true,
          message: 'Free daily quota limit reached. Elie Chat is operating in lightweight offline-cache mode.',
          timestamp: Date.now(),
          cooldownUntil: until,
        };
      }
      localStorage.removeItem(QUOTA_STORAGE_KEY);
    }
  } catch {
    // ignore storage restriction
  }
  return {
    isQuotaExhausted: false,
    message: '',
  };
}

export let currentQuotaStatus: QuotaStatus = loadInitialQuotaStatus();

function notifyQuotaListeners() {
  quotaListeners.forEach((listener) => {
    try {
      listener(currentQuotaStatus);
    } catch {
      // ignore listener error
    }
  });
}

export function subscribeQuotaStatus(listener: QuotaListener): () => void {
  quotaListeners.add(listener);
  listener(currentQuotaStatus);
  return () => quotaListeners.delete(listener);
}

export function isQuotaSaverActive(): boolean {
  if (!currentQuotaStatus.isQuotaExhausted) return false;
  if (currentQuotaStatus.cooldownUntil && Date.now() >= currentQuotaStatus.cooldownUntil) {
    // Cooldown expired: lift pause silently so next natural sync can test recovery
    clearQuotaExhausted();
    return false;
  }
  return true;
}

export function clearQuotaExhausted() {
  try {
    localStorage.removeItem(QUOTA_STORAGE_KEY);
    sessionStorage.removeItem('elie_firestore_quota_pause_until');
  } catch {
    // ignore
  }
  if (!currentQuotaStatus.isQuotaExhausted) return;
  currentQuotaStatus = {
    isQuotaExhausted: false,
    message: '',
  };
  notifyQuotaListeners();
}

export function reportQuotaExhausted(customMessage?: string) {
  const now = Date.now();
  const cooldownUntil = now + QUOTA_COOLDOWN_MS;
  try {
    localStorage.setItem(QUOTA_STORAGE_KEY, String(cooldownUntil));
  } catch {
    // ignore
  }
  currentQuotaStatus = {
    isQuotaExhausted: true,
    message:
      customMessage ||
      'Free daily quota limit reached. Elie Chat is operating in lightweight offline-cache mode.',
    timestamp: now,
    cooldownUntil,
  };
  notifyQuotaListeners();
}

export function isQuotaError(error: unknown): boolean {
  if (!error) return false;
  const code = typeof error === 'object' && error !== null && 'code' in error ? String((error as { code?: unknown }).code) : '';
  const str = `${code} ${String(error instanceof Error ? error.message : error)}`.toLowerCase();
  return (
    str.includes('resource-exhausted') ||
    str.includes('resource_exhausted') ||
    str.includes('quota exceeded') ||
    str.includes('quota_exceeded') ||
    str.includes('exceeded quota') ||
    str.includes('rate limit')
  );
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  if (isQuotaError(error)) {
    console.warn(`Firestore Quota Saver: Gracefully intercepted quota limit on ${operationType} ${path}`);
    reportQuotaExhausted();
    return;
  }

  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  if (import.meta.env.DEV) {
    console.debug('Dev Firestore Error Trace:', errInfo);
  }
}

// Test connection on boot for authenticated sessions (cached 12h & respects quota saver / offline state)
export async function testConnection(force = false) {
  if (!force && !isFirebaseSessionAuthenticated()) return;
  if (!force && isQuotaSaverActive()) return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;
  try {
    if (!force && typeof localStorage !== 'undefined') {
      const checkedAt = Number(localStorage.getItem(CONN_CHECKED_STORAGE_KEY) || 0);
      if (checkedAt && Date.now() - checkedAt < CONN_CHECK_TTL_MS) {
        return;
      }
    }
    await getDocFromServer(doc(db, 'test', 'connection'));
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(CONN_CHECKED_STORAGE_KEY, String(Date.now()));
    }
  } catch (error) {
    if (isQuotaError(error)) {
      reportQuotaExhausted();
    } else if (error instanceof Error && error.message.includes('the client is offline')) {
      console.info('Client offline; persistent cache will serve local documents.');
    }
  }
}
testConnection();
