"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { api } from "@/lib/client-api";
import { number, type Navigate } from "@/lib/client-types";
import {
  analyticsFields,
  type AnalyticsData,
  type AnalyticsField,
  type CategoryOption,
} from "@/lib/analytics-types";
import { Bars, Donut, percent } from "./analytics-charts";

const sections = {
  overview: "Alumni overview",
  professional: "Professional analytics",
  education: "Educational analytics",
  engagement: "Alumni engagement analytics",
  cross: "Cross-category analytics",
};
const labels = Object.entries(analyticsFields) as [AnalyticsField, string][];
const keyOf = (value: string) => value.toLowerCase();

const shortChartLabels: Record<string, Record<string, string>> = {
  participation: {
    "Either in person or virtual": "Either",
    "Depends on the opportunity": "Depends",
    "Not applicable at this time": "Not applicable",
  },
  frequency: {
    "As relevant opportunities arise": "As relevant",
    "No more than once per semester": "Max once/semester",
    "No more than once per year": "Max once/year",
    "Only about the opportunities I selected": "Selected opportunities only",
    "Please do not contact me about engagement opportunities at this time":
      "Do not contact",
  },
};

function FilterChoices({
  field,
  label,
  options,
  selected,
}: {
  field: AnalyticsField;
  label: string;
  options: CategoryOption[];
  selected: string[];
}) {
  const [search, setSearch] = useState("");
  const [checks, setChecks] = useState(selected);
  const needle = search.trim().toLowerCase();
  return (
    <details className="analytics-filter">
      <summary>
        {label}
        {checks.length ? ` (${checks.length})` : ""}
      </summary>
      <div className="analytics-filter-menu">
        <input
          type="search"
          aria-label={`Search ${label.toLowerCase()} options`}
          placeholder="Search options"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <div className="analytics-filter-items">
          {options.map(({ category }) => {
            const value = keyOf(category);
            return (
              <label key={value} hidden={!value.includes(needle)}>
                <input
                  type="checkbox"
                  name={`a_${field}`}
                  value={value}
                  checked={checks.includes(value)}
                  onChange={(event) =>
                    setChecks(
                      event.target.checked
                        ? [...checks, value]
                        : checks.filter((item) => item !== value),
                    )
                  }
                />
                {category}
              </label>
            );
          })}
          {!options.some(({ category }) => keyOf(category).includes(needle)) ? (
            <p>No options found.</p>
          ) : null}
        </div>
      </div>
    </details>
  );
}

function Panel({
  title,
  children,
  note,
  control,
}: {
  title: string;
  children: ReactNode;
  note?: string;
  control?: ReactNode;
}) {
  return (
    <article className="surface analytics-panel">
      <div className="analytics-panel-heading">
        <h3>{title}</h3>
        {control}
      </div>
      {note ? <p className="analytics-note">{note}</p> : null}
      {children}
    </article>
  );
}

function Section({
  name,
  children,
}: {
  name: keyof typeof sections;
  children: ReactNode;
}) {
  return (
    <section
      className="analytics-section"
      id={`analytics-${name}`}
      aria-labelledby={`analytics-heading-${name}`}
    >
      <h2 id={`analytics-heading-${name}`}>{sections[name]}</h2>
      {children}
    </section>
  );
}

