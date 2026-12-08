import { initializeApp, getApps } from 'firebase/app';
import { getAuth, GoogleAuthProvider, type User } from 'firebase/auth';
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
