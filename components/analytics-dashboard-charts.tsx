"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export function DashboardAutoRefresh({ intervalMs = 60_000 }: { intervalMs?: number }) {
  const router = useRouter();
  useEffect(() => {
    const id = setInterval(() => router.refresh(), intervalMs);
    return () => clearInterval(id);
  }, [router, intervalMs]);
  return null;
}

type DonutSegment = { label: string; value: number; color: string };

export function DonutChart({
  segments,
  total,
  centerLabel,
  ariaLabel,
  size = 140,
}: {
  segments: DonutSegment[];
  total?: number;
  centerLabel?: string;
  ariaLabel: string;
  size?: number;
}) {
  const sum = total ?? segments.reduce((acc, s) => acc + s.value, 0);
  const radius = size * 0.38;
  const strokeWidth = size * 0.14;
  const center = size / 2;
  let cumulativePercent = 0;

  function segmentPath(percent: number, offset: number): string {
    const start = offset * 2 * Math.PI - Math.PI / 2;
    const end = (offset + percent) * 2 * Math.PI - Math.PI / 2;
    const largeArc = percent > 0.5 ? 1 : 0;
    const x1 = center + radius * Math.cos(start);
    const y1 = center + radius * Math.sin(start);
    const x2 = center + radius * Math.cos(end);
    const y2 = center + radius * Math.sin(end);
    return `M ${x1} ${y1} A ${radius} ${radius} 0 ${largeArc} 1 ${x2} ${y2}`;
  }

  const formatted = sum >= 1000 ? `${(sum / 1000).toFixed(1)}K` : sum.toLocaleString();

  return (
    <div className="donut-chart">
      <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} role="img" aria-label={ariaLabel}>
        <title>{ariaLabel}</title>
        {sum === 0 ? (
          <circle cx={center} cy={center} r={radius} fill="none" stroke="var(--a-border)" strokeWidth={strokeWidth} />
        ) : (
          segments
            .filter((s) => s.value > 0)
            .map((segment) => {
              const percent = segment.value / sum;
              const offset = cumulativePercent;
              cumulativePercent += percent;
              return (
                <path
                  key={segment.label}
                  d={segmentPath(Math.max(percent, 0.005), offset)}
                  fill="none"
                  stroke={segment.color}
                  strokeWidth={strokeWidth}
                  strokeLinecap="round"
                >
                  <title>{`${segment.label}: ${segment.value.toLocaleString()} (${(percent * 100).toFixed(1)}%)`}</title>
                </path>
              );
            })
        )}
        {centerLabel ? (
          <>
            <text x={center} y={center - 4} textAnchor="middle" fontSize={size * 0.14} fontWeight="700" fill="var(--a-text)">
              {formatted}
            </text>
            <text x={center} y={center + size * 0.09} textAnchor="middle" fontSize={size * 0.075} fill="var(--a-muted)">
              {centerLabel}
            </text>
          </>
        ) : null}
      </svg>
      <ul className="donut-legend">
        {segments.map((segment) => (
          <li key={segment.label}>
            <span className="donut-dot" style={{ background: segment.color }} />
            <span className="donut-label">{segment.label}</span>
            <span className="donut-value">
              {sum > 0 ? `${((segment.value / sum) * 100).toFixed(1)}%` : "0%"}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function FunnelChart({
  stages,
  ariaLabel,
}: {
  stages: { label: string; count: number; rate: string | null }[];
  ariaLabel: string;
}) {
  const max = Math.max(1, ...stages.map((s) => s.count));
  return (
    <div className="funnel-chart" role="img" aria-label={ariaLabel}>
      {stages.map((stage, i) => (
        <div key={stage.label} className="funnel-stage">
          <div className="funnel-bar-wrap">
            <div
              className="funnel-bar"
              style={{
                width: `${Math.max(4, (stage.count / max) * 100)}%`,
                opacity: 1 - i * 0.08,
              }}
            />
          </div>
          <div className="funnel-info">
            <span className="funnel-label">{stage.label}</span>
            <span className="funnel-count">{stage.count.toLocaleString()}</span>
            {stage.rate ? <span className="funnel-rate">{stage.rate}</span> : null}
          </div>
        </div>
      ))}
    </div>
  );
}

export function MiniSparkline({
  data,
  color = "var(--a-green)",
  width = 100,
  height = 32,
}: {
  data: number[];
  color?: string;
  width?: number;
  height?: number;
}) {
  if (data.length < 2) return null;
  const max = Math.max(1, ...data);
  const min = Math.min(...data);
  const range = max - min || 1;
  const pad = 2;
  const step = (width - pad * 2) / (data.length - 1);
  const points = data.map((v, i) => `${pad + i * step},${pad + (height - pad * 2) * (1 - (v - min) / range)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${width} ${height}`} width={width} height={height} className="kpi-sparkline">
      <polyline points={points} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
