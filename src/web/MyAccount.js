import ProfilePicture from './ProfilePicture';
import AccountIcon from './AccountIcon';
import AccountOverview from './AccountOverview';
import PhoneInput from './PhoneInput';
import MyPassengers from './MyPassengers';
import { useConfirmAction } from './ConfirmAction';
import {useDirty,useLeave} from './UnsavedChanges';
import React, { useCallback, useEffect, useState } from "react";
import { sendPasswordResetEmail, sendEmailVerification } from "firebase/auth";
import { Link, useSearchParams } from "react-router-dom";
import "./account.css";
const labels = {
  license: "Driver license",
  registration: "Registration",
  insurance: "Insurance",
  inspection: "Inspection",
  year: "Year",
  make: "Make",
  model: "Model",
  trim: "Configuration",
  plate: "License plate",
  state: "Issuing state",
  seats: "Passenger seats (exclude driver)",
  fuel: "Fuel type",
  efficiency: "Actual miles per gallon or kWh",
  price: "Energy price per gallon or kWh ($)",
  wearCentsPerMile: "Nonfuel wear (cents/mile)",
  home: "Home address",
  work: "Work address",
  contact: "Emergency contact phone",
};
const emptyCar = {
  year: "",
  make: "",
  model: "",
  trim: "",
  plate: "",
  state: "",
  seats: "",
  fuel: "",
};
const money = (n) =>
  Number.isFinite(n) ? "$" + (n / 100).toFixed(2) : "Amount unavailable";
function ExpenseFields({ prefs, set, econ }) {
  const electric = econ?.unit === "kWh",
    units = electric ? "mi/kWh" : "MPG";
  const effective = (k) =>
    prefs[k] !== "" && prefs[k] != null
      ? Number(prefs[k])
      : {
          efficiency:
            econ?.manualEfficiency != null
              ? econ?.selection?.efficiency
              : econ?.efficiency,
          price: econ?.price,
          wearCentsPerMile: econ?.wear,
        }[k];
  const efficiency = effective("efficiency"),
    price = effective("price"),
    wear = effective("wearCentsPerMile");
  return (
    <>
      <div className="expense-grid">
        {[
          ["efficiency", "Vehicle efficiency", units],
          ["price", "Energy price", "$/" + (econ?.unit || "gal")],
          ["wearCentsPerMile", "Vehicle wear", "¢/mi"],
        ].map(([k, label, unit]) => (
          <label key={k}>
            {label}
            <small>
              {effective(k) ?? "Unavailable"} {unit} ·{" "}
              {prefs[k] !== ""
                ? "Manual"
                : k === "efficiency"
                  ? "EPA"
                  : k === "price"
                    ? econ?.priceSource
                    : "Automatic"}
            </small>
            <input
              type="number"
              min={k === "efficiency" ? "0.01" : "0"}
              step="any"
              value={prefs[k] ?? ""}
              placeholder="Automatic"
              onChange={(e) => set({ ...prefs, [k]: e.target.value })}
            />
            <button
              type="button"
              className="secondary"
              disabled={!String(prefs[k] ?? "")}
              onClick={() => set({ ...prefs, [k]: "" })}
            >
              Use automatic
            </button>
          </label>
        ))}
      </div>
      <p>
        Estimated cost per mile ·{" "}
        <strong>
          {efficiency > 0 &&
          price != null &&
          wear != null &&
          !econ?.selection?.plugInHybrid
            ? "$" + (price / efficiency + wear / 100).toFixed(2)
            : "Unavailable"}
        </strong>
      </p>
    </>
  );
}
function readableError(error) {
  if (
    !error?.message ||
    /internal|firebase|networkerror|failed to fetch/i.test(error.message)
  )
    return "This request could not be completed. Please retry.";
  return error.message;
}
function Fields({ values, set }) {
  return Object.entries(values).map(([k, v]) => (
    <label key={k}>
      {labels[k] || k}
      {k === 'contact' ? <PhoneInput value={v ?? ''}
        onChange={(formatted) => set({ ...values, [k]: formatted })} /> : <input
        value={v ?? ""}
        onChange={(e) => set({ ...values, [k]: e.target.value })}
      />}
    </label>
  ));
}
const menuCache = new Map();
const jurisdictions =
  "AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY AS GU MP PR VI".split(
    " ",
  );