export default function AnalyticsView({
  query,
  navigate,
}: {
  query: string;
  navigate: Navigate;
}) {
  const [selectors, setSelectors] = useState<Record<string, string>>({});
  const [attempt, setAttempt] = useState(0);
  const [resetVersion, setResetVersion] = useState(0);
  const [response, setResponse] = useState<{
    request: string;
    data?: AnalyticsData;
    error?: string;
  }>();
  const params = new URLSearchParams(query);
  const requestParams = new URLSearchParams(params);
  for (const [field, value] of Object.entries(selectors))
    requestParams.set(`by_${field}`, value);
  const request = requestParams.toString();
  const loading = response?.request !== request;
  const data = response?.data;

  useEffect(() => {
    const controller = new AbortController();
    api(`/api/analytics?${request}`, { signal: controller.signal }).then(
      (data: AnalyticsData) => {
        if (!controller.signal.aborted) setResponse({ request, data });
      },
      (error: Error) => {
        if (!controller.signal.aborted)
          setResponse((previous) => ({
            request,
            error: error.message,
            data: previous?.data,
          }));
      },
    );
    return () => controller.abort();
  }, [request, attempt]);

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = new URLSearchParams();
    for (const [name, value] of new FormData(event.currentTarget)) {
      if (typeof value === "string" && value) next.append(name, value);
    }
    event.currentTarget.querySelectorAll("details").forEach((item) => {
      item.open = false;
    });
    setSelectors({});
    navigate("analytics", next.toString());
  }

  function drillQuery(field: "major" | "current_company", value: string) {
    const next = new URLSearchParams(params);
    next.set("analytics", "1");
    next.set(`drill_${field}`, value);
    return next.toString();
  }

  const selector = (field: AnalyticsField) => {
    const choices = data?.choices[field] ?? [];
    const selected = selectors[field] || data?.selected[field] || "";
    return (
      <label className="analytics-control">
        {analyticsFields[field]}
        <select
          value={selected}
          onChange={(event) =>
            setSelectors({ ...selectors, [field]: event.target.value })
          }
        >
          {!choices.length || !selected ? (
            <option value="">
              Choose {analyticsFields[field].toLowerCase()}
            </option>
          ) : null}
          {selected &&
          !choices.some(({ category }) => keyOf(category) === selected) ? (
            <option value={selected}>{selected}</option>
          ) : null}
          {choices.map(({ category }) => (
            <option key={category} value={keyOf(category)}>
              {category}
            </option>
          ))}
        </select>
      </label>
    );
  };
  const overview = data?.overview;
  const points = (chart: string) => data?.charts[chart] ?? [];
  const chart = (
    title: string,
    name: string,
    kind: "horizontal" | "vertical" | "donut" | "rate" = "horizontal",
    config: {
      note?: string;
      control?: ReactNode;
      drill?: "major" | "current_company";
    } = {},
  ) => {
    const { drill, ...panel } = config;
    return (
      <Panel title={title} {...panel}>
        {kind === "donut" ? (
          <Donut points={points(name)} />
        ) : (
          <Bars
            points={points(name)}
            mode={kind}
            categoryLabels={shortChartLabels[name]}
            href={
              drill && !loading
                ? (value) => `/?${drillQuery(drill, value)}`
                : undefined
            }
            onDrill={
              drill && !loading
                ? (value) => navigate("directory", drillQuery(drill, value))
                : undefined
            }
          />
        )}
      </Panel>
    );
  };
  const failed = !loading && response?.error;

  return (
    <div className="analytics">
      <section
        className="surface analytics-filters"
        aria-labelledby="analytics-filter-heading"
      >
        <h2 id="analytics-filter-heading">Filter analytics</h2>
        <form key={`${query}:${resetVersion}`} onSubmit={apply}>
          <div className="analytics-filter-grid">
            {labels.map(([field, label]) => (
              <FilterChoices
                key={field}
                field={field}
                label={label}
                options={data?.options[field] ?? []}
                selected={params.getAll(`a_${field}`)}
              />
            ))}
            <div
              className="analytics-years"
              role="group"
              aria-labelledby="analytics-year-label"
            >
              <span id="analytics-year-label">Graduation year range</span>
              <input
                name="year_from"
                type="number"
                min="1900"
                max="2100"
                placeholder="From"
                aria-label="Graduation year from"
                defaultValue={params.get("year_from") ?? ""}
              />
              <input
                name="year_to"
                type="number"
                min="1900"
                max="2100"
                placeholder="To"
                aria-label="Graduation year to"
                defaultValue={params.get("year_to") ?? ""}
              />
            </div>
          </div>
          <div className="analytics-filter-actions">
            <button type="submit" className="primary">
              Apply filters
            </button>
            <button
              type="button"
              className="secondary"
              onClick={() => {
                setResetVersion((value) => value + 1);
                setSelectors({});
                if (query) navigate("analytics", "");
              }}
            >
              Reset filters
            </button>
            <span role="status">
              {loading
                ? "Loading analytics…"
                : failed
                  ? "Analytics could not load."
                  : `${number.format(overview?.total ?? 0)} matching alumni`}
            </span>
          </div>
        </form>
      </section>

      {failed ? (
        <div className="error" role="alert">
          {failed}{" "}
          <button
            type="button"
            onClick={() => {
              setResponse({ request: "", data });
              setAttempt((value) => value + 1);
            }}
          >
            Try again
          </button>
        </div>
      ) : null}
      {!loading && !failed && overview?.total === 0 ? (
        <section className="empty-state">
          <h2>No alumni match these filters</h2>
          <p>Clear a filter or broaden the graduation year range.</p>
        </section>
      ) : null}

      {!failed && overview && overview.total > 0 ? (
        <div aria-busy={loading} className="analytics-results">
          <nav
            className="analytics-section-nav"
            aria-label="Analytics sections"
          >
            {Object.entries(sections).map(([name, label]) => (
              <a key={name} href={`#analytics-${name}`}>
                {label}
              </a>
            ))}
          </nav>
          <Section name="overview">
            <dl className="metric-grid analytics-metrics">
              <div>
                <dt>Total alumni</dt>
                <dd>{number.format(overview.total)}</dd>
              </div>
              <div>
                <dt>Unique companies</dt>
                <dd>{number.format(overview.companies)}</dd>
              </div>
              <div>
                <dt>Unique industries</dt>
                <dd>{number.format(overview.industries)}</dd>
              </div>
              <div>
                <dt>Unique majors</dt>
                <dd>{number.format(overview.majors)}</dd>
              </div>
              <div>
                <dt>Interested in supporting WSU</dt>
                <dd>
                  {number.format(overview.interested)}{" "}
                  <small>{percent(overview.interested / overview.total)}</small>
                </dd>
              </div>
              <div>
                <dt>Graduation year range</dt>
                <dd>
                  {overview.year_min === null ? (
                    <small>Unavailable</small>
                  ) : overview.year_min === overview.year_max ? (
                    overview.year_min
                  ) : (
                    `${overview.year_min}–${overview.year_max}`
                  )}
                </dd>
              </div>
            </dl>
          </Section>
          <Section name="professional">
            <div className="analytics-grid">
              {chart("Top 10 companies", "companies", "horizontal", {
                drill: "current_company",
              })}
              {chart("Industry distribution", "industries", "donut")}
              {chart("Employment status", "employment", "donut")}
              {chart("Top 10 job titles", "jobs")}
              {chart("Top areas of expertise", "expertise", "horizontal", {
                note: "Alumni may report more than one area.",
              })}
              {chart("Top professional locations", "locations")}
            </div>
          </Section>
          <Section name="education">
            <div className="analytics-grid">
              {chart("Recorded degree distribution", "degrees", "donut")}
              {chart("Top 10 majors", "majors", "horizontal", {
                drill: "major",
              })}
            </div>
          </Section>
          <Section name="engagement">
            <div className="analytics-grid">
              {chart(
                "Top 10 support opportunities",
                "opportunities",
                "horizontal",
                {
                  note: "Counts use recognized survey responses. Alumni may select more than one.",
                },
              )}
              {chart("Overall support interest", "interest", "donut")}
              {chart(
                "Participation format",
                "participation",
                "vertical",
              )}
              {chart("Engagement contact frequency", "frequency", "vertical")}
              {chart("Student contact preferences", "student", "donut")}
              {chart("Alumni updates preferences", "updates", "donut")}
            </div>
          </Section>
          <Section name="cross">
            <div className="analytics-grid">
              {chart(
                "Top companies per major",
                "companiesByMajor",
                "horizontal",
                { control: selector("major") },
              )}
              {chart(
                "Industry distribution per major",
                "industriesByMajor",
                "horizontal",
                { control: selector("major") },
              )}
              {chart(
                "Major distribution per company",
                "majorsByCompany",
                "horizontal",
                { control: selector("current_company") },
              )}
              {chart(
                "Recorded degrees per company",
                "degreesByCompany",
                "donut",
                { control: selector("current_company") },
              )}
              {chart(
                "Expertise per industry",
                "expertiseByIndustry",
                "horizontal",
                { control: selector("industry") },
              )}
              {chart("Support interest rate per major", "rateByMajor", "rate", {
                note: "Rates include interested alumni and total alumni for each major.",
              })}
            </div>
          </Section>
        </div>
      ) : null}
    </div>
  );
}
