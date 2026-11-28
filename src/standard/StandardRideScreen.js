import React, { useState, useEffect, useRef } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { standardClient } from './standardClient';
import {
  Panel,
  Label,
  Action,
  Field,
  host,
  pendingStore,
} from './standardControls';

const money = (c) => '$' + (c / 100).toFixed(2);
const key = () =>
  Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
export default function StandardRideScreen({
  driver = new URLSearchParams(window.location.search).get('role') === 'driver',
}) {
  const client = standardClient(host),
    role = driver ? 'driver' : 'rider';
  const [uid, user] = useState(''),
    [rides, setRides] = useState([]),
    [offers, setOffers] = useState([]),
    [message, notify] = useState('');
  const [pickup, P] = useState('Downtown Bakersfield'),
    [dropoff, D] = useState('River Walk'),
    [miles, M] = useState('8'),
    [minutes, T] = useState('20'),
    [method, select] = useState('sim-default');
  const [pickupLat, PL] = useState('35.3733'),
    [pickupLng, PN] = useState('-119.0187');
  const [bid, B] = useState('18.00'),
    [eff, E] = useState(''),
    [price, F] = useState(''),
    [estimate, Q] = useState(null),
    [ledger, L] = useState(null);
  const [lat, Y] = useState('35.37'),
    [lng, X] = useState('-119.02');
  useEffect(()=>onAuthStateChanged(client.auth,account=>user(account?.uid||'')), [client.auth]);
  const retry = useRef(null),
    busy = useRef(false),
    requestId = useRef(key());
  useEffect(
    () =>
      uid
        ? client.watch(
            role,
            uid,
            (kind, rows) => (kind === 'offers' ? setOffers : setRides)(rows),
            (e) => notify(e.message)
          )
        : undefined,
    [client, role, uid]
  );
  useEffect(
    () =>
      uid && !driver
        ? client.defaultMethod(uid, select, (e) => notify(e.message))
        : undefined,
    [uid, driver, client]
  );
  useEffect(() => {
    if (!uid) return;
    let active = true;
    pendingStore
      .get(uid)
      .then((value) => {
        if (active && value) {
          retry.current = JSON.parse(value);
          notify('An interrupted request can be retried.');
        }
      })
      .catch((e) => notify(e.message));
    return () => {
      active = false;
    };
  }, [uid]);
  const trip = [...rides].sort(
    (a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0)
  )[0];
  useEffect(() => {
    L(null);
    if (trip?.status === 'completed')
      return client.ledger(role, trip.id, L, (e) => notify(e.message));
  }, [client, role, trip?.id, trip?.status]);
  async function send(operation, rideId, extra = {}, previous) {
    if (busy.current) return;
    if (retry.current && !previous) {
      notify('Retry the outstanding request first.');
      return;
    }
    busy.current = true;
    const payload = previous || { operation, rideId, key: key(), ...extra };
    retry.current = payload;
    try {
      await pendingStore.set(uid, JSON.stringify(payload));
      const r = await client.send(payload);
      await pendingStore.remove(uid);
      retry.current = null;
      if (r.quote) Q({ ...r.quote, id: r.estimateId, rideId });
      notify(operation + ' confirmed');
      if (operation === 'create') requestId.current = key();
    } catch (e) {
      if (
        [
          'functions/invalid-argument',
          'functions/permission-denied',
          'functions/already-exists',
          'functions/failed-precondition',
          'functions/not-found',
        ].includes(e.code)
      ) {
        retry.current = null;
        await pendingStore.remove(uid);
      }
      notify(e.message);
    } finally {
      busy.current = false;
    }
  }
  const action = (title, fn) => (
    <Action key={title} title={title} onPress={fn} />
  );
  const field = (label, value, onChange) => (
    <Field label={label} value={value} onChange={onChange} />
  );
  const overrides = {};
  if (eff !== '') overrides.efficiency = Number(eff);
  if (price !== '') overrides.price = Number(price);
  const cents = /^\d+(\.\d{1,2})?$/.test(bid)
    ? Math.round(Number(bid) * 100)
    : 0;
  return (
    <Panel>
      <Label>Standard rides · local simulation</Label>
      {!uid && (
        <a href={driver ? '?role=rider' : '?role=driver'}>
          {driver ? 'Open rider view' : 'Open driver view'}
        </a>
      )}
      {!uid &&
        (driver ? ['driver-a', 'driver-b'] : ['rider']).map((name) =>
          action('Sign in as ' + name, async () => {
            try {
              const r = await client.login(name);
              user(r.user.uid);
            } catch (e) {
              notify(e.message);
            }
          })
        )}
      {uid &&
        !driver &&
        (!trip ||
          ['completed', 'cancelled', 'expired'].includes(trip.status)) && (
          <Panel>
            {field('Pickup', pickup, P)}
            {field('Destination', dropoff, D)}
            {field('Pickup latitude', pickupLat, PL)}
            {field('Pickup longitude', pickupLng, PN)}
            {field('Passenger miles', miles, M)}
            {field('Passenger minutes', minutes, T)}
            {action('Payment method: ' + method, () =>
              select(method === 'sim-default' ? 'sim-alternate' : 'sim-default')
            )}
            {action('Save as default', () =>
              send('saveDefault', requestId.current, { paymentMethod: method })
            )}
            {action('Request ride', () =>
              send('create', requestId.current, {
                pickup,
                dropoff,
                pickupPoint: {
                  latitude: Number(pickupLat),
                  longitude: Number(pickupLng),
                },
                passengerMiles: Number(miles),
                tripMinutes: Number(minutes),
                paymentMethod: method,
              })
            )}
          </Panel>
        )}
      {uid &&
        driver &&
        offers.map((o) => (
          <Panel key={o.id}>
            <Label>
              {o.passengerMiles} passenger miles · {o.tripMinutes} minutes
            </Label>
            {o.submittedCents != null && (
              <Label>Stored bid {money(o.submittedCents)}</Label>
            )}
            {field('Your bid in dollars', bid, B)}
            {field('Efficiency override (miles per gallon or kWh)', eff, E)}
            {field('Energy price override ($ per unit)', price, F)}
            {action('Estimate costs', () =>
              send('quote', o.id, { cents, overrides })
            )}
            {estimate?.rideId === o.id &&
              estimate.driverFareCents === cents &&
              action('Submit bid ' + bid, () =>
                send('bid', o.id, {
                  cents,
                  overrides,
                  expectedRevision: o.revision || 0,
                  confirmEstimate: estimate.id,
                })
              )}
            {action('Withdraw bid', () => send('withdraw', o.id))}
          </Panel>
        ))}
      {estimate && (
        <Label>
          Estimated before taxes: {money(estimate.estimatedNetCents)} ·{' '}
          {money(estimate.estimatedHourlyCents)}/hour. {estimate.pickupMiles}{' '}
          approach ({estimate.approachSource}) + {estimate.passengerMiles}{' '}
          passenger = {estimate.miles} miles · {estimate.minutes} minutes.
          Energy {money(estimate.energyCents)}, wear {money(estimate.wearCents)}
          , deduction {money(estimate.deductionCents)}. {estimate.efficiency}{' '}
          miles/{estimate.unit} ({estimate.efficiencySource}), {estimate.price}{' '}
          dollars/{estimate.unit} ({estimate.priceSource}). Excludes{' '}
          {estimate.excludes}.
        </Label>
      )}
      {trip && (
        <Panel>
          <Label>
            {trip.pickup} → {trip.dropoff} · {trip.status}
          </Label>
          {trip.acceptedBid && (
            <Label>
              Awarded to {trip.driverId} · driver fare{' '}
              {money(trip.acceptedBid.quote.driverFareCents)}, rider fee{' '}
              {money(trip.acceptedBid.quote.riderFeeCents)}, additional charges{' '}
              {money(trip.acceptedBid.quote.additionalChargesCents)} · rider
              total {money(trip.acceptedBid.quote.totalCents)}
            </Label>
          )}
          {trip.location && (
            <Label>
              Driver location {trip.location.latitude},{' '}
              {trip.location.longitude}
            </Label>
          )}
          {!driver &&
            trip.status === 'bidding' &&
            action('Use alternate simulated method', () =>
              send('changeMethod', trip.id, { paymentMethod: 'sim-alternate' })
            )}
          {!driver &&
            trip.status === 'bidding' &&
            trip.expiresAt <= Date.now() &&
            action('Close expired request', () => send('expire', trip.id))}
          {!driver &&
            trip.status === 'bidding' &&
            Object.values(trip.bids).map((b) =>
              action(
                b.driverId +
                  ' · ' +
                  money(b.quote.totalCents) +
                  ' total (fare ' +
                  money(b.quote.driverFareCents) +
                  ', fees $0)',
                () =>
                  send('accept', trip.id, {
                    driverId: b.driverId,
                    revision: b.revision,
                  })
              )
            )}
          {driver &&
            !['completed', 'cancelled', 'expired'].includes(trip.status) && (
              <Panel>
                {field('Latitude', lat, Y)}
                {field('Longitude', lng, X)}
                {action('Share location', () =>
                  send('location', trip.id, {
                    latitude: Number(lat),
                    longitude: Number(lng),
                  })
                )}
                {action('Advance trip', () =>
                  send(
                    {
                      awarded: 'en_route',
                      en_route: 'arrived',
                      arrived: 'in_progress',
                      in_progress: 'completed',
                    }[trip.status],
                    trip.id
                  )
                )}
              </Panel>
            )}
          {!['completed', 'cancelled', 'expired'].includes(trip.status) &&
            action('Cancel ride', () => send('cancel', trip.id))}
          {ledger && (
            <Label>
              {driver ? 'Driver earnings' : 'Rider receipt'} · simulated ·{' '}
              {money(ledger.amountCents)}
            </Label>
          )}
        </Panel>
      )}
      <Label>{message}</Label>
      {retry.current &&
        action('Retry same request', () =>
          send(retry.current.operation, retry.current.rideId, {}, retry.current)
        )}
    </Panel>
  );
}
