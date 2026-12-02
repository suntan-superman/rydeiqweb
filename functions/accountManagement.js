const admin = require("firebase-admin");
const { HttpsError } = require("firebase-functions").https;
const { FieldValue } = require("firebase-admin/firestore");
const { linkedProfile } = require("./mobilePersonal");
const {
  isAccountAdmin,
  verifiedDriver,
  sourceApproved,
} = require("./testWorkspace");
const { coverage, day } = require("./accountCoverage");
const stamp = () => FieldValue.serverTimestamp();
function requireThat(ok, message, code = "failed-precondition") {
  if (!ok) throw new HttpsError(code, message);
}
function id(v) {
  requireThat(
    typeof v === "string" &&
      /^[A-Za-z0-9_-]{1,128}$/.test(v) &&
      !["__proto__", "constructor", "prototype"].includes(v),
    "Invalid record reference.",
    "invalid-argument",
  );
  return v;
}
function date(v) {
  requireThat(
    typeof v === "string" &&
      /^\d{4}-\d\d-\d\d$/.test(v) &&
      new Date(v + "T12:00:00Z").toJSON()?.slice(0, 10) === v,
    "Enter a valid calendar date.",
  );
  return v;
}
const types = ["license", "registration", "insurance", "inspection"];
async function identity(db, auth, fixtureRole) {
  const [application, driver, user, rider] = await Promise.all(
    ["driverApplications", "drivers", "users", "riders"].map((c) =>
      linkedProfile(db, c, auth.uid, auth.token),
    ),
  );
  const driverMember =
    application.exists || driver.exists || fixtureRole === "driver";
  const role = user.get?.("role");
  const riderMember =
    rider.exists ||
    fixtureRole === "rider" ||
    (user.exists &&
      (role === "rider" ||
        user.get("roles")?.rider === true ||
        user.get("webApplication.status") === "complete" ||
        (!driverMember && !["admin", "super_admin", "driver"].includes(role))));
  return {
    driver: driverMember,
    rider: riderMember,
    linkPending: [application, driver, user, rider].some(
      (p) => p.linkPending === true,
    ),
  };
}
const carLabel = (f) =>
  [f.year, f.make, f.model, f.trim].filter(Boolean).join(" ");
