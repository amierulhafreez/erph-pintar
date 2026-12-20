import { initializeApp } from '@firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged,
  User,
} from '@firebase/auth';
import {
  getFirestore,
  doc,
  getDoc,
  setDoc,
  deleteDoc,
  collection,
  addDoc,
  onSnapshot,
  query,
  where,
  orderBy,
  limit,
  getDocFromServer,
} from '@firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import { RPHData } from '../types/rph';
import { muatProfilGuru, simpanProfilGuru } from '../utils/rphStorage';
import { SENARAI_KELAS_DEFAULT } from '../data/pedagogiData';

// Initialize Firebase SDK
const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
const googleProvider = new GoogleAuthProvider();

export const SCOPES = [
  'https://www.googleapis.com/auth/classroom.courses.readonly',
  'https://www.googleapis.com/auth/classroom.courseworkmaterials',
  'https://www.googleapis.com/auth/classroom.announcements',
];
SCOPES.forEach((scope) => googleProvider.addScope(scope));

// Cache Google OAuth access token in memory ONLY (never in localStorage/sessionStorage)
let cachedAccessToken: string | null = null;

export function getGoogleClassroomAccessToken(): string | null {
  return cachedAccessToken;
}

export async function connectGoogleClassroomToken(): Promise<string | null> {
  if (cachedAccessToken) return cachedAccessToken;
  try {
    googleProvider.setCustomParameters({ prompt: 'consent' });
    const result = await signInWithPopup(auth, googleProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (credential?.accessToken) {
      cachedAccessToken = credential.accessToken;
      return cachedAccessToken;
    }
  } catch {
    // Popup closed or blocked
  }
  return null;
}

export const ADMIN_EMAILS = [
  'amierulhafreez@gmail.com',
  'AmierulHafreez@gmail.com',
];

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
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// Validate connection to Firestore on boot
async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.includes('the client is offline')
    ) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
testConnection();

export interface UserProfileDoc {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  namaSekolah?: string;
  role: 'teacher' | 'admin';
  accessStatus?: 'pending' | 'active' | 'revoked';
  accessCodeUsed?: string;
  licensedSubjects?: Record<string, {
    isActive: boolean;
    codeUsed?: string;
    activatedAt: string;
  }>;
  loginCount: number;
  rphGeneratedCount: number;
  lastLoginAt: string;
  createdAt: string;
}

export interface AccessCodeDoc {
  code: string;
  subject?: string; // 'kimia' | 'biologi' | 'fizik' | 'sains' | 'all'
  status: 'unused' | 'active' | 'revoked';
  note: string;
  redeemedByUid?: string;
  redeemedByEmail?: string;
  redeemedByName?: string;
  createdAt: string;
  redeemedAt?: string;
}

export interface SavedRphDoc {
  id: string;
  ownerId: string;
  ownerEmail: string;
  ownerName: string;
  namaSekolah: string;
  tingkatan: string;
  kelas: string;
  babTajuk: string;
  skKod: string;
  spKodList: string;
  modelPdpc: string;
  tarikh: string;
  rphJson: string;
  createdAt: string;
  updatedAt: string;
}

export interface UsageLogDoc {
  id?: string;
  uid: string;
  email: string;
  displayName: string;
  namaSekolah?: string;
  action:
    | 'LOGIN'
    | 'AKTIFKAN_KOD'
    | 'JANA_RPH'
    | 'SIMPAN_RPH'
    | 'MUAT_TURUN_WORD'
    | 'MUAT_TURUN_PDF'
    | 'MUAT_TURUN_SPREADSHEET'
    | 'GUNA_AI';
  details: string;
  createdAt: string;
}

const LOCAL_LICENSE_STORAGE_KEY = 'e_rph_kimia_verified_license_v1';
const LOCAL_TRIAL_COUNT_KEY_PREFIX = 'e_rph_kimia_trial_used_v2_';
const LOCAL_TRIAL_SESSION_KEY = 'e_rph_kimia_trial_session_v1';
export const MASTER_ADMIN_CODE = 'ADMIN-HAFREEZ';
export const FREE_TRIAL_LIMIT = 5;

export interface LocalLicenseState {
  code: string;
  isAdmin: boolean;
  activatedAt: string;
  subject?: string;
}

