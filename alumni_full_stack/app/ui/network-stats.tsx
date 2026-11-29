"use client";
import { number, type Directory } from "@/lib/client-types";
export default function NetworkStats({
  stats,
}: {
  stats: Directory["stats"] | undefined;
}) {
  const graduationYears = stats?.graduation_year_min != null && stats?.graduation_year_max != null
    ? `${stats.graduation_year_min}–${stats.graduation_year_max}`
    : "—";
  return (
    <dl className="metric-grid stats" aria-label="Network overview">
      {[
        ["Alumni in your network", stats?.total],
        ["Companies represented", stats?.companies],
        ["Willing to Support WSU", stats?.volunteers],
        ["Graduation Years", graduationYears],
      ].map(([label, value]) => (
        <div key={String(label)}>
          <dt>{label}</dt>
          <dd>
            {value === undefined ? "—" : typeof value === "number" ? number.format(value) : value}
          </dd>
        </div>
      ))}
    </dl>
  );
}
