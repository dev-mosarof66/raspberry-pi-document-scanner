"use client";

import { useEffect, useRef, useState } from "react";

/** count is null for days that haven't happened yet. */
export type DayCount = { start: number; count: number | null };

const HEIGHT = 190;
const PAD = { top: 16, right: 14, bottom: 26, left: 30 };

/** Round up to a maximum that splits into 4 whole-number steps. */
function niceMax(n: number) {
  if (n <= 4) return 4;
  const step = Math.ceil(n / 4);
  const mag = 10 ** Math.floor(Math.log10(step));
  const nice = [1, 2, 2.5, 5, 10].map(m => m * mag).find(m => m >= step)!;
  return Math.ceil(nice) * 4;
}

const dayShort = (ts: number) => new Date(ts).toLocaleDateString("en-US", { month: "short", day: "numeric" });
const dayLong = (ts: number) => new Date(ts).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" });
const scans = (n: number) => `${n} ${n === 1 ? "scan" : "scans"}`;

/** Show an x label on the 1st, every 5th day and the last day, so a month of labels never collides. */
const labelled = (i: number, n: number) => n <= 10 || i === 0 || i === n - 1 || ((i + 1) % 5 === 0 && n - 1 - i >= 3);

/** Line chart of scans per day: real pixel geometry, crosshair tooltip, keyboard and screen-reader access. */
export function ActivityChart({ days, ready }: { days: DayCount[]; ready: boolean }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const known = days.filter((d): d is { start: number; count: number } => d.count !== null);
  const total = known.reduce((a, d) => a + d.count, 0);
  const avg = known.length ? total / known.length : 0;
  const max = niceMax(Math.max(0, ...known.map(d => d.count)));
  const lastKnown = known.length - 1;
  const plotW = Math.max(0, width - PAD.left - PAD.right);
  const plotH = HEIGHT - PAD.top - PAD.bottom;
  const x = (i: number) => PAD.left + (days.length > 1 ? (i / (days.length - 1)) * plotW : plotW / 2);
  const y = (v: number) => PAD.top + plotH - (v / max) * plotH;
  const ticks = [0, 1, 2, 3, 4].map(i => (max / 4) * i);

  // Days are in order and the known ones come first, so known[i] sits at slot i.
  const pts = known.map((d, i) => ({ ...d, x: x(i), y: y(d.count) }));
  const line = pts.map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ");
  const area = pts.length ? `${line} L${pts[pts.length - 1].x.toFixed(1)} ${y(0)} L${pts[0].x.toFixed(1)} ${y(0)} Z` : "";
  const peakIdx = total ? known.reduce((best, d, i) => (d.count >= known[best].count ? i : best), 0) : -1;
  const active = hover !== null ? pts[hover] : null;

  function pick(clientX: number) {
    const rect = wrapRef.current!.getBoundingClientRect();
    const rel = clientX - rect.left - PAD.left;
    const i = Math.round((rel / (plotW || 1)) * (days.length - 1));
    setHover(lastKnown < 0 ? null : Math.min(lastKnown, Math.max(0, i)));
  }

  function onKey(e: React.KeyboardEvent) {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    if (lastKnown < 0) return;
    const from = hover ?? (e.key === "ArrowLeft" ? lastKnown + 1 : -1);
    setHover(Math.min(lastKnown, Math.max(0, from + (e.key === "ArrowRight" ? 1 : -1))));
  }

  const show = ready && width > 0;

  return (
    <div className="ac" ref={wrapRef}>
      <svg
        width={width || "100%"}
        height={HEIGHT}
        role="img"
        aria-label={show ? `Scans per day this month: ${total} so far. Use the arrow keys to read each day.` : "Scans per day"}
        tabIndex={0}
        onKeyDown={onKey}
        onBlur={() => setHover(null)}
        onPointerMove={e => show && pick(e.clientX)}
        onPointerLeave={() => setHover(null)}
      >
        <defs>
          <linearGradient id="acFill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#7967ed" stopOpacity=".16" />
            <stop offset="100%" stopColor="#7967ed" stopOpacity="0" />
          </linearGradient>
        </defs>

        {width > 0 && ticks.map(t => (
          <g key={t}>
            <line className={t === 0 ? "ac-base" : "ac-grid"} x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} />
            <text className="ac-tick" x={PAD.left - 8} y={y(t)} textAnchor="end" dominantBaseline="middle">{Number.isInteger(t) ? t : t.toFixed(1)}</text>
          </g>
        ))}

        {width > 0 && days.map((d, i) => labelled(i, days.length) && (
          <text key={d.start} className="ac-tick" x={x(i)} y={HEIGHT - 8} textAnchor={i === 0 ? "start" : i === days.length - 1 ? "end" : "middle"}>{ready ? dayShort(d.start) : ""}</text>
        ))}

        {show && <>
          <path d={area} fill="url(#acFill)" />
          {total > 0 && <>
            <line className="ac-avg" x1={PAD.left} x2={width - PAD.right} y1={y(avg)} y2={y(avg)} />
            <text className="ac-avg-label" x={PAD.left + 6} y={y(avg) - 6}>avg {avg.toFixed(1)}/day</text>
          </>}
          {active && <line className="ac-cross" x1={active.x} x2={active.x} y1={PAD.top} y2={y(0)} />}
          <path className="ac-line" d={line} />
          {pts.map((p, i) => (
            <circle key={p.start} className={`ac-dot ${i === hover ? "on" : ""}`} cx={p.x} cy={p.y} r={i === hover ? 5.5 : 4} />
          ))}
          {hover === null && peakIdx >= 0 && (
            <text className="ac-peak" x={pts[peakIdx].x} y={pts[peakIdx].y - 11} textAnchor={peakIdx === 0 ? "start" : "middle"}>{pts[peakIdx].count}</text>
          )}
        </>}
      </svg>

      {show && active && (
        <div
          className="ac-tip"
          style={{ left: Math.min(Math.max(active.x, 70), width - 70), top: Math.max(0, active.y - 54) }}
          aria-hidden="true"
        >
          <strong>{scans(active.count)}</strong>
          <span>{dayLong(active.start)}</span>
        </div>
      )}

      <table className="sr-only">
        <caption>Scans received per day</caption>
        <thead><tr><th scope="col">Day</th><th scope="col">Scans</th></tr></thead>
        <tbody>{known.map(d => <tr key={d.start}><td>{ready ? dayLong(d.start) : ""}</td><td>{d.count}</td></tr>)}</tbody>
      </table>
      <p className="sr-only" aria-live="polite">{active ? `${dayLong(active.start)}: ${scans(active.count)}` : ""}</p>
    </div>
  );
}