export function inferSubjectFromCode(
  code: string,
  note?: string,
  explicitSubject?: string
): string {
  if (explicitSubject) return explicitSubject.toLowerCase();
  const c = (code || '').trim().toUpperCase();
  if (c.startsWith('ADDMATH')) return 'matematik-tambahan';
  if (c.startsWith('MATH')) return 'matematik';
  if (c.startsWith('BIO')) return 'biologi';
  if (c.startsWith('FIZIK')) return 'fizik';
  if (c.startsWith('SAINSF1') || c.startsWith('KP2027')) return 'sains-f1';
  if (c.startsWith('SAINS')) return 'sains';
  if (c.startsWith('KIMIA')) return 'kimia';

  const n = (note || '').toUpperCase();
  if (n.includes('MATEMATIK-TAMBAHAN') || n.includes('ADDMATH')) return 'matematik-tambahan';
  if (n.includes('MATEMATIK') || n.includes('MATH')) return 'matematik';
  if (n.includes('BIOLOGI') || n.includes('BIO')) return 'biologi';
  if (n.includes('FIZIK')) return 'fizik';
  if (n.includes('SAINSF1') || n.includes('SAINS-F1') || n.includes('KP2027')) return 'sains-f1';
  if (n.includes('SAINS')) return 'sains';
  if (n.includes('KIMIA')) return 'kimia';

  return 'all';
}

export function getLocalLicenseKey(subject?: string): string {
  if (!subject || subject === 'kimia') return LOCAL_LICENSE_STORAGE_KEY;
  return `e_rph_${subject.toLowerCase()}_verified_license_v1`;
}

export function muatLesenTempatan(subject?: string): LocalLicenseState | null {
  try {
    const key = getLocalLicenseKey(subject);
    const raw = localStorage.getItem(key);
    if (raw) return JSON.parse(raw) as LocalLicenseState;

    // Check 'all' subjects license key
    const allRaw = localStorage.getItem('e_rph_all_verified_license_v1');
    if (allRaw) return JSON.parse(allRaw) as LocalLicenseState;

    // Fallback: check legacy general license
    if (subject && subject !== 'kimia') {
      const legRaw = localStorage.getItem(LOCAL_LICENSE_STORAGE_KEY);
      if (legRaw) {
        const leg = JSON.parse(legRaw) as LocalLicenseState;
        if (leg.isAdmin || leg.subject === 'all') return leg;
        if (subject === 'sains') return leg;
      }
      if (subject === 'sains') {
        for (const s of ['biologi', 'fizik']) {
          const sRaw = localStorage.getItem(getLocalLicenseKey(s));
          if (sRaw) return JSON.parse(sRaw) as LocalLicenseState;
        }
      }
    }
  } catch {
    // ignore storage read error
  }
  return null;
}

/**
 * Isolate e-RPH storage: purge any legacy/foreign keys from Nota Kimia or Simulasi Kimia
 * so e-RPH data and auth sessions stay 100% isolated inside e-RPH only.
 */
export function isolateErphStorage() {
  if (typeof window === 'undefined') return;
  const foreignPrefixes = ['nota_kimia', 'nota-kimia', 'notakimia', 'simulasi_', 'simulasikimia'];
  for (const storage of [window.localStorage, window.sessionStorage]) {
    try {
      const keysToRemove: string[] = [];
      for (let i = 0; i < storage.length; i++) {
        const k = storage.key(i);
        if (!k) continue;
        const lower = k.toLowerCase();
        if (foreignPrefixes.some((prefix) => lower.startsWith(prefix) || lower.includes('nota_kimia'))) {
          keysToRemove.push(k);
        }
        // Remove Firebase auth caches from any other Firebase API key
        if (k.startsWith('firebase:authUser:') && !k.includes(firebaseConfig.apiKey)) {
          keysToRemove.push(k);
        }
      }
      keysToRemove.forEach((k) => storage.removeItem(k));
    } catch {
      // ignore storage errors
    }
  }
}

isolateErphStorage();

