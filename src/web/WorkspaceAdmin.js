import React, { useEffect, useState } from 'react';
const areas = [
  'Overview',
  'Applications',
  'Drivers',
  'Accounts',
  'Vehicles',
  'Rides',
  'Reliability',
  'Fares',
  'Support',
  'Incidents',
];
export default function WorkspaceAdmin({ service }) {
  const [area, select] = useState('Overview'),
    [data, show] = useState(null),
    [error, fail] = useState(''),
    [selected, review] = useState(null),
    [reason, note] = useState(''),
    [busy, working] = useState(false),
    [version, reload] = useState(0);
  useEffect(() => {
    let current = true;
    show(null);
    fail('');
    review(null);
    service
      .call({ op: area === 'Overview' ? 'overview' : 'list', area })
      .then((value) => current && show(value))
      .catch((e) => current && fail(e.message));
    return () => {
      current = false;
    };
  }, [service, area, version]);
  async function decide(decision) {
    working(true);
    fail('');
    try {
      await service.call({ op: 'review', decision, id: selected.id, reason });
      review(null);
      reload((i) => i + 1);
    } catch (e) {
      fail(e.message);
    } finally {
      working(false);
    }
  }
  return (
    <>
      <div className="tabs" aria-label="Operations sections">
        {areas.map((a) => (
          <button key={a} aria-pressed={area === a} onClick={() => select(a)}>
            {a}
          </button>
        ))}
      </div>
      <h2>{area}</h2>
      {error && <p role="alert">{error}</p>}
      {!data && !error && <p role="status">Loading records…</p>}
      {data &&
        (area === 'Overview' ? (
          <div className="cards">
            {Object.entries(data).map(([key, count]) => (
              <article key={key}>
                <h3>{key}</h3>
                <strong>{count}</strong>
              </article>
            ))}
          </div>
        ) : data.length ? (
          <div className="tablewrap">
            <table>
              <caption>Up to 50 records</caption>
              <thead>
                <tr>
                  <th>Record</th>
                  <th>Status</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {data.map((r) => (
                  <tr key={r.id}>
                    <td>{r.name}</td>
                    <td>{r.status || '—'}</td>
                    <td>
                      {area === 'Applications' ? (
                        <button
                          onClick={async () => {
                            try {
                              review(
                                await service.call({
                                  op: 'application',
                                  id: r.id,
                                }),
                              );
                              note('');
                            } catch (e) {
                              fail(e.message);
                            }
                          }}
                        >
                          Review {r.name}
                        </button>
                      ) : (
                        r.detail || '—'
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p>No records in this section.</p>
        ))}
      {selected && (
        <section className="formcard">
          <h3>{selected.name}</h3>
          <p>Status · {selected.status}</p>
          <dl>
            {Object.entries(selected.review || {}).map(([key, value]) => (
              <React.Fragment key={key}>
                <dt>{key}</dt>
                <dd>
                  {['insurance', 'registration', 'licenseFile'].includes(
                    key,
                  ) ? (
                    <button
                      onClick={async () => {
                        try {
                          const url = await service.download(value);
                          const a = document.createElement('a');
                          a.href = url;
                          a.download = key + '.' + value.split('.').pop();
                          a.click();
                          setTimeout(() => URL.revokeObjectURL(url), 60000);
                        } catch (e) {
                          fail(e.message);
                        }
                      }}
                    >
                      Download document
                    </button>
                  ) : (
                    value
                  )}
                </dd>
              </React.Fragment>
            ))}
          </dl>
          {selected.status === 'submitted' && (
            <>
              <label>
                Requested changes
                <textarea
                  value={reason}
                  maxLength={350}
                  onChange={(e) => note(e.target.value)}
                />
              </label>
              <p>Confirm your review decision for this applicant.</p>
              <button disabled={busy} onClick={() => decide('approved')}>
                Confirm approval
              </button>{' '}
              <button
                disabled={busy || !reason.trim()}
                onClick={() => decide('needs_changes')}
              >
                Request changes
              </button>
            </>
          )}{' '}
          <button className="secondary" onClick={() => review(null)}>
            Close review
          </button>
        </section>
      )}
    </>
  );
}
