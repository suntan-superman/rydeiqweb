import React, { useState } from "react";

export function useConfirmAction() {
  const [pending, setPending] = useState(null);
  const request = (message, action) => setPending({ message, action });
  const dialog = pending && (
    <div className="account-confirm-backdrop" role="presentation">
      <div className="account-confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="action-confirm-title">
        <h2 id="action-confirm-title">Confirm action</h2>
        <p>{pending.message}</p>
        <button autoFocus onClick={() => setPending(null)}>Cancel</button>{" "}
        <button onClick={() => { const action = pending.action; setPending(null); action(); }}>Continue</button>
      </div>
    </div>
  );
  return { request, dialog };
}
