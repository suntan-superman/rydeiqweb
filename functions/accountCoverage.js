// Credential dates are inclusive calendar dates in the Bakersfield service timezone.
const day = (time = new Date()) =>
  time.toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });
const legacyField = {
  license: "licenseExpiry",
  insurance: "insuranceExpiry",
  registration: "registrationExpiry",
  inspection: "inspectionExpiry",
};
function coverage(
  profile,
  fields,
  type,
  vehicle = profile.vehicleId,
  today = day(),
) {
  const ledger =
    type === "license"
      ? profile.driverCoverage
      : profile.vehicleCoverage?.[vehicle];
  const versions = ledger?.[type] || [];
  const applicable = versions
    .filter((v) => v.start <= today)
    .sort((a, b) => b.start.localeCompare(a.start) || b.at - a.at)[0];
  if (applicable)
    return {
      status: applicable.revoked
        ? "revoked"
        : applicable.end < today
          ? "expired"
          : "approved",
      expires: applicable.end,
      version: applicable.id,
    };
  const managed = type !== "license" && profile.managedVehicles?.[vehicle];
  const expires = managed ? null : (fields?.[legacyField[type]] ?? null);
  if (
    expires !== null &&
    (typeof expires !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(expires) ||
      new Date(expires + "T12:00:00Z").toJSON()?.slice(0, 10) !== expires)
  )
    return { status: "invalid", expires: null };
  return {
    status: expires
      ? expires < today
        ? "expired"
        : "recorded"
      : managed && ["insurance", "registration"].includes(type)
        ? "missing"
        : "unrecorded",
    expires,
  };
}
function allowed(profile, fields, today = day()) {
  return (
    !profile.retiredVehicle &&
    Object.keys(legacyField).every(
      (type) =>
        (type !== "license" && profile.testVehicleOverride?.vehicleId === profile.vehicleId) ||
        !["revoked", "expired", "missing", "invalid"].includes(
          coverage(profile, fields, type, profile.vehicleId, today).status,
        ),
    )
  );
}
module.exports = { day, coverage, allowed };
