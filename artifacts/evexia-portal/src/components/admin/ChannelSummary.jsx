export const CHANNELS = [['email', 'Email'], ['sms', 'SMS'], ['waba', 'WhatsApp (WABA)']];
export const OUTCOMES = [['successful', 'Successful'], ['failed', 'Failed'], ['not_sent', 'Not sent'], ['pending', 'Pending / Unknown']];
const R = 46, C = 2 * Math.PI * R;

function Donut({ counts }) {
  const total = counts?.total || 0;
  let before = 0;
  return (
    <svg viewBox="0 0 120 120" className="elog-donut" aria-hidden="true">
      <circle cx="60" cy="60" r={R} className="elog-donut__base" />
      {total > 0 && OUTCOMES.map(([key]) => {
        const share = counts[key] / total;
        const offset = -before * C;
        before += share;
        return share > 0 && <circle key={key} cx="60" cy="60" r={R} className={`elog-donut__seg elog-tone--${key}`}
          strokeDasharray={`${share * C} ${C}`} strokeDashoffset={offset} transform="rotate(-90 60 60)" />;
      })}
      <text x="60" y="65" textAnchor="middle" className="elog-donut__total">{counts ? total : '—'}</text>
    </svg>
  );
}

/** Per-channel totals; the listed numbers carry the chart's meaning in text. */
export default function ChannelSummary({ channels, loading }) {
  return (
    <div className="elog-channels" aria-busy={loading}>
      {CHANNELS.map(([channel, label]) => {
        const counts = channels?.[channel];
        return (
          <section key={channel} className="admin-panel elog-channel" aria-labelledby={`elog-channel-${channel}`} data-testid={`card-channel-${channel}`}>
            <h2 id={`elog-channel-${channel}`}>{label}</h2>
            <Donut counts={counts} />
            <dl>
              <div><dt>Total</dt><dd>{counts?.total ?? '—'}</dd></div>
              {OUTCOMES.map(([key, name]) => <div key={key}><dt><i className={`elog-tone--${key}`} aria-hidden="true" />{name}</dt><dd>{counts?.[key] ?? '—'}</dd></div>)}
            </dl>
            {counts?.total === 0 && <p className="elog-channel__empty">No records to chart.</p>}
          </section>
        );
      })}
    </div>
  );
}
