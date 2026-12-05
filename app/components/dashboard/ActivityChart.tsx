type ActivityPoint = { day: string; count: number };
type ActivityChartProps = { activity: ActivityPoint[]; loading: boolean };

export default function ActivityChart({ activity, loading }: ActivityChartProps) {
  const total = activity.reduce((sum, point) => sum + point.count, 0);
  const max = Math.max(...activity.map((point) => point.count), 1);

  return (
    <section className="panel activity-panel">
      <div className="panel-heading"><div><h2>Scanning activity</h2><p>Document volume over the last 7 days</p></div></div>
      <div className="chart-summary"><strong>{total.toLocaleString()} <span>documents</span></strong></div>
      {total === 0 ? (
        <div className="activity-empty">{loading ? "Loading activity…" : "Activity will appear here after your first scan."}</div>
      ) : (
        <div className="activity-bars" role="img" aria-label={`${total} documents scanned in the last 7 days`}>
          {activity.map((point) => (
            <div className="activity-bar-column" key={point.day}>
              <span>{point.count || ""}</span>
              <i style={{ height: `${Math.max((point.count / max) * 100, point.count ? 8 : 0)}%` }}/>
              <small>{point.day}</small>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
