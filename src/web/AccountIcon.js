import React from "react";

const paths = {
  Overview: <><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/></>,
  "Personal profile": <><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></>,
  "My Passengers": <><circle cx="9" cy="8" r="3"/><path d="M3 20a6 6 0 0 1 12 0M17 7a3 3 0 0 1 0 6m0 2a6 6 0 0 1 4 5"/></>,
  "My vehicles": <><path d="m5 11 2-5h10l2 5M4 11h16v7H4zM6 18v2m12-2v2"/><circle cx="7" cy="15" r="1"/><circle cx="17" cy="15" r="1"/></>,
  Documents: <><path d="M6 2h9l4 4v16H6zM15 2v5h4M9 12h7M9 16h7"/></>,
  "Operating expenses": <><circle cx="12" cy="12" r="9"/><path d="M12 6v12m3-9c-1-2-6-2-6 1 0 3 6 1 6 4s-5 3-6 1"/></>,
  Earnings: <><circle cx="12" cy="12" r="9"/><path d="M12 6v12m3-9c-1-2-6-2-6 1 0 3 6 1 6 4s-5 3-6 1"/></>,
  "Ride history": <><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></>,
  "Security and support": <><path d="m12 2 8 4v6c0 5-3 8-8 10-5-2-8-5-8-10V6zM12 8v5m0 3h.01"/></>,
  "Saved places": <><path d="M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2"/></>,
  Wallet: <><rect x="3" y="6" width="18" height="14" rx="2"/><path d="M3 10h18M5 6V4h13"/></>,
};
export default function AccountIcon({ name }) {
  return <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{paths[name] || paths.Documents}</svg>;
}