function carFields(raw = {}) {
  const f = {};
  for (const k of [
    "year",
    "make",
    "model",
    "trim",
    "plate",
    "state",
    "seats",
    "fuel",
  ]) {
    const v = raw[k];
    requireThat(
      typeof v === "string" && v.length <= 90,
      "Invalid vehicle field: " + k,
    );
    f[k] = v.trim();
  }
  requireThat(
    /^\d{4}$/.test(f.year) &&
      +f.year >= 1900 &&
      +f.year <= new Date().getFullYear() + 1 &&
      f.make &&
      f.model &&
      f.plate &&
      /^[A-Z]{2}$/.test(f.state) &&
      /^([1-9]|1[0-5])$/.test(f.seats),
    "Enter vehicle identity, plate, issuing state and 1–15 passenger seats.",
  );
  return f;
}
function visible(s) {
  const { path, uid, ...r } = s.data();
  return {
    ...r,
    id: s.id,
    submitted: r.submitted?.toMillis?.() || null,
    decided: r.decided?.toMillis?.() || null,
  };
}
async function manage(i, auth, w) {
  const db = w.profileDb,
    uid = auth.uid,
    queue = db.collection("accountReviews");
  if (i.op === "accountIdentity") return identity(db, auth, w.fixtureRole);
  const administrative = ["accountQueue", "accountDecision"].includes(i.op);
  const isAdmin = async () =>
    w.fixtureRole ? w.fixtureRole === "admin" : await isAccountAdmin(auth);
  if (administrative)
    requireThat(
      await isAdmin(),
      "Administrator required.",
      "permission-denied",
    );
  if (i.op === "accountQueue") {
    const rows = await queue.get();
    const drivers = await db.collection("driverDiscovery").get();
    const horizon = day(new Date(Date.now() + 30 * 86400000));
    const due = await Promise.all(
      drivers.docs.map(async (driver) => {
        const app = await db.doc("driverApplications/" + driver.id).get();
        const fields = app.get("webApplication.fields") || {},
          v = driver.data();
        return types.flatMap((type) => {
          const state = coverage(v, fields, type);
          if (
            !state.expires ||
            state.status === "revoked" ||
            state.expires > horizon
          )
            return [];
          return [
            {
              id: driver.id + "-" + type,
              kind: "expiry",
              name: v.publicName || fields.name || "Registered driver",
              vehicleLabel:
                type === "license" ? "" : v.publicVehicleLabel || "",
              type,
              status: state.expires < day() ? "expired" : "expiring",
              end: state.expires,
            },
          ];
        });
      }),
    );
    return [...rows.docs.map(visible), ...due.flat()];
  }
  if (i.op === "accountFile") {
    const item = await queue.doc(id(i.id)).get();
    requireThat(
      item.exists && (item.get("uid") === uid || (await isAdmin())),
      "Document unavailable.",
      "permission-denied",
    );
    requireThat(item.get("kind") === "document", "Select a document.");
    const f = admin.storage().bucket().file(item.get("path"));
    const [bytes] = await f.download({ validation: "crc32c" });
    return { content: bytes.toString("base64"), type: item.get("mime") };
  }
  const memberships = administrative
    ? null
    : await identity(db, auth, w.fixtureRole);
  if (i.op === "accountPhoto") {
    requireThat(memberships.rider || memberships.driver, "Account membership required.", "permission-denied");
    const image=i.image;
    requireThat(typeof image==="string" && image.length<=131072 && /^\/9j\/[A-Za-z0-9+/]+=*$/.test(image),"Choose a JPEG profile picture.");
    const bytes=Buffer.from(image,"base64");
    requireThat(bytes.length>20 && bytes[bytes.length-2]===255 && bytes[bytes.length-1]===217,"Invalid profile picture.");
    await db.doc("accountPortraits/"+uid).set({image,updated:stamp()});
    return {ok:true};
  }
  if (i.op === "accountPersonal") {
    requireThat(
      memberships.rider || memberships.driver,
      "Account membership required.",
      "permission-denied",
    );
    requireThat(
      typeof i.displayName === "string" &&
        i.displayName.trim().length > 0 &&
        i.displayName.length <= 100,
      "Enter a display name up to 100 characters.",
    );
    await db
      .doc("accountPreferences/" + uid)
      .set({ displayName: i.displayName.trim() }, { merge: true });
    return { ok: true };
  }
  if (i.op === "accountPreferences") {
    requireThat(
      memberships[i.role] === true && ["driver", "rider"].includes(i.role),
      "Membership required.",
      "permission-denied",
    );
    const ranges = {
      efficiency: [0.01, 500],
      price: [0, 100],
      wearCentsPerMile: [0, 500],
    };
    const patch = {};
    for (const [k, v] of Object.entries(i.fields || {})) {
      if (i.role === "driver" && Object.hasOwn(ranges, k)) {
        requireThat(
          v === "" ||
            (["number", "string"].includes(typeof v) &&
              String(v).trim() &&
              Number.isFinite(+v) &&
              +v >= ranges[k][0] &&
              +v <= ranges[k][1]),
          "Invalid operating expense.",
        );
        patch[k] = v === "" ? "" : Number(v);
      } else if (
        i.role === "rider" &&
        ["home", "work", "contact"].includes(k)
      ) {
        requireThat(
          typeof v === "string" && v.length <= 300,
          "Invalid preference.",
        );
        patch[k] = v.trim();
      } else requireThat(false, "Unsupported preference.");
    }
    const preferences=db.doc("accountPreferences/"+uid);
    if(i.role==="driver"&&Object.hasOwn(patch,"efficiency")){
      const economics=w.db.doc("vehicleEconomics/"+uid);
      await db.runTransaction(async tx=>{
        const prior=await tx.get(economics);
        if(prior.get("manualEfficiency")!=null)tx.update(economics,{manualEfficiency:null});
        tx.set(preferences,{driver:patch},{merge:true});
      });
    }else await preferences.set({[i.role]:patch},{merge:true});
    return { ok: true };
  }
  if (!administrative)
    requireThat(
      memberships.driver,
      "Existing driver account required.",
      "permission-denied",
    );
  if (i.op === "accountVehicleMenu") {
    const levels = {
      year: [],
      make: ["year"],
      model: ["year", "make"],
      options: ["year", "make", "model"],
    };
    requireThat(Object.hasOwn(levels, i.level), "Invalid catalogue level.");
    const params = {};
    for (const k of levels[i.level]) {
      requireThat(
        typeof i[k] === "string" && i[k].length > 0 && i[k].length <= 90,
        "Invalid catalogue selection.",
      );
      params[k] = i[k];
    }
    const menu=await require("./vehicleEconomics").cachedMenu(i.level, params);
    if(i.detailId){
      requireThat(i.level==="options"&&menu.options.some(option=>option.value===i.detailId),"Select an EPA configuration for this vehicle.");
      const reference=admin.firestore().doc("vehicleEconomicsCache/detail-"+id(i.detailId));
      const previous=(await reference.get()).data();
      if(previous?.selection && Date.now()-previous.time<30*86400000)return previous.selection;
      try{
        const selection=await require("./vehicleEconomics").configuration(i.detailId);
        await reference.set({selection,time:Date.now()});return selection;
      }catch(error){
        if(previous?.selection)return {...previous.selection,cached:true};
        throw new HttpsError("unavailable","EPA configuration details are temporarily unavailable.");
      }
    }
    return i.includeStatus===true?menu:menu.options;
  }
  const owner =
    i.op === "accountDecision"
      ? (await queue.doc(id(i.id)).get()).get("uid")
      : uid;
  requireThat(owner, "Review unavailable.");
  const profile = db.doc("driverDiscovery/" + owner),
    cars = db.collection("accountFleet/" + owner + "/vehicles");
  const projection = w.db.doc("driverDiscovery/" + owner);
  const publicName = auth.token.name || auth.token.email || "Driver";
  if (i.op === "accountFleet") {
    const [p, list, items, app] = await Promise.all([
      profile.get(),
      cars.get(),
      queue.where("uid", "==", uid).get(),
      db.doc("driverApplications/" + uid).get(),
    ]);
    const v = p.data() || {},
      active = v.vehicleId || null;
    const vehicles = list.docs.map((d) => ({ id: d.id, ...d.data() }));
    if (active && !vehicles.some((c) => c.id === active))
      vehicles.unshift({
        id: active,
        label: v.publicVehicleLabel || "Registered vehicle",
        status: v.retiredVehicle ? "retired" : "approved",
        fields: {
          plate: v.publicLicensePlate || "",
          seats: String(v.verifiedPassengerSeats || ""),
        },
      });
    return {
      vehicles,
      active,
      simulatedVehicleTesting: !w.fixtureRole && w.role === "driver",
      testVehicleOverride: v.testVehicleOverride?.vehicleId === active ?
        { vehicleId: active, at: v.testVehicleOverride.at || null } : null,
      items: items.docs.map(visible),
      vehicleCredentials:Object.fromEntries(vehicles.map(car=>[car.id,types.filter(k=>k!=="license").map(type=>({type,...coverage(v,car.id===active?app.get("webApplication.fields"):{},type,car.id)}))])),

      credentials: types.map((type) => ({
        type,
        ...coverage(v, app.get("webApplication.fields"), type),
      })),
    };
  }
  if (i.op === "accountSubmit") {
    const ref = queue.doc(id(i.id)),
      vehicle =
        i.kind === "document" && i.type === "license" ? "" : id(i.vehicle);
    const request = {
      uid,
      kind: i.kind,
      vehicle,
      name: publicName,
      status: "pending",
      revision: 1,
      submitted: stamp(),
    };
    if (i.kind === "vehicle") {
      request.fields = carFields(i.fields);
      if (i.epaId) {
        requireThat(
          typeof i.epaId === "string" && /^\d{1,8}$/.test(i.epaId),
          "Invalid EPA selection.",
        );
        const epa = require("./vehicleEconomics");
        const options = await epa.menu("options", {
          year: request.fields.year,
          make: request.fields.make,
          model: request.fields.model,
        });
        requireThat(
          options.some((o) => o.value === i.epaId),
          "Select a configuration for this vehicle.",
        );
        request.selection = await epa.configuration(i.epaId);
        request.fields.trim = request.selection.configuration;
        request.fields.fuel = request.selection.fuel;
      }
    } else {
      requireThat(
        i.kind === "document" && types.includes(i.type),
        "Unsupported credential.",
      );
      const start = date(i.start),
        end = date(i.end);
      requireThat(
        end >= start && end >= day(),
        "Replacement must have valid coverage dates.",
      );
      const path = i.path;
      requireThat(
        typeof path === "string" &&
          path.startsWith("drivers/" + uid + "/documents/") &&
          /^[\w-]+\.(pdf|png|jpg|webp)$/.test(path.split("/").pop()) &&
          path.split("/").length === 4,
        "Invalid private upload.",
        "permission-denied",
      );
      const [meta] = await admin.storage().bucket().file(path).getMetadata();
      requireThat(
        ["application/pdf", "image/jpeg", "image/png", "image/webp"].includes(
          meta.contentType,
        ) &&
          +meta.size > 0 &&
          +meta.size <= 5242880,
        "Upload a PDF or image up to 5 MB.",
      );
      Object.assign(request, {
        path,
        mime: meta.contentType,
        type: i.type,
        start,
        end,
      });
    }
    return db.runTransaction(async (tx) => {
      const old = await tx.get(ref);
      if (old.exists) {
        requireThat(old.get("uid") === uid, "Conflict.");
        return { ok: true };
      }
      const [p, car] = await Promise.all([
        tx.get(profile),
        vehicle ? tx.get(cars.doc(vehicle)) : null,
      ]);
      const active = p.get("vehicleId");
      if (vehicle && i.kind === "document")
        requireThat(
          vehicle === active || car?.get("status") === "approved",
          "Select an existing vehicle.",
        );
      if (car) requireThat(car.get("status") !== "retired", "Vehicle retired.");
      const slot = db.doc(
        "accountReviewLocks/" +
          uid +
          "/items/" +
          (i.kind === "vehicle" ? "vehicle" : i.type) +
          "-" +
          (vehicle || "driver"),
      );
      requireThat(
        !(await tx.get(slot)).exists,
        "A submission is already awaiting review.",
      );
      tx.create(slot, { review: ref.id });
      tx.create(ref, {
        ...request,
        previous: car?.get("fields") || null,
        vehicleLabel:
          car?.get("label") ||
          (vehicle === active ? p.get("publicVehicleLabel") : null) ||
          null,
      });
      return { ok: true };
    });
  }
  const item = i.op === "accountDecision" ? queue.doc(id(i.id)) : null;
  return db.runTransaction(async (tx) => {
    const [p, sim, review, trip, liveTrip] = await Promise.all([
      tx.get(profile),
      tx.get(projection),
      item ? tx.get(item) : null,
      tx.get(w.db.doc("standardActiveDrivers/" + owner)),
      tx.get(db.doc("standardActiveDrivers/" + owner)),
    ]);
    const active = p.get("vehicleId"),
      data = review?.data(),
      vehicle = data?.vehicle || i.vehicle;
    const car = vehicle ? await tx.get(cars.doc(id(vehicle))) : null;
    const updateProjections = (patch) => {
      tx.set(profile, patch, { merge: true });
      if (!w.fixtureRole && sim.exists)
        tx.set(projection, patch, { merge: true });
    };
    if (item) {
      requireThat(
        review.exists &&
          data.uid === owner &&
          data.status === "pending" &&
          i.revision === data.revision,
        "This submission has already changed.",
      );
      requireThat(
        ["approved", "rejected"].includes(i.status) &&
          typeof i.reason === "string" &&
          i.reason.length <= 500 &&
          (i.status === "approved" || i.reason.trim()),
        "Provide a review decision and rejection reason.",
      );
      requireThat(
        owner !== uid,
        "A different administrator must review this item.",
      );
      if (i.status === "approved" && data.kind === "vehicle") {
        requireThat(car.get("status") !== "retired", "Vehicle retired.");
        if (vehicle === active) {
          requireThat(
            !trip.exists && !liveTrip.exists,
            "Finish the active ride before approving a vehicle change.",
          );
          updateProjections({
            publicVehicleLabel: carLabel(data.fields),
            publicLicensePlate: data.fields.plate,
            verifiedPassengerSeats: +data.fields.seats,
            vehicleGeneration: (p.get("vehicleGeneration") || 0) + 1,
            online: false,
          });
        }
        tx.set(car.ref, {
          legacy:
            (vehicle === active && !p.get("managedVehicles")?.[vehicle]) ||
            car.get("legacy") === true,
          label: carLabel(data.fields),
          fields: data.fields,
          selection: data.selection || null,
          status: "approved",
          review: item.id,
        });
      }
      if (i.status === "approved" && data.kind === "document") {
        const record = {
          id: item.id,
          start: data.start,
          end: data.end,
          at: Date.now(),
        };
        const existing =
          data.type === "license"
            ? p.get("driverCoverage.license")
            : p.get("vehicleCoverage")?.[vehicle]?.[data.type];
        const versions = [...(existing || []), record];
        updateProjections(
          data.type === "license"
            ? { driverCoverage: { license: versions } }
            : { vehicleCoverage: { [vehicle]: { [data.type]: versions } } },
        );
      }
      tx.update(item, {
        status: i.status,
        revision: data.revision + 1,
        reviewer: uid,
        reason: i.reason.trim(),
        decided: stamp(),
      });
      tx.delete(
        db.doc(
          "accountReviewLocks/" +
            owner +
            "/items/" +
            (data.kind === "vehicle" ? "vehicle" : data.type) +
            "-" +
            (vehicle || "driver"),
        ),
      );
      tx.create(db.collection("accountReviewAudit").doc(), {
        review: item.id,
        actor: uid,
        previous: "pending",
        status: i.status,
        reason: i.reason,
        at: stamp(),
      });
      return { ok: true };
    }
    if (i.op === "accountRevoke") {
      const type = i.type;
      requireThat(
        types.includes(type) &&
          (type === "license" || vehicle === active || car?.exists),
        "Invalid credential.",
      );
      const previous =
        type === "license"
          ? p.get("driverCoverage.license")
          : p.get("vehicleCoverage")?.[vehicle]?.[type];
      const record = {
        id: id(i.id),
        start: day(),
        end: day(),
        at: Date.now(),
        revoked: true,
      };
      if (previous?.some((v) => v.id === record.id)) return { ok: true };
      const ledger = [...(previous || []), record];
      updateProjections(
        type === "license"
          ? { driverCoverage: { license: ledger } }
          : { vehicleCoverage: { [vehicle]: { [type]: ledger } } },
      );
      tx.create(db.collection("accountReviewAudit").doc(), {
        actor: uid,
        type,
        vehicle: vehicle || null,
        status: "reported invalid",
        at: stamp(),
      });
      return { ok: true };
    }
    requireThat(
      i.op === "accountSwitch" || i.op === "accountRetire",
      "Unsupported account action.",
    );
    requireThat(
      !trip.exists && !liveTrip.exists,
      "Finish the active ride first.",
    );
    if (i.op === "accountRetire") {
      requireThat(car?.exists || active === vehicle, "Unknown vehicle.");
      tx.set(
        car.ref,
        {
          status: "retired",
          label: car.get("label") || p.get("publicVehicleLabel") || "Vehicle",
        },
        { merge: true },
      );
      if (active === vehicle)
        updateProjections({
          retiredVehicle: true,
          online: false,
          vehicleGeneration: (p.get("vehicleGeneration") || 0) + 1,
        });
      return { ok: true };
    }
    requireThat(
      car?.get("status") === "approved" && p.get("eligible") === true,
      "Approved driver and vehicle required.",
    );
    const [application, cooldown] = await Promise.all([
      tx.get(db.doc("driverApplications/" + owner)),
      tx.get(db.doc("driver_cooldowns/" + owner)),
    ]);
    const simulatedVehicleTesting = !w.fixtureRole && w.role === "driver";
    const needsVehicleReview = !car.get("legacy") && ["insurance", "registration"].some(type =>
      coverage({ ...p.data(), managedVehicles: { [vehicle]: true } }, {}, type, vehicle).status !== "approved");
    const testVehicleOverride = simulatedVehicleTesting && needsVehicleReview
      ? { vehicleId: vehicle, by: owner, at: new Date().toISOString(), note: "Owner-authorized simulated vehicle switching" }
      : null;
    const candidate = {
      ...p.data(),
      vehicleId: vehicle,
      retiredVehicle: false,
      testVehicleOverride,
    };
    const projected = { data: () => candidate, get: (k) => candidate[k] };
    requireThat(
      verifiedDriver(projected, application) &&
        (await sourceApproved(tx, db, application)) &&
        !(cooldown.get("until_ts")?.toMillis() > Date.now()),
      "Resolve driver eligibility before selecting this vehicle.",
    );
    if (active === vehicle && !p.get("retiredVehicle")) return { ok: true };
    const fields = car.get("fields");
    if (!car.get("legacy") && !simulatedVehicleTesting)
      for (const type of ["insurance", "registration"])
        requireThat(
          coverage(
            { ...p.data(), managedVehicles: { [vehicle]: true } },
            {},
            type,
            vehicle,
          ).status === "approved",
          "Approve current " + type + " for this vehicle first.",
        );
    if (active && !(await tx.get(cars.doc(active))).exists)
      tx.set(cars.doc(active), {
        legacy: true,
        label: p.get("publicVehicleLabel") || "Previous vehicle",
        status: p.get("retiredVehicle") ? "retired" : "approved",
        fields: {
          plate: p.get("publicLicensePlate") || "",
          seats: String(p.get("verifiedPassengerSeats") || ""),
          fuel: p.get("powertrain") || "",
        },
      });
    updateProjections({
      vehicleId: vehicle,
      publicVehicleLabel: car.get("label"),
      verifiedPassengerSeats: +fields.seats,
      publicLicensePlate: fields.plate,
      vehicleGeneration: (p.get("vehicleGeneration") || 0) + 1,
      managedVehicles: { [vehicle]: !car.get("legacy") },
      testVehicleOverride,
      retiredVehicle: false,
      online: false,
      powertrain: fields.fuel || "",
    });
    // A vehicle switch takes the driver offline. Remove the last vehicle's
    // live map position immediately instead of waiting for the next heartbeat.
    if (!w.fixtureRole) tx.delete(admin.firestore().doc("opsDriverPresence/" + owner));
    return { ok: true };
  });
}
module.exports = { manage };
