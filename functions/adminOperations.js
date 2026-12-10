const admin = require("firebase-admin");
const { https } = require("firebase-functions");
const { FieldValue } = require("firebase-admin/firestore");
const fail = (code, msg) => {
  throw new https.HttpsError(code, msg);
};
const date = (v) => {
  const d = v?.toDate?.() || (v && new Date(v));
  return d && Number.isFinite(+d) ? d.toISOString() : "";
};
const str = (v) =>
  typeof v === "string" || typeof v === "number" ? String(v) : "";
const friendly = (v) =>
  str(v)
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[_-]/g, " ")
    .replace(/^./, (x) => x.toUpperCase());
const pick = (obj, keys) =>
  Object.fromEntries(
    keys
      .filter(
        (k) =>
          obj?.[k] != null &&
          ["string", "number", "boolean"].includes(typeof obj[k]),
      )
      .map((k) => [friendly(k), obj[k]]),
  );
const pending = [
  "pending",
  "submitted",
  "review_pending",
  "pending_review",
  "under_review",
  "background_check_pending",
];
const reviewStatus = (d) =>
  d.webApplication?.status ||
  d.approvalStatus?.status ||
  (["available", "online", "offline"].includes(d.status) ? "" : d.status) ||
  d.applicationStatus ||
  (d.submittedAt ? "submitted" : "unknown");
function contact(d = {}) {
  const p = {
    ...d.personal_info,
    ...d.personalInfo,
    ...d.webApplication?.fields,
  };
  return {
    name:
      p.name ||
      p.fullName ||
      [p.firstName || d.firstName, p.lastName || d.lastName]
        .filter(Boolean)
        .join(" ") ||
      d.displayName ||
      d.name ||
      "",
    email: d.email || p.email || "",
    phone: p.phone || p.phoneNumber || d.phoneNumber || d.phone || "",
  };
}
const vehicle = (d) => ({
  ...d.vehicle,
  ...d.vehicle_info,
  ...d.vehicleInfo,
  ...pickRaw(d.webApplication?.fields, [
    "year",
    "make",
    "model",
    "trim",
    "fuel",
    "seats",
    "efficiency",
  ]),
});
function pickRaw(obj, keys) {
  return Object.fromEntries(
    keys.filter((k) => obj?.[k] != null).map((k) => [k, obj[k]]),
  );
}
const labelVehicle = (v) =>
  [v.year, v.make, v.model, v.trim].filter(Boolean).join(" ");
const address = (v) =>
  str(v) ||
  v?.address ||
  v?.description ||
  (Number.isFinite(v?.lat) && Number.isFinite(v?.lng)
    ? v.lat.toFixed(4) + ", " + v.lng.toFixed(4)
    : "");
const money = (cents) =>
  Number.isFinite(cents) ? "$" + (cents / 100).toFixed(2) : "";
const snapshot = async (db, name) =>
  (await db.collection(name).get()).docs.map((d) => ({
    ...d.data(),
    _id: d.id,
    _version: d.updateTime.toDate().toISOString(),
  }));
function files(d) {
  const f = { ...d.document_upload, ...d.documents };
  for (const k of ["licenseFile", "registration", "insurance"])
    if (d.webApplication?.fields?.[k]) f[k] = d.webApplication.fields[k];
  const photos = vehicle(d).photos;
  if (Array.isArray(photos))
    photos.forEach((p, i) => {
      f["vehiclePhoto" + (i + 1)] = p;
    });
  return Object.entries(f)
    .filter(([k]) => /license|insurance|registration|photo/i.test(k))
    .map(([key, v]) => {
      const raw =
        typeof v === "string" ? v : v?.url || v?.storagePath || v?.path;
      let path = raw;
      if (raw?.startsWith("https://")) {
        try {
          const u = new URL(raw);
          path =
            u.hostname === "firebasestorage.googleapis.com" &&
            u.pathname.startsWith("/v0/b/ryde-9d4bf.firebasestorage.app/o/")
              ? decodeURIComponent(u.pathname.split("/o/")[1])
              : "";
        } catch {
          path = "";
        }
      }
      const allowed =
        typeof path === "string" &&
        path.startsWith("drivers/" + d._id + "/") &&
        !path.includes("..") &&
        !path.includes("?");
      return {
        key,
        label: friendly(key),
        status:
          v?.verified === true
            ? "Verified"
            : v?.status || (raw || v?.uploaded ? "Uploaded" : "Missing"),
        path: allowed ? path : null,
      };
    });
}
const docSummary = (d) =>
  files(d).map(({ key, label, status, path }) => ({
    key,
    label,
    status,
    available: !!path,
  }));
