import { number } from "@/lib/client-types";
import type { Point } from "@/lib/analytics-types";

export const ratio = ({ count, population }: Point) =>
  population ? count / population : 0;
const percentageFormat = new Intl.NumberFormat("en-US", {
  style: "percent",
  maximumFractionDigits: 1,
});
export const percent = (value: number) => percentageFormat.format(value);
const palette = [
  "#981e32",
  "#315b72",
  "#94601d",
  "#406850",
  "#675383",
  "#ad4e38",
  "#527079",
  "#78633f",
];
function color(category: string) {
  if (category === "Unknown") return "#777a82";
  let hash = 0;
  for (const char of category)
    hash = (Math.imul(hash, 31) + char.charCodeAt(0)) >>> 0;
  return palette[hash % palette.length];
}
function detail(point: Point) {
  return `${point.category}: ${number.format(point.count)} of ${number.format(point.population)} alumni (${percent(ratio(point))})`;
}

function ChartEmpty() {
  return <p className="analytics-chart-empty">No data for this selection.</p>;
}

export function Bars({
  points,
  mode = "horizontal",
  href,
  onDrill,
  categoryLabels,
}: {
  points: Point[];
  mode?: "horizontal" | "vertical" | "rate";
  href?: (value: string) => string;
  onDrill?: (value: string) => void;
  categoryLabels?: Record<string, string>;
}) {
  if (!points.length) return <ChartEmpty />;
  const vertical = mode === "vertical";
  const rate = mode === "rate";
  const max = rate ? 1 : Math.max(1, ...points.map((point) => point.count));
  const units = rate ? "Share of alumni" : "Alumni count";
  return (
    <div className={vertical ? "analytics-scroll" : undefined}>
      <div className="analytics-axis">
        {units} ({rate ? "0–100%" : `0–${number.format(max)}`})
      </div>
      <ul className={vertical ? "analytics-columns" : "analytics-bars"}>
        {points.map((point, index) => {
          const label = detail(point);
          const size = (rate ? ratio(point) : point.count) / max;
          return (
            <li key={index} title={label}>
              {href ? (
                <a
                  href={href(point.category)}
                  title={label}
                  onClick={(event) => {
                    if (
                      !event.ctrlKey &&
                      !event.metaKey &&
                      !event.shiftKey &&
                      !event.altKey &&
                      onDrill
                    ) {
                      event.preventDefault();
                      onDrill(point.category);
                    }
                  }}
                >
                  {point.category}
                </a>
              ) : (
                <span className="analytics-category">
                  {categoryLabels && Object.hasOwn(categoryLabels, point.category)
                    ? categoryLabels[point.category]
                    : point.category}
                </span>
              )}
              <div className="analytics-track" aria-hidden="true">
                <span
                  style={
                    vertical
                      ? { height: `${size * 100}%` }
                      : { width: `${size * 100}%` }
                  }
                />
              </div>
              <span className="analytics-value" aria-label={label}>
                {rate ? percent(ratio(point)) : number.format(point.count)}
                {!vertical && !rate ? (
                  <small>{percent(ratio(point))}</small>
                ) : null}
                {rate ? (
                  <small>
                    {number.format(point.count)}/
                    {number.format(point.population)}
                  </small>
                ) : null}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function Donut({ points }: { points: Point[] }) {
  if (!points.length) return <ChartEmpty />;
  let position = 0;
  const segments: string[] = [];
  for (const point of points) {
    const start = position;
    position += ratio(point) * 360;
    segments.push(`${color(point.category)} ${start}deg ${position}deg`);
  }
  return (
    <div className="analytics-donut-layout">
      <div
        className="analytics-donut"
        aria-hidden="true"
        style={{ background: `conic-gradient(${segments.join(",")})` }}
      >
        <span>{number.format(points[0].population)}</span>
      </div>
      <ul className="analytics-legend">
        {points.map((point, index) => (
          <li key={index} title={detail(point)}>
            <i
              aria-hidden="true"
              style={{ background: color(point.category) }}
            />
            <span>{point.category}</span>
            <strong>
              {number.format(point.count)}{" "}
              <small>{percent(ratio(point))}</small>
            </strong>
          </li>
        ))}
      </ul>
    </div>
  );
}
