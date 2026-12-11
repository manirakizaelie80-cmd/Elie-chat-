import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
  updateProfile,
  GoogleAuthProvider,
  User as FirebaseUser,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  runTransaction,
} from 'firebase/firestore';
import { auth, db, isFirebaseSessionAuthenticated } from '../firebase';
import { User } from '../types';
import { loadPrivateUserInfo } from './userSync';

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({
  prompt: 'select_account',
});

// In-memory cache for user profiles & username availability to cut Firestore read quota
const profileMemoryCache = new Map<string, { user: User; fetchedAt: number }>();
const usernameAvailCache = new Map<string, { available: boolean; fetchedAt: number }>();

export function getCachedUserProfile(uid: string): User | null {
  const entry = profileMemoryCache.get(uid);
  if (entry && Date.now() - entry.fetchedAt < 300000) {
    return entry.user;
  }
  return null;
}

export function setCachedUserProfile(user: User) {
  if (user && user.id) {
    profileMemoryCache.set(user.id, { user, fetchedAt: Date.now() });
  }
}

export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase().replace(/^@+/, '');
}

export function validateUsername(username: string): { valid: boolean; error?: string } {
  const normalized = normalizeUsername(username);
  if (normalized.length < 3) {
    return { valid: false, error: 'Username must be at least 3 characters long.' };
  }
  if (normalized.length > 30) {
    return { valid: false, error: 'Username must be under 30 characters.' };
  }
  if (!/^[a-z0-9_\-]+$/.test(normalized)) {
    return { valid: false, error: 'Username can only contain lowercase letters, numbers, hyphens, and underscores.' };
  }
  return { valid: true };
}

