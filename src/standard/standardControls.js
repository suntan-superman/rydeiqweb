import React from 'react';
export const host = '127.0.0.1';
export const Panel = ({ children }) => (
  <section style={{ padding: 16, display: 'grid', gap: 8 }}>{children}</section>
);
export const Label = ({ children }) => <p>{children}</p>;
export const Action = ({ title, onPress }) => (
  <button onClick={onPress}>{title}</button>
);
export const Field = ({ label, value, onChange }) => (
  <label>
    {label} <input value={value} onChange={(e) => onChange(e.target.value)} />
  </label>
);

export const pendingStore = {
  get: async (uid) => localStorage.getItem('ar02:' + uid),
  set: async (uid, v) => localStorage.setItem('ar02:' + uid, v),
  remove: async (uid) => localStorage.removeItem('ar02:' + uid),
};
