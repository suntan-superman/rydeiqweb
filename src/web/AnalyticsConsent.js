import React from 'react';
import {publicAnalyticsPath} from './publicAnalytics';
import './analytics-consent.css';

export default function AnalyticsConsent({pathname, consent, open, onOpen, onClose, onChoose}) {
  const isPublic = !!publicAnalyticsPath(pathname);
  if (!isPublic && !open) return null;
  return <>
    {isPublic && !consent.decided && !open && <section className="analytics-banner" aria-label="Analytics privacy choice">
      <div><strong>Your privacy choices</strong><p>Optional analytics help us understand visits to public AnyRyde pages. Advertising tracking stays off.</p></div>
      <div className="analytics-actions"><button type="button" onClick={() => onChoose(false)}>Only essential</button><button type="button" className="btn" onClick={() => onChoose(true)}>Allow analytics</button><button type="button" className="analytics-text-button" onClick={onOpen}>Privacy choices</button></div>
    </section>}
    {open && <div className="analytics-overlay"><section className="analytics-dialog" role="dialog" aria-modal="true" aria-labelledby="analytics-title">
      <h2 id="analytics-title">Privacy choices</h2>
      <p>Allow Google Analytics to measure public page visits and selected interest actions. We exclude account and operations pages, and advertising consent remains denied.</p>
      <p>Current choice: {consent.analytics ? 'Analytics allowed' : consent.decided ? 'Only essential' : 'Not selected'}.</p>
      <div className="analytics-actions"><button type="button" onClick={() => onChoose(false)}>Only essential</button><button type="button" className="btn" onClick={() => onChoose(true)}>Allow analytics</button><button type="button" className="analytics-text-button" onClick={onClose}>Close</button></div>
    </section></div>}
  </>;
}