export function clearAllLocalLicenses() {
  const subjects = ['kimia', 'biologi', 'fizik', 'sains', 'sains-f1', 'matematik', 'matematik-tambahan', 'all'];
  try {
    for (const s of subjects) {
      localStorage.removeItem(getLocalLicenseKey(s));
    }
    localStorage.removeItem(LOCAL_LICENSE_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

export function simpanLesenTempatan(state: LocalLicenseState | null, subject?: string) {
  try {
    const key = getLocalLicenseKey(subject || state?.subject);
    if (!state) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, JSON.stringify(state));
    }
  } catch {
    // ignore storage write error
  }
}

export function muatSesiPercubaanTempatan(): boolean {
  try {
    return localStorage.getItem(LOCAL_TRIAL_SESSION_KEY) === 'true';
  } catch {
    return false;
  }
}

export function simpanSesiPercubaanTempatan(active: boolean) {
  try {
    if (active) {
      localStorage.setItem(LOCAL_TRIAL_SESSION_KEY, 'true');
    } else {
      localStorage.removeItem(LOCAL_TRIAL_SESSION_KEY);
    }
  } catch {
    // ignore
  }
}

export function getLocalTrialCount(uid?: string | null): number {
  try {
    const userKey = `${LOCAL_TRIAL_COUNT_KEY_PREFIX}${uid || 'guest'}`;
    const guestKey = `${LOCAL_TRIAL_COUNT_KEY_PREFIX}guest`;
    const uVal = parseInt(localStorage.getItem(userKey) || '0', 10);
    const gVal = parseInt(localStorage.getItem(guestKey) || '0', 10);
    return Math.max(
      Number.isNaN(uVal) ? 0 : uVal,
      uid ? 0 : Number.isNaN(gVal) ? 0 : gVal
    );
  } catch {
    return 0;
  }
}

export function setLocalTrialCount(uid: string | null | undefined, count: number) {
  try {
    const userKey = `${LOCAL_TRIAL_COUNT_KEY_PREFIX}${uid || 'guest'}`;
    localStorage.setItem(userKey, String(Math.max(0, count)));
  } catch {
    // ignore
  }
}

export function isUserAdmin(
  user: User | null,
  profile?: UserProfileDoc | null,
  localLicense?: LocalLicenseState | null
): boolean {
  if (!user) return false;
  if (
    user.email &&
    ADMIN_EMAILS.some((e) => e.toLowerCase() === user.email?.toLowerCase())
  ) {
    return true;
  }
  if (localLicense?.isAdmin) return true;
  return profile?.role === 'admin';
}

/**
 * Returns true ONLY if the user has full unlimited access (Admin or redeemed unique Access Code).
 * Strictly requires an authenticated Google user.
 */
export function isUserFullLicensed(
  user: User | null,
  profile: UserProfileDoc | null,
  localLicense?: LocalLicenseState | null,
  subject?: string
): boolean {
  if (!user) return false;
  if (isUserAdmin(user, profile, localLicense)) return true;
  if (profile?.accessStatus === 'revoked') return false;

  const targetSubject = (subject || 'kimia').toLowerCase();

  // If user is accessing Sains: active license for Kimia, Biologi, or Fizik also grants access to Sains!
  if (targetSubject === 'sains') {
    if (
      profile?.licensedSubjects?.sains?.isActive ||
      profile?.licensedSubjects?.kimia?.isActive ||
      profile?.licensedSubjects?.biologi?.isActive ||
      profile?.licensedSubjects?.fizik?.isActive ||
      profile?.accessStatus === 'active' // legacy Kimia license
    ) {
      return true;
    }

    if (localLicense && localLicense.code) {
      const lSubj = (localLicense.subject || 'kimia').toLowerCase();
      if (['sains', 'kimia', 'biologi', 'fizik', 'all'].includes(lSubj)) {
        return true;
      }
    }
    return false;
  }

  // Check profile active access codes (supports single or comma-separated codes without requiring extra Firestore schema fields)
  if (profile?.accessStatus === 'active') {
    const rawCodes = (profile.accessCodeUsed || '')
      .split(',')
      .map((c) => c.trim())
      .filter(Boolean);

    if (rawCodes.length === 0) {
      // Legacy global Kimia/Sains license
      if (targetSubject === 'kimia' || targetSubject === 'sains') return true;
    } else {
      for (const codeStr of rawCodes) {
        const cSubj = inferSubjectFromCode(codeStr);
        if (cSubj === 'all' || cSubj === targetSubject) return true;
        if (targetSubject === 'sains' && ['kimia', 'biologi', 'fizik', 'sains'].includes(cSubj)) {
          return true;
        }
      }
    }
  }

  // Check subject-specific license in Firestore profile (if present)
  if (profile?.licensedSubjects?.[targetSubject]?.isActive) return true;

  // Local device license check
  if (localLicense && localLicense.code) {
    if (!localLicense.subject || localLicense.subject === 'all' || localLicense.subject.toLowerCase() === targetSubject) {
      return true;
    }
  }

  return false;
}

/**
 * Returns how many RPH trial generations the user has used so far.
 */
export function getUsedTrialCount(
  user: User | null,
  profile: UserProfileDoc | null
): number {
  const cloudCount = profile?.rphGeneratedCount || 0;
  const localCount = getLocalTrialCount(user?.uid || profile?.uid);
  return Math.max(cloudCount, localCount);
}

/**
 * Returns how many free RPH generations remain (0 to 7, or Infinity if full licensed).
 */
export function getRemainingTrialCount(
  user: User | null,
  profile: UserProfileDoc | null,
  localLicense?: LocalLicenseState | null,
  subject?: string
): number {
  if (isUserFullLicensed(user, profile, localLicense, subject)) return Infinity;
  if (profile?.accessStatus === 'revoked') return 0;
  const used = getUsedTrialCount(user, profile);
  return Math.max(0, FREE_TRIAL_LIMIT - used);
}

/**
 * Returns true if the user can currently access the app (logged-in via Google AND either Full Licensed OR remaining Free Trial quota > 0).
 */
export function isUserLicensed(
  user: User | null,
  profile: UserProfileDoc | null,
  localLicense?: LocalLicenseState | null,
  _localTrialSessionActive?: boolean,
  subject?: string
): boolean {
  if (!user) return false;
  if (isUserFullLicensed(user, profile, localLicense, subject)) return true;
  if (profile?.accessStatus === 'revoked') return false;
  return getRemainingTrialCount(user, profile, localLicense, subject) > 0;
}

export async function loginDenganGoogle(): Promise<{
  profile: UserProfileDoc | null;
  errorMessage?: string;
}> {
  let user: User | null = null;
  try {
    googleProvider.setCustomParameters({ prompt: 'select_account' });
    const result = await signInWithPopup(auth, googleProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (credential?.accessToken) {
      cachedAccessToken = credential.accessToken;
    }
    user = result.user;
  } catch (err: any) {
    const code = err?.code || '';
    const message = err?.message || '';
    if (code === 'auth/unauthorized-domain' || message.toLowerCase().includes('unauthorized')) {
      return {
        profile: null,
        errorMessage:
          'Domain aplikasi (localhost) belum didaftarkan dalam senarai Authorized Domains Firebase Authentication. Untuk log masuk serta-merta, sila masukkan Kod Akses Admin (ADMIN-HAFREEZ) di bawah, atau tambahkan "localhost" di Firebase Console > Authentication > Settings > Authorized Domains.',
      };
    }
    if (
      code === 'auth/popup-closed-by-user' ||
      code === 'auth/cancelled-popup-request'
    ) {
      return {
        profile: null,
        errorMessage:
          'Tetingkap log masuk Google telah ditutup. Sekiranya popup memaparkan "The requested action is invalid", ini kerana domain localhost belum didaftarkan di Firebase Console. Sila gunakan Kod Akses Admin (ADMIN-HAFREEZ) di bawah untuk akses penuh serta-merta.',
      };
    }
    if (code === 'auth/popup-blocked') {
      return {
        profile: null,
        errorMessage:
          'Pelayar anda menyekat tetingkap popup Google. Sila benarkan popup atau masukkan Kod Akses Unik anda secara terus di bawah.',
      };
    }
    return {
      profile: null,
      errorMessage:
        'Log masuk Google tidak dapat dilengkapkan pada pelayar ini. Anda boleh terus memasukkan Kod Akses Unik (cth: ADMIN-HAFREEZ) di bawah.',
    };
  }

  if (!user || !user.email) {
    return { profile: null };
  }

  const userPath = `users/${user.uid}`;
  const userRef = doc(db, 'users', user.uid);
  const nowIso = new Date().toISOString();
  const localProfil = muatProfilGuru();
  const rawLocalLicense = muatLesenTempatan();
  // Never leak ADMIN-HAFREEZ or admin local license onto a non-admin Google account
  const isOwnerAdmin = ADMIN_EMAILS.some(
    (e) => e.toLowerCase() === user.email?.toLowerCase()
  );
  const localLicense =
    rawLocalLicense && (!rawLocalLicense.isAdmin || isOwnerAdmin)
      ? rawLocalLicense
      : null;

  try {
    const snap = await getDoc(userRef);
    let profileData: UserProfileDoc;

    if (snap.exists()) {
      const existing = snap.data() as UserProfileDoc;
      const role: 'teacher' | 'admin' = isOwnerAdmin ? 'admin' : existing.role;
      const accessStatus: 'pending' | 'active' | 'revoked' = isOwnerAdmin
        ? 'active'
        : existing.accessStatus === 'revoked'
        ? 'revoked'
        : existing.accessStatus === 'active' || !!localLicense?.code
        ? 'active'
        : 'pending';

      const updatedProfile: UserProfileDoc = {
        uid: user.uid,
        email: user.email,
        displayName: user.displayName || existing.displayName || 'Guru STEM',
        photoURL: user.photoURL || existing.photoURL || '',
        namaSekolah:
          existing.namaSekolah || localProfil.namaSekolah || 'SMK / MRSM',
        role,
        accessStatus,
        ...(existing.accessCodeUsed || localLicense?.code
          ? { accessCodeUsed: existing.accessCodeUsed || localLicense?.code }
          : {}),
        loginCount: (existing.loginCount || 0) + 1,
        rphGeneratedCount: existing.rphGeneratedCount || 0,
        lastLoginAt: nowIso,
        createdAt: existing.createdAt || nowIso,
      };
      await setDoc(userRef, updatedProfile);
      profileData = updatedProfile;
    } else {
      const newProfile: UserProfileDoc = {
        uid: user.uid,
        email: user.email,
        displayName: user.displayName || localProfil.namaGuru || 'Guru STEM',
        photoURL: user.photoURL || '',
        namaSekolah: localProfil.namaSekolah || 'SMK / MRSM',
        role: isOwnerAdmin ? 'admin' : 'teacher',
        accessStatus: isOwnerAdmin || !!localLicense?.code ? 'active' : 'pending',
        ...(localLicense?.code ? { accessCodeUsed: localLicense.code } : {}),
        loginCount: 1,
        rphGeneratedCount: 0,
        lastLoginAt: nowIso,
        createdAt: nowIso,
      };
      await setDoc(userRef, newProfile);
      profileData = newProfile;
    }

    if (
      user.displayName &&
      (localProfil.namaGuru === 'Cikgu Kimia' || !localProfil.namaGuru)
    ) {
      simpanProfilGuru({
        namaGuru: user.displayName,
        namaSekolah: profileData.namaSekolah || localProfil.namaSekolah,
        kelasKegemaran: SENARAI_KELAS_DEFAULT,
      });
    }

    await logAktivitiPenggunaan(
      'LOGIN',
      `Log masuk berjaya melalui Google (${user.email})`,
      profileData.namaSekolah
    );

    return { profile: profileData };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
    return { profile: null };
  }
}

export async function logKeluar(): Promise<void> {
  cachedAccessToken = null;
  clearAllLocalLicenses();
  simpanSesiPercubaanTempatan(false);
  await signOut(auth);
}

/**
 * Redeem a unique 1-to-1 access code for the user (strictly requires Google authentication first)
 */
export async function tebusKodAksesUnik(
  rawCode: string,
  currentSubject?: string
): Promise<{
  success: boolean;
  message: string;
  updatedProfile?: UserProfileDoc;
  localLicense?: LocalLicenseState;
}> {
  const user = auth.currentUser;
  if (!user || !user.email) {
    return {
      success: false,
      message:
        'Sila log masuk dengan akaun Google anda terlebih dahulu sebelum menebus Kod Akses Unik. Setiap kod akses diikat kepada 1 akaun Google sahaja.',
    };
  }

  const normalizedCode = rawCode.trim().toUpperCase();
  if (normalizedCode.length < 3) {
    return {
      success: false,
      message: 'Sila masukkan kod akses yang lengkap.',
    };
  }

  // Master Admin Code shortcut for owner Cikgu Hafreez (still requires Google login)
  if (normalizedCode === MASTER_ADMIN_CODE) {
    const isOwnerEmail = ADMIN_EMAILS.some(
      (e) => e.toLowerCase() === user.email?.toLowerCase()
    );
    if (!isOwnerEmail) {
      return {
        success: false,
        message: 'Kod ini dikhaskan untuk akaun Admin rasmi sahaja.',
      };
    }
    const adminLic: LocalLicenseState = {
      code: MASTER_ADMIN_CODE,
      isAdmin: true,
      activatedAt: new Date().toISOString(),
      subject: 'all',
    };
    simpanLesenTempatan(adminLic);
    return {
      success: true,
      message: 'Akses Penuh Admin (Cikgu Hafreez) telah diaktifkan!',
      localLicense: adminLic,
    };
  }

  const codePath = `access_codes/${normalizedCode}`;
  const codeRef = doc(db, 'access_codes', normalizedCode);

  try {
    const codeSnap = await getDoc(codeRef);
    if (!codeSnap.exists()) {
      return {
        success: false,
        message:
          'Kod akses tidak ditemui atau tidak sah. Sila pastikan ejaan huruf besar/nombor tepat seperti yang diberikan oleh Cikgu Hafreez.',
      };
    }

    const codeData = codeSnap.data() as AccessCodeDoc;

    if (codeData.status === 'revoked') {
      return {
        success: false,
        message:
          'Kod akses ini telah dinyahaktifkan oleh Admin. Sila hubungi Cikgu Hafreez untuk bantuan lanjut.',
      };
    }

    // Determine target subject for the code
    const codeSubject = inferSubjectFromCode(
      codeData.code,
      codeData.note,
      codeData.subject
    );

    // Subject mismatch check if user is on a specific subject portal
    const activePortalSubjek = (currentSubject || '').toLowerCase();
    const isSainsSharedMatch =
      activePortalSubjek === 'sains' &&
      ['kimia', 'biologi', 'fizik', 'sains'].includes(codeSubject);

    if (
      activePortalSubjek &&
      codeSubject !== 'all' &&
      codeSubject !== activePortalSubjek &&
      !isSainsSharedMatch
    ) {
      const portalSlug = codeSubject === 'sains-f1' ? 'Sains-KP2027' : codeSubject;
      return {
        success: false,
        message: `Kod akses ini adalah khusus untuk modul ${codeSubject.toUpperCase()}. Sila tebus di portal /${portalSlug}.`,
      };
    }

    if (
      codeData.status === 'active' &&
      codeData.redeemedByUid &&
      codeData.redeemedByUid !== user.uid
    ) {
      return {
        success: false,
        message:
          'Kod akses ini telah pun ditebus oleh akaun Google yang lain. Setiap kod akses adalah unik untuk 1 individu sahaja.',
      };
    }

    const nowIso = new Date().toISOString();
    const localProfil = muatProfilGuru();

    // Mark the code as active in Firestore (strictly using fields permitted by firestore.rules)
    if (codeData.status === 'unused') {
      const updatedCodeDoc: AccessCodeDoc = {
        code: codeData.code,
        ...(codeData.subject ? { subject: codeData.subject } : {}),
        status: 'active',
        note: codeData.note,
        redeemedByUid: user.uid,
        redeemedByEmail: user.email,
        redeemedByName:
          (user.displayName || localProfil.namaGuru || 'Guru Cemerlang').slice(0, 140),
        createdAt: codeData.createdAt,
        redeemedAt: nowIso,
      };
      await setDoc(codeRef, updatedCodeDoc);
    }

    const licState: LocalLicenseState = {
      code: normalizedCode,
      isAdmin: false,
      activatedAt: nowIso,
      subject: codeSubject,
    };
    simpanLesenTempatan(licState, codeSubject);

    if (user && user.email) {
      const userRef = doc(db, 'users', user.uid);
      const userSnap = await getDoc(userRef);

      let updatedProfile: UserProfileDoc;
      if (userSnap.exists()) {
        const existing = userSnap.data() as UserProfileDoc;
        const prevCodes = (existing.accessCodeUsed || '')
          .split(',')
          .map((c) => c.trim())
          .filter(Boolean);
        if (!prevCodes.includes(normalizedCode)) {
          prevCodes.push(normalizedCode);
        }
        const combinedCodes = prevCodes.join(',');
        const finalCodeUsed =
          combinedCodes.length <= 60 ? combinedCodes : normalizedCode;

        updatedProfile = {
          uid: existing.uid,
          email: existing.email,
          displayName: existing.displayName,
          ...(existing.photoURL ? { photoURL: existing.photoURL } : {}),
          ...(existing.namaSekolah ? { namaSekolah: existing.namaSekolah } : {}),
          role: existing.role,
          accessStatus: 'active',
          accessCodeUsed: finalCodeUsed,
          loginCount: existing.loginCount || 1,
          rphGeneratedCount: existing.rphGeneratedCount || 0,
          lastLoginAt: existing.lastLoginAt || nowIso,
          createdAt: existing.createdAt,
        };
      } else {
        updatedProfile = {
          uid: user.uid,
          email: user.email,
          displayName:
            (user.displayName || localProfil.namaGuru || 'Guru Cemerlang').slice(0, 140),
          ...(user.photoURL ? { photoURL: user.photoURL } : {}),
          namaSekolah: (localProfil.namaSekolah || 'SMK / MRSM').slice(0, 190),
          role: 'teacher',
          accessStatus: 'active',
          accessCodeUsed: normalizedCode.slice(0, 60),
          loginCount: 1,
          rphGeneratedCount: 0,
          lastLoginAt: nowIso,
          createdAt: nowIso,
        };
      }

      await setDoc(userRef, updatedProfile);
      await logAktivitiPenggunaan(
        'AKTIFKAN_KOD',
        `Mengaktifkan Kod Akses Modul ${codeSubject.toUpperCase()}: ${normalizedCode}`,
        updatedProfile.namaSekolah
      );

      return {
        success: true,
        message: `Tahniah! Kod akses modul ${codeSubject.toUpperCase()} berjaya diaktifkan dan akaun anda dibuka tanpa had.`,
        updatedProfile,
        localLicense: licState,
      };
    }

    return {
      success: true,
      message: `Tahniah! Kod akses modul ${codeSubject.toUpperCase()} sah dan aplikasi kini dibuka sepenuhnya pada peranti ini.`,
      localLicense: licState,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, codePath);
    return {
      success: false,
      message: 'Ralat semasa mengesahkan kod akses. Sila cuba sebentar lagi.',
    };
  }
}

/**
 * Admin: Generate 1 or multiple unique access codes
 */
export async function janaKodAksesAdmin(
  note: string,
  count: number = 1,
  customCode?: string,
  subject: string = 'kimia'
): Promise<string[]> {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const generatedCodes: string[] = [];
  const nowIso = new Date().toISOString();
  const targetSubj = subject.toLowerCase();
  const prefix = targetSubj === 'biologi' ? 'BIO' :
                 targetSubj === 'fizik' ? 'FIZIK' :
                 targetSubj === 'sains-f1' ? 'SAINSF1' :
                 targetSubj === 'sains' ? 'SAINS' :
                 targetSubj === 'matematik' ? 'MATH' :
                 targetSubj === 'matematik-tambahan' ? 'ADDMATH' : 'KIMIA';

  const rawNote = (note || `Lesen Individu e-RPH ${prefix}`).trim();
  // Ensure subject tag is present in note if custom code doesn't start with prefix
  const hasPrefixInNote = rawNote.toUpperCase().includes(prefix) || rawNote.toUpperCase().includes(targetSubj.toUpperCase());
  const cleanNote = (hasPrefixInNote ? rawNote : `[${prefix}] ${rawNote}`).slice(0, 280);

  for (let i = 0; i < count; i++) {
    let codeStr = '';
    if (customCode && customCode.trim() && count === 1) {
      codeStr = customCode
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9_-]/g, '');
      if (codeStr.length < 3) {
        throw new Error('Kod khas mestilah sekurang-kurangnya 3 aksara.');
      }
    } else {
      let rand = '';
      for (let j = 0; j < 6; j++) {
        rand += chars.charAt(Math.floor(Math.random() * chars.length));
      }
      codeStr = `${prefix}-${rand}`;
    }

    // Strictly include only fields permitted by firestore.rules isValidAccessCode
    const payload: AccessCodeDoc = {
      code: codeStr,
      status: 'unused',
      note: cleanNote,
      createdAt: nowIso,
    };

    try {
      await setDoc(doc(db, 'access_codes', codeStr), payload);
      generatedCodes.push(codeStr);
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.CREATE,
        `access_codes/${codeStr}`
      );
    }
  }

  return generatedCodes;
}