async function identities(db, scoped) {
  const rows = [];
  if (scoped) {
    const ids = new Set(
      (
        await Promise.all(
          ["users", "driverApplications"].map((n) => snapshot(db, n)),
        )
      )
        .flat()
        .map((d) => d._id),
    );
    // Only identities provisioned for the isolated test workspace may be exposed here.
    for (const uid of ids) {
      try {
        const u = await admin.auth().getUser(uid);
        if (u.customClaims?.anyrydeTestRole) rows.push(u);
      } catch (e) {
        if (e.code !== "auth/user-not-found") throw e;
      }
    }
  } else {
    let token;
    do {
      const page = await admin.auth().listUsers(1000, token);
      rows.push(...page.users);
      token = page.pageToken;
    } while (token);
  }
  return rows;
}
async function operationsData(db, simulation, scoped) {
  const names = [
    "users",
    "riders",
    "drivers",
    "driverApplications",
    "vehicles",
    "driverDiscovery",
    "rides",
    "rideRequests",
    "payments",
    "earnings",
    "driver_reliability_scores",
    "driver_cooldowns",
    "supportTickets",
    "safetyIncidents",
    "fareConfiguration",
  ];
  const [auth, collections, sim] = await Promise.all([
    identities(db, scoped),
    Promise.all(names.map((n) => snapshot(db, n))),
    scoped
      ? []
      : Promise.all(
          ["rides", "rideRequests", "payments", "earnings"].map((n) =>
            snapshot(simulation, n),
          ),
        ),
  ]);
  const src = Object.fromEntries(names.map((n, i) => [n, collections[i]]));
  const dispatchByOwner = new Map(src.driverDiscovery.map(d => [d._id, d]));
  const accounts = new Map(),
    byEmail = new Map(),
    applications = [],
    vehicles = new Map();
  for (const u of auth) {
    const role = u.customClaims?.anyrydeTestRole;
    accounts.set(u.uid, {
      id: u.uid,
      name: u.displayName || "",
      email: u.email || "",
      phone: u.phoneNumber || "",
      registered: date(u.metadata.creationTime),
      roles: role ? [role] : [],
      accountStatus: u.disabled ? "Disabled" : "Enabled",
      auth: true,
      fixture: !!role,
    });
    if (u.email) byEmail.set(u.email.toLowerCase(), u.uid);
  }
  function join(d, role) {
    const c = contact(d),
      uid =
        [d.uid, d.userId, d.driverId, d._id].find(
          (k) => k && accounts.get(k)?.auth,
        ) ||
        byEmail.get(c.email.toLowerCase()) ||
        d.uid ||
        d.userId ||
        d._id;
    const a = accounts.get(uid) || {
      id: uid,
      roles: [],
      accountStatus: "Profile only",
    };
    for (const k of ["name", "email", "phone"]) a[k] = a[k] || c[k] || "";
    a.registered = a.registered || date(d.createdAt);
    if (role && !a.roles.includes(role)) a.roles.push(role);
    accounts.set(uid, a);
    return a;
  }
  function addVehicle(d, a, v, key) {
    if (!labelVehicle(v) && !v.licensePlate && !v.plate) return;
    const id =
      a.id + "|" + (v.vin || v.licensePlate || v.plate || v.vehicleId || key);
    vehicles.set(id, {
      ...vehicles.get(id),
      id,
      name: labelVehicle(v) || "Vehicle details incomplete",
      driver: a.name || a.email,
      plate: v.licensePlate || v.plate,
      fuel: v.fuel || v.fuelType || v.powertrain,
      capacity: v.numberOfSeats || v.seats,
      registration:
        v.registrationStatus || date(v.registrationExpiration).slice(0, 10),
      insurance: v.insuranceStatus || date(v.insuranceExpiration).slice(0, 10),
      verification: v.verified === true ? "Verified" : "Unverified",
      efficiency: v.efficiency || v.mpg,
      declared: v.serviceCapabilities || v.features,
      owner: a.id,
      vehicleId: v.vehicleId,
      application: a.application,
      approved: a.approvedCapabilities,
    });
  }
  for (const d of [...src.users, ...src.riders]) {
    const a = join(d);
    const types = [
      d.role,
      d.userType,
      ...(Array.isArray(d.userTypes) ? d.userTypes : []),
    ];
    if (
      src.riders.includes(d) ||
      types.some((r) => ["rider", "passenger", "customer"].includes(r))
    )
      join(d, "rider");
    for (const r of ["driver", "admin", "super_admin"])
      if (types.includes(r)) join(d, r);
    if (types.includes("driver")) a.registeredDriver = true;
    a.preferences = pick(d.preferences, [
      "language",
      "notifications",
      "preferredVehicle",
      "quietRide",
      "accessibility",
    ]);
    a.profile = true;
  }
  for (const d of [...src.drivers, ...src.driverApplications]) {
    const a = join(d, "driver"),
      v = vehicle(d),
      w = d.webApplication?.fields || {},
      app = src.driverApplications.includes(d);
    a.profile = true;
    if (!app || ["approved", "active"].includes(reviewStatus(d)))
      a.registeredDriver = true;
    a.rating = d.rating ?? a.rating;
    a.reportedCompleted = d.completedRides ?? a.reportedCompleted;
    if (app || !a.status) a.status = reviewStatus(d);
    if (app) a.application = d._id;
    if (typeof d.isOnline === "boolean") a.online = d.isOnline;
    a.license =
      date(
        w.licenseExpiry || d.licenseExpiration || d.licenseInfo?.expirationDate,
      ).slice(0, 10) || a.license;
    a.insurance =
      date(w.insuranceExpiry || v.insuranceExpiration).slice(0, 10) ||
      a.insurance;
    if (app) {
      const docs = docSummary(d);
      a.licenseStatus = docs.find((f) => /license/i.test(f.key))?.status;
      a.insuranceStatus = docs.find((f) => /insurance/i.test(f.key))?.status;
      const needs = ["license", "insurance", "registration"].filter(
        (k) =>
          !docs.some(
            (f) =>
              f.key.toLowerCase().includes(k) &&
              !["Missing", "rejected"].includes(f.status),
          ),
      );
      applications.push({
        id: d._id,
        owner: a.id,
        name: a.name || a.email || "Incomplete applicant profile",
        email: a.email,
        phone: a.phone,
        date: date(
          d.submittedAt || d.webApplication?.acceptedAt || d.createdAt,
        ),
        status: reviewStatus(d),
        needs: needs.join(", ") || "None recorded",
        license: a.license,
        insurance: a.insurance,
        licenseStatus: docs.find((f) => /license/i.test(f.key))?.status,
        insuranceStatus: docs.find((f) => /insurance/i.test(f.key))?.status,
        vehicle: labelVehicle(v),
        documents: docs,
        address: str(
          d.personalInfo?.address ||
            d.personal_info?.address ||
            d.address?.street,
        ),
        city: str(
          d.personal_info?.city || d.personalInfo?.city || d.address?.city,
        ),
        licenseState: w.licenseState || d.licenseInfo?.state,
        licenseNumber: w.license || d.licenseInfo?.number,
        insuranceCompany: v.insuranceCompany,
        reviewVersion: d._version,
        plate: v.licensePlate || v.plate || w.plate || "",
        passengerSeats: dispatchByOwner.get(a.id)?.verifiedPassengerSeats ?? w.seats ?? "",
        registrationExpiry: date(w.registrationExpiry || v.registrationExpiration).slice(0, 10),
        notes: [d.adminNotes, d.approvalStatus?.notes, d.webApplication?.reason]
          .filter((x) => typeof x === "string")
          .join(" · "),
        history: Array.isArray(d.operationsHistory)
          ? d.operationsHistory.map((h) => ({
              decision: h.decision,
              date: date(h.at),
              note: h.note,
              reviewer: h.by,
            }))
          : [],
        canReinstate: !!d.operationsPriorStatus,
        previousDecision: date(
          d.approvalStatus?.approvedAt || d.approvedAt || d.rejectedAt,
        ),
        declared: v.serviceCapabilities,
      });
    }
    for (const [i, vv] of (Array.isArray(d.vehicles) && d.vehicles.length
      ? d.vehicles
      : [v]
    ).entries())
      addVehicle(d, a, vv, "declared-" + i);
  }
  for (const v of src.vehicles) {
    const a = accounts.get(v.driverId || v.userId) || {
      id: v.driverId || v._id,
      name: "Unassigned",
    };
    addVehicle(v, a, v, v._id);
  }
  for (const d of src.driverDiscovery) {
    const a = accounts.get(d._id);
    if (a) {
      a.eligible = d.eligible === true && !!d.vehicleId;
      a.online = d.online === true;
      a.approvedCapabilities = d.verifiedCapabilities;
      a.verifiedVehicle = d.vehicleId;
    }
  }
  for (const v of vehicles.values()) {
    const a = accounts.get(v.owner);
    if (a) {
      v.application = a.application;
      v.approved = a.approvedCapabilities;
      if (v.vehicleId && a.verifiedVehicle === v.vehicleId)
        v.verification = "Verified";
    }
  }
  for (const a of accounts.values()) {
    a.name = a.name || a.email || "Incomplete account profile";
    a.roleLabel = a.roles.map(friendly).join(", ") || "Role unconfirmed";
    a.profileStatus = a.profile ? "Profile on file" : "Profile incomplete";
  }
  const rides = [];
  function collectRides(completed, requests, receipts, earnings, isTest) {
    const grouped = new Map(),
      aliases = new Map();
    for (const d of [...requests, ...completed]) {
      const refs = [d.rideRequestId, d.requestId, d.rideId, d._id].filter(
        (v) => typeof v === "string" && v,
      );
      const key = refs.map((v) => aliases.get(v)).find(Boolean) || refs[0];
      const prior = grouped.get(key);
      const ids = [...new Set([...(prior?.ids || []), ...refs])];
      ids.forEach((v) => aliases.set(v, key));
      grouped.set(key, { ...prior, ...d, ids });
    }
    for (const [key, d] of grouped) {
      const rider = d.riderId || d.userId || d.riderInfo?.id,
        driver =
          d.driverId || d.acceptedDriver?.driverId || d.acceptedBid?.driverId;
      const name = (id) => accounts.get(id)?.name;
      const paid = receipts.find((p) => d.ids.includes(p.rideId || p._id)),
        earned = earnings.find((p) => d.ids.includes(p.rideId || p._id));
      const bids = Object.entries(d.bids || d.driverBids || {}).map(
        ([k, b]) => ({
          driver:
            name(b.driverId || k) ||
            b.driverName ||
            "Driver profile incomplete",
          fare:
            money(b.quote?.totalCents || b.cents) ||
            str(b.amount || b.bidAmount),
          revision: b.revision,
          source: b.source === 'automatic' ? 'Automatic' : 'Manual',
          automaticPolicyVersion: b.automaticPolicyVersion || null,
          feeVersion: b.quote?.feeVersion || null,
          submittedAt: date(b.submittedAtMs),
          expenseEstimate: b.source === 'automatic' && b.expenseEstimate ?
            `Net ${money(b.expenseEstimate.estimatedNetCents)} · energy ${money(b.expenseEstimate.energyCents)} · wear ${money(b.expenseEstimate.wearCents)} · ${b.expenseEstimate.minutes} driving min` : null,
        }),
      );
      rides.push({
        id: (isTest ? "simulation/" : "standard/") + key,
        name:
          [address(d.pickup), address(d.dropoff)].filter(Boolean).join(" → ") ||
          "Route not recorded",
        date: date(d.createdAt || d.timestamp),
        scheduledPickupAtMs: d.reservation?.pickupAtMs || null,
        scheduledPickup: d.reservation?.pickupAtMs ? new Date(d.reservation.pickupAtMs).toISOString() : null,
        reservationReadiness: d.reservation ? (require('./reservations').readiness(d).status==='replacement_required' ?
          'replacement_required' : d.reservation.monitor?.status || require('./reservations').readiness(d).status) : null,
        reservationReasons: d.reservation?.driverUnable ?
          ['Driver reported they cannot fulfill this pickup.'] : d.reservation?.monitor?.reasons || [],
        reservationUnavailable: d.reservation?.monitor?.unavailable || [],
        driverReconfirmation: d.reservation?.monitor?.driverReconfirmation ||
          (d.reservation?.confirmedByDriver ? 'confirmed' : 'awaiting_response'),
        paymentReadiness: d.reservation?.paymentReadiness || null,
        rider: name(rider) || d.riderInfo?.name || "Rider profile incomplete",
        bookingAccount: d.booking?.name || name(rider) || d.riderInfo?.name || "Rider profile incomplete",
        actualPassenger: d.passenger?.name || d.booking?.name || name(rider) || "Rider profile incomplete",
        driver:
          name(driver) ||
          d.driverDetails?.name ||
          (driver ? "Driver profile incomplete" : "Unassigned"),
        riderId: rider,
        driverId: driver,
        status: d.status || "unknown",
        pickup: address(d.pickup),
        destination: address(d.dropoff),
        fare:
          money(d.acceptedBid?.quote?.totalCents) || str(d.finalFare || d.fare),
        payment: isTest
          ? (d.paymentMethod === 'stripe-test' ? friendly(d.paymentState || 'Stripe test pending') : 'Simulated')
          : friendly(d.paymentState || d.paymentStatus) || "Not recorded",
        bids,
        proposedFare: Number.isSafeInteger(d.proposedFareCents) ? money(d.proposedFareCents) : null,
        winningBid: money(d.acceptedBid?.quote?.totalCents),
        fareDifference: Number.isSafeInteger(d.proposedFareCents) && Number.isSafeInteger(d.acceptedBid?.quote?.totalCents)
          ? (d.acceptedBid.quote.totalCents < d.proposedFareCents ? '-' : '+') +
            money(Math.abs(d.acceptedBid.quote.totalCents - d.proposedFareCents)) : null,
        winningBidSource: d.acceptedBid?.source === 'automatic' ? 'automatic' : 'manual',
        cancelReason: d.cancellationReason,
        cancelledBy: d.cancelledBy,
        receipt: money(paid?.amountCents),
        settlement: money(earned?.amountCents),
        deduction: money(earned?.deductionCents),
        timeline: Object.fromEntries(
          [
            "createdAt",
            "enRouteAt",
            "arrivedAt",
            "startedAt",
            "completedAt",
            "cancelledAt",
            "updatedAt",
          ]
            .filter((k) => date(d[k]))
            .map((k) => [friendly(k), date(d[k])]),
        ),
        reference: d._id,
      });
    }
  }
  collectRides(src.rides, src.rideRequests, src.payments, src.earnings, scoped);
  if (!scoped) collectRides(...sim, true);
  const cases = (rows, type) =>
    rows.map((d) => ({
      id: d._id,
      name: d.subject || d.title || friendly(d.type) || type,
      date: date(d.createdAt || d.timestamp),
      status: d.status || "unknown",
      description: str(d.description || d.message || d.summary),
      priority: str(d.priority),
      category: str(d.category || d.type),
      owner: d.userId || d.riderId || d.driverId,
      notes: str(d.resolution || d.adminNotes),
    }));
  const support = cases(src.supportTickets, "Support request"),
    incidents = cases(src.safetyIncidents, "Safety incident");
  const all = [...accounts.values()];
  const drivers = all.filter((a) => a.roles.includes("driver")),
    riders = all.filter((a) => a.roles.includes("rider"));
  // Managed fleet records are the source used by the driver's own account.
  // Historical application vehicle declarations remain only when no managed
  // fleet exists for that driver.
  const managedFleets = await Promise.all(drivers.map(async (a) => ({
    owner: a, records: await db.collection("accountFleet/" + a.id + "/vehicles").get(),
  })));
  for (const { owner, records } of managedFleets) {
    if (records.empty) continue;
    for (const [key, old] of vehicles) if (old.owner === owner.id) vehicles.delete(key);
    const active = dispatchByOwner.get(owner.id)?.vehicleId;
    const profile = dispatchByOwner.get(owner.id) || {};
    const application = src.driverApplications.find(d => d._id === owner.id) || {};
    const { coverage } = require("./accountCoverage");
    for (const doc of records.docs) {
      const car = doc.data(), fields = car.fields || {};
      const legacyFields = doc.id === active ? application.webApplication?.fields : {};
      vehicles.set(owner.id + "|" + doc.id, {
        id: owner.id + "|" + doc.id, owner: owner.id, vehicleId: doc.id,
        name: car.label || [fields.year, fields.make, fields.model].filter(Boolean).join(" ") || "Managed vehicle",
        driver: owner.name || owner.email, plate: fields.plate || "",
        fuel: fields.fuel || "", capacity: fields.seats || "",
        registration: friendly(coverage(profile, legacyFields, "registration", doc.id).status),
        insurance: friendly(coverage(profile, legacyFields, "insurance", doc.id).status),
        verification: car.status === "approved" ? "Approved" : friendly(car.status || "Unknown"),
        current: doc.id === active,
      });
    }
  }
  for (const a of all) {
    const history = rides
      .filter((r) => r.riderId === a.id || r.driverId === a.id)
      .sort((x, y) => y.date.localeCompare(x.date));
    a.history = history.map((r) => r.id);
    a.completed = history.filter(
      (r) => r.riderId === a.id && r.status === "completed",
    ).length;
    a.lastRide = history.find((r) => r.riderId === a.id)?.date;
    a.support = support.filter((s) => s.owner === a.id).map((s) => s.id);
    a.vehicle = [...vehicles.values()]
      .filter((v) => v.owner === a.id)
      .map((v) => v.name)
      .join(", ");
  }
  const reliability = drivers.map((a) => {
    const awarded = rides.filter((r) => r.driverId === a.id),
      completed = awarded.filter((r) => r.status === "completed").length;
    const score = src.driver_reliability_scores.find(
      (d) => (d.driver_id || d._id) === a.id,
    );
    const cooldown = src.driver_cooldowns.find((d) => d._id === a.id);
    return {
      id: a.id,
      name: a.name,
      awarded: awarded.length,
      completed,
      rate: awarded.length
        ? Math.round((completed * 100) / awarded.length) + "%"
        : "Insufficient history",
      cancellations: awarded.filter(
        (r) =>
          ["cancelled", "canceled"].includes(r.status) &&
          [a.id, "driver"].includes(r.cancelledBy),
      ).length,
      onTime: score?.on_time_pickup_rate,
      rating: score?.rating ?? a.rating,
      restriction: date(cooldown?.until_ts),
      score: score?.score,
    };
  });
  const config = await db.doc("appConfig/fareRules").get();
  const automaticDecisions = (await simulation.collection('automaticBidDecisions')
    .orderBy('startedAt','desc').limit(500).get()).docs.map(doc=>doc.data());
  const automaticBidding = {
    submitted:automaticDecisions.filter(row=>row.state==='submitted').length,
    awarded:rides.filter(row=>row.winningBidSource==='automatic').length,
    skipped:automaticDecisions.filter(row=>row.state==='skipped').length,
    failed:automaticDecisions.filter(row=>row.state==='failed').length,
    sampleSize:automaticDecisions.length,
  };
  if (config.exists)
    src.fareConfiguration.push({
      ...config.data(),
      _id: "appConfig/fareRules",
    });
  return {
    Applications: applications,
    Drivers: drivers,
    Riders: riders,
    Vehicles: [...vehicles.values()],
    Rides: rides,
    AutomaticBidding: automaticBidding,
    Reliability: reliability,
    Support: support,
    Incidents: incidents,
    Settings: all,
    Pricing: src.fareConfiguration.map((d) => ({
      name: d.name || friendly(d._id),
      ...pick(
        d,
        Object.keys(d).filter((k) => typeof d[k] === "number"),
      ),
    })),
  };
}
async function handle(input, context, workspace) {
  const { profileDb: db, db: simulation, fixtureRole, local } = workspace;
  const { isAccountAdmin } = require("./testWorkspace");
  const authorized = local
    ? context.auth.token.admin === true
    : fixtureRole
      ? fixtureRole === "admin"
      : await isAccountAdmin(context.auth);
  if (!authorized) fail("permission-denied", "Administrator access required.");
  if (input.op === 'marketplacePerformance')
    return require('./marketplaceAnalytics').handle(input, workspace);
  if (input.op === 'riskReporting') return require('./riskReporting').handle(input, workspace);
  if (['systemHealth', 'systemHealthThreshold', 'systemHealthAcknowledge', 'systemHealthResolve'].includes(input.op))
    return require('./operationalHealth').handle(input, context, workspace);
  if (input.op === 'operationsStartReplacement') {
    if (typeof input.rideId !== 'string' || !/^[A-Za-z0-9_-]{8,128}$/.test(input.rideId) ||
        typeof input.reason !== 'string' || input.reason.trim().length < 5 || input.reason.length > 300)
      fail('invalid-argument','Choose a reservation and provide a brief reason.');
    const rideRef = simulation.collection('rideRequests').doc(input.rideId);
    const candidates = await simulation.collection('driverDiscovery').where('eligible','==',true).limit(100).get();
    const result = await db.runTransaction(async tx => {
      const rideSnap = await tx.get(rideRef), ride = rideSnap.data();
      if (!ride?.reservation || ride.status !== 'confirmed' || ride.reservation.pickupAtMs <= Date.now())
        fail('failed-precondition','Choose an upcoming confirmed reservation.');
      if (ride.reservation.replacement?.phase === 'bidding' &&
          ride.reservation.replacement.expiresAt > Date.now())
        return {count:ride.reservation.replacement.invitedDrivers.length,alreadyOpen:true};
      if (ride.reservation.replacement?.phase === 'accepted') fail('failed-precondition','A replacement has already been accepted.');
      const eligible = [];
      for (const candidate of candidates.docs) {
        if (candidate.id === ride.driverId || candidate.id === ride.riderId || !candidate.get('vehicleId') ||
            (candidate.get('verifiedPassengerSeats') || 0) < (ride.passengerCount || 1)) continue;
        if (candidate.get('existingAccount') &&
            !(await require('./testWorkspace').currentDriver(tx,candidate))) continue;
        eligible.push(candidate);
      }
      const deadline = Math.min(Date.now()+15*60000,ride.reservation.pickupAtMs-60000);
      if (deadline <= Date.now()) fail('failed-precondition','Pickup is too close to solicit replacement bids. Contact the rider.');
      for (const previous of ride.reservation.replacement?.invitedDrivers || [])
        if (!eligible.some(candidate=>candidate.id===previous))
          tx.delete(simulation.doc(`driverDiscovery/${previous}/offers/${input.rideId}`));
      for (const candidate of eligible) tx.set(candidate.ref.collection('offers').doc(input.rideId),{
        rideId:input.rideId, passengerCount:ride.passengerCount || 1, passengerMiles:ride.passengerMiles,
        tripMinutes:ride.tripMinutes, pickupArea:'Scheduled pickup near Bakersfield',
        destinationArea:'Scheduled destination near Bakersfield',
        scheduledPickupAtMs:ride.reservation.pickupAtMs,timeZone:'America/Los_Angeles',
        expiresAt:deadline,replacement:true,
      });
      const replacement = {phase:eligible.length?'bidding':'no_candidates',
        requestedAtMs:Date.now(),requestedBy:context.auth.uid,reason:input.reason.trim(),
        previousDriverId:ride.driverId,originalBid:ride.acceptedBid,
        invitedDrivers:eligible.map(d=>d.id),bids:{},expiresAt:deadline};
      tx.update(rideRef,{'reservation.replacement':replacement,
        'reservation.driverUnable':true,'reservation.confirmedByDriver':false,
        version:(ride.version||0)+1});
      tx.create(simulation.collection('reservationEvents').doc(`${input.rideId}_replacement_${Date.now()}`),{
        rideId:input.rideId,type:'replacement_requested',description:eligible.length?
          'Operations invited replacement drivers.':'Operations found no eligible replacement drivers.',
        actor:context.auth.uid,createdAt:FieldValue.serverTimestamp()});
      return {count:eligible.length,alreadyOpen:false};
    });
    return result;
  }
  if (input.op === 'operationsReservationAlerts') {
    const now = Date.now();
    const rows = await simulation.collection('rideRequests')
      .where('reservation.pickupAtMs','>=',now - 3600000)
      .where('reservation.pickupAtMs','<=',now + 25 * 3600000)
      .orderBy('reservation.pickupAtMs').limit(100).get();
    return rows.docs.filter(doc => doc.get('status') === 'confirmed').map(doc => {
      const ride = doc.data(), fresh = require('./reservations').readiness(ride);
      const state = fresh.status === 'replacement_required' ? fresh : ride.reservation.monitor || fresh;
      return { id: doc.id, pickupAtMs: ride.reservation.pickupAtMs,
        pickup: ride.pickup, destination: ride.dropoff,
        rider: ride.booking?.name || 'Rider', driver: ride.driverDetails?.name || 'Driver',
        driverId: ride.driverId, status: state.status, reasons: state.reasons || [],
        unavailable: state.unavailable || [],
        paymentReadiness: ride.reservation.paymentReadiness || 'unknown',
        driverReconfirmation: state.driverReconfirmation || 'awaiting_response' };
    });
  }
  if (input.op === 'operationsReservationPolicy') {
    const { policy } = require('./reservations');
    const ref = admin.firestore().doc('appConfig/reservationSettings');
    if (input.settings === undefined) return policy((await ref.get()).data());
    const s = input.settings;
    if (!s || !Number.isInteger(s.minimumNoticeMinutes) || s.minimumNoticeMinutes < 30 || s.minimumNoticeMinutes > 10080 ||
      !Number.isInteger(s.bookingHorizonDays) || s.bookingHorizonDays < 1 || s.bookingHorizonDays > 180 ||
      !Number.isInteger(s.bufferMinutes) || s.bufferMinutes < 0 || s.bufferMinutes > 240 ||
      s.minimumNoticeMinutes >= s.bookingHorizonDays * 1440)
      fail('invalid-argument', 'Enter a valid notice, booking window and schedule buffer.');
    const next = { ...policy((await ref.get()).data()), minimumNoticeMinutes: s.minimumNoticeMinutes,
      bookingHorizonDays: s.bookingHorizonDays, bufferMinutes: s.bufferMinutes };
    for (const name of ['advanceReminderMinutes','reconfirmLeadMinutes','reconfirmResponseMinutes',
      'departureBufferMinutes','pickupArrivalBufferMinutes','escalationLeadMinutes']) {
      if (s[name] === undefined) continue;
      if (!Number.isInteger(s[name]) || s[name] < 0 || s[name] > 10080)
        fail('invalid-argument', 'Enter valid reservation checkpoint minutes.');
      next[name] = s[name];
    }
    await ref.set({ ...next, updatedBy: context.auth.uid,
      updatedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });
    return next;
  }
  if (input.op === 'operationsPickupPolicy') {
    const policy = admin.firestore().doc('appConfig/pickupPolicy');
    if (input.thresholdFeet === undefined) {
      const current = await policy.get();
      return { thresholdFeet: current.get('thresholdFeet') || 500, pinRequired: current.get('pinRequired') === true };
    }
    const thresholdFeet = input.thresholdFeet;
    if (!Number.isInteger(thresholdFeet) || thresholdFeet < 100 || thresholdFeet > 5280)
      fail('invalid-argument', 'Choose a threshold between 100 and 5,280 feet.');
    await policy.set({ thresholdFeet,
      updatedBy: context.auth.uid, updatedAt: admin.firestore.FieldValue.serverTimestamp() }, { merge: true });
    return { thresholdFeet };
  }
  if (input.op === 'operationsLiveDetail') {
    const uid = input.uid;
    if (typeof uid !== 'string' || !/^[A-Za-z0-9_-]{8,128}$/.test(uid)) fail('invalid-argument', 'Invalid driver reference.');
    const accountDb = admin.firestore();
    const [accountProfile, simulatedProfile, presence, accountApplication, simulatedApplication, portrait, fleet, driverRides] = await Promise.all([
      accountDb.doc('driverDiscovery/' + uid).get(),
      simulation.doc('driverDiscovery/' + uid).get(),
      admin.firestore().doc('opsDriverPresence/' + uid).get(),
      accountDb.doc('driverApplications/' + uid).get(),
      simulation.doc('driverApplications/' + uid).get(),
      accountDb.doc('accountPortraits/' + uid).get(),
      accountDb.collection('accountFleet/' + uid + '/vehicles').limit(30).get(),
      simulation.collection('rideRequests').where('driverId','==',uid).limit(50).get(),
    ]);
    const profile = accountProfile.exists ? accountProfile : simulatedProfile;
    const application = accountApplication.exists ? accountApplication : simulatedApplication;
    if (!profile.exists || !presence.exists) fail('not-found', 'Driver is no longer on the map.');
    const p = profile.data(), a = application.data() || {}, present = presence.data();
    const v = fleet.docs.find(item => item.id === p.vehicleId)?.data() || {};
    const rideId = present.rideId;
    const ride = rideId ? await simulation.doc('rideRequests/' + rideId).get() : null;
    const recordedRides=driverRides.docs.map(item=>({id:item.id,status:item.get('status')||'',
      pickup:item.get('pickup')||'',destination:item.get('dropoff')||'',
      createdAt:date(item.get('createdAt'))})).sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt)));
    return {
      uid,
      name: contact({ ...p, ...a }).name || p.displayName || '',
      phone: contact(a).phone || contact(p).phone || '',
      photo: portrait.get('image') ? 'data:image/jpeg;base64,' + portrait.get('image') :
        (typeof p.publicPhotoUrl === 'string' && /^https:\/\//.test(p.publicPhotoUrl) ? p.publicPhotoUrl : null),
      applicationStatus: reviewStatus(a),
      eligible: p.eligible === true,
      online: present.online === true,
      testVehicleOverride: p.testVehicleOverride?.vehicleId === p.vehicleId,
      reliability:{recorded:recordedRides.length,completed:recordedRides.filter(item=>item.status==='completed').length},
      rideHistory:recordedRides.slice(0,20),
      vehicle: { id: p.vehicleId || '', label: v.label || p.publicVehicleLabel || '', status: v.status || '',
        year: v.fields?.year || '', make: v.fields?.make || '', model: v.fields?.model || '',
        trim: v.fields?.trim || '', plate: v.fields?.plate || p.publicLicensePlate || '',
        state: v.fields?.state || '', seats: v.fields?.seats || p.verifiedPassengerSeats || null,
        fuel: v.fields?.fuel || '',
        insuranceStatus: require('./accountCoverage').coverage(p, a.webApplication?.fields, 'insurance', p.vehicleId).status,
        photo: [v.photo, ...(Array.isArray(v.photos) ? v.photos : [])].find(url => typeof url === 'string' && /^https:\/\//.test(url)) || null },
      ride: ride?.exists ? { id: ride.id, status: ride.get('status') || '', pickup: ride.get('pickup') || '',
        booking: ride.get('booking') || null, passenger: ride.get('passenger') ? {
          name: ride.get('passenger.name'), kind: ride.get('passenger.kind') } : null,
        destination: ride.get('dropoff') || '', fare: ride.get('acceptedBid')?.quote?.totalCents ?? null,
        createdAt: date(ride.get('createdAt')), awardedAt: date(ride.get('awardedAt')) } : null,
    };
  }
  if (input.op === "operations")
    return operationsData(db, simulation, !!fixtureRole || local);
  if (input.op === "operationsRideHistory") {
    const { id, source } = input;
    if (
      typeof id !== "string" ||
      !id ||
      id.includes("/") ||
      !["standard", "simulation"].includes(source)
    )
      fail("invalid-argument", "Invalid ride reference.");
    const origin = source === "simulation" ? simulation : db;
    const [history,checkpoints] = await Promise.all([origin
      .collection("rideRequests")
      .doc(id)
      .collection("operations")
      .get(), source==='simulation' ? origin.collection('reservationEvents').where('rideId','==',id).limit(100).get() : Promise.resolve(null)]);
    return [...history.docs
      .map((s) => ({
        event: friendly(s.get("operation")),
        time: date(s.get("createdAt")),
      })),...(checkpoints?.docs || []).map(s=>({event:s.get('description') || friendly(s.get('type')),
        time:date(s.get('attemptedAt') || s.get('createdAt'))}))]
      .filter((h) => h.time)
      .sort((a, b) => a.time.localeCompare(b.time));
  }
  if (input.op === "operationsVehicleOptions" || input.op === "operationsVehicleSwitch") {
    if (fixtureRole || local) fail("permission-denied", "Use an administrator account.");
    const uid = input.uid;
    if (typeof uid !== "string" || !/^[A-Za-z0-9_-]{8,128}$/.test(uid))
      fail("invalid-argument", "Select a driver account.");
    const profileRef = db.doc("driverDiscovery/" + uid);
    const cars = db.collection("accountFleet/" + uid + "/vehicles");
    if (input.op === "operationsVehicleOptions") {
      const [profile, list, application, reviews, portrait] = await Promise.all([profileRef.get(), cars.get(), db.doc("driverApplications/" + uid).get(), db.collection("accountReviews").where("uid", "==", uid).get(), db.doc("accountPortraits/" + uid).get()]);
      if (!profile.exists) fail("not-found", "Driver profile unavailable.");
      const legacy = vehicle(application.data() || {});
      const historicalLabel = [legacy.year, legacy.make, legacy.model].filter(Boolean).join(" ");
      const { coverage } = require("./accountCoverage");
      const profileData = profile.data() || {};
      const appFields = application.get("webApplication.fields") || {};
      return { active: profile.get("vehicleId") || null,
        photo: portrait.get("image") ? "data:image/jpeg;base64," + portrait.get("image") : null,
        override: profile.get("testVehicleOverride") || null,
        vehicles: list.docs.map(car => ({ id: car.id, label: car.get("label") || "Vehicle", status: car.get("status") || "unknown",
          plate: car.get("fields.plate") || "", fields: car.get("fields") || {},
          credentials: ["registration", "insurance", "inspection"].map(type => ({ type, ...coverage(profileData, car.id === profileData.vehicleId ? appFields : {}, type, car.id) })) })),
        license: coverage(profileData, appFields, "license"),
        reviews: reviews.docs.map(doc => ({ id: doc.id, kind: doc.get("kind") || "", type: doc.get("type") || "", vehicle: doc.get("vehicle") || "", status: doc.get("status") || "", submittedAt: date(doc.get("createdAt") || doc.get("submittedAt")), hasFile: doc.get("kind") === "document" && !!doc.get("path") })),
        historical: historicalLabel && !list.docs.some(car => (car.get("label") || "").includes(historicalLabel))
          ? [{ id: uid, label: historicalLabel, status: application.get("webApplication.status") || "unknown" }] : [] };
    }
    const selectedVehicle = input.vehicle;
    if (typeof selectedVehicle !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(selectedVehicle) ||
        input.attested !== true || typeof input.note !== "string" || !input.note.trim() || input.note.length > 500)
      fail("invalid-argument", "Select an approved vehicle and record the reason for the test override.");
    const authUser = await admin.auth().getUser(uid);
    if (authUser.disabled || authUser.customClaims?.anyrydeTestRole)
      fail("failed-precondition", "Select an enabled existing driver account.");
    const carRef = cars.doc(selectedVehicle);
    const activeRide = simulation.doc("standardActiveDrivers/" + uid);
    const liveRide = db.doc("standardActiveDrivers/" + uid);
    const presenceRef = db.doc("opsDriverPresence/" + uid);
    const simulationProfile = simulation.doc("driverDiscovery/" + uid);
    const result = await db.runTransaction(async tx => {
      const [profile, car, ride, live, application, simulated] = await Promise.all([
        tx.get(profileRef), tx.get(carRef), tx.get(activeRide), tx.get(liveRide),
        tx.get(db.doc("driverApplications/" + uid)), tx.get(simulationProfile),
      ]);
      if (!profile.exists || profile.get("eligible") !== true ||
          !["approved", "active"].includes(application.get("webApplication.status")))
        fail("failed-precondition", "An approved, verified driver is required.");
      if (!car.exists || car.get("status") !== "approved")
        fail("failed-precondition", "Select an approved vehicle.");
      if (ride.exists || live.exists) fail("failed-precondition", "Finish the active ride before switching vehicles.");
      const fields = car.get("fields") || {};
      const patch = { vehicleId: selectedVehicle, publicVehicleLabel: car.get("label") || "Vehicle",
        publicLicensePlate: fields.plate || "", verifiedPassengerSeats: Number(fields.seats) || 0,
        powertrain: fields.fuel || "", retiredVehicle: false, online: false,
        vehicleGeneration: (profile.get("vehicleGeneration") || 0) + 1,
        testVehicleOverride: { vehicleId: selectedVehicle, by: context.auth.uid,
          at: new Date().toISOString(), note: input.note.trim() } };
      tx.set(profileRef, patch, { merge: true });
      if (simulated.exists) tx.set(simulationProfile, patch, { merge: true });
      tx.delete(presenceRef);
      tx.create(db.collection("accountReviewAudit").doc(), { actor: context.auth.uid,
        owner: uid, vehicle: selectedVehicle, type: "vehicle_test_override", note: input.note.trim(), at: FieldValue.serverTimestamp() });
      return { active: selectedVehicle, label: patch.publicVehicleLabel };
    });
    return result;
  }
  const { id, area, decision, expectedStatus } = input;
  if (typeof id !== "string" || !id || id.includes("/") || id.length > 1500)
    fail("invalid-argument", "Invalid record.");
  if (!["Applications", "Support", "Incidents"].includes(area))
    fail("invalid-argument", "Invalid section.");
  const ref = db
    .collection(
      {
        Applications: "driverApplications",
        Support: "supportTickets",
        Incidents: "safetyIncidents",
      }[area],
    )
    .doc(id);
  if (input.op === "operationsFile") {
    if (area !== "Applications")
      fail("invalid-argument", "Select an application document.");
    const s = await ref.get();
    if (!s.exists) fail("not-found", "Application unavailable.");
    const f = files({ ...s.data(), _id: id }).find((v) => v.key === input.key);
    if (!f?.path) fail("not-found", "A private file reference is unavailable.");
    const file = admin.storage().bucket().file(f.path),
      [meta] = await file.getMetadata();
    if (
      Number(meta.size) > 5 * 1024 * 1024 ||
      !["application/pdf", "image/png", "image/jpeg", "image/webp"].includes(
        meta.contentType,
      )
    )
      fail("failed-precondition", "Unsupported document size or type.");
    const [bytes] = await file.download({ validation: "crc32c" });
    return {
      content: bytes.toString("base64"),
      type: meta.contentType,
      name: f.key,
    };
  }
  if (input.op === "operationsDecision" && decision === "verify_dispatch") {
    if (area !== "Applications" || fixtureRole || local)
      fail("permission-denied", "Use an administrator account to verify a driver.");
    const uid = input.owner;
    if (typeof uid !== "string" || !uid || uid.includes("/") || uid === context.auth.uid)
      fail("permission-denied", "Select another driver's account.");
    const user = await admin.auth().getUser(uid);
    if (user.disabled || !user.email || user.customClaims?.anyrydeTestRole)
      fail("failed-precondition", "Select an enabled driver account.");
    if (id !== uid) {
      try {
        await admin.auth().getUser(id);
        fail("failed-precondition", "This application belongs to another sign-in account.");
      } catch (e) {
        if (e.code !== "auth/user-not-found") throw e;
      }
    }
    const { plate, label, seats, note } = input;
    if (input.attested !== true || ![plate, label, note].every(v =>
      typeof v === "string" && v.trim() && v.length <= 200) ||
      !Number.isInteger(seats) || seats < 1 || seats > 15)
      fail("invalid-argument", "Confirm the verified vehicle, passenger seats and review evidence.");
    const fields = {};
    const today = new Date().toISOString().slice(0, 10);
    for (const key of ["licenseExpiry", "insuranceExpiry", "registrationExpiry"]) {
      const v = input[key];
      if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v) ||
          !Number.isFinite(Date.parse(v)) || new Date(v).toISOString().slice(0, 10) !== v || v < today)
        fail("invalid-argument", "Enter valid current expiration dates for all three credentials.");
      fields["webApplication.fields." + key] = v;
    }
    const canonical = db.collection("driverApplications").doc(uid);
    const dispatch = db.collection("driverDiscovery").doc(uid);
    return db.runTransaction(async tx => {
      const source = await tx.get(ref);
      const account = id === uid ? source : await tx.get(canonical);
      const projection = await tx.get(dispatch);
      if (!source.exists || !account.exists || source.updateTime.toDate().toISOString() !== input.version)
        fail("aborted", "Refresh the application and review it again.");
      const original = source.data(), target = account.data();
      if (![original.uid, original.userId, original.driverId].every(k => !k || k === uid || k === id) ||
          ![target.uid, target.userId, target.driverId].every(k => !k || k === uid) ||
          (uid !== id && contact(original).email.toLowerCase() !== user.email.toLowerCase()) ||
          (contact(target).email && contact(target).email.toLowerCase() !== user.email.toLowerCase()) ||
          (target.dispatchSourceId && target.dispatchSourceId !== id))
        fail("failed-precondition", "The application cannot be matched to this account.");
      if (!["approved","active"].includes(reviewStatus(original)) ||
          ![original,target].every(d => ![d.status,d.applicationStatus,d.approvalStatus?.status,d.webApplication?.status]
            .some(v => ["suspended","rejected","needs_changes"].includes(v))))
        fail("failed-precondition", "An approved application in good standing is required.");
      const update = { ...fields, "webApplication.status": "approved",
        operationsHistory: FieldValue.arrayUnion({ decision, by: context.auth.uid, at: new Date().toISOString(), note: note.trim() }),
        updatedAt: FieldValue.serverTimestamp() };
      if (id !== uid) tx.update(ref, update);
      tx.update(canonical, { ...update, dispatchSourceId: id });
      tx.set(dispatch, { eligible: true, vehicleId: projection.get("vehicleId") || uid + "-vehicle",
        verifiedPassengerSeats: seats, publicLicensePlate: plate.trim(), publicVehicleLabel: label.trim(),
        verifiedBy: context.auth.uid, verifiedAt: FieldValue.serverTimestamp() }, { merge: true });
      return { saved: true };
    });
  }
  const note = typeof input.note === "string" ? input.note.trim() : "";
  if (note.length > 1000)
    fail("invalid-argument", "Limit notes to 1,000 characters.");
  return admin.firestore().runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if (!s.exists) fail("not-found", "Record unavailable.");
    const d = s.data(),
      status =
        area === "Applications" ? reviewStatus(d) : d.status || "unknown";
    if (status !== expectedStatus)
      fail(
        "aborted",
        "The record changed. Refresh and review the latest version.",
      );
    const change = {
      updatedAt: FieldValue.serverTimestamp(),
      operationsHistory: FieldValue.arrayUnion({
        decision,
        note,
        at: new Date().toISOString(),
        by: context.auth.uid,
      }),
    };
    if (area === "Applications") {
      if ([s.id, d.uid, d.userId].includes(context.auth.uid))
        fail(
          "permission-denied",
          "Another administrator must review your application.",
        );
      if (
        ![
          "approved",
          "rejected",
          "needs_changes",
          "note",
          "suspended",
          "reinstate",
        ].includes(decision)
      )
        fail("invalid-argument", "Unknown application action.");
      if (decision !== "approved" && !note)
        fail("invalid-argument", "Enter a review note.");
      if (decision !== "note") {
        if (
          decision === "suspended" &&
          !["approved", "active"].includes(status)
        )
          fail(
            "failed-precondition",
            "Only an approved driver can be suspended.",
          );
        if (
          decision === "reinstate" &&
          (status !== "suspended" ||
            !["approved", "active"].includes(d.operationsPriorStatus))
        )
          fail(
            "failed-precondition",
            "No previous approval is available to restore.",
          );
        if (
          !["suspended", "reinstate"].includes(decision) &&
          !pending.includes(status)
        )
          fail(
            "failed-precondition",
            "This application is not awaiting a review decision.",
          );
        const v = vehicle(d),
          w = d.webApplication?.fields || {};
        if (
          decision === "approved" &&
          [
            w.licenseExpiry || d.licenseExpiration,
            w.insuranceExpiry || v.insuranceExpiration,
          ].some(
            (value) =>
              date(value) &&
              date(value).slice(0, 10) < new Date().toISOString().slice(0, 10),
          )
        )
          fail(
            "failed-precondition",
            "Renew expired credentials before approval.",
          );
        const next =
          decision === "reinstate" ? d.operationsPriorStatus : decision;
        if (decision === "suspended") change.operationsPriorStatus = status;
        if (decision === "reinstate")
          change.operationsPriorStatus = FieldValue.delete();
        Object.assign(change, {
          "webApplication.status": next,
          "webApplication.reason": note,
          "webApplication.reviewedBy": context.auth.uid,
          "webApplication.reviewedAt": FieldValue.serverTimestamp(),
        });
        if (
          !d.webApplication &&
          !["online", "offline", "available"].includes(d.status)
        )
          change.status = next;
      }
    } else {
      if (
        decision !== "resolved" ||
        !note ||
        ["closed", "resolved"].includes(status)
      )
        fail(
          "failed-precondition",
          "Select an outstanding case and enter its resolution.",
        );
      Object.assign(change, {
        status: "resolved",
        resolution: note,
        resolvedBy: context.auth.uid,
        resolvedAt: FieldValue.serverTimestamp(),
      });
    }
    tx.update(ref, change);
    return { saved: true };
  });
}
module.exports = { handle, operationsData };
