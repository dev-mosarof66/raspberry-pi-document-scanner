import Icon, { type IconName } from "./Icon";
import type { DashboardMetrics } from "@/lib/dashboard-store";

type MetricCardsProps = { metrics: DashboardMetrics | null };

export default function MetricCards({ metrics }: MetricCardsProps) {
  const cards: { title: string; value: string; detail: string; change: string; icon: IconName; tone: string }[] = [
    { title: "Documents scanned", value: metrics ? metrics.documentsScanned.toLocaleString() : "—", detail: metrics?.documentsScanned ? "Scans recorded" : "No scans yet", change: "", icon: "documents", tone: "purple" },
    { title: "Processing rate", value: metrics?.processingRate == null ? "—" : `${metrics.processingRate.toFixed(1)}%`, detail: metrics && (metrics.successfulJobs || metrics.failedJobs) ? `${metrics.successfulJobs} successful · ${metrics.failedJobs} failed` : "No completed scans yet", change: "", icon: "check", tone: "green" },
    { title: "Avg. processing time", value: metrics?.averageProcessingSeconds == null ? "—" : `${metrics.averageProcessingSeconds.toFixed(1)} sec`, detail: metrics?.averageProcessingSeconds == null ? "No timing data yet" : "Average processing time", change: "", icon: "clock", tone: "blue" },
    { title: "Connected devices", value: metrics ? `${metrics.connectedDevices} / ${metrics.totalDevices}` : "—", detail: metrics?.totalDevices ? `${metrics.connectedDevices} devices online` : "No device data yet", change: "", icon: "capture", tone: "orange" },
  ];

  return (
    <section className="metrics-grid" aria-label="Workspace metrics">
      {cards.map((metric) => (
        <article className="metric-card" key={metric.title}>
          <div className="metric-top"><span>{metric.title}</span><span className={`metric-icon ${metric.tone}`}><Icon name={metric.icon} size={17}/></span></div>
          <div className="metric-value">{metric.value}{metric.change && <span className="metric-change">{metric.change}</span>}</div>
          <p className="metric-foot">{metric.detail}</p>
        </article>
      ))}
    </section>
  );
}
