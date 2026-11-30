import React, { useCallback, useEffect, useState } from "react";
import { sendPasswordResetEmail, sendEmailVerification } from "firebase/auth";
import { Link } from "react-router-dom";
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
function Fields({ values, set }) {
  return Object.entries(values).map(([k, v]) => (
    <label key={k}>
      {labels[k] || k}
      <input
        value={v ?? ""}
        onChange={(e) => set({ ...values, [k]: e.target.value })}
      />
    </label>
  ));
}
function VehicleCatalogue({ service, car, setCar, onSelect }) {
  const levels = ["year", "make", "model", "options"];
  const [options, setOptions] = useState([]),
    [issue, setIssue] = useState(""),
    [selection, setSelection] = useState({});
  const level = levels.find((k) => !selection[k]);
  useEffect(() => {
    let live = true;
    setOptions([]);
    setIssue("");
    if (level)
      service
        .call({ op: "accountVehicleMenu", ...selection, level })
        .then((v) => {
          if (live) setOptions(v);
        })
        .catch((e) => {
          if (live) setIssue(e.message);
        });
    return () => {
      live = false;
    };
  }, [level, selection, service]);
  function pick(v) {
    if (!v) return;
    setSelection({ ...selection, [level]: v });
    if (level === "options") {
      onSelect(v);
      setCar({
        ...car,
        year: selection.year,
        make: selection.make,
        model: selection.model,
        trim: options.find((o) => o.value === v)?.label || "",
      });
    }
  }
  return (
    <fieldset>
      <legend>EPA vehicle lookup</legend>
      {Object.values(selection).slice(0, 3).join(" · ")}
      {level && (
        <label>
          {level === "options" ? "Exact configuration" : labels[level]}
          <select value="" onChange={(e) => pick(e.target.value)}>
            <option value="">Choose…</option>
            {options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
      )}
      <button
        type="button"
        onClick={() => {
          setSelection({});
          onSelect("");
        }}
      >
        Restart lookup
      </button>
      {issue && (
        <p role="status">{issue} You can enter the registered details below.</p>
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
      .catch((e) => live && E(e.message));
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
    [busy, B] = useState(false);
  async function decide(item, status) {
    if (busy || !window.confirm("Mark this submission " + status + "?")) return;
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
      R({});
      reload();
    } catch (e) {
      M(e.message);
    } finally {
      B(false);
    }
  }
  return (
    <section>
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
                    viewFile(service, i.id).catch((e) => M(e.message))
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
                <button disabled={busy} onClick={() => decide(i, "approved")}>
                  Approve item
                </button>{" "}
                <button
                  disabled={busy || !reasons[i.id]?.trim()}
                  onClick={() => decide(i, "rejected")}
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
      <h1>My account</h1>
      <p>
        {user.email} ·{" "}
        {user.emailVerified ? "Verified email" : "Email verification pending"}
      </p>
      {identity.driver && identity.rider && (
        <label>
          Account view
          <select value={role} onChange={(e) => choose(e.target.value)}>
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
        <Workspace key={role} {...{ role, service, user }} />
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
  const driver = role === "driver";
  const sections = [
    "Overview",
    "Personal profile",
    ...(driver
      ? ["My vehicles", "Documents", "Operating expenses", "Earnings"]
      : ["Saved places", "Wallet"]),
    "Ride history",
    "Security and support",
  ];
  const [section, S] = useState(
    () =>
      sections.find(
        (v) => v === new URLSearchParams(window.location.search).get("section"),
      ) || "Overview",
  );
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
        ["Documents", "My vehicles", "Overview"].includes(section)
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
      if (section === "Operating expenses") {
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
    run().catch((e) => live && P(e.message));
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
          ).map((k) => [k, profile.savedSettings?.[k] ?? ""]),
        ),
      );
  }, [driver, profile]);
  async function act(fn, success) {
    if (busy) return;
    B(true);
    M("");
    try {
      await fn();
      M(success);
      R((n) => n + 1);
    } catch (e) {
      M(e.message);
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
  const [manualMpg, setManualMpg] = useState("");
  const current = fleet?.vehicles.find((v) => v.id === vehicle);
  const status = (i) => i.status + (i.reason ? " · " + i.reason : "");
  return (
    <div className="account-layout">
      <nav aria-label="My account sections">
        {sections.map((s) => (
          <button
            key={s}
            aria-current={s === section ? "page" : undefined}
            onClick={() => {
              S(s);
              M("");
              C(null);
            }}
          >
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
        {profile && section === "Overview" && (
          <>
            <h3>{profile.fields.name || user.displayName || "Your profile"}</h3>
            <p>
              {role} · {profile.status}
            </p>
            {driver && (
              <>
                <p>
                  Dispatch requirements:{" "}
                  {profile.outstanding?.join(", ") || "None outstanding"}
                </p>
                <p>
                  Active vehicle:{" "}
                  {fleet?.vehicles.find((v) => v.id === fleet.active)?.label ||
                    "Unconfirmed"}
                </p>
                <button onClick={() => S("Documents")}>
                  Review credentials and renewals
                </button>
                <p>
                  {fleet?.items.filter((i) => i.status === "pending").length ??
                    "…"}{" "}
                  items awaiting review
                </p>
              </>
            )}
          </>
        )}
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
              <button disabled={busy}>Save display name</button>
            </form>
            <p>Registered name · {profile.fields.name}</p>
            <p>{profile.fields.phone || "Phone unrecorded"}</p>
            <p>{user.email}</p>
            {profile.profilePhoto && (
              <img src={profile.profilePhoto} alt="Profile" width="80" />
            )}
            <p>
              For a change to verified identity or phone,{" "}
              <Link to="/support">contact support</Link>.
            </p>
          </>
        )}
        {section === "My vehicles" && fleet && (
          <>
            {fleet.vehicles.map((v) => (
              <article key={v.id}>
                <h3>{v.label}</h3>
                <p>
                  {v.status} {v.id === fleet.active ? "· selected" : ""} ·{" "}
                  {v.fields?.seats || "Unrecorded"} passenger seats ·{" "}
                  {v.fields?.plate}
                </p>
                {v.status !== "retired" && (
                  <>
                    <button
                      onClick={() => {
                        V(v.id);
                        setEpaId("");
                        C({
                          ...emptyCar,
                          ...(v.id === fleet.active
                            ? Object.fromEntries(
                                Object.keys(emptyCar).map((k) => [
                                  k,
                                  profile?.fields?.[k] || "",
                                ]),
                              )
                            : {}),
                          ...v.fields,
                        });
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
                            "Selected vehicle updated. Go online when ready.",
                          )
                        }
                      >
                        Select vehicle
                      </button>
                    )}
                    <button
                      disabled={busy}
                      onClick={() =>
                        window.confirm(
                          "Retire this vehicle from new requests?",
                        ) &&
                        act(
                          () =>
                            service.call({
                              op: "accountRetire",
                              vehicle: v.id,
                            }),
                          "Vehicle retired.",
                        )
                      }
                    >
                      Retire vehicle
                    </button>
                  </>
                )}
              </article>
            ))}
            <button
              onClick={() => {
                V(crypto.randomUUID());
                setEpaId("");
                C({ ...emptyCar });
              }}
            >
              Add vehicle
            </button>
            {car && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  act(async () => {
                    await service.call({
                      op: "accountSubmit",
                      kind: "vehicle",
                      id: crypto.randomUUID(),
                      vehicle,
                      fields: car,
                      epaId,
                    });
                    C(null);
                  }, "Vehicle submitted for review.");
                }}
              >
                <VehicleCatalogue
                  {...{ service, car }}
                  setCar={C}
                  onSelect={setEpaId}
                />
                <Fields
                  values={car}
                  set={(value) => {
                    if (
                      ["year", "make", "model", "trim", "fuel"].some(
                        (k) => value[k] !== car[k],
                      )
                    )
                      setEpaId("");
                    C(value);
                  }}
                />
                <button disabled={busy}>Submit vehicle for review</button>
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
            {profile?.documentTypes?.map((k) => (
              <p key={k}>
                {k.replace(/_/g, " ")} ·{" "}
                {profile.verifiedDocuments?.includes(k)
                  ? "Verified"
                  : "On file"}{" "}
                {profile.documentLinks?.[k] && (
                  <a
                    href={profile.documentLinks[k]}
                    target="_blank"
                    rel="noreferrer"
                  >
                    View
                  </a>
                )}
              </p>
            ))}
            {fleet.credentials.map((c) => (
              <p key={c.type}>
                {labels[c.type]} · {c.status}{" "}
                {c.expires && " · expires " + c.expires}
              </p>
            ))}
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
                }, "Replacement submitted for review.");
              }}
            >
              <label>
                Credential
                <select value={type} onChange={(e) => T(e.target.value)}>
                  {["license", "insurance", "registration", "inspection"].map(
                    (k) => (
                      <option value={k} key={k}>
                        {labels[k]}
                      </option>
                    ),
                  )}
                </select>
              </label>
              {type !== "license" && (
                <label>
                  Vehicle
                  <select value={vehicle} onChange={(e) => V(e.target.value)}>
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
            </form>
            <button
              disabled={busy}
              onClick={() =>
                window.confirm(
                  "Report this credential invalid and restrict new driving activity?",
                ) &&
                act(
                  () =>
                    service.call({
                      op: "accountRevoke",
                      type,
                      vehicle,
                      id: crypto.randomUUID(),
                    }),
                  "Invalidity reported.",
                )
              }
            >
              Report selected credential invalid
            </button>
          </>
        )}
        {fleet &&
          ["My vehicles", "Documents"].includes(section) &&
          fleet.items
            .filter(
              (i) =>
                i.kind === (section === "Documents" ? "document" : "vehicle"),
            )
            .map((i) => (
              <p key={i.id}>
                {labels[i.type] ||
                  [i.fields?.year, i.fields?.make, i.fields?.model].join(
                    " ",
                  )}{" "}
                · {status(i)}{" "}
                {i.kind === "document" && (
                  <button
                    onClick={() =>
                      viewFile(service, i.id).catch((e) => M(e.message))
                    }
                  >
                    View submission
                  </button>
                )}
              </p>
            ))}
        {section === "Operating expenses" && econ && (
          <>
            <p>
              {econ.selection?.configuration ||
                econ.issue ||
                "Select the exact configuration for your registered vehicle."}
            </p>
            {econ.options.length > 0 && (
              <label>
                EPA configuration
                <select
                  value={econ.selection?.id || ""}
                  onChange={(e) =>
                    act(
                      () =>
                        service.call({
                          op: "economics",
                          role,
                          economicsVersion: 2,
                          epaId: e.target.value,
                        }),
                      "EPA configuration saved.",
                    )
                  }
                >
                  <option value="">Select configuration</option>
                  {econ.options.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <p>
              {econ.efficiency ?? "Unavailable"} mi/{econ.unit} ·{" "}
              {econ.efficiencySource}
            </p>
            {!!econ.warning && <p role="status">{econ.warning}</p>}
            {econ.unit === "gal" && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const n = Number(manualMpg);
                  if (!(n >= 5 && n <= 150))
                    return M("Enter MPG between 5 and 150.");
                  act(
                    () =>
                      service.call({
                        op: "economics",
                        role,
                        economicsVersion: 2,
                        manualMpg: n,
                      }),
                    "Manual MPG saved.",
                  );
                }}
              >
                <label>
                  Manual MPG override (optional, 5–150)
                  <input
                    type="number"
                    min="5"
                    max="150"
                    step="0.1"
                    value={manualMpg}
                    placeholder={econ.manualEfficiency ?? ""}
                    onChange={(e) => setManualMpg(e.target.value)}
                  />
                </label>
                <button type="submit">Save manual MPG</button>
                {econ.manualEfficiency != null && (
                  <button
                    type="button"
                    onClick={() => {
                      setManualMpg("");
                      act(
                        () =>
                          service.call({
                            op: "economics",
                            role,
                            economicsVersion: 2,
                            manualMpg: null,
                          }),
                        "Manual MPG cleared; using EPA.",
                      );
                    }}
                  >
                    Use EPA value
                  </button>
                )}
              </form>
            )}
            <p>
              {econ.price ?? "Unavailable"} per {econ.unit} · {econ.priceSource}{" "}
              {econ.observed && new Date(econ.observed).toLocaleDateString()}
            </p>
          </>
        )}
        {["Operating expenses", "Saved places"].includes(section) &&
          profile && (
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
              <Fields values={prefs} set={Q} />
              <button disabled={busy}>Save preferences</button>
            </form>
          )}
        {["Ride history", "Earnings", "Wallet"].includes(section) && (
          <>
            {section !== "Ride history" && (
              <p>Live payments and payouts are disabled.</p>
            )}
            {rows?.length === 0 && <p>No records found.</p>}
            {rows?.map((r) => (
              <article key={r.id}>
                {r.pickup ? r.pickup + " → " + r.dropoff : money(r.amountCents)}{" "}
                · {r.status || "Recorded"} {r.simulated ? " · simulated" : ""}
              </article>
            ))}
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
