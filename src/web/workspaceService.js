import { initializeApp, getApps } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFunctions, httpsCallable } from 'firebase/functions';
import { getFirestore, collection, query, where, limit, onSnapshot } from 'firebase/firestore';
import {
  getStorage,
  connectStorageEmulator,
  ref,
  uploadBytes,
  getBlob,
} from 'firebase/storage';
import { standardClient } from '../standard/standardClient';
let pending;
export function workspace() {
  if (!pending)
    pending = (async () => {
      const local = process.env.REACT_APP_STANDARD_DEMO === '1';
      let cfg;
      if (local) {
        cfg = standardClient('127.0.0.1');
      } else {
        const settings = {
          apiKey: process.env.REACT_APP_FIREBASE_API_KEY,
          projectId: process.env.REACT_APP_FIREBASE_PROJECT_ID,
          authDomain: process.env.REACT_APP_FIREBASE_AUTH_DOMAIN,
          storageBucket: process.env.REACT_APP_FIREBASE_STORAGE_BUCKET,
          appId: process.env.REACT_APP_FIREBASE_APP_ID,
        };
        if (settings.projectId !== 'ryde-9d4bf') throw Error('Unexpected Firebase project.');
        const app = getApps().find(candidate => candidate.name === 'anyryde-test-login') ||
          initializeApp(settings, 'anyryde-test-login');
        cfg = { app, auth: getAuth(app) };
      }
      const app = cfg.app,
        storage = getStorage(app);
      if (local) connectStorageEmulator(storage, '127.0.0.1', 19199);
      const call = httpsCallable(cfg.fn || getFunctions(app), 'webWorkspace');
      const communication = httpsCallable(cfg.fn || getFunctions(app), 'adminCommunications');
      const stripe = httpsCallable(cfg.fn || getFunctions(app), 'stripeTest');
      const foundingInterest = httpsCallable(cfg.fn || getFunctions(app), 'foundingDriverInterest');
      return {
        auth: cfg.auth,
        local,
        call: async (data) => (await call(data)).data,
        communication: async data => (await communication(data)).data,
        stripe: async data => (await stripe(data)).data,
        foundingInterest: async data => (await foundingInterest(data)).data,
        subscribePresence: (onData, onError) => onSnapshot(
          query(collection(getFirestore(app), 'opsDriverPresence'), where('online', '==', true), limit(200)),
          snapshot => onData(snapshot.docs.map(doc => ({ uid: doc.id, ...doc.data(),
            updatedAt: doc.get('updatedAt')?.toMillis?.() || null }))),
          onError,
        ),
        upload: async (uid, key, file) => {
          const ext = {
            'application/pdf': 'pdf',
            'image/png': 'png',
            'image/jpeg': 'jpg',
            'image/webp': 'webp',
          }[file.type];
          if (!ext || !file.size || file.size > 5242880)
            throw Error('Choose a PDF, JPEG, PNG or WebP file up to 5 MB.');
          const path =
            'drivers/' +
            uid +
            '/documents/' +
            key +
            '-' +
            crypto.randomUUID() +
            '.' +
            ext;
          await uploadBytes(ref(storage, path), file, {
            contentType: file.type,
          });
          return path;
        },
        download: async (path) =>
          URL.createObjectURL(await getBlob(ref(storage, path), 5242880)),
      };
    })();
  return pending;
}
