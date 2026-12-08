import { initializeApp, getApps } from 'firebase/app';
import {
  browserLocalPersistence,
  getAuth,
  GoogleAuthProvider,
  setPersistence,
  signInWithPopup,
  type User,
} from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';

const firebaseConfig = {
  apiKey: 'AIzaSyDQVKA2SsCtskFjmNBoA3R-9IqbhQdVJn8',
  authDomain: 'shaped-span-v4cnq.firebaseapp.com',
  projectId: 'shaped-span-v4cnq',
  storageBucket: 'shaped-span-v4cnq.firebasestorage.app',
  messagingSenderId: '130099917990',
  appId: '1:130099917990:web:2fcbe52d1d6164473e3067',
};

const app = getApps().length > 0 ? getApps()[0] : initializeApp(firebaseConfig);

export const studioAuth = getAuth(app);
setPersistence(studioAuth, browserLocalPersistence).catch(() => {});

export const studioGoogleProvider = new GoogleAuthProvider();
studioGoogleProvider.setCustomParameters({ prompt: 'select_account' });

export const studioDb = getFirestore(
  app,
  'ai-studio-siddharthsakhare-5ae02651-85c5-4bc2-ac85-3aa2391800f3'
);

export const STUDIO_OWNER_EMAIL = 'siddharthsakhar@gmail.com';

export function isVerifiedStudioOwner(user: User | null): boolean {
  if (!user) return false;
  return Boolean(
    user.emailVerified &&
      user.email &&
      user.email.toLowerCase() === STUDIO_OWNER_EMAIL.toLowerCase()
  );
}

/**
 * Always uses signInWithPopup (never signInWithRedirect, which fails in
 * storage-partitioned mobile/PWA browsers with "missing initial state").
 */
export async function signInOwnerWithGoogle(): Promise<User> {
  const cred = await signInWithPopup(studioAuth, studioGoogleProvider);
  return cred.user;
}

export const REQUIRED_FIRESTORE_RULES = `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    function isOwner() {
      return request.auth != null
        && request.auth.token.email_verified == true
        && request.auth.token.email == "siddharthsakhar@gmail.com";
    }

    match /daily_entries/{date} {
      allow read, write: if isOwner();
    }
    match /lifeos_workspaces/{docId} {
      allow read, write: if isOwner();
    }
    match /video_orders/{orderId} {
      allow create: if true;
      allow read, update, delete: if isOwner();
    }
    match /video_payments/{paymentId} {
      allow create: if true;
      allow read, update, delete: if isOwner();
    }
    match /portfolio_videos/{videoId} {
      allow read: if true;
      allow write: if isOwner();
    }
    match /site_analytics_visits/{visitId} {
      allow create: if true;
      allow read, update, delete: if isOwner();
    }
    match /web_orders/{orderId} {
      allow create: if true;
      allow read, update, delete: if isOwner();
    }
    match /web_payments/{paymentId} {
      allow create: if true;
      allow read, update, delete: if isOwner();
    }
    match /web_projects/{projectId} {
      allow read: if true;
      allow write: if isOwner();
    }
    match /web_analytics_visits/{visitId} {
      allow create: if true;
      allow read, update, delete: if isOwner();
    }
  }
}`;
