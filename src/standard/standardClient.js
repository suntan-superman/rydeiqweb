import { initializeApp, getApps } from 'firebase/app';
import {
  getAuth,
  connectAuthEmulator,
  signInWithEmailAndPassword,
} from 'firebase/auth';
import {
  getFunctions,
  connectFunctionsEmulator,
  httpsCallable,
} from 'firebase/functions';
import {
  getFirestore,
  connectFirestoreEmulator,
  collection,
  query,
  where,
  onSnapshot,
  doc,
} from 'firebase/firestore';

const projectId = 'demo-anyryde-ar02';
let services;
export function standardClient(host) {
  if (services) return services;
  const app =
    getApps().find((a) => a.name === projectId) ||
    initializeApp(
      {
        projectId,
        apiKey: 'demo-anyryde',
        appId: '1:1:web:demo',
        storageBucket: projectId + '.appspot.com',
      },
      projectId,
    );
  const auth = getAuth(app),
    db = getFirestore(app),
    fn = getFunctions(app);
  connectAuthEmulator(auth, 'http://' + host + ':19099', {
    disableWarnings: true,
  });
  connectFirestoreEmulator(db, host, 18280);
  connectFunctionsEmulator(fn, host, 15001);
  const call = httpsCallable(fn, 'standardRide');
  services = {
    app,
    auth,
    fn,
    login: (name) =>
      signInWithEmailAndPassword(
        auth,
        name + '@example.test',
        process.env.REACT_APP_FIXTURE_PASSWORD || window.prompt('Enter the local fixture password') || '',
      ),
    send: async (payload) => (await call(payload)).data,
    watch: (role, uid, receive, error) => {
      const listen = (q, kind) =>
        onSnapshot(
          q,
          (s) =>
            receive(
              kind,
              s.docs.map((d) => ({ id: d.id, ...d.data() })),
            ),
          error,
        );
      const stop = [
        listen(
          query(
            collection(db, 'rideRequests'),
            where(role === 'rider' ? 'riderId' : 'driverId', '==', uid),
          ),
          'rides',
        ),
      ];
      if (role === 'driver')
        stop.push(
          listen(collection(db, 'driverDiscovery', uid, 'offers'), 'offers'),
        );
      return () => stop.forEach((f) => f());
    },
    defaultMethod: (uid, receive, error) =>
      onSnapshot(
        doc(db, 'paymentPreferences', uid),
        (s) => receive(s.data()?.defaultMethod || 'sim-default'),
        error,
      ),
    ledger: (role, id, receive, error) =>
      onSnapshot(
        doc(db, role === 'rider' ? 'payments' : 'earnings', id),
        (s) => receive(s.data()),
        error,
      ),
  };
  return services;
}
