import React from "react";
import AccountIcon from "./AccountIcon";

const title = (value) => String(value || "unrecorded").replace(/[_-]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
const date = (value) => value ? new Date(value).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) : "Date unavailable";
const documentNames = { license: "Driver's license", insurance: "Insurance", registration: "Registration" };

export default function AccountOverview({ profile, user, role, fleet, onSection, onSubmission }) {
  const driver = role === "driver";
  const pending = fleet?.items?.filter((item) => item.status === "pending") || [];
  const vehicle = fleet?.vehicles?.find((item) => item.id === fleet.active);
  const name = profile.displayName || profile.fields?.name || user.displayName || "Your account";
  const photo = profile.profilePhoto || user.photoURL;
  const blockers = profile.outstanding || [];
  return <div className="account-overview">
    <div className="overview-card overview-profile">
      <div className="overview-avatar">{photo ? <img src={photo} alt="Profile" /> : <AccountIcon name="Personal profile" />}</div>
      <div><h3>{name}</h3><p>{driver ? "Driver account" : "Rider account"} · {title(profile.status)} application</p><button className="secondary" onClick={() => onSection("Personal profile")}>Manage profile</button></div>
    </div>
    {driver && <>
      <div className="overview-grid">
        <div className="overview-card"><h3>Driving eligibility</h3><p>{blockers.length ? "Not ready for new requests" : "Eligible for dispatch"}</p>{blockers.length > 0 && <ul>{blockers.map((item, index) => <li key={index}>{title(item)}</li>)}</ul>}</div>
        <div className="overview-card"><h3>Selected vehicle</h3><p>{vehicle?.label || "No vehicle selected"}</p><small>{vehicle ? title(vehicle.status) + " · " + (vehicle.fields?.plate || "Plate unavailable") : ""}</small><button className="secondary" onClick={() => onSection("My vehicles")}>Manage vehicles</button></div>
      </div>
      <div className="overview-card"><div className="overview-heading"><h3>Pending submissions</h3><button className="secondary" onClick={() => onSection("My vehicles")}>{pending.length} {pending.length === 1 ? "item" : "items"} awaiting review</button></div>
        {pending.length ? <div className="overview-list">{pending.map((item) => <button className="overview-submission" key={item.id} onClick={() => onSubmission(item)}><span className="overview-submission-main"><strong>{item.kind === "vehicle" ? "Vehicle update" : title(item.type || item.kind)}</strong><span>{fleet.vehicles.find((v) => v.id === item.vehicle)?.label || (item.kind === "vehicle" ? "Vehicle" : "Driver credential")}</span></span><span className="overview-submission-meta"><span>Submitted {date(item.submitted)}</span><strong>{title(item.status)}</strong><span>No action needed while under review</span></span></button>)}</div> : <p>No submissions are awaiting review.</p>}
      </div>
      <div className="overview-card"><h3>Credentials</h3><div className="overview-list">{["license", "insurance", "registration"].map((type) => { const record = fleet?.credentials?.find((item) => item.type === type); return <div className="overview-credential" key={type}><AccountIcon name="Documents"/><strong>{documentNames[type]}</strong><span>{record?.expires ? `Expires ${date(record.expires)}` : "Expiration unavailable"}</span><span>{title(record?.status)}</span><button className="secondary" onClick={() => onSection("Documents")}>Manage</button></div>; })}</div></div>
      <div className="overview-card overview-agreement"><div><h3>Driver agreement</h3><p>{profile.agreementRecorded ? "Acceptance recorded" : "Acceptance is outstanding"}</p></div><button className="secondary" onClick={() => onSection("Documents")}>{profile.agreementRecorded ? "Review documents" : "Review agreement"}</button></div>
    </>}
  </div>;
}
