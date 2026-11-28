import { getFunctions, httpsCallable } from 'firebase/functions';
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
      if (!local && !process.env.REACT_APP_FIREBASE_API_KEY)
        throw Error(
          'Account access is unavailable in this build. Contact support for help.',
        );
      const cfg = local
        ? standardClient('127.0.0.1')
        : await import('../services/firebase');
      const app = cfg.app || cfg.default,
        storage = getStorage(app);
      if (local) connectStorageEmulator(storage, '127.0.0.1', 19199);
      const call = httpsCallable(cfg.fn || getFunctions(app), 'webWorkspace');
      return {
        auth: cfg.auth,
        local,
        call: async (data) => (await call(data)).data,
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