const fuelTypes = [
  "Gasoline",
  "Diesel",
  "Hybrid",
  "Plug-in hybrid",
  "Electricity",
  "Other",
  "Unknown",
];
function MenuField({ service, level, params, value, onChange, disabled, reportModels }) {
  const key = JSON.stringify(params);
  const [result, setResult] = useState(null),
    [attempt, retry] = useState(0);
  useEffect(() => {
    let live = true;
    const cacheKey = level + key;
    const cached = menuCache.get(cacheKey);
    setResult({ options: cached || [], loading: !disabled, cached: !!cached });
    if (!disabled)
      service
        .call({
          op: "accountVehicleMenu",
          level,
          ...JSON.parse(key),
          includeStatus: true,
        })
        .then((v) => {
          const options = Array.isArray(v) ? v : v.options;
          menuCache.set(cacheKey, options);
          if (live){setResult({ options, cached: v.cached });if(reportModels)reportModels({key,options});}
        })
        .catch(() => {
          if (live)
            setResult({
              options: cached || [],
              failed: true,
              cached: !!cached,
            });
        });
    return () => {
      live = false;
    };
  }, [service, level, key, disabled, attempt,reportModels]);
  const options = result?.options || [];
  return (
    <label>
      {labels[level] || "Exact EPA configuration"}
      <select
        disabled={disabled || (result?.loading && !options.length)}
        value={value || ""}
        onChange={(e) =>
          onChange(
            e.target.value,
            options.find((o) => o.value === e.target.value)?.label,
          )
        }
      >
        <option value="">
          {result?.loading
            ? "Loading…"
            : !disabled && !options.length && !result?.failed
              ? "No matches"
              : "Choose…"}
        </option>
        {value && !options.some((o) => o.value === value) && (
          <option value={value}>
            {level === "options" ? "Saved configuration" : value}
          </option>
        )}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      {result?.cached && <small>Previously retrieved options</small>}
      {result?.failed && (
        <small>
          EPA lookup unavailable.{" "}
          <button type="button" onClick={() => retry((v) => v + 1)}>
            Retry
          </button>
        </small>
      )}
    </label>
  );
}
function VehicleCatalogue({ service, car, setCar, onSelect, epaId }) {
  const [manual, setManual] = useState(false);
  const [detail, setDetail] = useState(null),
    [detailRetry, retryDetails] = useState(0);
  const { year, make, model } = car;
  const [models,reportModels]=useState(null);
  const listed=models?.key===JSON.stringify({year,make}) && models.options.some(entry=>entry.value===model);

  useEffect(() => {
    let live = true;
    setDetail(null);
    if (epaId && !manual)
      service
        .call({
          op: "accountVehicleMenu",
          level: "options",
          year,
          make,
          model,
          detailId: epaId,
        })
        .then((value) => {
          if (live) setDetail(value);
        })
        .catch(() => {
          if (live) setDetail({ failed: true });
        });
    return () => {
      live = false;
    };
  }, [epaId, manual, year, make, model, service, detailRetry]);
  function change(k, value) {
    setCar({ ...car, [k]: value });
  }
  const select = (k, options) => (
    <label>
      {labels[k]}
      <select value={car[k] || ""} onChange={(e) => change(k, e.target.value)}>
        <option value="">Choose…</option>
        {[...new Set([...(car[k] ? [car[k]] : []), ...options])].map((v) => (
          <option key={v}>{v}</option>
        ))}
      </select>
    </label>
  );
  return (
    <fieldset>
      <legend>Vehicle details</legend>
      <label className="manual-toggle">
        <input
          type="checkbox"
          checked={manual}
          onChange={(e) => {
            setManual(e.target.checked);
            onSelect("");
          }}
        />{" "}
        Enter vehicle manually
      </label>
      <div className="vehicle-grid">
        {manual ? (
          ["year", "make", "model", "trim"].map((k) => (
            <label key={k}>
              {labels[k]}
              <input
                value={car[k]}
                onChange={(e) => change(k, e.target.value)}
              />
            </label>
          ))
        ) : (
          <>
            {["year", "make", "model", "options"].map((level, i) => {
              const parents = ["year", "make", "model"].slice(0, i);
              return (
                <MenuField
                  key={level}
                  service={service}
                  level={level}
                  params={Object.fromEntries(parents.map((k) => [k, car[k]]))}
                  reportModels={level==="model"?reportModels:undefined}
                  disabled={parents.some((k) => !car[k]) || (level==="options"&&!listed)}
                  value={level === "options" ? epaId : car[level]}
                  onChange={(value, label) => {
                    if (level === "options") {
                      onSelect(value);
                      setCar({ ...car, trim: label || "" });
                      return;
                    }
                    const next = { ...car, [level]: value, trim: "", fuel: "" };
                    for (const k of ["year", "make", "model"].slice(i + 1))
                      next[k] = "";
                    onSelect("");
                    setCar(next);
                  }}
                />
              );
            })}
          </>
        )}
        {!manual&&model&&models?.key===JSON.stringify({year,make})&&!listed&&<p>“{model}” is your registered model. Select the matching EPA model variant above to see its engines and transmissions.</p>}
        {select("state", jurisdictions)}
        <label>
          License plate
          <input
            value={car.plate}
            onChange={(e) => change("plate", e.target.value)}
          />
        </label>
        <label>
          Passenger seats (exclude driver)
          <input
            type="number"
            min="1"
            max="15"
            value={car.seats}
            onChange={(e) => change("seats", e.target.value)}
          />
        </label>
        {(manual || !epaId) && select("fuel", fuelTypes)}
      </div>
      {detail?.failed ? (
        <p role="status">
          EPA details unavailable.{" "}
          <button
            type="button"
            className="secondary"
            onClick={() => retryDetails((n) => n + 1)}
          >
            Retry details
          </button>
        </p>
      ) : detail?.configuration ? (
        <p>
          <strong>{detail.configuration}</strong>
          <br />
          {detail.electric
            ? detail.combinedMPGe +
              " MPGe · " +
              detail.kWhPer100Miles +
              " kWh/100 mi"
            : [
                detail.cityMPG + " city",
                detail.highwayMPG + " highway",
                detail.combinedMPG + " combined MPG",
              ].join(" · ")}{" "}
          · {detail.fuel}
          {detail.cached ? " · Previously retrieved" : ""}
        </p>
      ) : (
        car.trim && <p>{car.trim}</p>
      )}
    </fieldset>
  );
}
function useData(fetcher) {
  const [data, D] = useState(null),
    [error, E] = useState(""),
    [rev, R] = useState(0);
  useEffect(() => {
    let live = true;
    D(null);
    E("");
    fetcher()
      .then((v) => live && D(v))
      .catch((e) => live && E(readableError(e)));
    return () => {
      live = false;
    };
  }, [fetcher, rev]);
  return [data, error, () => R((n) => n + 1)];
}
async function viewFile(service, id) {
  const w = window.open("about:blank", "_blank");
  if (!w) throw Error("Allow a new tab to view the document.");
  w.opener = null;
  try {
    const v = await service.call({ op: "accountFile", id });
    const url = URL.createObjectURL(
      new Blob([Uint8Array.from(atob(v.content), (c) => c.charCodeAt(0))], {
        type: v.type,
      }),
    );
    w.location.replace(url);
    setTimeout(() => URL.revokeObjectURL(url), 120000);
  } catch (e) {
    w.close();
    throw e;
  }
}
export function ReviewQueue({ service }) {
  const fetcher = useCallback(
    () => service.call({ op: "accountQueue" }),
    [service],
  );
  const [items, error, reload] = useData(fetcher),
    [filter, F] = useState("pending"),
    [reasons, R] = useState({}),
    [msg, M] = useState(""),
    [busy, B] = useState(false),
    [pendingDecision, setPendingDecision] = useState(null);
  useDirty(Object.values(reasons).some(Boolean));
  async function decide(item, status) {
    if (busy) return;
    B(true);
    try {
      await service.call({
        op: "accountDecision",
        id: item.id,
        revision: item.revision,
        reason: reasons[item.id] || "",
        status,
      });
      M("Decision recorded.");
      setPendingDecision(null);
      R({});
      reload();
    } catch (e) {
      M(readableError(e));
    } finally {
      B(false);
    }
  }
  return (
    <section className="account-review">
      {pendingDecision && (
        <div className="account-confirm-backdrop" role="presentation">
          <div role="alertdialog" aria-modal="true" aria-labelledby="review-confirm-title" className="account-confirm-dialog">
            <h2 id="review-confirm-title">{pendingDecision.status === "approved" ? "Approve" : "Reject"} submission?</h2>
            <p>Review this decision for {pendingDecision.item.label || "this submission"}.</p>
            <button autoFocus disabled={busy} onClick={() => setPendingDecision(null)}>Keep reviewing</button>{" "}
            <button disabled={busy} onClick={() => decide(pendingDecision.item, pendingDecision.status)}>Confirm decision</button>
          </div>
        </div>
      )}
      <h2>Vehicle and credential reviews</h2>
      <label>
        Status
        <select value={filter} onChange={(e) => F(e.target.value)}>
          {["pending", "approved", "rejected", "expiring", "expired"].map(
            (k) => (
              <option key={k}>{k}</option>
            ),
          )}
        </select>
      </label>
      {error && (
        <p role="alert">
          {error} <button onClick={reload}>Retry</button>
        </p>
      )}
      {items && (
        <p>
          {items.filter((i) => i.status === filter).length} {filter}
        </p>
      )}
      {items
        ?.filter((i) => i.status === filter)
        .map((i) => (
          <article key={i.id} className="formcard">
            <h3>
              {i.name} · {labels[i.type] || "Vehicle"}
            </h3>
            <p>
              {i.vehicleLabel} ·{" "}
              {i.kind === "expiry"
                ? "Expires " + i.end
                : "Submitted " + new Date(i.submitted).toLocaleDateString()}
            </p>
            {i.fields && (
              <dl>
                {Object.entries(i.fields).map(([k, v]) => (
                  <React.Fragment key={k}>
                    <dt>{labels[k]}</dt>
                    <dd>
                      {i.previous?.[k] && i.previous[k] !== v
                        ? i.previous[k] + " → "
                        : ""}
                      {v || "Unrecorded"}
                    </dd>
                  </React.Fragment>
                ))}
              </dl>
            )}
            {i.kind === "document" && (
              <>
                <p>
                  {i.start} through {i.end}
                </p>
                <button
                  onClick={() =>
                    viewFile(service, i.id).catch((e) => M(readableError(e)))
                  }
                >
                  View private document
                </button>
              </>
            )}
            {i.status === "pending" ? (
              <>
                <label>
                  Review reason
                  <input
                    value={reasons[i.id] || ""}
                    onChange={(e) => R({ ...reasons, [i.id]: e.target.value })}
                  />
                </label>
                <button disabled={busy} onClick={() => setPendingDecision({ item: i, status: "approved" })}>
                  Approve item
                </button>{" "}
                <button
                  disabled={busy || !reasons[i.id]?.trim()}
                  onClick={() => setPendingDecision({ item: i, status: "rejected" })}
                >
                  Reject item
                </button>
              </>
            ) : (
              <p>{i.reason}</p>
            )}
          </article>
        ))}
      <p role="status">{msg}</p>
    </section>
  );
}
export default function MyAccount({ service, user, access }) {
  const leave=useLeave(); const [query]=useSearchParams();
  const fetcher = useCallback(
    () => service.call({ op: "accountIdentity" }),
    [service],
  );
  const [identity, error, reload] = useData(fetcher),
    [chosen, choose] = useState(null);
  if (!identity)
    return (
      <p role="status">
        {error || "Loading memberships…"}{" "}
        {error && <button onClick={reload}>Retry</button>}
      </p>
    );
  const role =
    chosen || (identity.driver ? "driver" : identity.rider ? "rider" : null);
  return (
    <>
      {identity.driver && identity.rider && (
        <label>
          Account view
          <select value={role} onChange={(e) => {const next=e.target.value;leave(()=>choose(next));}}>
            <option>driver</option>
            <option>rider</option>
          </select>
        </label>
      )}
      {identity.linkPending && (
        <p>
          An older profile requires an administrator to confirm its ownership.{" "}
          <Link to="/support">Contact support</Link>
        </p>
      )}
      {role ? (
        <Workspace key={role+"-"+(query.get("section")||"Overview")} {...{ role, service, user }} />
      ) : (
        <p>
          No rider or driver membership is confirmed.{" "}
          <Link to="/support">Account support</Link>
        </p>
      )}
      {access?.admin && <Link to="/admin">Operations</Link>}
    </>
  );
}
function Workspace({ role, service, user }) {
  const confirmation = useConfirmAction();
  const driver = role === "driver";
  const sections = [
    "Overview",
    "Personal profile",
    ...(driver
      ? ["My vehicles", "Documents", "Operating expenses", "Earnings"]
      : ["My Passengers", "Saved places", "Wallet"]),
    "Ride history",
    "Security and support",
  ];
  const [params, setParams] = useSearchParams();
  const section = sections.includes(params.get("section"))
    ? params.get("section")
    : "Overview";
  function S(value) {
    setParams((previous) => {
      const next = new URLSearchParams(previous);
      next.set("section", value);
      return next;
    });

  }
  const [renewing, setRenewing] = useState(false);
  const [stripeStatus, setStripeStatus] = useState(null);
  useEffect(() => {
    if (!driver || section !== "Earnings") return;
    let active = true;
    const refreshStatus = () => {
      if (document.visibilityState === "visible")
        service.stripe({ op: "accountStatus" })
          .then(value => { if (active) setStripeStatus(value); })
          .catch(() => { if (active) setStripeStatus({ status: "unavailable" }); });
    };
    refreshStatus();
    window.addEventListener("focus", refreshStatus);
    document.addEventListener("visibilitychange", refreshStatus);
    return () => {
      active = false;
      window.removeEventListener("focus", refreshStatus);
      document.removeEventListener("visibilitychange", refreshStatus);
    };
  }, [driver, section, service]);
  const [rev, R] = useState(0),
    [busy, B] = useState(false),
    [msg, M] = useState("");
  const fetcher = useCallback(async () => {
    const p = await service.call({ op: "load", role });
    return p;
  }, [service, role, rev]); // eslint-disable-line react-hooks/exhaustive-deps
  const [profile, error, retry] = useData(fetcher);
  const [fleet, F] = useState(null),
    [econ, E] = useState(null),
    [rows, H] = useState(null),
    [problem, P] = useState("");
  useEffect(() => {
    const submission = params.get("submission");
    if (submission && fleet?.items?.some((item) => item.id === submission)) {
      document.getElementById("submission-" + submission)?.scrollIntoView({ block: "center" });
    }
  }, [params, fleet, section]);
  const [prefs, Q] = useState({}),
    [car, C] = useState(null),
    [vehicle, V] = useState(""),
    [type, T] = useState("license"),
    [file, U] = useState(null),
    [start, A] = useState(""),
    [end, Z] = useState("");
  useEffect(() => {
    let live = true;
    P("");
    H(null);
    const run = async () => {
      if (
        driver &&
        ["Documents", "My vehicles", "Overview", "Operating expenses"].includes(
          section,
        )
      ) {
        const f = await service.call({ op: "accountFleet" });
        if (live) {
          F(f);
          V((v) =>
            f.vehicles.some((c) => c.id === v)
              ? v
              : f.active || f.vehicles[0]?.id || "",
          );
        }
      }
      if (["My vehicles", "Operating expenses"].includes(section)) {
        const e = await service.call({
          op: "economics",
          role,
          economicsVersion: 2,
        });
        if (live) E(e);
      }
      if (["Ride history", "Earnings", "Wallet"].includes(section)) {
        const r = await service.call({
          op: "personalRecords",
          role,
          section: section === "Ride history" ? "history" : "settlements",
        });
        if (live) H(r);
      }
    };
    run().catch((e) => live && P(readableError(e)));
    return () => {
      live = false;
    };
  }, [driver, role, service, section, rev]);
  useEffect(() => {
    if (profile)
      Q(
        Object.fromEntries(
          (driver
            ? ["efficiency", "price", "wearCentsPerMile"]
            : ["home", "work", "contact"]
          ).map((k) => [
            k,
            profile.savedSettings?.[k] ??
              (k === "efficiency" ? econ?.manualEfficiency : null) ??
              "",
          ]),
        ),
      );
  }, [driver, profile, econ]);
  async function act(fn, success) {
    if (busy) return;
    B(true);
    M("");
    try {
      await fn();
      M(success);
      R((n) => n + 1);
    } catch (e) {
      M(readableError(e));
    } finally {
      B(false);
    }
  }
  async function startStripeTestOnboarding() {
    if (busy) return;
    B(true);
    M("");
    try {
      const result = await service.stripe({ op: "onboard" });
      if (result.url) window.location.assign(result.url);
      else M("Stripe test payout account is ready.");
    } catch (e) {
      M(readableError(e));
    } finally {
      B(false);
    }
  }
  const [displayName, setDisplayName] = useState("");
  useEffect(() => {
    if (profile)
      setDisplayName(profile.displayName || profile.fields.name || "");
  }, [profile]);
  const [epaId, setEpaId] = useState("");

  const leave=useLeave();
  const [baseline,setBaseline]=useState(null),[photoDirty,setPhotoDirty]=useState(false),[savedPhoto,setSavedPhoto]=useState("");
  function editVehicle(v) {
    V(v.id);
    const pending=fleet.items.find(i=>i.kind==="vehicle"&&i.vehicle===v.id&&i.status==="pending");
    const selection=pending?.selection?.id || (v.id===fleet.active?econ?.selection?.id:null)||v.selection?.id||"";
    const fields={...emptyCar,...(v.id===fleet.active?Object.fromEntries(Object.keys(emptyCar).map(k=>[k,profile?.fields?.[k]||""])):{}),...v.fields,...pending?.fields};
    setEpaId(selection);C(fields);setBaseline({fields,selection});
  }
  const pendingVehicle=fleet?.items.find(i=>i.kind==="vehicle"&&i.vehicle===vehicle&&i.status==="pending");
  const personalDirty=!!profile&&displayName!==(profile.displayName||profile.fields.name||"");
  const prefDirty=!!profile&&Object.entries(prefs).some(([k,v])=>String(v)!==String(profile.savedSettings?.[k]??(k==="efficiency"?econ?.manualEfficiency:null)??""));
  useDirty((section==="Personal profile"&&(photoDirty||personalDirty))||(["Operating expenses","Saved places"].includes(section)&&prefDirty)||(section==="My vehicles"&&car&&baseline&&(epaId!==baseline.selection||Object.keys(emptyCar).some(k=>car[k]!==baseline.fields[k])))||(section==="Documents"&&renewing&&!!(file||start||end)));
  const current = fleet?.vehicles.find((v) => v.id === vehicle);
  const status = (i) => i.status + (i.reason ? " · " + i.reason : "");
  return (
    <div className="account-layout">
      {confirmation.dialog}
      <label className="account-picker">
        Account section
        <select value={section} onChange={(e) => S(e.target.value)}>
          {sections.map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      </label>
      <nav aria-label="My account sections">
        {sections.map((s) => (
          <button
            key={s}
            aria-current={s === section ? "page" : undefined}
            onClick={() => {
              S(s);
            }}
          >
            <AccountIcon name={s} />
            {s}
          </button>
        ))}
      </nav>
      <section>
        <h2>{section}</h2>
        {error && (
          <p role="alert">
            {error} <button onClick={retry}>Retry</button>
          </p>
        )}
        {problem && (
          <p role="alert">
            {problem} <button onClick={() => R((n) => n + 1)}>Retry</button>
          </p>
        )}
        {msg && <p role="status">{msg}</p>}
        {!profile && !error && <p>Loading profile…</p>}
        {profile && section === "Overview" && (<AccountOverview profile={profile} user={user} role={role} fleet={fleet} onSection={S} onSubmission={(item) => setParams({ section: item.kind === "vehicle" ? "My vehicles" : "Documents", submission: item.id })} />)}
        {profile && section === "My Passengers" && <MyPassengers service={service}
          ownerName={profile.displayName || profile.fields.name || user.displayName} confirmation={confirmation} />}
        {profile && section === "Personal profile" && (
          <>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                act(
                  () => service.call({ op: "accountPersonal", displayName }),
                  "Display name saved.",
                );
              }}
            >
              <label>
                Display name
                <input
                  value={displayName}
                  maxLength={100}
                  required
                  onChange={(e) => setDisplayName(e.target.value)}
                />
              </label>
              {photoDirty&&<small>Save your picture before saving your display name.</small>}
              <button disabled={busy||photoDirty||!personalDirty}>Save display name</button>
            </form>
            <dl>
              <dt>Registered name</dt>
              <dd>{profile.fields.name}</dd>
              <dt>Phone</dt>
              <dd>{profile.fields.phone || "Not recorded"}</dd>
              <dt>Email</dt>
              <dd>
                {user.email} ·{" "}
                {user.emailVerified ? "Verified" : "Verification pending"}
              </dd>
            </dl>

            <ProfilePicture service={service} photo={savedPhoto||profile.profilePhoto||user.photoURL} onDirty={setPhotoDirty} onSaved={setSavedPhoto}/>
            <p>
              For a change to verified identity or phone,{" "}
              <Link to="/support">contact support</Link>.
            </p>
          </>
        )}
        {section === "My vehicles" && fleet && (
          <>
            <div className="current-vehicle-summary" role="status">
              <strong>Current vehicle for ride requests</strong>
              <span>{fleet.vehicles.find((v) => v.id === fleet.active)?.label || "No vehicle selected"}</span>
              <small>Only this vehicle is used when you go online. Switching vehicles takes you offline until you go online again.</small>
              {fleet.testVehicleOverride?.vehicleId === fleet.active && <small>Administrator test override active. Vehicle documents retain their recorded status.</small>}
            </div>
            {[...fleet.vehicles].sort((a,b) => Number(b.id === fleet.active) - Number(a.id === fleet.active)).map((v) => (
              <article key={v.id} className={v.id === fleet.active ? "current-vehicle-card" : ""}>
                <h3>{[v.fields?.year, v.fields?.make, v.fields?.model].filter(Boolean).join(" ") || v.label} {v.id === fleet.active && <span className="current-vehicle-badge">Current vehicle</span>}</h3>
                <p>
                  {v.status === "approved" ? "Approved" : v.status === "pending" ? "Pending review" : v.status === "retired" ? "Retired" : "Status unconfirmed"} ·{" "}
                  {v.fields?.seats || "Unrecorded"} passenger seats ·{" "}
                  {v.fields?.plate}
                </p>
                <button type="button" className="secondary" onClick={() => S("Documents")}>View vehicle documents</button>
                {v.id !== fleet.active && v.status === "approved" && (() => {
                  const missing = (fleet.vehicleCredentials?.[v.id] || []).filter((c) => c.status !== "approved");
                  return missing.length ? <p className="vehicle-switch-note">{fleet.simulatedVehicleTesting ? "Available for your simulated ride test. Document approvals stay unchanged." : `Document review needed: ${missing.map((c) => c.type).join(" and ")}.`} {!fleet.simulatedVehicleTesting && <button type="button" className="secondary" onClick={() => S("Documents")}>View documents</button>}</p> : null;
                })()}
                {v.status !== "retired" && (
                  <>
                    <button
                      onClick={() => {
                        leave(()=>editVehicle(v));
                      }}
                    >
                      Edit vehicle
                    </button>
                    {v.id !== fleet.active && (
                      <button
                        disabled={busy}
                        onClick={() =>
                          act(
                            () =>
                              service.call({
                                op: "accountSwitch",
                                vehicle: v.id,
                              }),
                            `${v.label} is now your current vehicle. Go online when ready.`,
                          )
                        }
                      >
                        Select vehicle
                      </button>
                    )}
                    <details>
                      <summary>More actions</summary>
                      <button
                        className="destructive"
                        disabled={busy}
                        onClick={() =>
                          confirmation.request("Retire this vehicle from new requests?", () => act(
                            () =>
                              service.call({
                                op: "accountRetire",
                                vehicle: v.id,
                              }),
                            "Vehicle retired.",
                          ))
                        }
                      >
                        Retire vehicle
                      </button>
                    </details>
                  </>
                )}
              </article>
            ))}
            <button
              onClick={() => {
                leave(()=>{V(crypto.randomUUID());setBaseline({fields:{...emptyCar},selection:""});
                setEpaId("");
                C({ ...emptyCar });});
              }}
            >
              Add vehicle
            </button>
            {car && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  act(async () => {
                    const original = { ...profile?.fields, ...current?.fields };
                    if (
                      epaId &&
                      vehicle === fleet.active &&
                      [
                        "year",
                        "make",
                        "model",
                        "plate",
                        "state",
                        "seats",
                        "fuel",
                      ].every(
                        (k) =>
                          String(car[k] || "") === String(original[k] || ""),
                      )
                    ) {
                      await service.call({
                        op: "economics",
                        role,
                        economicsVersion: 2,
                        epaId,
                      });
                      C(null);
                      return;
                    }
                    await service.call({
                      op: "accountSubmit",
                      kind: "vehicle",
                      id: crypto.randomUUID(),
                      vehicle,
                      fields: car,
                      epaId,
                    });
                    C(null);
                  }, "Vehicle update saved. Material changes appear in review history.");
                }}
              >
                {pendingVehicle&&<p role="status">These saved changes are awaiting administrator review. Your approved vehicle remains active.</p>}
                <fieldset disabled={!!pendingVehicle}>
                <VehicleCatalogue
                  {...{ service, car }}
                  setCar={C}
                  onSelect={setEpaId}
                  epaId={epaId}
                />
                <button disabled={busy||!!pendingVehicle}>Save vehicle</button></fieldset>
              </form>
            )}
          </>
        )}
        {section === "Documents" && fleet && (
          <>
            <p>
              Application agreement:{" "}
              {profile?.agreementRecorded
                ? "Acceptance recorded"
                : "Acceptance unrecorded"}
            </p>
            {["Driver credentials", "Vehicle credentials"].map(
              (group, index) => (
                <div key={group}>
                  <h3>{group}</h3>
                  {!!index && (
                    <label>
                      Vehicle
                      <select
                        value={vehicle}
                        onChange={(e) => {
                          const value=e.target.value;leave(()=>{V(value);setRenewing(false);U(null);A("");Z("");});
                        }}
                      >
                        {fleet.vehicles
                          .filter((v) => v.status !== "retired")
                          .map((v) => (
                            <option key={v.id} value={v.id}>
                              {v.label}
                            </option>
                          ))}
                      </select>
                    </label>
                  )}
                  {(index
                    ? (
                        fleet.vehicleCredentials?.[vehicle] ||
                        (vehicle === fleet.active ? fleet.credentials : [])
                      ).filter((c) => c.type !== "license")
                    : fleet.credentials.filter((c) => c.type === "license")
                  ).map((c) => {
                    const files = (profile?.documentTypes || []).filter(
                      (k) =>
                        (!index || vehicle === fleet.active) &&
                        k.toLowerCase().includes(c.type),
                    );
                    const entry = fleet.items.find((i) => i.id === c.version),
                      pending = fleet.items.find(
                        (i) =>
                          i.status === "pending" &&
                          i.type === c.type &&
                          (!index || i.vehicle === vehicle),
                      );
                    return (
                      <article className="credential-row" key={c.type}>
                        <div>
                          <strong>{labels[c.type]}</strong>
                          <small>
                            {c.status === "unrecorded"
                              ? "Not recorded"
                              : c.status}
                            {entry?.start && " · from " + entry.start}
                            {c.expires && " · expires " + c.expires}
                            {pending && " · replacement pending review"}
                          </small>
                        </div>
                        <div>
                          {files.map(
                            (k) =>
                              profile.documentLinks?.[k] && (
                                <a
                                  key={k}
                                  href={profile.documentLinks[k]}
                                  target="_blank"
                                  rel="noreferrer"
                                >
                                  View{" "}
                                  {k.includes("back")
                                    ? "back"
                                    : k.includes("front")
                                      ? "front"
                                      : "file"}{" "}
                                </a>
                              ),
                          )}
                          {entry && (
                            <button
                              className="secondary"
                              onClick={() =>
                                viewFile(service, entry.id).catch(() =>
                                  M("Document could not be opened."),
                                )
                              }
                            >
                              View
                            </button>
                          )}
                          <button
                            disabled={!!pending}
                            className="secondary"
                            onClick={() => {
                              leave(()=>{T(c.type);
                              U(null);
                              A("");
                              Z("");
                              setRenewing(true);});
                            }}
                          >
                            Renew / upload
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              ),
            )}
            {renewing && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  act(async () => {
                    const path = await service.upload(user.uid, type, file);
                    await service.call({
                      op: "accountSubmit",
                      id: crypto.randomUUID(),
                      kind: "document",
                      vehicle,
                      type,
                      path,
                      start,
                      end,
                    });
                    U(null);
                    setRenewing(false);
                  }, "Replacement submitted for review.");
                }}
              >
                <h3>Replace {labels[type].toLowerCase()}</h3>
                <div className="vehicle-grid">
                  <label>
                    Effective date
                    <input
                      type="date"
                      required
                      value={start}
                      onChange={(e) => A(e.target.value)}
                    />
                  </label>
                  <label>
                    Expiration date
                    <input
                      required
                      type="date"
                      value={end}
                      onChange={(e) => Z(e.target.value)}
                    />
                  </label>
                </div>
                <label>
                  Replacement document · PDF or image, up to 5 MB
                  <input
                    type="file"
                    required
                    accept="application/pdf,image/png,image/jpeg,image/webp"
                    onChange={(e) => U(e.target.files[0])}
                  />
                </label>
                <button
                  disabled={busy || !file || (type !== "license" && !current)}
                >
                  {busy ? "Submitting…" : "Submit replacement"}
                </button>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => leave(()=>{setRenewing(false);U(null);A("");Z("");})}
                >
                  Cancel
                </button>
              </form>
            )}
            {renewing && (
              <details>
                <summary>Credential actions</summary>{" "}
                <button
                  disabled={busy}
                  onClick={() =>
                    confirmation.request("Report this credential invalid and restrict new driving activity?", () => act(
                      () =>
                        service.call({
                          op: "accountRevoke",
                          type,
                          vehicle,
                          id: crypto.randomUUID(),
                        }),
                      "Invalidity reported.",
                    ))
                  }
                >
                  Report selected credential invalid
                </button>
              </details>
            )}
          </>
        )}
        {fleet &&
          section === "Documents" &&
          fleet.items
            .filter(
              (i) =>
                i.kind === (section === "Documents" ? "document" : "vehicle"),
            )
            .map((i) => (
              <p key={i.id} id={"submission-" + i.id}>
                {labels[i.type] ||
                  [i.fields?.year, i.fields?.make, i.fields?.model].join(
                    " ",
                  )}{" "}
                · {status(i)}{" "}
                {i.kind === "document" && (
                  <button
                    onClick={() =>
                      viewFile(service, i.id).catch((e) => M(readableError(e)))
                    }
                  >
                    View submission
                  </button>
                )}
              </p>
            ))}
        {section === "Operating expenses" && econ && (
          <>
            <h3>
              {fleet?.vehicles.find((v) => v.id === fleet.active)?.label ||
                "Active vehicle"}
            </h3>
            <p>
              {econ.selection?.configuration ||
                (econ.options.length
                  ? "Choose the exact EPA configuration for this vehicle."
                  : econ.issue || "No matching EPA configuration found.")}
            </p>
            {econ.selection && (
              <p>
                {econ.selection.electric
                  ? econ.selection.combinedMPGe +
                    " MPGe · " +
                    econ.selection.kWhPer100Miles +
                    " kWh/100 mi"
                  : [
                      "City " + (econ.selection.cityMPG ?? "—"),
                      "Highway " + (econ.selection.highwayMPG ?? "—"),
                      "Combined " +
                        (econ.selection.combinedMPG ?? "—") +
                        " MPG",
                    ].join(" · ")}
              </p>
            )}
            <button
              className="secondary"
              onClick={() => {
                S("My vehicles");
              }}
            >
              Manage active vehicle
            </button>
            {econ.observed && (
              <small>
                {" "}
                Fuel price observed{" "}
                {new Date(econ.observed).toLocaleDateString()}
              </small>
            )}
          </>
        )}
        {["Operating expenses", "Saved places"].includes(section) &&
          profile &&
          (section !== "Operating expenses" || econ) && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                act(
                  () =>
                    service.call({
                      op: "accountPreferences",
                      role,
                      fields: prefs,
                    }),
                  "Preferences saved.",
                );
              }}
            >
              {driver ? (
                <ExpenseFields {...{ prefs, profile, econ }} set={Q} />
              ) : (
                <Fields values={prefs} set={Q} />
              )}
              <button
                disabled={
                  busy ||
                  Object.keys(prefs).every(
                    (k) =>
                      String(prefs[k]) ===
                      String(
                        profile?.savedSettings?.[k] ??
                          (k === "efficiency"
                            ? econ?.manualEfficiency
                            : null) ??
                          "",
                      ),
                  )
                }
              >
                Save preferences
              </button>
            </form>
          )}
        {["Ride history", "Earnings", "Wallet"].includes(section) && (
          <>
            {driver && section === "Earnings" && (
              <div className="account-stripe-onboarding">
                <h3>Stripe test payouts</h3>
                <p role="status">{stripeStatus?.status === "ready"
                  ? "Test payouts ready · transfers active · no real money moves."
                  : stripeStatus?.status === "onboarding"
                    ? "Stripe test onboarding is incomplete."
                    : stripeStatus?.status === "unavailable"
                      ? "Could not refresh Stripe status. Return to this page to retry."
                      : stripeStatus?.status === "not_started"
                        ? "No Stripe test payout account yet."
                        : "Checking Stripe test status…"}</p>
                {stripeStatus?.status !== "ready" && <button disabled={busy} onClick={startStripeTestOnboarding}>
                  {busy ? "Opening Stripe…" : stripeStatus?.status === "onboarding" ? "Continue test onboarding" : "Set up test payouts"}
                </button>}
              </div>
            )}
            {section !== "Ride history" && (
              <p>Live payments and payouts are disabled.</p>
            )}
            {rows === null && !problem && <p role="status">Loading records…</p>}
            {rows?.length === 0 && (
              <p>
                {section === "Ride history"
                  ? "No rides recorded for this account."
                  : section === "Earnings"
                    ? "No earnings recorded for this driver."
                    : "No payment history recorded."}
              </p>
            )}
            {!!rows?.length && (
              <table>
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>{section === "Ride history" ? "Route" : "Amount"}</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.id}>
                      <td>
                        {r.time
                          ? new Date(r.time).toLocaleDateString()
                          : "Unrecorded"}
                      </td>
                      <td>
                        {section === "Ride history"
                          ? [r.pickup, r.dropoff].filter(Boolean).join(" → ") ||
                            "Route unrecorded"
                          : money(r.amountCents)}
                      </td>
                      <td>
                        {r.status || "Recorded"}{" "}
                        {r.simulated ? "· simulated" : ""}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </>
        )}
        {section === "Security and support" && (
          <>
            <button
              disabled={busy}
              onClick={() =>
                act(
                  () => sendPasswordResetEmail(service.auth, user.email),
                  "Password reset email sent.",
                )
              }
            >
              Send password reset email
            </button>
            {!user.emailVerified && (
              <button
                onClick={() =>
                  act(
                    () => sendEmailVerification(user),
                    "Verification email sent.",
                  )
                }
              >
                Verify email
              </button>
            )}{" "}
            <Link to="/support">Contact support</Link>
          </>
        )}
      </section>
    </div>
  );
}

