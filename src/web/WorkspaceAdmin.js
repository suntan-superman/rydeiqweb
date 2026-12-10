import {useDirty,useLeave} from './UnsavedChanges';
import Appearance from './Appearance';
import { ReviewQueue } from './MyAccount';
import SimulationPricing,{SettlementDetail} from './SimulationPricing';
import LiveOperations from './LiveOperations';
import SettingsWorkspace from './SettingsWorkspace';
import AdminNavigation from './AdminNavigation';
import {Diagnostic,pacific,stageLabel} from './AdminDisplay';
import Financials from './Financials';
import MarketplacePerformance from './MarketplacePerformance';
import SystemHealth from './SystemHealth';
import RiskReporting from './RiskReporting';
import ReliabilityAdmin,{ReliabilityRecord} from './ReliabilityAdmin';
import Communications from './Communications';
import FoundingDriversAdmin from './FoundingDriversAdmin';
import React, { useEffect, useState } from "react";
import { signOut } from "firebase/auth";
import "./operations.css";

export const sections = [
  "Live Operations",
  "Overview",
  "Marketplace Performance",
  "System Health",
  "Insurance Exposure",
  "Applications",
  "Reviews",
  "Drivers",
  "Riders",
  "Vehicles",
  "Rides",
  "Reservations",
  "Reliability",
  "Pricing",
  "Financials",
  "Communications",
  "Founding Drivers",
  "Support",
  "Incidents",
  "Settings",
];
const labels = {
  Pricing: "Pricing & Fees",
  name: "Name",
  email: "Email",
  phone: "Phone",
  date: "Date",
  registered: "Registered",
  status: "Status",
  needs: "Outstanding documents",
  eligible: "Dispatch eligible",
  online: "Online",
  vehicle: "Vehicle",
  license: "License expiry",
  insurance: "Insurance expiry / status",
  accountStatus: "Account status",
  completed: "Completed rides",
  lastRide: "Last ride",
  driver: "Assigned driver",
  plate: "Plate",
  capacity: "Seats",
  verification: "Verification",
  current: "Current vehicle",
  payment: "Payment status",
  awarded: "Awarded",
  rate: "Completion rate",
  cancellations: "Driver cancellations",
  roleLabel: "Roles",
  profileStatus: "Profile information",
  rider: "Rider",
  bookingAccount: "Booking account",
  actualPassenger: "Actual passenger",
  fare: "Fare",
  proposedFare: "Passenger-suggested fare",
  winningBid: "Accepted driver fare",
  fareDifference: "Difference from suggestion",
  fuel: "Fuel / energy",
  registration: "Registration",
  previousDecision: "Previous approval / rejection",
  onTime: "On-time pickup",
  approvedCapabilities: "Approved capabilities",
  declared: "Declared capabilities",
  receipt: "Receipt",
  settlement: "Driver settlement",
  deduction: "Platform deduction",
  licenseNumber: "Declared license number",
  owner: "Account reference",
  id: "Record reference",
};
const columns = {
  Applications: ["name", "email", "phone", "date", "status", "needs"],
  Drivers: [
    "name",
    "email",
    "phone",
    "registered",
    "status",
    "eligible",
    "online",
    "vehicle",
    "licenseStatus",
    "license",
    "insuranceStatus",
    "insurance",
  ],
  Riders: [
    "name",
    "email",
    "phone",
    "registered",
    "accountStatus",
    "completed",
    "lastRide",
  ],
  Vehicles: [
    "name",
    "driver",
    "current",
    "plate",
    "fuel",
    "capacity",
    "registration",
    "insurance",
    "verification",
  ],
  Rides: ["date", "bookingAccount", "actualPassenger", "driver", "name", "status", "fare", "payment"],
  Reservations: ["scheduledPickup", "bookingAccount", "driver", "reservationReadiness", "driverReconfirmation", "paymentReadiness", "status", "fare"],
  Reliability: [
    "name",
    "awarded",
    "completed",
    "rate",
    "cancellations",
    "onTime",
    "rating",
    "restriction",
  ],
  Support: ["name", "date", "status"],
  Incidents: ["name", "date", "status"],
  Settings: ["name", "email", "roleLabel", "accountStatus", "profileStatus"],
};
const title = (k) =>
  labels[k] ||
  String(k)
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[_-]/g, " ")
    .replace(/^./, (x) => x.toUpperCase());
const display = (v, k) => {
  if (v === null || v === undefined || v === "") return "Not recorded";
  if (k === 'scheduledPickup') return new Intl.DateTimeFormat('en-US', {
    timeZone:'America/Los_Angeles',dateStyle:'medium',timeStyle:'short',
  }).format(new Date(v)) + ' Pacific';
  if (typeof v === "boolean") return v ? "Yes" : "No";
  if (Array.isArray(v))
    return v.map((x) => display(x)).join(" · ") || "None recorded";
  if (typeof v === "object")
    return (
      Object.entries(v)
        .filter(([, x]) => x != null)
        .map(([n, x]) => title(n) + " · " + display(x))
        .join(" / ") || "None recorded"
    );
  if (typeof v === "string" && /^\d{4}-\d\d-\d\dT/.test(v))
    return pacific(v);
  if(['name','driver','rider','bookingAccount','actualPassenger','vehicle'].includes(k)&&/^[A-Za-z0-9_-]{20,}$/.test(String(v)))return k==='vehicle'?'Vehicle unavailable':'Account unavailable';
  return ['status','decision','accountStatus','profileStatus','verification','reservationReadiness','paymentReadiness','classification'].includes(k) ? stageLabel(v) : String(v);
};
const awaiting = (r) =>
  [
    "submitted",
    "review_pending",
    "pending",
    "pending_review",
    "under_review",
    "background_check_pending",
  ].includes(r.status);