export function validatePassword(password: string): {
  valid: boolean;
  hasLength: boolean;
  hasUpper: boolean;
  hasLower: boolean;
  hasNumberOrSpecial: boolean;
  error?: string;
} {
  const hasLength = password.length >= 6;
  const hasUpper = /[A-Z]/.test(password);
  const hasLower = /[a-z]/.test(password);
  const hasNumberOrSpecial = /[0-9!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(password);

  const valid = hasLength && hasUpper && hasLower && hasNumberOrSpecial;
  let error: string | undefined;
  if (!hasLength) {
    error = 'Password must be at least 6 characters.';
  } else if (!hasUpper || !hasLower) {
    error = 'Password must contain both uppercase and lowercase letters.';
  } else if (!hasNumberOrSpecial) {
    error = 'Password must include at least one number or symbol.';
  }

  return {
    valid,
    hasLength,
    hasUpper,
    hasLower,
    hasNumberOrSpecial,
    error,
  };
}

export async function checkUsernameAvailable(username: string): Promise<boolean> {
  const normalized = normalizeUsername(username);
  if (!normalized || normalized.length < 3) return false;

  const cached = usernameAvailCache.get(normalized);
  if (cached && Date.now() - cached.fetchedAt < 60000) {
    return cached.available;
  }

  try {
    const usernameDoc = await getDoc(doc(db, 'usernames', normalized));
    const available = !usernameDoc.exists();
    usernameAvailCache.set(normalized, { available, fetchedAt: Date.now() });
    return available;
  } catch (error) {
    console.error('Error checking username:', error);
    return false;
  }
}

export async function registerWithEmailPassword(params: {
  fullName: string;
  username: string;
  email: string;
  password: string;
  avatar?: string;
}): Promise<{ user: User; notice?: string }> {
  const { fullName, username, email, password, avatar } = params;
  const normalizedUsername = normalizeUsername(username);
  const trimmedEmail = email.trim().toLowerCase();

  const userValidation = validateUsername(normalizedUsername);
  if (!userValidation.valid) {
    throw new Error(userValidation.error);
  }

  const passValidation = validatePassword(password);
  if (!passValidation.valid) {
    throw new Error(passValidation.error);
  }

  const isAvailable = await checkUsernameAvailable(normalizedUsername);
  if (!isAvailable) {
    throw new Error(`The username "@${normalizedUsername}" is already taken. Please choose another.`);
  }

  let uid: string;
  try {
    const cred = await createUserWithEmailAndPassword(auth, trimmedEmail, password);
    uid = cred.user.uid;
    try {
      await updateProfile(cred.user, {
        displayName: fullName.trim(),
        photoURL: avatar || '',
      });
    } catch {
      // ignore profile update warning
    }
  } catch (authError: any) {
    if (authError.code === 'auth/operation-not-allowed') {
      throw new Error(
        'Email/Password sign-up is disabled in Firebase Authentication. Please sign in with Google or enable Email/Password in Firebase Console.'
      );
    } else if (authError.code === 'auth/email-already-in-use') {
      throw new Error('This email address is already registered. Please log in instead.');
    } else if (authError.code === 'auth/invalid-email') {
      throw new Error('Please enter a valid email address.');
    } else if (authError.code === 'auth/weak-password') {
      throw new Error('The password is too weak. Please choose a stronger password.');
    } else {
      throw new Error(authError.message || 'Registration failed.');
    }
  }

  // Reserve username atomically under authenticated UID
  try {
    await runTransaction(db, async (transaction) => {
      const usernameRef = doc(db, 'usernames', normalizedUsername);
      const usernameSnap = await transaction.get(usernameRef);
      if (usernameSnap.exists()) {
        throw new Error(`The username "@${normalizedUsername}" was just taken by another user.`);
      }
      transaction.set(usernameRef, {
        username: normalizedUsername,
        uid,
        createdAt: Date.now(),
      });
    });
    usernameAvailCache.set(normalizedUsername, { available: false, fetchedAt: Date.now() });
  } catch (err: any) {
    throw new Error(err.message || 'Username reservation conflict.');
  }

  const now = Date.now();
  const safeAvatar = avatar || '/images/avatar_elie_1790670827487.jpg';

  // Store ONLY non-PII public discovery fields on /users/{uid}
  await setDoc(
    doc(db, 'users', uid),
    {
      id: uid,
      name: fullName.trim().slice(0, 100),
      username: normalizedUsername,
      avatar: safeAvatar,
      status: 'online',
      customStatus: '👋 New Elie Chat member',
      lastActive: now,
      lastSeen: now,
      createdAt: now,
    },
    { merge: true }
  );

  // Store PII in owner-only /users/{uid}/private/info
  await setDoc(
    doc(db, 'users', uid, 'private', 'info'),
    {
      id: 'info',
      email: trimmedEmail,
      readReceiptsEnabled: true,
      contacts: [],
      blockedUserIds: [],
      updatedAt: now,
    },
    { merge: true }
  );

  const newUser: User = {
    id: uid,
    name: fullName.trim(),
    username: normalizedUsername,
    email: trimmedEmail,
    avatar: safeAvatar,
    status: 'online',
    customStatus: '👋 New Elie Chat member',
    readReceiptsEnabled: true,
    lastActive: now,
    lastSeen: now,
    createdAt: now,
  };

  setCachedUserProfile(newUser);
  localStorage.setItem('syncwave_current_user', JSON.stringify(newUser));
  return { user: newUser };
}

export async function loginWithEmailOrUsername(
  identifier: string,
  password: string
): Promise<User> {
  const trimmed = identifier.trim();
  if (!trimmed.includes('@')) {
    throw new Error('For privacy protection, please sign in using your registered email address (or Google Sign-In).');
  }

  try {
    const cred = await signInWithEmailAndPassword(auth, trimmed.toLowerCase(), password);
    const uid = cred.user.uid;
    const cached = getCachedUserProfile(uid);
    if (cached) {
      localStorage.setItem('syncwave_current_user', JSON.stringify(cached));
      return cached;
    }

    const [pubSnap, privData] = await Promise.all([
      getDoc(doc(db, 'users', uid)),
      loadPrivateUserInfo(uid),
    ]);

    if (pubSnap.exists()) {
      const pub = pubSnap.data() as User;
      const merged: User = {
        ...pub,
        ...(privData || {}),
        email: privData?.email || cred.user.email || undefined,
        status: 'online',
        lastActive: Date.now(),
      };
      setCachedUserProfile(merged);
      localStorage.setItem('syncwave_current_user', JSON.stringify(merged));
      return merged;
    }

    const fallbackUser: User = {
      id: uid,
      name: cred.user.displayName || 'Elie Chat User',
      email: cred.user.email || '',
      avatar: cred.user.photoURL || '/images/avatar_elie_1790670827487.jpg',
      status: 'online',
      lastActive: Date.now(),
    };
    setCachedUserProfile(fallbackUser);
    localStorage.setItem('syncwave_current_user', JSON.stringify(fallbackUser));
    return fallbackUser;
  } catch (authError: any) {
    if (authError.code === 'auth/wrong-password' || authError.code === 'auth/invalid-credential') {
      throw new Error('Incorrect email or password. Please try again.');
    } else if (authError.code === 'auth/user-not-found') {
      throw new Error('No registered account found with this email.');
    } else if (authError.code === 'auth/too-many-requests') {
      throw new Error('Too many failed attempts. Please reset your password or try again later.');
    } else if (authError.code === 'auth/operation-not-allowed') {
      throw new Error('Email/Password sign-in is not enabled in Firebase Console. Please sign in with Google.');
    } else {
      throw new Error(authError.message || 'Login failed.');
    }
  }
}

export async function resetPassword(email: string): Promise<string> {
  const trimmed = email.trim().toLowerCase();
  if (!trimmed || !trimmed.includes('@')) {
    throw new Error('Please enter a valid email address to receive password reset instructions.');
  }

  try {
    await sendPasswordResetEmail(auth, trimmed);
    return `Password reset link sent to ${trimmed}. Please check your inbox and spam folder.`;
  } catch (error: any) {
    if (error.code === 'auth/user-not-found') {
      throw new Error('No account found with this email address.');
    } else if (error.code === 'auth/invalid-email') {
      throw new Error('Invalid email address.');
    } else {
      throw new Error(error.message || 'Unable to send password reset email.');
    }
  }
}

export async function loginWithGoogle(): Promise<FirebaseUser | null> {
  try {
    const result = await signInWithPopup(auth, googleProvider);
    return result.user;
  } catch (error: any) {
    if (error.code === 'auth/popup-closed-by-user' || error.code === 'auth/cancelled-popup-request') {
      return null;
    }
    if (error.code === 'auth/unauthorized-domain' && typeof window !== 'undefined') {
      throw new Error(
        `Domain "${window.location.hostname}" is not yet authorized in Firebase Auth.`
      );
    }
    console.error('Google Sign-In Error:', error);
    throw error;
  }
}

export async function logoutUser(): Promise<void> {
  try {
    await signOut(auth);
  } catch (error) {
    console.error('Logout error:', error);
  }
  localStorage.removeItem('syncwave_current_user');
}

export function subscribeAuthState(callback: (firebaseUser: FirebaseUser | null) => void): () => void {
  return onAuthStateChanged(auth, callback);
}

// Route public vs private PII updates safely according to Zero-Trust split collection
export async function updateFirestoreUserProfile(
  uid: string,
  updates: Partial<User>
): Promise<void> {
  if (!isFirebaseSessionAuthenticated(uid)) return;
  const now = Date.now();
  const publicUpdates: Record<string, any> = { lastActive: now };
  const privateUpdates: Record<string, any> = { updatedAt: now };

  if (updates.name !== undefined) publicUpdates.name = updates.name.slice(0, 100);
  if (updates.username !== undefined) publicUpdates.username = updates.username.slice(0, 50);
  if (updates.avatar !== undefined) publicUpdates.avatar = updates.avatar.slice(0, 500000);
  if (updates.status !== undefined) publicUpdates.status = updates.status;
  if (updates.customStatus !== undefined) publicUpdates.customStatus = updates.customStatus.slice(0, 150);
  if (updates.peerId !== undefined) publicUpdates.peerId = updates.peerId.slice(0, 150);

  let hasPrivate = false;
  if (updates.email !== undefined) {
    privateUpdates.email = updates.email.slice(0, 150);
    hasPrivate = true;
  }
  if (updates.readReceiptsEnabled !== undefined) {
    privateUpdates.readReceiptsEnabled = updates.readReceiptsEnabled;
    hasPrivate = true;
  }
  if (updates.contacts !== undefined) {
    privateUpdates.contacts = updates.contacts.slice(0, 200);
    hasPrivate = true;
  }
  if (updates.blockedUserIds !== undefined) {
    privateUpdates.blockedUserIds = updates.blockedUserIds.slice(0, 200);
    hasPrivate = true;
  }
  if (updates.privacySettings !== undefined) {
    privateUpdates.privacySettings = updates.privacySettings;
    hasPrivate = true;
  }
  if (updates.location !== undefined) {
    privateUpdates.location = updates.location;
    hasPrivate = true;
  }

  await updateDoc(doc(db, 'users', uid), publicUpdates);
  if (hasPrivate) {
    await setDoc(doc(db, 'users', uid, 'private', 'info'), { id: 'info', ...privateUpdates }, { merge: true });
  }
}