/**
 * Admin: Toggle code status (active/unused <-> revoked) and sync bound user's accessStatus
 */
export async function tukarStatusKodAdmin(
  codeDoc: AccessCodeDoc,
  newStatus: 'unused' | 'active' | 'revoked'
): Promise<void> {
  const codePath = `access_codes/${codeDoc.code}`;
  try {
    const { subject: _omitSubj, ...restCodeDoc } = codeDoc;
    const updatedCode: AccessCodeDoc = {
      ...restCodeDoc,
      status: newStatus,
    };
    await setDoc(doc(db, 'access_codes', codeDoc.code), updatedCode);

    // Also update the bound user's accessStatus if this code was redeemed by a user
    if (codeDoc.redeemedByUid && codeDoc.redeemedByUid !== 'local_device_user') {
      const userRef = doc(db, 'users', codeDoc.redeemedByUid);
      const userSnap = await getDoc(userRef);
      if (userSnap.exists()) {
        const { licensedSubjects: _omitLic, ...uData } = userSnap.data() as UserProfileDoc;
        await setDoc(userRef, {
          ...uData,
          accessStatus: newStatus === 'revoked' ? 'revoked' : 'active',
        });
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, codePath);
  }
}

/**
 * Admin: Delete an access code document
 */
export async function padamKodAksesAdmin(code: string): Promise<void> {
  const codePath = `access_codes/${code}`;
  try {
    await deleteDoc(doc(db, 'access_codes', code));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, codePath);
  }
}