const expiring = (r) =>
  [r.license, r.insurance].some(
    (d) => d && Date.parse(d) <= Date.now() + 30 * 86400000,
  );
const metrics = [
  ["Registered riders", "Riders", "auth", (r) => r.auth],
  [
    "Registered drivers",
    "Drivers",
    "auth",
    (r) => r.auth && r.registeredDriver,
  ],
  ["Pending applications", "Applications", "pending", awaiting],
  [
    "Approved drivers",
    "Drivers",
    "approved",
    (r) => ["approved", "active"].includes(r.status),
  ],
  ["Online drivers", "Drivers", "online", (r) => r.online === true],
  ["Registered vehicles", "Vehicles", "all", () => true],
  [
    "Open requests",
    "Rides",
    "open",
    (r) =>
      [
        "open",
        "pending",
        "bidding",
        "open_for_bids",
        "requested",
        "searching",
      ].includes(r.status),
  ],
  ["Completed rides", "Rides", "completed", (r) => r.status === "completed"],
  [
    "Cancelled rides",
    "Rides",
    "cancelled",
    (r) => ["cancelled", "canceled"].includes(r.status),
  ],
  ["Credentials due or expired", "Drivers", "expiry", expiring],
  [
    "Outstanding support",
    "Support",
    "outstanding",
    (r) => !["resolved", "closed"].includes(r.status),
  ],
];
const blank = {
  section: "Live Operations",
  filter: "all",
  search: "",
  from: "",
  to: "",
  rider: "",
  driver: "",
  page: 0,
  id: null,
};
const reservationDate = value => value ? new Intl.DateTimeFormat('en-CA', {
  timeZone:'America/Los_Angeles',year:'numeric',month:'2-digit',day:'2-digit',
}).format(new Date(value)) : '';
const reservationTime = value => value ? new Intl.DateTimeFormat('en-US', {
  timeZone:'America/Los_Angeles',dateStyle:'medium',timeStyle:'short',
}).format(new Date(value)) + ' Pacific' : 'Not recorded';
function Fields({ record, keys }) {
  const entries = keys.filter(
    (k) =>
      record[k] != null &&
      !['id','owner','reference','verifiedVehicle','latitude','longitude'].includes(k) &&
      record[k] !== "" &&
      (!Array.isArray(record[k]) || record[k].length),
  );
  return entries.length ? (
    <dl className="ops-fields">
      {entries.map((k) => (
        <div key={k}>
          <dt>{title(k)}</dt>
          <dd>{display(record[k], k)}</dd>
        </div>
      ))}
    </dl>
  ) : (
    <p className="ops-muted">No information recorded.</p>
  );
}
export default function WorkspaceAdmin({ service, canDesignate }) {
  const [settingsTab,setSettingsTab]=useState('Pickup verification');
  const [data, setData] = useState(null),
    [view, V] = useState(blank),
    [mobile, M] = useState(false),
    [error, E] = useState(""),
    [busy, B] = useState(false),
    [note, N] = useState(""),
    [notice, T] = useState(""),
    [refresh, F] = useState(0);
  const leave=useLeave();const [formDirty,setFormDirty]=useState(false);useDirty(!!note||formDirty);
  const [confirm, C] = useState("");
  const [vehicleOptions, setVehicleOptions] = useState(null);
  const [vehicleChoice, setVehicleChoice] = useState("");
  const [vehicleReason, setVehicleReason] = useState("");
  const [replacementReason,setReplacementReason]=useState('');
  const [readinessFilter,setReadinessFilter]=useState('all');
  const [driverTab, setDriverTab] = useState("Overview");
  const [preview, setPreview] = useState(null);
  const needsOperations = !['Live Operations','Financials','Communications','Marketplace Performance','System Health','Insurance Exposure','Founding Drivers','Reliability'].includes(view.section);
  useEffect(() => {
    if (!needsOperations) return;
    let active = true;
    service
      .call({ op: "operations" })
      .then((v) => {
        if (active) {
          setData(v);
          E("");
        }
      })
      .catch((e) => active && E(e.message));
    return () => {
      active = false;
    };
  }, [service, refresh, needsOperations]);
  const { section, filter, search, from, to, rider, driver, page, id } = view;
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [section, id]);
  const go = (section, filter = "all", id = null) => leave(()=>{setFormDirty(false);
    setDriverTab("Overview");
    V({ ...blank, section, filter, id });
    M(false);
    N("");
    C("");
    T("");
  });
  const set = (patch) => V((v) => ({ ...v, page: 0, ...patch }));
  const records = section === 'Reservations' ? (data?.Rides || []).filter(ride => ride.scheduledPickupAtMs) : data?.[section] || [],
    fields = columns[section] || [];
  const record = records.find((r) => r.id === id);
  useEffect(() => {
    if (section !== "Drivers" || !record?.id) { setVehicleOptions(null); return; }
    let active = true;
    service.call({ op: "operationsVehicleOptions", uid: record.id })
      .then(value => { if (active) { setVehicleOptions(value); setVehicleChoice(value.active || ""); } })
      .catch(e => { if (active) T(e.message); });
    return () => { active = false; };
  }, [service, section, record?.id, refresh]);
  const [events, setEvents] = useState([]);
  useEffect(() => {
    let active = true;
    setEvents([]);
    if (["Rides","Reservations"].includes(section) && record) {
      const [source, rideId] = record.id.split("/");
      service
        .call({ op: "operationsRideHistory", id: rideId, source })
        .then((v) => active && setEvents(v))
        .catch((e) => active && T(e.message));
    }
    return () => {
      active = false;
    };
  }, [service, section, record]);
  const metric = metrics.find(([, s, f]) => s === section && f === filter);
  const statuses = [
    ...new Set(
      records
        .map((r) => r.status || r.accountStatus || r.verification)
        .filter(Boolean),
    ),
  ].sort();
  const rows = records.filter(
    (r) =>
      (filter === "all" ||
        (metric
          ? metric[3](r)
          : (r.status || r.accountStatus || r.verification) === filter)) &&
      [r.name, r.email, r.phone, r.plate, r.rider, r.driver, r.id].some((v) =>
        String(v || "")
          .toLowerCase()
          .includes(search.toLowerCase()),
      ) &&
      (!from || (section==='Reservations'?reservationDate(r.scheduledPickup):r.date?.slice(0,10)) >= from) &&
      (!to || (section==='Reservations'?reservationDate(r.scheduledPickup):r.date?.slice(0,10)) <= to) &&
      (section!=='Reservations'||readinessFilter==='all'||r.reservationReadiness===readinessFilter) &&
      (!rider || r.rider === rider) &&
      (!driver || r.driver === driver),
  );
  const size = 15,
    last = Math.max(0, Math.ceil(rows.length / size) - 1),
    current = Math.min(page, last);
  const open = (r) => {
    setDriverTab("Overview");
    set({ id: r.id, page });
    N("");
    C("");
    T("");
  };
  async function action(payload, message) {
    if (busy) return;
    B(true);
    T("");
    try {
      await service.call(payload);
      T(message);setFormDirty(false);
      C("");
      N("");
      F((n) => n + 1);
    } catch (e) {
      T(e.message);
    } finally {
      B(false);
    }
  }
  async function documentFile(app, key) {
    B(true);
    try {
      const f = await service.call({
        op: "operationsFile",
        area: "Applications",
        id: app,
        key,
      });
      const bytes = Uint8Array.from(atob(f.content), (ch) => ch.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes], { type: f.type }));
      const a = document.createElement("a");
      a.href = url;
      a.download =
        f.name +
        "." +
        (f.type === "application/pdf" ? "pdf" : f.type.split("/")[1]);
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (e) {
      T(e.message);
    } finally {
      B(false);
    }
  }
  async function previewDocument(app, key) {
    B(true);
    try {
      const f = await service.call({ op: "operationsFile", area: "Applications", id: app, key });
      const bytes = Uint8Array.from(atob(f.content), ch => ch.charCodeAt(0));
      if (![/^image\//, /^application\/pdf$/].some(pattern => pattern.test(f.type))) throw new Error("Preview is unavailable for this file type. Use Download.");
      const url = URL.createObjectURL(new Blob([bytes], { type: f.type }));
      setPreview({ url, name: f.name, type: f.type });
    } catch (e) { T(e.message); } finally { B(false); }
  }
  async function previewReview(id) {
    B(true);
    try {
      const f = await service.call({ op: "accountFile", id });
      const bytes = Uint8Array.from(atob(f.content), ch => ch.charCodeAt(0));
      if (!/^image\//.test(f.type) && f.type !== "application/pdf") throw new Error("Preview is unavailable for this file type.");
      setPreview({ url: URL.createObjectURL(new Blob([bytes], { type: f.type })), type: f.type, name: "Submitted document" });
    } catch(e) { T(e.message); } finally { B(false); }
  }
  function related(area, items) {
    if (!items?.length) return <p className="ops-muted">None recorded.</p>;
    return items.map((item) => (
      <button
        className="ops-link"
        key={item.id}
        onClick={() => go(area, "all", item.id)}
      >
        {item.name} {item.date && " · " + display(item.date)}
      </button>
    ));
  }
  function details() {
    const app =
      section === "Applications"
        ? record
        : data.Applications.find((r) => r.id === record.application);
    const account = data.Settings.find(
      (a) => a.id === (record.owner || record.id),
    );
    const documents = app?.documents || [];
    return (
      <article className="ops-detail" key={record.id}>
        <div className="ops-detail-identity">
        <button
          className="ops-link"
          onClick={() => {
            go(section,filter);
            T("");
          }}
        >
          ← Back to {title(section)}
        </button>
        {section === "Drivers" && (vehicleOptions?.photo ? <img className="ops-driver-photo" src={vehicleOptions.photo} alt="" /> : <span className="ops-driver-avatar" aria-hidden="true">{(record.name || "D").charAt(0)}</span>)}
        <div><h2>{record.name}</h2>{section === "Drivers" && <span>{record.email || "Driver account"}</span>}</div>
        {section === "Drivers" && vehicleOptions && <strong>{title(record.status || "unknown")} · {record.online ? "Online" : "Offline"} · {record.eligible ? "Eligible for dispatch" : "Dispatch eligibility unconfirmed"} · Current: {vehicleOptions.vehicles.find(v => v.id === vehicleOptions.active)?.label || "None selected"}</strong>}
        {section === "Drivers" && <button onClick={() => go('Communications','all',record.id)}>Message driver</button>}
        </div>
        {section === "Drivers" && <nav className="ops-driver-tabs" aria-label="Driver details">{["Overview", "Vehicles", "Documents", "Rides and earnings", "Reviews", "Settings"].map(tab => <button type="button" key={tab} aria-current={driverTab === tab ? "page" : undefined} onClick={() => setDriverTab(tab)}>{tab}</button>)}</nav>}
        {section === "Drivers" && driverTab === "Overview" && <div className="ops-driver-overview"><section><h3>Account</h3><p>{record.email || "Email not recorded"}</p><p>{record.phone || "Phone not recorded"}</p><p>Application: {title(record.status || "unknown")}</p></section><section><h3>Dispatch</h3><p>{record.eligible ? "Verified for dispatch" : "Eligibility not confirmed"}</p><p>{record.online ? "Online" : "Offline"}</p><p>Current vehicle: {vehicleOptions?.vehicles.find(v => v.id === vehicleOptions.active)?.label || "None selected"}</p><button onClick={() => setDriverTab("Vehicles")}>View vehicles</button></section><section><h3>Credentials</h3><p>License: {title(vehicleOptions?.license?.status || "unrecorded")}</p><p>Expires: {vehicleOptions?.license?.expires || "Not recorded"}</p><p>{vehicleOptions?.reviews?.filter(v => v.status === "pending").length || 0} pending submissions</p><button onClick={() => setDriverTab("Documents")}>View documents</button></section></div>}
        {section === "Drivers" && driverTab === "Rides and earnings" && <SettlementDetail driver service={service} id={record.id}/>}
        {section === "Drivers" && driverTab === "Documents" && vehicleOptions && <section className="ops-credential-panel"><h3>Current credential status</h3><div className="ops-credential-table"><div className="ops-credential-row"><strong>Driver license</strong><span>{title(vehicleOptions.license.status)}</span><span>{vehicleOptions.license.expires || "Expiration not recorded"}</span><button onClick={() => go("Applications", "all", app?.id)}>Manage</button></div>{vehicleOptions.vehicles.map(car => car.credentials.map(c => <div className="ops-credential-row" key={car.id + c.type}><strong>{car.label} · {title(c.type)}</strong><span>{title(c.status)}</span><span>{c.expires || "Expiration not recorded"}</span><button onClick={() => go("Reviews", "all")}>Review submissions</button></div>))}</div></section>}
        {section === "Drivers" && driverTab === "Reviews" && <section className="ops-review-panel"><h3>Vehicle and document submissions</h3>{vehicleOptions?.reviews?.length ? vehicleOptions.reviews.map(item => <div className="ops-item" key={item.id}><span>{title(item.kind)} · {title(item.type || "Vehicle")} {vehicleOptions.vehicles.find(v => v.id === item.vehicle)?.label || ""} · {title(item.status)} · {item.submittedAt ? display(item.submittedAt) : "Date not recorded"}</span>{item.hasFile && <button disabled={busy} onClick={() => previewReview(item.id)}>View</button>}<button onClick={() => go("Reviews", "all", item.id)}>Open review</button></div>) : <p>No submissions recorded.</p>}</section>}
        {["Rides","Reservations"].includes(section) && record.id.startsWith("simulation/") && <SettlementDetail service={service} id={record.id.slice(11)}/>}
        {section==='Reservations' && <section className="ops-reservation-detail"><h3>Reservation</h3>
          <p>Pickup: {reservationTime(record.scheduledPickup)} · {title(record.status)}</p>
          <p>Passenger: {record.actualPassenger} · Driver: {record.driver}</p>
          <p>Agreed fare: {record.fare || 'Awaiting offers'} · Payment: {record.payment}</p>
          <p>Readiness: {title(record.reservationReadiness || 'unknown')} · Driver reconfirmation: {title(record.driverReconfirmation || 'unknown')} · Payment: {title(record.paymentReadiness || 'unknown')}</p>
          {record.reservationReasons?.map(reason=><p key={reason} role="status">{reason}</p>)}
          {record.reservationUnavailable?.map(reason=><p key={reason} className="ops-muted">{reason}</p>)}
          {record.status==='confirmed' && record.id.startsWith('simulation/') && <div>
            <label>Replacement coordination reason<input value={replacementReason} onChange={e=>setReplacementReason(e.target.value)} placeholder="Why is a replacement needed?"/></label>
            <button disabled={busy||replacementReason.trim().length<5} onClick={()=>action({op:'operationsStartReplacement',
              rideId:record.id.slice(11),reason:replacementReason.trim()},'Replacement invitations requested. Refresh to see offers.')}>Request replacement offers</button>
            <p className="ops-muted">The passenger selects and approves any replacement offer. The current assignment and agreed fare remain until then.</p>
          </div>}
        </section>}
        {section === "Drivers" && ["Vehicles", "Settings"].includes(driverTab) && (
          <section className="ops-vehicle-panel">
              <h3>{driverTab === "Settings" ? "Switch current vehicle for testing" : "Managed vehicles"}</h3>
              {driverTab === "Vehicles" && <>
              <p className="ops-muted">These are the vehicles in the driver's account. Historical application declarations are shown in the application record.</p>
              {vehicleOptions ? vehicleOptions.vehicles.map(v => <div key={v.id} className="ops-managed-vehicle">
                <strong>{[v.fields?.year, v.fields?.make, v.fields?.model].filter(Boolean).join(" ") || v.label}</strong><span>{v.plate || "Plate not recorded"} · {title(v.status)} · {v.fields?.seats || "?"} passenger seats · {v.fields?.fuel || "Fuel type unrecorded"}</span>
                {v.id === vehicleOptions.active ? <b>Current vehicle</b> : v.status === "approved" ? <button disabled={busy} onClick={() => { setVehicleChoice(v.id); C("vehicle_test_switch"); }}>Make current for testing</button> : null}
              </div>) : <p>Loading managed vehicles…</p>}
              {vehicleOptions?.historical?.length > 0 && <div className="ops-historical"><h3>Historical application declarations</h3>{vehicleOptions.historical.map(v => <p key={v.id}>{v.label} · application {title(v.status)} · no separate managed vehicle record</p>)}</div>}
              </>}
              {driverTab === "Vehicles" && confirm === "vehicle_test_switch" && <div className="ops-vehicle-confirm" role="alertdialog" aria-label="Confirm vehicle switch"><p>Make {vehicleOptions?.vehicles.find(v => v.id === vehicleChoice)?.label} the current vehicle for simulated testing? This takes the driver offline. Existing document approvals stay unchanged.</p><button disabled={busy} onClick={() => action({ op: "operationsVehicleSwitch", uid: record.id, vehicle: vehicleChoice, note: "Owner-authorized simulated vehicle switching", attested: true }, "Current vehicle changed. Ask the driver to go online again.")}>Confirm switch</button><button onClick={() => C("")}>Cancel</button></div>}
              {vehicleOptions && vehicleOptions.override?.vehicleId === vehicleOptions.active && <p>Administrator test override active for the current vehicle. Document approvals have not changed.</p>}
              {driverTab === "Settings" && vehicleOptions?.vehicles?.length > 0 && <div className="ops-vehicle-switch">
                <label>Switch to an approved vehicle
                  <select value={vehicleChoice} onChange={e => setVehicleChoice(e.target.value)}>
                    {vehicleOptions.vehicles.map(v => <option key={v.id} value={v.id} disabled={v.status !== "approved"}>{v.label} · {v.plate || "plate unrecorded"} · {v.status}</option>)}
                  </select>
                </label>
                <label>Reason for simulated testing
                  <input value={vehicleReason} onChange={e => setVehicleReason(e.target.value)} maxLength={500} placeholder="Why are you switching this vehicle?" />
                </label>
                <button disabled={busy || !vehicleChoice || !vehicleReason.trim() || vehicleChoice === vehicleOptions.active} onClick={() => C("vehicle_test_switch")}>Switch for testing</button>
                {confirm === "vehicle_test_switch" && <div className="ops-vehicle-confirm" role="alertdialog" aria-label="Confirm vehicle switch">
                  <p>Switch to {vehicleOptions.vehicles.find(v => v.id === vehicleChoice)?.label}? This takes the driver offline and overrides vehicle credential checks for simulated testing. Existing approvals stay unchanged.</p>
                  <button disabled={busy} onClick={() => action({ op: "operationsVehicleSwitch", uid: record.id, vehicle: vehicleChoice, note: vehicleReason, attested: true }, "Vehicle switched for testing. Ask the driver to go online again.")}>Confirm switch</button>
                  <button onClick={() => C("")}>Cancel</button>
                </div>}
              </div>}
            </section>
        )}
        {section !== "Drivers" && <Fields
          record={record}
          keys={[
            ...fields.filter((k) => k !== "name" && !(section === "Drivers" && ["vehicle", "verifiedVehicle"].includes(k))),
            "profileStatus",
            "roleLabel",
            "address",
            "city",
            "licenseNumber",
            "licenseState",
            "insuranceCompany",
            "registrationExpiry",
            "notes",
            "previousDecision",
            "historyNote",
            ...(section === "Drivers" ? [] : ["verifiedVehicle"]),
            "approvedCapabilities",
            "declared",
            "efficiency",
            "description",
            "priority",
            "category",
            "preferences",
            "reportedCompleted",
            "approved",
            "licenseStatus",
            "insuranceStatus",
            "restriction",
            "score",
            "winningBid",
            "proposedFare",
            "fareDifference",
            "winningBidSource",
            "bookingAccount",
            "actualPassenger",
            "cancelReason",
            "receipt",
            "deduction",
            "settlement",
            "timeline",
            "bids",
          ].filter((k, i, all) => all.indexOf(k) === i)}
        />}
        {app && (section === "Applications" || section === "Vehicles" || (section === "Drivers" && ["Documents", "Reviews"].includes(driverTab))) && (
          <>
            {section !== "Drivers" || driverTab === "Documents" ? <h3>Credentials and documents</h3> : null}
            {(section === "Drivers" && driverTab !== "Documents") ? null : documents.length ? (
              (section === "Drivers" && driverTab !== "Documents" ? [] : documents).map((f) => (
                <div className="ops-item" key={f.key}>
                  <span>
                    {f.label} · {f.status}
                  </span>
                  {f.available ? (
                    <><button disabled={busy} onClick={() => previewDocument(app.id, f.key)}>View</button>
                    <button
                      disabled={busy}
                      onClick={() => documentFile(app.id, f.key)}
                    >
                      Download
                    </button></>
                  ) : (
                    <small>Private file unavailable</small>
                  )}
                </div>
              ))
            ) : (
              <p>No documents on file.</p>
            )}
            {section !== "Applications" && driverTab === "Documents" && (
              <button onClick={() => go("Applications", "all", app.id)}>
                Review application
              </button>
            )}
            {section !== "Drivers" || driverTab === "Reviews" ? <h3>Review history</h3> : null}
            {(section === "Drivers" && driverTab !== "Reviews") ? null : app.history?.length ? (
              app.history.map((h, i) => (
                <p key={i}>
                  {display(h.date)} · {title(h.decision)} {h.note}
                </p>
              ))
            ) : (
              <p>
                {app.previousDecision
                  ? display(app.previousDecision)
                  : "No dated decisions recorded."}
              </p>
            )}
          </>
        )}
        {["Rides","Reservations"].includes(section) && (
          <>
            <h3>Recorded events</h3>
            {events.length ? (
              events.map((v, i) => (
                <p key={i}>
                  {display(v.time)} · {v.event}
                </p>
              ))
            ) : (
              <p>No additional events recorded.</p>
            )}
          </>
        )}
        {section === "Drivers" && driverTab === "Overview" && (
          <>
            <ReliabilityRecord service={service} uid={record.id} role="driver" onOpen={()=>go('Reliability')}/>
          </>
        )}
        {section === "Riders" && <ReliabilityRecord service={service} uid={record.id} role="rider" onOpen={()=>go('Reliability')}/>}
        {(section === "Drivers" ? driverTab === "Rides and earnings" : ["Riders", "Settings"].includes(section)) && (
          <>
            <h3>Ride and settlement history</h3>
            {related(
              "Rides",
              data.Rides.filter((r) => record.history?.includes(r.id)),
            )}
            <h3>Support history</h3>
            {related(
              "Support",
              data.Support.filter((r) => record.support?.includes(r.id)),
            )}
          </>
        )}
        {section === "Reliability" && (
          <button onClick={() => go("Drivers", "all", record.id)}>
            Open driver profile
          </button>
        )}
        {canDesignate &&
          account?.auth &&
          !account.fixture &&
          account.email &&
          (section === "Drivers" ? driverTab === "Settings" : ["Riders", "Settings"].includes(section)) && (
            <>
              <h3>Simulated ride access</h3>
              {[
                "rider",
                ...(account.roles.includes("driver") ? ["driver"] : []),
                "off",
              ].map((role) => (
                <button
                  disabled={busy}
                  key={role}
                  onClick={() =>
                    action(
                      {
                        op: "designate",
                        fields: { email: account.email },
                        role,
                      },
                      "Simulation access updated.",
                    )
                  }
                >
                  {role === "off"
                    ? "Remove access"
                    : "Enable " + role + " testing"}
                </button>
              ))}
            </>
          )}
        {section === "Applications" && account?.auth && ["approved", "active"].includes(record.status) && (
          <form onChange={e=>setFormDirty(Array.from(e.currentTarget.elements).some(el=>el.type==="checkbox"?el.checked!==el.defaultChecked:el.tagName==="INPUT"&&el.value!==el.defaultValue))} key={record.id + record.reviewVersion} onSubmit={e => {
            e.preventDefault();
            const values = Object.fromEntries(new FormData(e.currentTarget));
            action({ ...values, op: "operationsDecision", area: section, decision: "verify_dispatch",
              id: record.id, owner: record.owner, version: record.reviewVersion,
              seats: Number(values.seats), attested: values.attested === "on" },
              "Dispatch verification saved. Open Drivers and select Enable driver testing for this account.");
          }}>
            <h3>Verify driver for dispatch</h3>
            <p>Review the existing documents or current renewal evidence. Enter the dates and vehicle details you verified.</p>
            {[["licenseExpiry", "License expiration", record.license], ["insuranceExpiry", "Insurance expiration", record.insurance],
              ["registrationExpiry", "Registration expiration", record.registrationExpiry]].map(([name, label, value]) =>
              <label key={name}>{label}<input required type="date" name={name} defaultValue={value || ""} min={new Date().toISOString().slice(0,10)} /></label>)}
            <label>Vehicle year, make and model<input required name="label" maxLength={200} defaultValue={record.vehicle} /></label>
            <label>License plate<input required name="plate" maxLength={200} defaultValue={record.plate} /></label>
            <label>Passenger seats excluding driver<input required name="seats" type="number" min="1" max="15" defaultValue={record.passengerSeats} /></label>
            <label>Evidence reviewed<input required name="note" maxLength={200} placeholder="Describe the records or renewal confirmations reviewed" /></label>
            <label className="ops-attestation"><input required type="checkbox" name="attested" /><span>I have verified the current license, insurance, registration and dispatch vehicle for {record.email}.</span></label>
            <button disabled={busy} type="submit">Save dispatch verification</button>
          </form>
        )}
        {(section === "Applications" ||
          (["Support", "Incidents"].includes(section) &&
            !["closed", "resolved"].includes(record.status))) && (
          <>
            <h3>
              {section === "Applications"
                ? "Administrative review"
                : "Case resolution"}
            </h3>
            <label>
              Administrative note
              <textarea
                maxLength="1000"
                value={note}
                onChange={(e) => N(e.target.value)}
              />
            </label>
            {(section === "Applications"
              ? [
                  ...(awaiting(record)
                    ? ["approved", "rejected", "needs_changes"]
                    : []),
                  ...(["approved", "active"].includes(record.status)
                    ? ["suspended"]
                    : []),
                  ...(record.status === "suspended" && record.canReinstate
                    ? ["reinstate"]
                    : []),
                  "note",
                ]
              : ["resolved"]
            ).map((d) => (
              <button
                key={d}
                disabled={busy || (d !== "approved" && !note.trim())}
                onClick={() => C(d)}
              >
                {
                  {
                    approved: "Approve",
                    rejected: "Reject",
                    needs_changes: "Request corrections",
                    note: "Save note",
                    suspended: "Suspend driver",
                    reinstate: "Restore previous approval",
                    resolved: "Resolve case",
                  }[d]
                }
              </button>
            ))}
            {confirm && (
              <div className="ops-item">
                <strong>
                  Confirm {title(confirm).toLowerCase()} for {record.name}?
                </strong>
                <button
                  disabled={busy}
                  onClick={() =>
                    action(
                      {
                        op: "operationsDecision",
                        area: section,
                        id: record.id,
                        decision: confirm,
                        note,
                        expectedStatus: record.status,
                      },
                      "Saved successfully.",
                    )
                  }
                >
                  Confirm
                </button>
                <button onClick={() => C("")}>Cancel</button>
              </div>
            )}
          </>
        )}
        {notice && <p role="status">{notice}</p>}
        <Diagnostic id={record.reference||record.id}/>
        {record.owner&&<Diagnostic id={record.owner} label="Related account identifier"/>}
        {record.verifiedVehicle&&<Diagnostic id={record.verifiedVehicle} label="Vehicle identifier"/>}
      </article>
    );
  }
  return (
    <div className="ops-shell">
      <aside className={mobile ? "ops-side expanded" : "ops-side"}>
        <a className="ops-brand" href="/">
          <img src="/images/anyryde.png" alt="" />
          AnyRyde
        </a>
        <AdminNavigation section={section} onNavigate={go}/>
      </aside>
      <div className="ops-main">
        <header className="ops-head">
          <Appearance />
          <button
            className="ops-menu"
            aria-expanded={mobile}
            onClick={() => M(!mobile)}
          >
            Menu
          </button>
          <strong>Administration</strong>
          <details>
            <summary>
              {service.auth.currentUser?.email || "Administrator"}
            </summary>
            <button onClick={() => leave(()=>signOut(service.auth))}>Sign out</button>
          </details>
        </header>
        <main>
          {!['Live Operations','Marketplace Performance'].includes(section) && <div className="ops-heading">
            <h1>{title(section)}</h1>
            <button onClick={() => F((n) => n + 1)}>Refresh</button>
          </div>}
          {error && <p role="alert">{error}</p>}
          {section === 'Live Operations' && <LiveOperations service={service} navigate={(area, recordId) => go(area, 'all', recordId || null)} />}
          {section === 'Financials' && <Financials service={service} navigate={(area,recordId)=>go(area,'all',recordId||null)} />}
          {section === 'Marketplace Performance' && <MarketplacePerformance service={service} navigate={(area,recordId)=>go(area,'all',recordId||null)} />}
          {section === 'System Health' && <SystemHealth service={service} refresh={refresh} navigate={(area,recordId)=>go(area,'all',recordId||null)} />}
          {section === 'Insurance Exposure' && <RiskReporting service={service} refresh={refresh} navigate={(area,recordId)=>go(area,'all',recordId||null)} />}
          {section === 'Reliability' && <ReliabilityAdmin service={service} refresh={refresh} navigate={(area,recordId)=>go(area,'all',recordId||null)} />}
          {section === 'Communications' && <Communications service={service} initialDriverId={id} />}
          {section === 'Founding Drivers' && <FoundingDriversAdmin service={service} />}
          {needsOperations && !data && !error && <p role="status">Loading operations…</p>}
          {data && needsOperations && section === 'Settings' && !id && <SettingsWorkspace service={service} tab={settingsTab} onTabChange={setSettingsTab}/>}
          {data && needsOperations && (section!=='Settings'||id||settingsTab==='User accounts') &&
            (record ? (
              details()
            ) : section === "Overview" ? (
              <>
                <div className="ops-metrics">
                  {metrics.map(([name, s, f, test]) => (
                    <button key={name} onClick={() => go(s, f)}>
                      <span>{name}</span>
                      <strong>{data[s].filter(test).length}</strong>
                    </button>
                  ))}
                </div>
                <h2>Needs attention</h2>
                {related(
                  "Applications",
                  data.Applications.filter(awaiting).slice(0, 5),
                )}
                {related(
                  "Support",
                  data.Support.filter(metrics[10][3]).slice(0, 5),
                )}
                <h2>Recent activity</h2>
                {[
                  ...data.Rides.map((r) => ({ ...r, area: "Rides" })),
                  ...data.Applications.map((r) => ({
                    ...r,
                    area: "Applications",
                  })),
                ]
                  .filter((r) => r.date)
                  .sort((a, b) => b.date.localeCompare(a.date))
                  .slice(0, 6)
                  .map((r) => (
                    <button
                      className="ops-item"
                      key={r.area + r.id}
                      onClick={() => go(r.area, "all", r.id)}
                    >
                      {r.name}
                      <small>
                        {display(r.date)} · {title(r.status)}
                      </small>
                    </button>
                  ))}
              </>
            ) : section === "Reviews" ? (
              <ReviewQueue service={service} />
            ) : section === "Pricing" ? (
              <>
                <SimulationPricing service={service}/>
                <h2>Historical pricing settings</h2>
                <p>
                  These records do not control the authoritative simulated fare.
                </p>
                {data.Pricing.length ? (
                  data.Pricing.map((r, i) => (
                    <Fields key={i} record={r} keys={Object.keys(r)} />
                  ))
                ) : (
                  <p>No historical fare settings recorded.</p>
                )}
              </>
            ) : (
              <>
                {section === 'Rides' && data.AutomaticBidding && <p className="ops-auto-bid-summary">
                  Automatic offers: {data.AutomaticBidding.submitted} submitted · {data.AutomaticBidding.awarded} awarded · {data.AutomaticBidding.skipped} skipped · {data.AutomaticBidding.failed} failed
                  <small> Recent {data.AutomaticBidding.sampleSize} decisions</small>
                </p>}
                <div className="ops-tools">
                  <label>
                    Search
                    <input
                      placeholder="Name, email or reference"
                      value={search}
                      onChange={(e) => set({ search: e.target.value })}
                    />
                  </label>
                  <label>
                    Filter
                    <select
                      value={filter}
                      onChange={(e) => set({ filter: e.target.value })}
                    >
                      <option value="all">All records</option>
                      {metrics
                        .filter((m) => m[1] === section && m[2] !== "all")
                        .map((m) => (
                          <option key={m[2]} value={m[2]}>
                            {m[0]}
                          </option>
                        ))}
                      {statuses
                        .filter(
                          (s) =>
                            !metrics.some(
                              (m) => m[1] === section && m[2] === s,
                            ),
                        )
                        .map((s) => (
                          <option key={s} value={s}>
                            {title(s)}
                          </option>
                        ))}
                    </select>
                  </label>
                  {["Rides","Reservations"].includes(section) && (
                    <>
                      {section==='Reservations'&&<label>Readiness<select value={readinessFilter}
                        onChange={e=>setReadinessFilter(e.target.value)}>
                        <option value="all">All reservations</option>
                        {['ready','attention_required','at_risk','replacement_required','closed'].map(value=><option key={value} value={value}>{title(value)}</option>)}
                      </select></label>}
                      {["from", "to"].map((k) => (
                        <label key={k}>
                          {title(k)}
                          <input
                            type="date"
                            value={view[k]}
                            onChange={(e) => set({ [k]: e.target.value })}
                          />
                        </label>
                      ))}
                      {["rider", "driver"].map((k) => (
                        <label key={k}>
                          {title(k)}
                          <select
                            value={view[k]}
                            onChange={(e) => set({ [k]: e.target.value })}
                          >
                            <option value="">All</option>
                            {[...new Set(records.map((r) => r[k]))].map((v) => (
                              <option key={v}>{v}</option>
                            ))}
                          </select>
                        </label>
                      ))}
                    </>
                  )}
                </div>
                <p>
                  {rows.length} {rows.length === 1 ? "record" : "records"}
                </p>
                {rows.length ? (
                  <div className="ops-table">
                    <table>
                      <thead>
                        <tr>
                          {fields.map((k) => (
                            <th key={k}>
                              {k === "name" && section === "Rides"
                                ? "Route"
                                : title(k)}
                            </th>
                          ))}
                          <th>Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows
                          .slice(current * size, (current + 1) * size)
                          .map((r) => (
                            <tr key={r.id}>
                              {fields.map((k) => (
                                <td key={k}>{display(r[k], k)}</td>
                              ))}
                              <td>
                                <button onClick={() => open(r)}>
                                  {section === "Applications"
                                    ? "Review"
                                    : "Open"}
                                </button>
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="ops-empty">
                    {records.length
                      ? "No records match these filters."
                      : "No " +
                        title(section).toLowerCase() +
                        " records available."}
                  </p>
                )}
                {last > 0 && (
                  <div className="ops-pages">
                    <button
                      disabled={!current}
                      onClick={() => set({ page: current - 1 })}
                    >
                      Previous
                    </button>
                    <span>
                      Page {current + 1} of {last + 1}
                    </span>
                    <button
                      disabled={current === last}
                      onClick={() => set({ page: current + 1 })}
                    >
                      Next
                    </button>
                  </div>
                )}
              </>
            ))}
        </main>
      </div>
      {preview && <div className="ops-preview-backdrop" role="presentation" onClick={() => { URL.revokeObjectURL(preview.url); setPreview(null); }}><div className="ops-preview" role="dialog" aria-modal="true" aria-label={preview.name} onClick={e => e.stopPropagation()}><header><strong>{preview.name}</strong><button onClick={() => { URL.revokeObjectURL(preview.url); setPreview(null); }}>Close</button></header>{preview.type.startsWith("image/") ? <img src={preview.url} alt={preview.name} /> : <iframe src={preview.url} title={preview.name} />}</div></div>}
    </div>
  );
}
