import React, { useEffect, useMemo, useRef, useState } from 'react';
import DriverConversation from './DriverConversation';
import {pacific} from './AdminDisplay';
import './liveOperations.css';

const BAKERSFIELD = { lat: 35.3733, lng: -119.0187 };
const STALE_MS = 120000;
const LIGHT_MAP_STYLE = [{ featureType: 'poi.business', stylers: [{ visibility: 'off' }] }];
const DARK_MAP_STYLE = [
  ...LIGHT_MAP_STYLE,
  { elementType: 'geometry', stylers: [{ color: '#243b3e' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#d9e8e4' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#14282a' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#5c7779' }] },
  { featureType: 'road.highway', elementType: 'geometry', stylers: [{ color: '#8b8e78' }] },
  { featureType: 'road', elementType: 'labels.text.fill', stylers: [{ color: '#eaf5f2' }] },
  { featureType: 'poi', elementType: 'geometry', stylers: [{ color: '#2c4947' }] },
  { featureType: 'poi', elementType: 'labels.text.fill', stylers: [{ color: '#d5e6d9' }] },
  { featureType: 'poi.park', elementType: 'geometry', stylers: [{ color: '#28564a' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#21617a' }] },
  { featureType: 'water', elementType: 'labels.text.fill', stylers: [{ color: '#d4ecf4' }] },
];
let mapsPromise;
function loadMaps(key) {
  if (!key) return Promise.reject(Error('A browser Google Maps key is required.'));
  if (!mapsPromise) mapsPromise = new Promise((resolve, reject) => {
    if (window.google?.maps) return resolve(window.google.maps);
    const script = document.createElement('script');
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}`;
    script.async = true;
    script.onload = () => window.google?.maps ? resolve(window.google.maps) : reject(Error('Google Maps did not load.'));
    script.onerror = () => reject(Error('Google Maps could not load. Check the browser key restrictions and Maps JavaScript API.'));
    document.head.appendChild(script);
  });
  return mapsPromise;
}
function carIcon(color, heading = 0) {
  const shape = `<svg xmlns="http://www.w3.org/2000/svg" width="42" height="42" viewBox="0 0 42 42"><g transform="rotate(${heading} 21 21)"><path d="M13 9 17 5h8l4 4 3 16-3 6H13l-3-6z" fill="${color}" stroke="#172d2c" stroke-width="2"/><path d="M15 13h12l2 8H13z" fill="#fff" opacity=".88"/><circle cx="15" cy="27" r="2" fill="#172d2c"/><circle cx="27" cy="27" r="2" fill="#172d2c"/></g></svg>`;
  return { url: `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(shape)}`, scaledSize: new window.google.maps.Size(42, 42), anchor: new window.google.maps.Point(21, 21) };
}
const statusOf = (driver, now) => !driver.updatedAt || now - driver.updatedAt > STALE_MS ? 'stale' : driver.rideId ? 'active' : 'available';
const label = value => String(value || 'Not recorded').replace(/[_-]/g, ' ').replace(/\b\w/g, letter => letter.toUpperCase());
const when = value => value ? new Date(value).toLocaleString() : 'Unknown';
const age = (value, now) => {
  if (!value) return 'No location reported';
  const seconds = Math.max(0, Math.floor((now - value) / 1000));
  if (seconds < 60) return 'Just now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  return `${Math.floor(seconds / 3600)} hr ago`;
};
const phone = value => {
  const digits = String(value || '').replace(/\D/g, '');
  if (digits.length === 10) return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
  if (digits.length === 11 && digits.startsWith('1')) return `+1 (${digits.slice(1, 4)}) ${digits.slice(4, 7)}-${digits.slice(7)}`;
  return value || 'Phone unavailable';
};

export default function LiveOperations({ service, navigate }) {
  const key = process.env.REACT_APP_GOOGLE_MAPS_API_KEY;
  const host = useRef(null), map = useRef(null), markers = useRef(new Map()), fitted = useRef(false), panel = useRef(null);
  const [drivers, setDrivers] = useState([]), [selected, setSelected] = useState(null), [details, setDetails] = useState(null);
  const [mapError, setMapError] = useState(''), [dataError, setDataError] = useState(''), [search, setSearch] = useState(''), [filter, setFilter] = useState('all');
  const [expanded, setExpanded] = useState(false), [now, setNow] = useState(Date.now());
  const [mapReady, setMapReady] = useState(false);
  const [reservationAlerts,setReservationAlerts]=useState([]),[selectedReservation,setSelectedReservation]=useState(null);
  const [replacementReason,setReplacementReason]=useState(''),[replacementStatus,setReplacementStatus]=useState('');
  const [overlay,setOverlay]=useState(''),[driverTab,setDriverTab]=useState('Overview');
  const [vehicleOptions,setVehicleOptions]=useState(null),[overlayError,setOverlayError]=useState('');
  const [theme, setTheme] = useState(document.documentElement.dataset.theme || 'light');
  const themeRef = useRef(theme);
  themeRef.current = theme;
  useEffect(() => {
    const observer = new MutationObserver(() => setTheme(document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] });
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!host.current || !window.ResizeObserver) return;
    const observer = new ResizeObserver(() => { if (map.current) window.google?.maps?.event.trigger(map.current, 'resize'); });
    observer.observe(host.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    let active = true;
    const markerStore = markers.current;
    loadMaps(key).then(maps => {
      if (!active) return;
      map.current = new maps.Map(host.current, { center: BAKERSFIELD, zoom: 11, mapTypeControl: false, streetViewControl: false,
        fullscreenControl: false, styles: themeRef.current === 'dark' ? DARK_MAP_STYLE : LIGHT_MAP_STYLE });
      setMapReady(true);
    }).catch(e => active && setMapError(e.message));
    return () => { active = false; markerStore.forEach(marker => marker.setMap(null)); markerStore.clear(); map.current = null; };
  }, [key]);
  useEffect(() => { if (map.current) map.current.setOptions({ styles: theme === 'dark' ? DARK_MAP_STYLE : LIGHT_MAP_STYLE }); }, [theme]);
  useEffect(() => {
    const stop = service.subscribePresence(setDrivers, e => setDataError(e.message));
    const timer = setInterval(() => setNow(Date.now()), 15000);
    return () => { stop(); clearInterval(timer); };
  }, [service]);
  useEffect(()=>{
    let active=true;
    const refresh=()=>service.call({op:'operationsReservationAlerts'})
      .then(value=>{if(active)setReservationAlerts(value);})
      .catch(error=>{if(active)setDataError(error.message);});
    refresh();const timer=setInterval(refresh,60000);
    return()=>{active=false;clearInterval(timer);};
  },[service]);
  useEffect(() => {
    if (!selected) { setDetails(null); return; }
    setOverlay('');setDriverTab('Overview');setVehicleOptions(null);
    let active = true;
    service.call({ op: 'operationsLiveDetail', uid: selected }).then(value => { if (active) setDetails(value); }).catch(e => { if (active) setDataError(e.message); });
    return () => { active = false; };
  }, [service, selected]);
  useEffect(()=>{if(!selected||!['vehicles','details'].includes(overlay))return;
    let active=true;service.call({op:'operationsVehicleOptions',uid:selected})
      .then(value=>{if(active){setVehicleOptions(value);setOverlayError('');}})
      .catch(error=>{if(active)setOverlayError(error.message);});
    return()=>{active=false;};
  },[service,selected,overlay]);
  const counts = useMemo(() => ({ online: drivers.length, active: drivers.filter(d => statusOf(d, now) === 'active').length,
    available: drivers.filter(d => statusOf(d, now) === 'available').length, stale: drivers.filter(d => statusOf(d, now) === 'stale').length }), [drivers, now]);
  const shown = useMemo(() => drivers.filter(d => (filter === 'all' || statusOf(d, now) === filter) &&
    (!search || [d.uid, d.driverName, d.vehicleLabel].some(value => String(value || '').toLowerCase().includes(search.toLowerCase())))), [drivers, filter, search, now]);
  const withoutLocation = shown.filter(driver => !Number.isFinite(driver.latitude) || !Number.isFinite(driver.longitude));
  useEffect(() => {
    if (!map.current || !window.google?.maps) return;
    const visible = new Set(shown.map(d => d.uid));
    markers.current.forEach((marker, uid) => { if (!visible.has(uid)) { marker.setMap(null); markers.current.delete(uid); } });
    shown.forEach(driver => {
      if (!Number.isFinite(driver.latitude) || !Number.isFinite(driver.longitude)) return;
      const state = statusOf(driver, now), color = state === 'active' ? '#229c6c' : state === 'available' ? '#f2c94c' : '#929b9b';
      const icon = carIcon(color, Number.isFinite(driver.heading) ? driver.heading : 0);
      const point = { lat: driver.latitude, lng: driver.longitude };
      let marker = markers.current.get(driver.uid);
      if (!marker) {
        marker = new window.google.maps.Marker({ map: map.current, position: point, icon, title: driver.driverName || driver.vehicleLabel || 'Driver' });
        marker.addListener('click', () => setSelected(driver.uid));
        markers.current.set(driver.uid, marker);
      } else marker.setOptions({ position: point, icon, title: driver.driverName || driver.vehicleLabel || 'Driver' });
    });
    if (!fitted.current && shown.some(driver => Number.isFinite(driver.latitude) && Number.isFinite(driver.longitude))) {
      fitted.current = true;
      const points = shown.filter(driver => Number.isFinite(driver.latitude) && Number.isFinite(driver.longitude));
      if (points.length === 1) { map.current.setCenter({ lat: points[0].latitude, lng: points[0].longitude }); map.current.setZoom(13); }
      else { const bounds = new window.google.maps.LatLngBounds(); points.forEach(driver => bounds.extend({ lat: driver.latitude, lng: driver.longitude })); map.current.fitBounds(bounds, 60); }
    }
  }, [shown, now, mapReady]);
  function fit() {
    if (!map.current || !window.google?.maps) return;
    const points = shown.filter(d => Number.isFinite(d.latitude) && Number.isFinite(d.longitude));
    if (!points.length) { map.current.setCenter(BAKERSFIELD); map.current.setZoom(11); return; }
    if (points.length === 1) { map.current.setCenter({ lat: points[0].latitude, lng: points[0].longitude }); map.current.setZoom(13); }
    else { const bounds = new window.google.maps.LatLngBounds(); points.forEach(d => bounds.extend({ lat: d.latitude, lng: d.longitude })); map.current.fitBounds(bounds, 60); }
  }
  async function toggleFull() {
    if (document.fullscreenElement) await document.exitFullscreen();
    else if (panel.current.requestFullscreen) {
      try { await panel.current.requestFullscreen(); } catch { setExpanded(value => !value); }
    } else setExpanded(value => !value);
    setTimeout(() => window.google?.maps?.event.trigger(map.current, 'resize'), 50);
  }
  useEffect(() => {
    const onChange = () => setExpanded(!!document.fullscreenElement);
    const onKey = event => { if (event.key === 'Escape' && expanded && !document.fullscreenElement) setExpanded(false); };
    document.addEventListener('fullscreenchange', onChange);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('fullscreenchange', onChange); document.removeEventListener('keydown', onKey); };
  }, [expanded]);
  return <div className={`ops-live ${expanded ? 'ops-live-expanded' : ''}`} ref={panel}>
    <div className="ops-live-toolbar"><div><h2>Live Operations</h2><p>Driver positions update while their app is open and online.</p></div><button onClick={toggleFull}>{expanded ? 'Exit full screen' : 'Full screen'}</button></div>
    <div className="ops-live-stats">{Object.entries(counts).map(([name, value]) => <div key={name}><strong>{value}</strong><span>{name === 'online' ? 'Online reporting' : name === 'active' ? 'On a ride' : name === 'stale' ? 'Stale location' : 'Available'}</span></div>)}</div>
    {reservationAlerts.some(item=>item.status!=='ready')&&<div className="ops-content-panel" role="status">
      <strong>Upcoming reservations needing attention</strong>
      {reservationAlerts.filter(item=>item.status!=='ready').map(item=><button key={item.id}
        onClick={()=>setSelectedReservation(item)}>{item.rider} · {pacific(item.pickupAtMs)} · {item.reasons.join(' ')||item.status.replaceAll('_',' ')}</button>)}
    </div>}
    {selectedReservation&&<div className="ops-content-panel"><button onClick={()=>setSelectedReservation(null)}>Close reservation</button>
      <h3>{selectedReservation.rider} · {pacific(selectedReservation.pickupAtMs)}</h3>
      <p>{selectedReservation.pickup} → {selectedReservation.destination}</p>
      <p>Driver: {selectedReservation.driver} · Payment: {selectedReservation.paymentReadiness.replaceAll('_',' ')} · Reconfirmation: {selectedReservation.driverReconfirmation.replaceAll('_',' ')}</p>
      {selectedReservation.reasons.map(reason=><p key={reason}>{reason}</p>)}
      {selectedReservation.unavailable?.map(reason=><p key={reason}>{reason}</p>)}
      <button onClick={()=>{setSelected(selectedReservation.driverId);setSelectedReservation(null);}}>Driver info and messaging</button>
      <label>Replacement reason<input value={replacementReason} onChange={event=>setReplacementReason(event.target.value)}
        placeholder="Why is another driver needed?"/></label>
      <button disabled={replacementReason.trim().length<5} onClick={async()=>{
        try { const result=await service.call({op:'operationsStartReplacement',rideId:selectedReservation.id,
          reason:replacementReason.trim()});
          setReplacementStatus(result.count?`${result.count} eligible replacement drivers invited.`:
            'No eligible replacement driver was found. Contact the passenger or cancel the reservation.');
        } catch(error){setReplacementStatus(error.message);}
      }}>Request replacement offers</button>
      {replacementStatus&&<p role="status">{replacementStatus}</p>}
    </div>}
    <div className="ops-live-controls"><input aria-label="Search drivers" placeholder="Search driver or vehicle" value={search} onChange={event => setSearch(event.target.value)} />
      <select aria-label="Driver status" value={filter} onChange={event => setFilter(event.target.value)}><option value="all">All online</option><option value="available">Available</option><option value="active">On a ride</option><option value="stale">Stale location</option></select>
      <button onClick={fit}>Fit drivers</button><button onClick={() => { map.current?.setCenter(BAKERSFIELD); map.current?.setZoom(11); }}>Bakersfield</button></div>
    {mapError && <p role="alert" className="ops-live-error">Map: {mapError}</p>}
    {dataError && <p role="alert" className="ops-live-error">Driver updates: {dataError}</p>}
    <div className="ops-live-body"><div ref={host} className="ops-live-map" role="region" aria-label="Driver operations map" />
      {withoutLocation.length > 0 && <div className="ops-live-unlocated"><strong>Online, location pending</strong>
        {withoutLocation.map(driver => <button key={driver.uid} onClick={() => setSelected(driver.uid)}>{driver.driverName || driver.vehicleLabel || 'Driver'} · View status</button>)}
      </div>}
      {selected && <aside className="ops-live-detail"><button className="ops-live-close" onClick={() => setSelected(null)} aria-label="Close driver details">×</button>
        {details?.uid === selected ? <><div className="ops-live-person">{details.photo ? <img alt="Driver" src={details.photo} /> : <div className="ops-live-avatar">{details.name?.slice(0, 1) || 'D'}</div>}<div><h3>{details.name || 'Driver'}</h3><p>{phone(details.phone)}</p></div></div>
          <div className="ops-live-links"><button onClick={() => setOverlay('messages')}>Message</button>
            <button onClick={() => setOverlay('details')}>Driver Info</button>
            <button onClick={() => setOverlay('vehicles')}>Vehicle(s)</button></div>
          {!overlay&&<><dl><dt>Application</dt><dd>{label(details.applicationStatus)}</dd><dt>Eligibility</dt><dd>{details.eligible ? 'Verified' : 'Not verified'}</dd><dt>Operational status</dt><dd>{label(statusOf(drivers.find(d => d.uid === selected) || {}, now))}</dd><dt>Last location</dt><dd>{drivers.find(d => d.uid === selected)?.updatedAt ? `${when(drivers.find(d => d.uid === selected).updatedAt)} · ${age(drivers.find(d => d.uid === selected).updatedAt, now)}` : 'Not yet reported'}</dd></dl>
          <h4>Vehicle</h4><p>{[details.vehicle.year, details.vehicle.make, details.vehicle.model].filter(Boolean).join(' ') || details.vehicle.label || 'Vehicle unavailable'}</p>
          {details.testVehicleOverride && <p>Administrator test override active for this vehicle. Credential records retain their original status.</p>}
          <dl><dt>Plate</dt><dd>{[details.vehicle.plate, details.vehicle.state].filter(Boolean).join(' · ') || 'Unavailable'}</dd><dt>Passenger seats</dt><dd>{details.vehicle.seats ?? 'Unavailable'}</dd><dt>Fuel</dt><dd>{label(details.vehicle.fuel)}</dd><dt>Approval</dt><dd>{label(details.vehicle.status)}</dd><dt>Insurance</dt><dd>{label(details.vehicle.insuranceStatus)}</dd></dl>
          {details.vehicle.photo && <img className="ops-live-vehicle-photo" alt="Vehicle" src={details.vehicle.photo} />}
          {details.ride && <><h4>Active ride</h4><dl><dt>Reference</dt><dd>{details.ride.id}</dd><dt>Status</dt><dd>{label(details.ride.status)}</dd><dt>Booking account</dt><dd>{details.ride.booking?.name || 'Rider account'}</dd><dt>Actual passenger</dt><dd>{details.ride.passenger?.name || details.ride.booking?.name || 'Rider account'}</dd><dt>Pickup</dt><dd>{details.ride.pickup || 'Unavailable'}</dd><dt>Destination</dt><dd>{details.ride.destination || 'Unavailable'}</dd><dt>Accepted fare</dt><dd>{details.ride.fare == null ? 'Unavailable' : `$${(Number(details.ride.fare) / 100).toFixed(2)}`}</dd><dt>Created</dt><dd>{when(details.ride.createdAt)}</dd></dl></>}
          {details.ride&&<button onClick={() => navigate('Rides', 'simulation/' + details.ride.id)}>Open ride record</button>}</>}
          {overlay&&<section className="ops-live-overlay"><div className="ops-live-overlay-bar"><strong>{overlay==='messages'?'Messages':overlay==='vehicles'?'Driver vehicles':'Driver details'}</strong>
            <button onClick={()=>setOverlay('')} aria-label="Close contextual panel">Close</button></div>
            {overlay==='messages'&&<DriverConversation key={details.uid} service={service} driverId={details.uid}
              driverName={details.name} photo={details.photo} onOpenWorkspace={()=>navigate('Communications',details.uid)}/>}
            {overlay==='details'&&<><nav className="ops-live-detail-tabs" aria-label="Driver information">
              {['Overview','Credentials','Reliability','Ride history'].map(tab=><button key={tab} type="button"
                aria-current={driverTab===tab?'page':undefined} onClick={()=>setDriverTab(tab)}>{tab}</button>)}
              </nav>
              {driverTab==='Overview'&&<dl><dt>Application</dt><dd>{label(details.applicationStatus)}</dd>
                <dt>Dispatch</dt><dd>{details.testVehicleOverride?'Eligible for simulated rides by administrator override':details.eligible?'Eligible for dispatch':'Not eligible for dispatch'}</dd>
                <dt>Current vehicle</dt><dd>{[details.vehicle.year,details.vehicle.make,details.vehicle.model].filter(Boolean).join(' ')}</dd></dl>}
              {driverTab==='Credentials'&&<dl><dt>License</dt><dd>{label(vehicleOptions?.license?.status)}</dd>
                <dt>Expires</dt><dd>{vehicleOptions?.license?.expires||'Not recorded'}</dd>
                <dt>Insurance</dt><dd>{label(details.vehicle.insuranceStatus)}</dd>
                <dt>Pending reviews</dt><dd>{vehicleOptions?.reviews?.filter(r=>r.status==='pending').length??'Loading…'}</dd></dl>}
              {driverTab==='Reliability'&&<dl><dt>Recorded rides</dt><dd>{details.reliability?.recorded??'Unavailable'}</dd>
                <dt>Completed</dt><dd>{details.reliability?.completed??'Unavailable'}</dd>
                <dt>Completion</dt><dd>{details.reliability?.recorded?`${Math.round(100*details.reliability.completed/details.reliability.recorded)}%`:'No recorded rides'}</dd></dl>}
              {driverTab==='Ride history'&&<div className="ops-live-rides">{details.rideHistory?.length?
                details.rideHistory.map(ride=><p key={ride.id}>{label(ride.status)} · {ride.pickup||'Pickup unavailable'} → {ride.destination||'Destination unavailable'}
                  <small> {when(ride.createdAt)}</small></p>):<p>No recorded rides for this driver.</p>}</div>}
              <button onClick={()=>navigate('Drivers',details.uid)}>Open full driver record</button></>}
            {overlay==='vehicles'&&<>{overlayError&&<p role="alert">{overlayError}</p>}
              {vehicleOptions?vehicleOptions.vehicles.map(vehicle=><div className="ops-live-vehicle" key={vehicle.id}>
                <strong>{[vehicle.fields?.year,vehicle.fields?.make,vehicle.fields?.model].filter(Boolean).join(' ')||vehicle.label}</strong>
                {vehicle.id===vehicleOptions.active&&<span>Current dispatch vehicle</span>}
                <p>{label(vehicle.status)} · {vehicle.plate||'Plate not recorded'}</p>
                <details><summary>Credentials and details</summary>
                  {vehicle.credentials?.map(credential=><p key={credential.type}>{label(credential.type)}: {label(credential.status)}</p>)}
                  <p>Passenger seats: {vehicle.fields?.seats??'Not recorded'}</p></details>
              </div>):<p>Loading this driver's vehicles…</p>}
              <button onClick={()=>navigate('Drivers',details.uid)}>Manage in full driver record</button></>}
          </section>}
        </> : <p>Loading driver details…</p>}</aside>}
    </div><div className="ops-live-legend"><span><i className="active" /> On a ride</span><span><i className="available" /> Online and available</span><span><i className="stale" /> Stale or unconfirmed</span></div>
  </div>;
}
