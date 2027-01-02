import { useState } from "react";
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, ComposedChart, Legend, Line, LineChart,
  ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis,
} from "recharts";
import "./assistantArtifacts.css";

export type AssistantRole = "auto" | "analyst" | "scientist" | "mentor";
export type ReportingSource = { schema: string; tables: string[] };
export type ReportingRequest = { role: AssistantRole; table?: string; activeFilters: { column: string; value: string }[] };

export const assistantRoles: Record<AssistantRole, string> = {
  auto: "Auto", analyst: "Data Analyst", scientist: "Data Scientist", mentor: "Mentor",
};

type Chart = {
  type: "bar" | "line" | "area" | "composed" | "scatter";
  title: string;
  xKey: string;
  seriesKeys: string[];
  seriesLabels: string[];
  rows: Record<string, string | number | null>[];
  status: string;
};

export type AssistantResult = {
  executiveSummary: string;
  roleUsed: Exclude<AssistantRole, "auto">;
  assumptions: string[];
  caveats: string[];
  findings: string[];
  nextSteps: string[];
  sqlQueries: { title: string; sql: string | null; status: string; truncated: boolean }[];
  pythonSnippets: { title: string; code: string }[];
  chartSpecs: Chart[];
  diagnostics: { schema: string; table: string | null; queryRowLimit: number };
  suggestedFollowUps?: string[];
};

const statusLabel: Record<string, string> = {
  empty: "The query returned no rows.",
  blocked: "The query was blocked by the read-only SQL policy.",
  missing_column: "A query column was unavailable.",
  missing_table: "A query table was unavailable.",
  timeout: "The query exceeded its execution time limit.",
  failed: "The query could not run.",
  incompatible: "The query did not return compatible chart columns or values.",
};
const colors = ["var(--accent, #2563eb)", "#0d9488", "#c06820", "#9358bd"];

function ArtifactChart({ spec }: { spec: Chart }) {
  if (spec.status !== "ready" || !spec.rows.length) {
    return <figure className="assistant-figure"><figcaption>{spec.title}</figcaption><p>{statusLabel[spec.status] ?? "No chart data is available."}</p></figure>;
  }
  const ChartComponent = { bar: BarChart, line: LineChart, area: AreaChart, composed: ComposedChart, scatter: ScatterChart }[spec.type];
  return <figure className="assistant-figure">
    <figcaption>{spec.title}</figcaption>
    <div className="assistant-chart">
      <ResponsiveContainer width="100%" height="100%">
        <ChartComponent data={spec.rows}>
          <CartesianGrid stroke="var(--line)" />
          <XAxis dataKey={spec.type === "scatter" ? "x" : spec.xKey} type={spec.type === "scatter" ? "number" : "category"} name={spec.xKey} />
          <YAxis type="number" width={50} dataKey={spec.type === "scatter" ? "value" : undefined} />
          <Tooltip />
          <Legend />
          {spec.seriesKeys.map((key, index) => {
            const color = colors[index];
            const props = { dataKey: key, name: spec.seriesLabels[index], isAnimationActive: false as const };
            if (spec.type === "scatter") return <Scatter key={key} name={props.name} isAnimationActive={false} fill={color}
              data={spec.rows.filter((row) => row[key] !== null).map((row) => ({ x: row[spec.xKey], value: row[key] }))} />;
            if (spec.type === "area") return <Area {...props} key={key} fill={color} fillOpacity={0.18} stroke={color} />;
            if (spec.type === "line" || (spec.type === "composed" && index > 0)) return <Line {...props} key={key} stroke={color} />;
            return <Bar {...props} key={key} fill={color} />;
          })}
        </ChartComponent>
      </ResponsiveContainer>
    </div>
    <details>
      <summary>View chart data ({spec.rows.length} rows)</summary>
      <div className="assistant-table"><table>
        <thead><tr>{[spec.xKey, ...spec.seriesLabels].map((label, index) => <th key={index} scope="col">{label}</th>)}</tr></thead>
        <tbody>{spec.rows.map((row, index) => <tr key={index}>{[spec.xKey, ...spec.seriesKeys].map((key) => <td key={key}>{row[key] ?? "—"}</td>)}</tr>)}</tbody>
      </table></div>
    </details>
  </figure>;
}

function CodeBlock({ title, code, language }: { title: string; code: string; language: string }) {
  const [feedback, setFeedback] = useState("");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setFeedback("Copied.");
    } catch {
      setFeedback("Copy unavailable. Select the code to copy it.");
    }
  };
  return <details className="assistant-code">
    <summary>{language} · {title}</summary>
    <button type="button" className="button button-ghost" onClick={() => void copy()}>Copy {language}</button>
    <span role="status">{feedback}</span>
    <pre tabIndex={0}><code>{code}</code></pre>
  </details>;
}

export function AssistantArtifacts({ result }: { result: AssistantResult }) {
  return <div className="assistant-artifacts">
    <small>{assistantRoles[result.roleUsed]} · {result.diagnostics.schema}{result.diagnostics.table ? `.${result.diagnostics.table}` : ""}</small>
    {([["Findings", result.findings], ["Assumptions", result.assumptions], ["Caveats", result.caveats], ["Next steps", result.nextSteps]] as const)
      .map(([label, entries]) => entries.length > 0 && <section key={label}><strong>{label}</strong><ul>{entries.map((entry, index) => <li key={index}>{entry}</li>)}</ul></section>)}
    {result.sqlQueries.map((query, index) => <div key={index}>
      {query.sql ? <CodeBlock title={query.title} code={query.sql} language="SQL" /> : <strong>{query.title}</strong>}
      {query.status !== "verified" && <p>{statusLabel[query.status]}</p>}
      {query.truncated && <p>The preview was truncated by reporting limits.</p>}
    </div>)}
    {result.pythonSnippets.map((snippet, index) => <CodeBlock key={index} title={snippet.title} code={snippet.code} language="Python" />)}
    {result.chartSpecs.map((spec, index) => <ArtifactChart key={index} spec={spec} />)}
    {result.suggestedFollowUps && result.suggestedFollowUps.length > 0 && (
      <section aria-label="Suggested follow-ups">
        <strong>Suggested follow-ups</strong>
        <ul>{result.suggestedFollowUps.map((prompt, index) => <li key={index}>{prompt}</li>)}</ul>
      </section>
    )}
  </div>;
}
