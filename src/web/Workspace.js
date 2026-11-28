import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
} from 'firebase/auth';
import { workspace } from './workspaceService';
import Admin from './WorkspaceAdmin';

const steps = {
  driver: [
    ['Contact', 'name', 'phone'],
    ['License', 'license', 'licenseState', 'licenseExpiry'],
    ['Vehicle', 'year', 'make', 'model', 'trim', 'fuel', 'seats'],
    ['Efficiency', 'efficiency', 'energyPrice'],
    ['Preferences', 'capabilities', 'preferences'],
    [
      'Documents',
      'licenseFile',
      'insurance',
      'insuranceExpiry',
      'registration',
    ],
    ['Agreements', 'terms'],
    ['Review'],
  ],
  rider: [
    ['Contact', 'name', 'phone'],
    ['Preferences', 'preferences', 'paymentMethod'],
    ['Agreements', 'terms'],
    ['Review'],
  ],
};
const labels = {
  name: 'Full name',
  phone: 'Phone number',
  license: 'Driver license number',
  licenseState: 'Issuing state',
  licenseExpiry: 'License expiration',
  year: 'Vehicle year',
  make: 'Make',
  model: 'Model',
  trim: 'Trim',
  fuel: 'Fuel type',
  seats: 'Passenger seats (excluding driver)',
  efficiency: 'Vehicle efficiency',
  energyPrice: 'Energy price override (optional)',
  capabilities: 'Declared vehicle capabilities (optional)',
  preferences: 'Transportation preferences (optional)',
  licenseFile: 'Driver license document',
  insurance: 'Proof of insurance',
  insuranceExpiry: 'Insurance expiration',
  registration: 'Vehicle registration',
  terms: 'Accept terms and privacy policy',
  paymentMethod: 'Default simulated payment method',
};
const documents = ['licenseFile', 'insurance', 'registration'];
function Identity({ service, role, login }) {
  const [existing, setExisting] = useState(login || !service.local),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  async function submit(e) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError('');
    try {
      await (
        existing ? signInWithEmailAndPassword : createUserWithEmailAndPassword
      )(service.auth, form.get('email').trim(), form.get('password'));
    } catch (err) {
      setError(
        err.code === 'auth/email-already-in-use'
          ? 'An account already uses this email. Choose Sign in below.'
          : 'Unable to ' +
              (existing
                ? 'sign in. Check your email and password.'
                : 'register. Use a valid email and a password of at least six characters.'),
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="formcard">
      <h2>{existing ? 'Sign in' : 'Create your ' + role + ' account'}</h2>
      <form onSubmit={submit}>
        <label>
          Email
          <input autoComplete="email" name="email" type="email" required />
        </label>
        <label>
          Password
          <input
            name="password"
            type="password"
            autoComplete={existing ? 'current-password' : 'new-password'}
            minLength={existing ? 1 : 6}
            required
          />
        </label>
        {error && <p role="alert">{error}</p>}
        <button disabled={busy}>
          {busy ? 'Working…' : existing ? 'Sign in' : 'Create account'}
        </button>
      </form>
      {service.local && !login && (
        <p>
          <button className="secondary" onClick={() => setExisting(!existing)}>
            {existing ? 'Create an account' : 'Already registered? Sign in'}
          </button>
        </p>
      )}
    </div>
  );
}
function Wizard({ service, user, role }) {
  const [record, setRecord] = useState(null),
    [fields, setFields] = useState({}),
    [step, setStep] = useState(0),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(''),
    [error, setError] = useState(''),
    [reload, R] = useState(0);
  const pages = steps[role],
    last = pages.length - 1;
  useEffect(() => {
    let live = true;
    setRecord(null);
    setError('');
    service
      .call({ op: 'load', role })
      .then((r) => {
        if (live) {
          setRecord(r);
          setFields(r.fields);
          setStep(Math.min(last, r.step));
        }
      })
      .catch((e) => live && setError(e.message));
    return () => {
      live = false;
    };
  }, [service, user.uid, role, last, reload]);
  const change = (key, value) => {
    setFields((v) => ({ ...v, [key]: value }));
    setMessage('Unsaved changes');
  };
  async function save(next, submit = false) {
    setBusy(true);
    setError('');
    try {
      const r = await service.call({
        role,
        fields,
        step: next,
        op: submit ? 'submit' : 'save',
        revision: record.revision,
      });
      setRecord(r);
      setStep(next);
      setMessage(submit ? 'Submitted successfully.' : 'Progress saved.');
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function upload(key, file) {
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      change(key, await service.upload(user.uid, key, file));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  if (!record)
    return error ? (
      <>
        <p role="alert">{error}</p>
        <button onClick={() => R((v) => v + 1)}>Retry loading</button>
      </>
    ) : (
      <p role="status">Loading application…</p>
    );
  if (!['draft', 'needs_changes'].includes(record.status))
    return (
      <div className="formcard">
        <small>Application status</small>
        <h2>
          {record.status === 'submitted'
            ? 'Awaiting review'
            : record.status === 'complete'
              ? 'Registration complete'
              : record.status}
        </h2>
        <p>
          {record.status === 'submitted'
            ? 'Your documents and declared capabilities are awaiting review.'
            : user.email}
        </p>
        {role === 'rider' && service.local && (
          <Link to="/standard-ride">Open local ride simulation →</Link>
        )}
      </div>
    );
  const required = (k) =>
    !['capabilities', 'preferences', 'energyPrice', 'paymentMethod'].includes(
      k,
    );
  const missing = pages
    .flatMap((p) => p.slice(1))
    .filter((k) => required(k) && !fields[k]);
  function input(k) {
    if (k === 'terms')
      return (
        <div key={k}>
          <p>
            <Link to="/terms" target="_blank">
              Terms of use
            </Link>{' '}
            ·{' '}
            <Link to="/privacy" target="_blank">
              Privacy policy
            </Link>
          </p>
          <label>
            <input
              type="checkbox"
              required
              checked={fields.terms === '2026-11'}
              onChange={(e) => change(k, e.target.checked ? '2026-11' : '')}
            />
            {labels[k]}
          </label>
        </div>
      );
    if (documents.includes(k))
      return (
        <label key={k}>
          {labels[k]}
          {fields[k] && <span>Document uploaded</span>}
          <input
            type="file"
            disabled={busy}
            required={!fields[k]}
            accept="application/pdf,image/jpeg,image/png,image/webp"
            onChange={(e) => upload(k, e.target.files[0])}
          />
        </label>
      );
    if (k === 'paymentMethod' && !service.local)
      return (
        <p key={k}>Live payment setup is unavailable during pre-launch.</p>
      );
    const opts =
      k === 'fuel'
        ? ['Gasoline', 'Hybrid', 'Electric', 'Diesel']
        : k === 'paymentMethod'
          ? ['sim-default', 'sim-alternate']
          : null;
    const type = k.endsWith('Expiry')
      ? 'date'
      : ['year', 'seats', 'efficiency', 'energyPrice'].includes(k)
        ? 'number'
        : k === 'phone'
          ? 'tel'
          : 'text';
    return (
      <label key={k}>
        {k === 'efficiency'
          ? labels[k] + (fields.fuel === 'Electric' ? ' (miles/kWh)' : ' (MPG)')
          : labels[k]}
        {opts ? (
          <select
            required={required(k)}
            value={fields[k] || ''}
            onChange={(e) => change(k, e.target.value)}
          >
            <option value="">Choose an option</option>
            {opts.map((v) => (
              <option key={v} value={v}>
                {v === 'sim-default'
                  ? 'Simulated method A'
                  : v === 'sim-alternate'
                    ? 'Simulated method B'
                    : v}
              </option>
            ))}
          </select>
        ) : (
          <input
            type={type}
            required={required(k)}
            maxLength={350}
            value={fields[k] || ''}
            min={
              type === 'date'
                ? new Date().toISOString().slice(0, 10)
                : k === 'year'
                  ? 1900
                  : k === 'seats'
                    ? 1
                    : type === 'number'
                      ? 0.01
                      : undefined
            }
            max={
              k === 'year'
                ? new Date().getFullYear() + 1
                : k === 'seats'
                  ? 15
                  : undefined
            }
            step={['efficiency', 'energyPrice'].includes(k) ? 'any' : undefined}
            onChange={(e) => change(k, e.target.value)}
          />
        )}
      </label>
    );
  }
  return (
    <>
      <p className="muted">
        {user.email} ·{' '}
        {record.status === 'needs_changes'
          ? 'Changes requested: ' +
            (record.reason || 'Please review your application.')
          : 'Application draft'}
      </p>
      <div className="tabs" aria-label="Application steps">
        {pages.map(([name], i) => (
          <button
            key={name}
            disabled={
              busy ||
              (i > step &&
                pages
                  .slice(0, i)
                  .some((p) =>
                    p.slice(1).some((k) => required(k) && !fields[k]),
                  ))
            }
            aria-current={i === step ? 'step' : undefined}
            onClick={() => save(i)}
          >
            {i + 1}. {name}
          </button>
        ))}
      </div>
      <form
        className="formcard"
        onSubmit={(e) => {
          e.preventDefault();
          save(Math.min(last, step + 1), step === last);
        }}
      >
        <small>
          Step {step + 1} of {pages.length}
        </small>
        <h2>{pages[step][0]}</h2>
        {pages[step][0] === 'Preferences' && role === 'driver' && (
          <p>
            Declared capabilities require separate approval. Specialty services
            are closed.
          </p>
        )}
        {pages[step][0] === 'Documents' && (
          <p>Use PDF, JPEG, PNG or WebP, up to 5 MB per file.</p>
        )}
        {pages[step].slice(1).map(input)}
        {step === last && (
          <>
            <p>
              {missing.length
                ? 'Outstanding: ' + missing.map((k) => labels[k]).join(', ')
                : 'All required fields supplied.'}
            </p>
            <dl>
              {Object.entries(fields).map(([k, v]) => (
                <React.Fragment key={k}>
                  <dt>{labels[k] || k}</dt>
                  <dd>{documents.includes(k) ? 'Uploaded' : v}</dd>
                </React.Fragment>
              ))}
            </dl>
          </>
        )}
        {error && <p role="alert">{error}</p>}
        <p role="status">{message}</p>
        <div className="actions">
          <button
            type="submit"
            disabled={busy || (step === last && !!missing.length)}
          >
            {step === last ? 'Submit application' : 'Save and continue'}
          </button>
          <button
            className="secondary"
            type="button"
            disabled={busy}
            onClick={() => save(step)}
          >
            Save draft
          </button>
        </div>
      </form>
    </>
  );
}
export default function Workspace({ mode }) {
  const [service, S] = useState(null),
    [user, U] = useState(undefined),
    [access, setAccess] = useState(null),
    [error, E] = useState('');
  useEffect(() => {
    let active = true,
      stop;
    workspace()
      .then((s) => {
        if (active) {
          S(s);
          stop = onAuthStateChanged(s.auth, account => {
            if (!active) return;
            U(account);
            setAccess(null);
            if (account) s.call({ op: 'access' }).then(value => {
              if (active && s.auth.currentUser?.uid === account.uid) setAccess(value);
            }).catch(err => { if (active && s.auth.currentUser?.uid === account.uid) E(err.message); });
          });
        }
      })
      .catch((e) => active && E(e.message));
    return () => {
      active = false;
      stop?.();
    };
  }, []);
  const admin = mode.startsWith('admin'),
    login = mode === 'login',
    role = mode.startsWith('driver') ? 'driver' : 'rider';
  return (
    <section className="workspace">
      <div className="row">
        <h1>
          {admin
            ? 'Operations'
            : login
              ? 'Your account'
              : role === 'driver'
                ? 'Driver application'
                : 'Rider registration'}
        </h1>
        {user && (
          <button className="secondary" onClick={() => signOut(service.auth)}>
            Sign out
          </button>
        )}
      </div>
      {error ? (
        <p role="alert">
          {error} <Link to="/support">Support</Link>
        </p>
      ) : user === undefined ? (
        <p role="status">Loading account…</p>
      ) : !user ? (
        <Identity service={service} role={role} login={login || admin} />
      ) : admin ? (
        access === null ? <p role="status">Loading permissions…</p> :
          access.admin ? <Admin service={service} canDesignate={access.canDesignate} /> : <p>Administrator access required.</p>
      ) : login ? (
        <div className="actions">
          <Link className="btn" to="/rider-onboarding">
            Rider profile
          </Link>
          <Link className="btn alt" to="/driver-onboarding">
            Driver application
          </Link>

          {access?.admin && <Link to="/admin">Operations</Link>}
        </div>
      ) : (
        <Wizard user={user} service={service} role={role} />
      )}
    </section>
  );
}
