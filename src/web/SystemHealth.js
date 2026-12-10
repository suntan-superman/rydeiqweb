import React, { useEffect, useState } from 'react';
import {pacific,readable,Diagnostic} from './AdminDisplay';

const date=pacific;
const serviceName=value=>value.replace('webWorkspace','Administration requests').replace('Expo push submissions','Notification submissions');
const evidence=value=>String(value||'No evidence available').replace(/\d{4}-\d{2}-\d{2}T[\d:.]+Z/g,pacific);
export default function SystemHealth({ service, refresh, navigate }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('active');
  const [reload, setReload] = useState(0);
  const [minimumCalls, setMinimumCalls] = useState('100');
  const [baselineMultiplier, setBaselineMultiplier] = useState('5');
  useEffect(() => {
    let alive = true;
    service.call({ op: 'systemHealth' }).then(value => { if (alive) { setData(value); setMinimumCalls(String(value.threshold.minimumCalls)); setBaselineMultiplier(String(value.threshold.baselineMultiplier)); setError(''); } })
      .catch(err => { if (alive) setError(err.message); });
    return () => { alive = false; };
  }, [service, refresh, reload]);
  const change = async (op, alertId) => {
    const note = op === 'systemHealthResolve' ? window.prompt('Resolution note') : '';
    if (note === null) return;
    try { await service.call({ op, alertId, note }); setReload(n => n + 1); }
    catch (err) { setError(err.message); }
  };
  const saveThreshold = async event => {
    event.preventDefault();
    try { await service.call({ op: 'systemHealthThreshold', minimumCalls: Number(minimumCalls), baselineMultiplier: Number(baselineMultiplier) }); setReload(n => n + 1); }
    catch (err) { setError(err.message); }
  };
  return <section className="ops-health">
    <p>Observed {date(data?.observedAt)}. This view uses bounded recent records and a 60-second server cache. No automatic polling.</p>
    {error && <p role="alert">{error}</p>}
    {!data && !error && <p role="status">Loading system health…</p>}
    {data && <>
      <div className="ops-health-summary">
        <div><strong>{data.services.filter(s => s.state === 'degraded').length}</strong><span>Degraded services</span></div>
        <div><strong>{data.services.filter(s => s.state === 'unavailable').length}</strong><span>Unavailable metrics</span></div>
        <div><strong>{data.exceptions.length}</strong><span>Exceptions in sample</span></div>
        <div><strong>{data.alerts.filter(a => a.status === 'active').length}</strong><span>Active alerts</span></div>
      </div>
      <h2>Service monitoring</h2><p>Notification submission is not confirmation of delivery to a device.</p>
      <div className="ops-health-scroll"><table><thead><tr><th>Service</th><th>Status</th><th>Evidence</th></tr></thead><tbody>
        {data.services.filter(row=>row.state!=='unavailable').map(row => <tr key={row.name}><td>{serviceName(row.name)}</td><td><span className={'ops-health-state '+row.state}>{readable(row.state)}</span></td><td><details><summary>View evidence</summary>{evidence(row.detail)}</details></td></tr>)}
      </tbody></table></div>
      <details><summary>Unavailable or not yet monitored ({data.services.filter(row=>row.state==='unavailable').length})</summary><ul>{data.services.filter(row=>row.state==='unavailable').map(row=><li key={row.name}><strong>{serviceName(row.name)} — Unavailable</strong><p>{evidence(row.detail)}</p></li>)}</ul></details>
      <p>Recent samples: {data.samples.rides} rides, {data.samples.transactions} Stripe transactions, {data.samples.webhooks} webhook events, {data.samples.push} push events, {data.samples.presence} driver positions.</p>
      {data.metrics?.buckets && <p>webWorkspace five-minute invocation trend (newest first): {data.metrics.buckets.join(' · ')}. Errors: {data.metrics.errors.join(' · ')}. {data.metrics.spike ? 'Unexpected invocation spike detected.' : 'No spike under the current comparison rule.'}</p>}
      <form onSubmit={saveThreshold} className="ops-health-threshold"><strong>Invocation spike rule</strong><label>Minimum calls / 5 min <input type="number" min="20" max="100000" value={minimumCalls} onChange={event => setMinimumCalls(event.target.value)} /></label><label>Times prior baseline <input type="number" min="2" max="100" step="0.1" value={baselineMultiplier} onChange={event => setBaselineMultiplier(event.target.value)} /></label><button type="submit">Save threshold</button></form>
      <h2>Transportation exceptions</h2>
      {data.exceptions.length ? <div className="ops-health-scroll"><table><thead><tr><th>Severity</th><th>Service</th><th>Issue</th><th>Record</th></tr></thead><tbody>
        {data.exceptions.map(item => <tr key={item.key}><td>{readable(item.severity)}</td><td>{serviceName(item.service)}</td><td>{item.message.replace(/\b\w+_\w+\b/g,readable)}</td><td><button onClick={() => navigate(item.area,['Rides','Reservations'].includes(item.area)?'simulation/'+item.recordId:item.recordId)}>{data.recordLabels?.[item.recordId]||'View '+item.area.toLowerCase()+' details'}</button><Diagnostic id={item.recordId}/></td></tr>)}
      </tbody></table></div> : <p>No exceptions found in the bounded sample.</p>}
      <h2>Alert history</h2>
      <label>Show <select value={filter} onChange={event => setFilter(event.target.value)}><option value="active">Active</option><option value="all">All</option><option value="resolved">Resolved</option></select></label>
      <div className="ops-health-scroll"><table><thead><tr><th>Severity</th><th>Service</th><th>First / latest</th><th>Count</th><th>Status</th><th>Actions</th></tr></thead><tbody>
        {data.alerts.filter(a => filter === 'all' || a.status === filter).map(a => <tr key={a.id}><td>{readable(a.severity)}</td><td>{serviceName(a.service)}<small>{a.message}</small></td><td>{date(a.firstAt)} / {date(a.latestAt)}</td><td>{a.count || 1}</td><td>{readable(a.status)}{a.note && <small>{a.note}</small>}</td><td><button onClick={() => navigate(a.area,['Rides','Reservations'].includes(a.area)?'simulation/'+a.recordId:a.recordId)}>View details</button><Diagnostic id={a.id}/> {a.status === 'active' && <button onClick={() => change('systemHealthAcknowledge', a.id)}>Acknowledge</button>} {a.status !== 'resolved' && <button onClick={() => change('systemHealthResolve', a.id)}>Resolve</button>}</td></tr>)}
      </tbody></table></div>
    </>}
  </section>;
}
