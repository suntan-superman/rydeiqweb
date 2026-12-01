import React from "react";
export default function Appearance() {
  return (
    <label className="appearance">
      Appearance{" "}
      <select
        aria-label="Appearance"
        defaultValue={document.documentElement.dataset.appearance || "system"}
        onChange={(event) => {
          const choice = event.target.value;
          try {
            localStorage.setItem("anyryde.appearance", choice);
          } catch {}
          window.dispatchEvent(
            new CustomEvent("anyryde-appearance", { detail: choice }),
          );
        }}
      >
        {["System", "Light", "Dark"].map((v) => (
          <option key={v} value={v.toLowerCase()}>
            {v}
          </option>
        ))}
      </select>
    </label>
  );
}