/**
 * Admin: Directly grant or revoke access on a UserProfileDoc
 */
export async function tukarStatusAksesPenggunaAdmin(
  targetUser: UserProfileDoc,
  newAccessStatus: 'active' | 'revoked' | 'pending'
): Promise<void> {
  const userPath = `users/${targetUser.uid}`;
  try {
    await setDoc(doc(db, 'users', targetUser.uid), {
      ...targetUser,
      accessStatus: newAccessStatus,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, userPath);
  }
}

/**
 * Admin or self-healing: Reset a user's RPH generated trial count to 0
 */
export async function resetKuotaPercubaanAdmin(
  targetUser: UserProfileDoc
): Promise<void> {
  const userPath = `users/${targetUser.uid}`;
  try {
    setLocalTrialCount(targetUser.uid, 0);
    await setDoc(doc(db, 'users', targetUser.uid), {
      ...targetUser,
      rphGeneratedCount: 0,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, userPath);
  }
}

export async function kemasKiniSekolahPengguna(
  uid: string,
  namaGuru: string,
  namaSekolah: string
): Promise<void> {
  const userPath = `users/${uid}`;
  try {
    const userRef = doc(db, 'users', uid);
    const snap = await getDoc(userRef);
    if (snap.exists()) {
      const existing = snap.data() as UserProfileDoc;
      await setDoc(userRef, {
        ...existing,
        displayName: namaGuru.trim() || existing.displayName,
        namaSekolah: namaSekolah.trim() || existing.namaSekolah || '',
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, userPath);
  }
}

export async function logAktivitiPenggunaan(
  action: UsageLogDoc['action'],
  details: string,
  namaSekolahOverride?: string,
  incrementCountBy: number = 1
): Promise<number | undefined> {
  const user = auth.currentUser;

  // Always update local trial counter when JANA_RPH is triggered
  if (action === 'JANA_RPH') {
    const currentLocal = getLocalTrialCount(user?.uid);
    setLocalTrialCount(user?.uid, currentLocal + incrementCountBy);
  }

  if (!user || !user.email) {
    return action === 'JANA_RPH' ? getLocalTrialCount(null) : undefined;
  }

  const localProfil = muatProfilGuru();
  const logEntry: UsageLogDoc = {
    uid: user.uid,
    email: user.email,
    displayName: user.displayName || localProfil.namaGuru || 'Guru Kimia',
    namaSekolah: namaSekolahOverride || localProfil.namaSekolah || '',
    action,
    details: details.slice(0, 950),
    createdAt: new Date().toISOString(),
  };

  try {
    await addDoc(collection(db, 'usage_logs'), logEntry);

    if (action === 'JANA_RPH') {
      const userRef = doc(db, 'users', user.uid);
      const snap = await getDoc(userRef);
      if (snap.exists()) {
        const data = snap.data() as UserProfileDoc;
        const nextCount =
          Math.max(data.rphGeneratedCount || 0, getLocalTrialCount(user.uid) - incrementCountBy) +
          incrementCountBy;
        setLocalTrialCount(user.uid, nextCount);
        await setDoc(userRef, {
          ...data,
          rphGeneratedCount: nextCount,
          namaSekolah:
            namaSekolahOverride ||
            data.namaSekolah ||
            localProfil.namaSekolah ||
            '',
        });
        return nextCount;
      }
    }
  } catch (error) {
    console.warn('Gagal merekod log penggunaan:', error);
  }
  return undefined;
}

export async function simpanRPHKeCloud(rph: RPHData): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.email) return;

  const docId = `${user.uid}_${rph.id}`;
  const path = `rphs/${docId}`;
  const nowIso = new Date().toISOString();

  const payload: SavedRphDoc = {
    id: rph.id,
    ownerId: user.uid,
    ownerEmail: user.email,
    ownerName: rph.info.namaGuru || user.displayName || 'Guru Kimia',
    namaSekolah: rph.info.namaSekolah || 'SMK / MRSM',
    tingkatan: rph.info.tingkatan,
    kelas: rph.info.kelas,
    babTajuk: rph.babTajuk,
    skKod: rph.skKod,
    spKodList: rph.spKod.join(', '),
    modelPdpc: rph.modelPdpc,
    tarikh: rph.info.tarikh,
    rphJson: JSON.stringify(rph),
    createdAt: rph.createdAt || nowIso,
    updatedAt: nowIso,
  };

  try {
    await setDoc(doc(db, 'rphs', docId), payload);
    await logAktivitiPenggunaan(
      'SIMPAN_RPH',
      `${rph.info.tingkatan} (${rph.info.kelas}) • ${rph.babTajuk} • SP ${rph.spKod.join(', ')} [${rph.modelPdpc}]`,
      rph.info.namaSekolah
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function padamRPHDariCloud(rphId: string): Promise<void> {
  const user = auth.currentUser;
  if (!user) return;
  const docId = `${user.uid}_${rphId}`;
  const path = `rphs/${docId}`;
  try {
    await deleteDoc(doc(db, 'rphs', docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export {
  onAuthStateChanged,
  onSnapshot,
  collection,
  query,
  where,
  orderBy,
  limit,
  doc,
  getDoc,
};
export type { User };
