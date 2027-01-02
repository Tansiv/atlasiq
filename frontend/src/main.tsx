import { ChartPaint } from "./components/ChartPaint";
import { AssistantArtifacts, assistantRoles, type AssistantResult, type AssistantRole, type ReportingRequest, type ReportingSource } from "./AssistantArtifacts";
import { SearchField } from "./components/SearchField";
import { AnimatedButton } from "./components/motion/AnimatedButton";
import { ChangeEvent, FormEvent, lazy, ReactNode, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  Activity,  ArrowRight, BarChart3, Bell, Bot, Check,
  ChevronDown, ChevronRight, CircleHelp, Database, Download, FileBarChart2,
  Eye, EyeOff, FileClock, FilePlus2, Gauge, KeyRound, LayoutDashboard, LockKeyhole, Mail,
  FileText, LogOut, Menu, MessageSquareText, Moon, Plus, Search, Send,
  Settings2, ShieldCheck, Sparkles, Table2, Upload, Users, X, Trash2, ArchiveRestore,
  Sun, UserCircle,
} from "lucide-react";
import "@fontsource-variable/manrope";
import "./styles.css";
import "./workspaceDesign.css";
import "./workspaceInteractions.css";
import "./workspacePresentation.css";
import "./accountAccess.css";
import "./theme.css";
import "./liquidGlass.css";
import { workspacePriorities } from "./workspaceModel";
import { useTableMotion, useNavigationPill, useWorkspaceMotion } from "./workspaceMotion";
import { validateProfileChanges } from "./profileValidation";
const EnterpriseAnalysis = lazy(() => import("./EnterpriseAnalysis").then(module => ({ default: module.EnterpriseAnalysis })));
const ExecutiveDashboard = lazy(() => import("./ExecutiveDashboard").then(module => ({ default: module.ExecutiveDashboard })));
const EdaCards = lazy(() => import("./OverviewVisualizations").then(module => ({ default: module.EdaCards })));
const RoleVisualizations = lazy(() => import("./OverviewVisualizations").then(module => ({ default: module.RoleVisualizations })));
const OverviewCharts = lazy(() => import("./OverviewVisualizations").then(module => ({ default: module.OverviewCharts })));
const QueryResultChart = lazy(() => import("./OverviewVisualizations").then(module => ({ default: module.QueryResultChart })));

type Role = "admin" | "analyst" | "stakeholder";
type ViewId = "overview" | "catalog" | "sql" | "reports" | "assistant" | "team" | "audit" | "profile";
type PortalContract = {
  default_view: ViewId;
  navigation: ViewId[];
  workflows: string[];
};
type User = {
  postgres_assistant?: boolean;
  id: string;
  email: string;
  name: string;
  avatar_url: string;
  bio: string;
  role: Role;
  role_meta: { label: string; tagline: string };
  capabilities: string[];
  workspace_id: string;
  workspace: { id: string; name: string } | null;
  created_at?: string;
  portal?: PortalContract;
};
type Dataset = {
  id: string;
  name: string;
  table_name: string;
  format: string;
  bytes: number;
  sha256?: string;
  columns: string[];
  row_count: number;
  column_count: number;
  quality_score: { overall: number; completeness: number; validity: number; uniqueness: number };
  created_at: string;
  trashed_at?: string;
  deleted_by?: string;
};
type PendingDelete = { items: Pick<Dataset, "id" | "name">[]; fromTrash: boolean };
type ProfileColumn = {
  name: string;
  type: string;
  semantic_type: string;
  subtype: string;
  null_pct: number;
  distinct_count: number;
  outlier_count?: number;
};
type DatasetProfile = {
  archetype?: string;
  duplicate_rows?: number;
  recommendations?: string[];
  quality_score?: { overall: number; completeness: number; validity: number; uniqueness: number };
  columns: ProfileColumn[];
};
type UploadPreviewTable = {
  name: string;
  table_name: string;
  format: string;
  columns: string[];
  profile: DatasetProfile & { row_count: number };
  overview: {
    schema_summary: { row_count: number; column_count: number; archetype: string; type_counts: Record<string, number> };
    grain_candidates: { columns: string[]; distinct_count: number; row_coverage_pct: number }[];
    anomalies: { duplicate_rows: number; schema_anomaly_count: number; high_null_columns: { name: string; null_pct: number }[]; outlier_columns: { name: string; count: number }[] };
    recommended_kpis: { column: string; aggregations: string[]; observed_min: number | null; observed_max: number | null }[];
    starter_charts: { type: string; xKey: string; seriesKeys: string[] }[];
  };
  sample_rows: Record<string, unknown>[];
};
type UploadPreviewFile = { file: File; tables: UploadPreviewTable[] };
type UploadPlan = { file: File; selectedTables: string[]; typeOverrides: Record<string, Record<string, string>> };
type UploadProgress = { label: string; percent: number };
type Relationship = {
  left_dataset_id: string;
  left_dataset_name: string;
  left_key: string;
  right_dataset_id: string;
  right_dataset_name: string;
  right_key: string;
  overlap_pct: number;
};
type Finding = { title: string; metric: string; detail: string; action: string; confidence: string };
type Insight = {
  evidence_id: string;
  dataset_id: string;
  dataset_name: string;
  dataset_row_count: number;
  metric_name: string;
  metric_currency: boolean;
  cards: Finding[];
  charts: { category_series: { label: string; value: number }[]; monthly_series: { label: string; value: number }[] };
  exploratory?: {
    recommendations: string[];
    histogram: { label: string; count: number; metric: string }[];
    correlation_matrix: { name: string; values: { column: string; value: number | null }[] }[];
    grouped_summary: { label: string; count: number; mean: number; median: number; iqr: number; standard_deviation: number }[];
    word_frequency: { word: string; count: number }[];
    ngrams: { phrase: string; count: number }[];
    tf_idf_keyphrases: { term: string; tf_idf: number }[];
    entity_candidates: { entity: string; count: number }[];
    sentiment_distribution: { positive: number; neutral: number; negative: number };
  };
  quality_score: Dataset["quality_score"];
};
type ReportVersion = {
  version: number;
  title: string;
  dataset_name: string;
  dataset_id: string;
  dataset_sha256?: string;
  author_id?: string;
  author_email: string;
  author_role: Role;
  evidence_id: string;
  markdown: string;
  published_at: string;
  created_at: string;
};
type Report = {
  id: string;
  version: number;
  status: "draft" | "published" | "archived";
  title: string;
  dataset_id: string;
  author_email: string;
  author_role: Role;
  author_id?: string;
  evidence_id: string;
  dataset_sha256?: string;
  published_at: string | null;
  archived_at?: string | null;
  dataset_name: string;
  markdown: string;
  created_at: string;
  versions?: ReportVersion[];
};
type QueryResult = { columns: string[]; rows: Record<string, unknown>[]; row_count: number; elapsed_ms: number; query_hash: string };
type TeamMember = Pick<User, "id" | "name" | "email" | "role">;
type AuditEvent = { id: string; ts: string; actor_email: string; actor_role: string; action: string; entity_id: string; status: string };
type ChatSource = { type: "dataset" | "report" | "knowledge"; id: string; title: string; source?: string; evidence_id?: string; chunk_id?: string };
type ChatMessage = { role: "user" | "assistant"; text: string; mode?: string; evidence?: string; sources?: ChatSource[]; result?: AssistantResult };
type KnowledgeDocument = { id: string; title: string; source: string; created_at: string; chunk_count: number };
type DatasetSortKey = "name" | "format" | "row_count" | "column_count" | "quality" | "created_at";
type SortDirection = "asc" | "desc";

class ApiResponseError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = "ApiResponseError";
    this.status = status;
    this.code = code;
  }
}

async function api<T>(url: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(url, {
    credentials: "same-origin",
    ...init,
    headers: {
      "X-Requested-With": "AtlasIQ",
      ...(init.body && !(init.body instanceof FormData) ? { "Content-Type": "application/json" } : {}),
      ...init.headers,
    },
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new ApiResponseError(body?.error?.message ?? `Request failed (${response.status})`, response.status, body?.error?.code);
  }
  if (response.headers.get("content-type")?.includes("application/json")) return response.json() as Promise<T>;
  return response.text() as Promise<T>;
}

function uploadWithProgress<T>(url: string, body: FormData, onProgress: (percent: number) => void): Promise<T> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("POST", url);
    request.withCredentials = true;
    request.setRequestHeader("X-Requested-With", "AtlasIQ");
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)));
    };
    request.onerror = () => reject(new Error("Upload connection failed. Check your connection and retry."));
    request.onabort = () => reject(new Error("Upload was interrupted. Retry when the connection is stable."));
    request.onload = () => {
      let payload: unknown;
      try {
        payload = JSON.parse(request.responseText);
      } catch {
        reject(new Error(`Upload returned an invalid response (${request.status}).`));
        return;
      }
      if (request.status < 200 || request.status >= 300) {
        const errorBody = payload && typeof payload === "object" ? (payload as { error?: { message?: unknown; code?: unknown } }).error : undefined;
        const message = typeof errorBody?.message === "string" ? errorBody.message : `Upload failed (${request.status}).`;
        const code = typeof errorBody?.code === "string" ? errorBody.code : undefined;
        reject(new ApiResponseError(message, request.status, code));
        return;
      }
      onProgress(100);
      resolve(payload as T);
    };
    request.send(body);
  });
}

async function optionalApi<T>(url: string, fallback: T): Promise<T> {
  try {
    return await api<T>(url);
  } catch (reason) {
    if (reason instanceof ApiResponseError && reason.status === 404) return fallback;
    throw reason;
  }
}

const roleLabels: Record<Role, string> = { admin: "Admin", analyst: "Analyst", stakeholder: "Stakeholder" };
const navItems = {
  admin: [
    { id: "overview", label: "Overview", icon: LayoutDashboard },
    { id: "catalog", label: "Data catalog", icon: Database },
    { id: "sql", label: "Query studio", icon: Table2 },
    { id: "reports", label: "Reports", icon: FileBarChart2 },
    { id: "assistant", label: "AI analyst", icon: Sparkles },
    { id: "team", label: "Team & access", icon: Users },
    { id: "audit", label: "Audit trail", icon: FileClock },
    { id: "profile", label: "Profile & preferences", icon: UserCircle },
  ],
  analyst: [
    { id: "overview", label: "Overview", icon: LayoutDashboard },
    { id: "catalog", label: "Data catalog", icon: Database },
    { id: "sql", label: "Query studio", icon: Table2 },
    { id: "reports", label: "Reports", icon: FileBarChart2 },
    { id: "assistant", label: "AI analyst", icon: Sparkles },
    { id: "profile", label: "Profile & preferences", icon: UserCircle },
  ],
  stakeholder: [
    { id: "overview", label: "Overview", icon: LayoutDashboard },
    { id: "reports", label: "Shared reports", icon: FileBarChart2 },
    { id: "assistant", label: "Ask AtlasIQ", icon: MessageSquareText },
    { id: "profile", label: "Profile & preferences", icon: UserCircle },
  ],
} satisfies Record<Role, { id: string; label: string; icon: typeof LayoutDashboard }[]>;

const roleDescription: Record<Role, string> = {
  admin: "A clear view of your business, workspace health, and what needs attention.",
  analyst: "Explore trusted metrics, validate trends, and turn findings into a story.",
  stakeholder: "The latest verified analysis, written for confident decisions.",
};
const assistantExperience: Record<Role, {
  eyebrow: string;
  heading: string;
  lede: string;
  title: string;
  subhead: string;
  welcome: string;
  scope: string;
  suggestions: [string, string, string];
  placeholder: string;
  busy: string;
}> = {
  admin: {
    eyebrow: "WORKSPACE OVERSIGHT",
    heading: "Workspace assistant",
    lede: "Review workspace health, access posture, and verified business signals.",
    title: "Workspace advisor",
    subhead: "Admin view · workspace-scoped evidence",
    welcome: "I can help review workspace health, access signals, and published analysis. I use verified evidence and will call out when it does not support a conclusion.",
    scope: "workspace insights and published reports",
    suggestions: ["What should I review in the workspace?", "Summarize access and security signals.", "How is the workspace data performing?"],
    placeholder: "Ask about workspace health, access, or reports…",
    busy: "Reviewing workspace evidence",
  },
  analyst: {
    eyebrow: "DATA VALIDATION",
    heading: "Analysis assistant",
    lede: "Investigate quality checks, trends, outliers, and join readiness.",
    title: "Analysis partner",
    subhead: "Analyst view · verified metrics and validation detail",
    welcome: "I can help validate metrics, interpret quality checks, and explore evidence-backed trends. I do not execute SQL or change your data from this conversation.",
    scope: "profiled metrics, validation checks, and report evidence",
    suggestions: ["Which quality checks need attention?", "What outlier evidence is available?", "Which category leads by this metric?"],
    placeholder: "Ask about data quality, trends, or evidence…",
    busy: "Checking analysis evidence",
  },
  stakeholder: {
    eyebrow: "REPORTS & DECISIONS",
    heading: "Ask AtlasIQ",
    lede: "Get clear explanations of shared findings and their decision context.",
    title: "Decision assistant",
    subhead: "Stakeholder view · plain-language, cited findings",
    welcome: "I can explain shared findings in plain language, clarify what a metric means, and point out evidence limits. I cannot change data or workspace settings.",
    scope: "shared reports and verified summaries",
    suggestions: ["Summarize the latest shared findings.", "What does the leading category tell us?", "What evidence or caveats support this result?"],
    placeholder: "Ask about shared findings or reports…",
    busy: "Checking shared evidence",
  },
};
const fmt = new Intl.NumberFormat("en-US");
const money = (value: string | number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(Number(value) || 0);
const initials = (name: string) => name.split(/\s+/).slice(0, 2).map((part) => part[0] ?? "").join("").toUpperCase();
const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
const AVATAR_SIZE = 256;

function readAvatarFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      reject(new Error("Choose a PNG, JPEG, or WebP image."));
      return;
    }
    if (file.size > MAX_AVATAR_BYTES) {
      reject(new Error("Image must be 2 MB or smaller."));
      return;
    }
    const objectUrl = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = AVATAR_SIZE;
        canvas.height = AVATAR_SIZE;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Image processing is unavailable in this browser.");
        const scale = Math.max(AVATAR_SIZE / image.width, AVATAR_SIZE / image.height);
        const width = Math.round(image.width * scale);
        const height = Math.round(image.height * scale);
        context.drawImage(image, (AVATAR_SIZE - width) / 2, (AVATAR_SIZE - height) / 2, width, height);
        resolve(canvas.toDataURL("image/jpeg", 0.82));
      } catch (reason) {
        reject(reason instanceof Error ? reason : "That image could not be processed.");
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    };
    image.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("That image could not be read."));
    };
    image.src = objectUrl;
  });
}

function Avatar({ name, src, className }: { name: string; src: string; className?: string }) {
  const [failed, setFailed] = useState(!src);
  useEffect(() => { setFailed(!src); }, [src]);
  return <span className={className}>
    {src && !failed ? <img className="profile-avatar-img" src={src} alt="" aria-hidden="true" onError={() => setFailed(true)} /> : initials(name)}
  </span>;
}
const can = (user: User, capability: string) => user.capabilities.includes(capability);
const viewCapabilities: Partial<Record<ViewId, string>> = {
  catalog: "dataset:read",
  sql: "sql:execute",
  reports: "report:read",
  assistant: "assistant:ask",
  team: "users:manage",
  audit: "audit:read",
};
const canView = (user: User, view: ViewId) => !viewCapabilities[view] || can(user, viewCapabilities[view]!);
const roleView = (view: string): ViewId => {
  const candidate = view as ViewId;
  return ["overview", "catalog", "sql", "reports", "assistant", "team", "audit", "profile"].includes(candidate) ? candidate : "overview";
};
type Theme = "light" | "dark";

function ThemeToggle({ theme, onToggle }: { theme: Theme; onToggle: () => void }) {
  const nextTheme = theme === "dark" ? "light" : "dark";

  return <button className="theme-toggle" type="button" onClick={onToggle} aria-label={`Switch to ${nextTheme} mode`} title={`Switch to ${nextTheme} mode`}>
    <span className="theme-icons" aria-hidden="true"><Sun className={theme === "dark" ? "visible" : ""} size={16} /><Moon className={theme === "light" ? "visible" : ""} size={16} /></span>
    <span>{theme === "dark" ? "Light" : "Dark"}</span>
  </button>;
}

function Brand() {
  return <div className="brand-lockup">
    <span className="brand-symbol" aria-hidden="true">
      <svg viewBox="0 0 40 40" fill="none">
        <defs>
          <linearGradient id="atlasiq-ribbon" x1="5" y1="31" x2="35" y2="7" gradientUnits="userSpaceOnUse">
            <stop stopColor="#29b6f6" />
            <stop offset=".52" stopColor="#2563eb" />
            <stop offset="1" stopColor="#0f294a" />
          </linearGradient>
        </defs>
        <path d="M6 32 17.7 8.3a2.1 2.1 0 0 1 3.8.2L32 32" stroke="url(#atlasiq-ribbon)" strokeWidth="5.2" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M12 22.5h14" stroke="url(#atlasiq-ribbon)" strokeWidth="4.3" strokeLinecap="round" />
        <path d="m22.5 13.5 8-8m0 0v7m0-7h-7" stroke="url(#atlasiq-ribbon)" strokeWidth="3.3" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
    <span className="brand-word">atlasiq</span>
  </div>;
}

function ConsentCheckbox({ name = "privacy_consent", id }: { name?: string; id: string }) {
  return <label className="consent-checkbox" htmlFor={id}>
    <input id={id} name={name} type="checkbox" required />
    <span>I agree to the <a href="/privacy-policy" target="_blank" rel="noopener noreferrer">Privacy Policy</a> and <a href="/terms" target="_blank" rel="noopener noreferrer">Terms</a>, and consent to processing my submitted information.</span>
  </label>;
}

function LegalFooter() {
  return <footer className="legal-footer">
    <span>AtlasIQ</span>
    <nav aria-label="Legal">
      <a href="/privacy-policy">Privacy</a>
      <a href="/terms">Terms</a>
      <a href="/cookie-policy">Cookies</a>
      <a href="/legal-notice">Legal notice</a>
    </nav>
  </footer>;
}

const LEGAL_PAGES: Record<string, { title: string; eyebrow: string }> = {
  "/privacy-policy": { title: "Privacy Policy", eyebrow: "HOW ATLASIQ HANDLES INFORMATION" },
  "/terms": { title: "Terms & Conditions", eyebrow: "USE OF THE ATLASIQ SERVICE" },
  "/cookie-policy": { title: "Cookie Policy", eyebrow: "COOKIE AND LOCAL STORAGE DISCLOSURE" },
  "/legal-notice": { title: "Legal Notice", eyebrow: "BUSINESS AND LEGAL INFORMATION" },
};

function LegalPage({ path }: { path: string }) {
  const page = LEGAL_PAGES[path] ?? LEGAL_PAGES["/privacy-policy"];
  return <main className="legal-page">
    <div className="legal-page-header">
      <Brand />
      <a className="button button-light" href="/">Back to AtlasIQ</a>
    </div>
    <article className="surface-card legal-document">
      <p className="overline">{page.eyebrow}</p>
      <h1>{page.title}</h1>
      {path === "/privacy-policy" && <>
        <p>AtlasIQ processes account and workspace information only as needed to provide the service.</p>
        <h2>Information we collect</h2>
        <ul>
          <li>Account details such as name, work email, password, role, workspace name, and optional profile image.</li>
          <li>Workspace datasets, reports, SQL queries, assistant questions, reference notes, audit events, and invitation records.</li>
          <li>Security and session records used to enforce authentication and workspace access.</li>
        </ul>
        <h2>How information is used</h2>
        <p>Information is used for authentication, role-based access, dataset analysis, report generation, workspace administration, security, and service support. Access is workspace-scoped and server-enforced.</p>
        <h2>Processors and storage</h2>
        <ul>
          <li><b>Supabase</b>, only if configured, stores the application state snapshot described in the repository. Supabase may receive account, workspace, dataset, report, and audit state.</li>
          <li><b>Google Gemini</b>, only if <code>GEMINI_API_KEY</code> is configured, may receive assistant questions, retrieved workspace note excerpts, and evidence summaries. It is not used for the evidence-only mode.</li>
          <li>The application also uses an HttpOnly, SameSite=Strict session cookie and process-local session records. Production sessions may also require Secure cookies.</li>
        </ul>
        <h2>Your choices and rights</h2>
        <p>Subject to applicable law, you may request access, correction, deletion, restriction, or export of personal information, and may withdraw optional consent. Submit requests to <a href="mailto:[PLACEHOLDER: PRIVACY_CONTACT_EMAIL]">[PLACEHOLDER: PRIVACY_CONTACT_EMAIL]</a>. Verification and response periods may vary by jurisdiction.</p>
        <h2>Retention and security</h2>
        <p>Data is retained while required for the workspace or an applicable request. Passwords must use the configured secure authentication controls. Uploaded files and derived records are subject to workspace deletion and retention settings.</p>
        <h2>International transfers</h2>
        <p>Where Supabase or Gemini processes data outside your jurisdiction, applicable transfer and contractual safeguards must be configured before production use.</p>
      </>}
      {path === "/terms" && <>
        <p>By creating or using an AtlasIQ workspace, you agree to use the service lawfully and maintain accurate account and workspace information.</p>
        <h2>Acceptable use</h2>
        <p>You must not use the service for unlawful, malicious, deceptive, unauthorized, or rights-infringing purposes. You may not bypass role controls, attempt unauthorized access, upload malware, disrupt availability, or submit content you lack permission to process.</p>
        <h2>Workspace data and intellectual property</h2>
        <p>You retain rights in data and content you submit, subject to permissions necessary to operate AtlasIQ. AtlasIQ retains its software and product rights. Users must avoid uploading confidential or third-party data unless authorized for that use.</p>
        <h2>Analysis and operational use</h2>
        <p>Reports and assistant output are informational and evidence-oriented. Users are responsible for validation, judgment, professional review, and decisions made using the service. No output is guaranteed to be complete or suitable for a particular purpose.</p>
        <h2>Availability and liability</h2>
        <p>The service is provided as available. To the maximum extent permitted by law, AtlasIQ is not liable for indirect, incidental, special, consequential, or punitive damages, or for loss of data or profits arising from use.</p>
        <h2>Governing law and disputes</h2>
        <p>These terms are governed by <b>[PLACEHOLDER: JURISDICTION]</b>. Disputes will be handled through <b>[PLACEHOLDER: DISPUTE_RESOLUTION_PROCESS]</b>, subject to mandatory consumer or other non-waivable law.</p>
      </>}
      {path === "/cookie-policy" && <>
        <p>AtlasIQ does not currently load advertising, analytics, or marketing trackers in the frontend. The following storage items are used:</p>
        <h2>Strictly necessary</h2>
        <ul>
          <li><code>atlasiq_session</code> — HttpOnly authentication cookie, SameSite=Strict; expires with the configured session TTL.</li>
          <li><code>atlasiq-theme</code> — localStorage preference for dark or light appearance. It does not track users or transmit analytics.</li>
        </ul>
        <h2>Analytics</h2>
        <p>None currently used.</p>
        <h2>Marketing</h2>
        <p>None currently used.</p>
        <h2>Consent</h2>
        <p>If analytics, marketing, or embedded third-party content is added, it must remain blocked until the visitor has granted an appropriate category-specific choice.</p>
      </>}
      {path === "/legal-notice" && <>
        <dl className="legal-details">
          <div><dt>Legal entity name</dt><dd>[PLACEHOLDER: LEGAL_ENTITY_NAME]</dd></div>
          <div><dt>Registered address</dt><dd>[PLACEHOLDER: REGISTERED_ADDRESS]</dd></div>
          <div><dt>Support email</dt><dd>[PLACEHOLDER: SUPPORT_EMAIL]</dd></div>
          <div><dt>Privacy contact</dt><dd>[PLACEHOLDER: PRIVACY_CONTACT_EMAIL]</dd></div>
          <div><dt>Registration number</dt><dd>[PLACEHOLDER: COMPANY_REGISTRATION_NUMBER]</dd></div>
          <div><dt>Tax ID / VAT</dt><dd>[PLACEHOLDER: TAX_ID_OR_VAT_NUMBER]</dd></div>
          <div><dt>Jurisdiction</dt><dd>[PLACEHOLDER: JURISDICTION]</dd></div>
        </dl>
      </>}
    </article>
    <LegalFooter />
  </main>;
}

function AuthScreen({ onLogin, signedOut, theme, onToggleTheme }: { onLogin: (user: User, isNew: boolean) => void; signedOut: boolean; theme: Theme; onToggleTheme: () => void }) {
  const searchParams = new URLSearchParams(window.location.search);
  const inviteToken = searchParams.get("invite") ?? "";
  const resetToken = searchParams.get("reset_token") ?? "";
  const [mode, setMode] = useState<"login" | "create" | "request-reset" | "request-sent" | "complete-reset">(resetToken ? "complete-reset" : inviteToken ? "create" : "login");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [busy, setBusy] = useState(false);
  const [invitation, setInvitation] = useState<{ email: string; role: Role; workspace: string } | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const focusAfterSwitch = useRef(false);
  useEffect(() => {
    if (focusAfterSwitch.current) heading.current?.focus();
    focusAfterSwitch.current = false;
  }, [mode]);

  function changeMode(nextMode: typeof mode) {
    focusAfterSwitch.current = true;
    setMode(nextMode);
    setError("");
    setSuccess("");
    setShowPassword(false);
  }

  function switchMode() {
    changeMode(mode === "login" ? "create" : "login");
  }

  useEffect(() => {
    if (!inviteToken) return;
    api<{ invitation: { email: string; role: Role; workspace: string } }>(`/api/auth/invitations/${encodeURIComponent(inviteToken)}`)
      .then(({ invitation: details }) => setInvitation(details))
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Invitation could not be verified."));
  }, [inviteToken]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setBusy(true);
    const data = new FormData(event.currentTarget);
    try {
      if (mode === "request-reset") {
        await api("/api/auth/password-reset/request", {
          method: "POST",
          body: JSON.stringify({ email: String(data.get("email")) }),
        });
        changeMode("request-sent");
        return;
      }
      if (mode === "complete-reset") {
        const password = String(data.get("new_password") ?? "");
        if (password !== String(data.get("confirm_password") ?? "")) {
          throw new Error("New passwords do not match.");
        }
        const result = await api<{ message: string }>("/api/auth/password-reset/complete", {
          method: "POST",
          body: JSON.stringify({ token: resetToken, new_password: password }),
        });
        window.history.replaceState({}, "", window.location.pathname);
        changeMode("login");
        setSuccess(result.message);
        return;
      }
      const body = mode === "login"
        ? { email: String(data.get("email")), password: String(data.get("password")), remember: data.get("remember") === "on" }
        : {
            name: inviteToken
              ? String(data.get("name"))
              : [data.get("given_name"), data.get("family_name")].map((part) => String(part ?? "").trim()).join(" "),
            password: String(data.get("password")),
            ...(inviteToken ? { token: inviteToken } : { email: String(data.get("email")), workspace_name: String(data.get("workspace")) }),
          };
      const path = mode === "login" ? "/api/auth/login" : inviteToken ? "/api/auth/invitations/accept" : "/api/auth/register";
      const result = await api<{ user: User }>(path, { method: "POST", body: JSON.stringify(body) });
      if (inviteToken) window.history.replaceState({}, "", window.location.pathname);
      onLogin(result.user, mode === "create");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to complete sign in.");
    } finally {
      setBusy(false);
    }
  }
  const isLogin = mode === "login";
  const isCreate = mode === "create";
  const isResetRequest = mode === "request-reset";
  const isResetComplete = mode === "complete-reset";
  return (
    <main className="atlasiq-auth-viewport" data-mode={mode} aria-labelledby="account-title">
      <div className="atlasiq-split-card">
        <div className="atlasiq-left-panel">
        <div className="atlasiq-visual-stage" aria-hidden="true">
          {isLogin || isCreate ? (
            <div className="atlasiq-ribbon-wrapper login-art" />
          ) : <>
          <div className="atlasiq-ribbon-wrapper">
            <svg className="atlasiq-ribbon-svg" viewBox="0 0 320 280" fill="none">
              <defs>
                <linearGradient id="ribbonGrad" x1="10" y1="250" x2="310" y2="30" gradientUnits="userSpaceOnUse">
                  <stop stopColor="#38BDF8" stopOpacity="0.95" />
                  <stop offset="0.4" stopColor="#06B6D4" stopOpacity="0.9" />
                  <stop offset="0.75" stopColor="#4F46E5" stopOpacity="0.9" />
                  <stop offset="1" stopColor="#8B5CF6" stopOpacity="0.85" />
                </linearGradient>
                <filter id="ribbonGlow" x="-30%" y="-30%" width="160%" height="160%">
                  <feGaussianBlur stdDeviation="14" result="blur" />
                  <feComposite in="SourceGraphic" in2="blur" operator="over" />
                </filter>
              </defs>
              <path d="M50 200C40 120 140 70 190 120C240 170 290 110 270 70" stroke="#06B6D4" strokeWidth="26" strokeLinecap="round" opacity="0.22" filter="url(#ribbonGlow)" />
              <path d="M75 205C25 205 5 155 35 115C65 75 135 115 155 145C175 175 245 215 275 165C305 115 265 65 205 85C145 105 95 35 145 35C195 35 245 95 215 175" stroke="url(#ribbonGrad)" strokeWidth="18" strokeLinecap="round" strokeLinejoin="round" />
              <path d="M75 205C25 205 5 155 35 115C65 75 135 115 155 145C175 175 245 215 275 165C305 115 265 65 205 85C145 105 95 35 145 35C195 35 245 95 215 175" stroke="#38BDF8" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" opacity="0.95" />
            </svg>
          </div>
          <div className="atlasiq-float-card atlasiq-card-tl">
            <div className="atlasiq-fc-header">
              <span className="atlasiq-dot cyan" />
              <span className="atlasiq-fc-title">Pipeline Health</span>
            </div>
            <div className="atlasiq-fc-chart">
              <svg viewBox="0 0 100 32" fill="none">
                <path d="M2 26L24 16L48 20L72 8L98 4" stroke="#38BDF8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                <path d="M2 26L24 16L48 20L72 8L98 4V32H2V26Z" fill="url(#chartGrad)" opacity="0.25" />
                <defs>
                  <linearGradient id="chartGrad" x1="50" y1="4" x2="50" y2="32" gradientUnits="userSpaceOnUse">
                    <stop stopColor="#38BDF8" stopOpacity="0.6" />
                    <stop offset="1" stopColor="#38BDF8" stopOpacity="0" />
                  </linearGradient>
                </defs>
              </svg>
            </div>
          </div>
          <div className="atlasiq-float-card atlasiq-card-br">
            <div className="atlasiq-fc-status-row">
              <span className="atlasiq-status-dot-pulse" />
              <span className="atlasiq-fc-status-text">Workspace Synced</span>
            </div>
            <div className="atlasiq-fc-lines">
              <div className="atlasiq-fc-line lg" />
              <div className="atlasiq-fc-line sm" />
            </div>
          </div>
          <div className="atlasiq-glow-node n1" />
          <div className="atlasiq-glow-node n2" />
          <div className="atlasiq-glow-node n3" />
          </>}
        </div>
        <div className="atlasiq-hero-copy">
          <h2 className="atlasiq-hero-headline">
            {isCreate && !inviteToken ? <>Build faster with<br />unified <span className="atlasiq-cyan-highlight">analytics.</span></> : <>Make sense of<br />your team’s <span className="atlasiq-cyan-highlight">data.</span></>}
          </h2>
          <p className="atlasiq-hero-subtitle">
            {isCreate && !inviteToken ? "Create a workspace to explore data and share findings with your team." : "Check your sources, explore trends, and share findings from one workspace."}
          </p>
        </div>
      </div>
      <div className="atlasiq-vertical-divider" aria-hidden="true" />
      <div className="atlasiq-right-panel">
        <div className="atlasiq-panel-topbar">
          <div className="atlasiq-logo-mark">
            {isLogin || isCreate ? <svg width="30" height="30" viewBox="0 0 30 30" fill="none" aria-hidden="true">
              <path d="M9 18h12M15 4l11 22" stroke="#3188f6" strokeWidth="5" strokeLinecap="round" />
              <path d="M3 26 14 4" stroke="#17c9ef" strokeWidth="5" strokeLinecap="round" />
              <circle cx="23" cy="5" r="4" fill="#17c9ef" />
            </svg> : <span className="atlasiq-mini-a">A</span>}
            <span className="atlasiq-wordmark">atlasiq</span>
          </div>
          <div className="atlasiq-topbar-controls">
            <button
              type="button"
              className="atlasiq-control-btn theme-toggle-pill-btn"
              onClick={onToggleTheme}
              aria-label={`Use ${theme === "dark" ? "light" : "dark"} mode in the workspace`}
              title={`Use ${theme === "dark" ? "light" : "dark"} mode in the workspace`}
            >
              <span className="theme-toggle-thumb-inner">
                {theme === "dark" ? <Moon size={14} /> : <Sun size={14} />}
              </span>
            </button>
          </div>
        </div>
        <div className="atlasiq-form-container" key={mode}>
          <div className="atlasiq-heading-section">
            <h1 id="account-title" ref={heading} tabIndex={-1}>
              {isLogin ? "Sign in to AtlasIQ"
                : isCreate ? inviteToken ? "Join your workspace" : "Create your account"
                  : isResetRequest ? "Reset your password"
                    : mode === "request-sent" ? "Check your inbox"
                      : "Choose a new password"}
            </h1>
            <p>
              {isLogin
                ? "Enter your credentials to access your workspace."
                : isCreate && inviteToken && invitation
                  ? `You’re joining ${invitation.workspace} as ${roleLabels[invitation.role]}.`
                  : isCreate && inviteToken
                    ? "Set a password to accept your invitation."
                    : isCreate
                      ? "Set up your AtlasIQ workspace with your work email."
                      : isResetRequest
                        ? "Enter the email address associated with your account."
                        : mode === "request-sent"
                          ? "If an account exists for that address, recovery instructions have been sent."
                          : "Choose a new password for your AtlasIQ account."}
            </p>
          </div>
          {success && <div className="atlasiq-feedback-box" role="status">{success}</div>}
          {mode === "request-sent" ? (
            <div className="atlasiq-auth-form">
              <div className="atlasiq-feedback-box" role="status">Check your inbox for a recovery message. If it does not arrive, verify the address or contact your workspace administrator.</div>
              <button type="button" className="atlasiq-primary-btn" onClick={() => changeMode("login")}>Return to sign in</button>
            </div>
          ) : <form className="atlasiq-auth-form" onSubmit={submit}>
          {isCreate && !inviteToken && (
            <div className="atlasiq-name-row">
              <div className="atlasiq-field-group">
                <label className="atlasiq-field-label" htmlFor="account-given-name">First name</label>
                <input id="account-given-name" name="given_name" autoComplete="given-name" required maxLength={39} placeholder="Alex" className="atlasiq-text-input" />
              </div>
              <div className="atlasiq-field-group">
                <label className="atlasiq-field-label" htmlFor="account-family-name">Last name</label>
                <input id="account-family-name" name="family_name" autoComplete="family-name" required maxLength={40} placeholder="Morgan" className="atlasiq-text-input" />
              </div>
            </div>
          )}
          {isCreate && inviteToken && (
            <div className="atlasiq-field-group">
              <label className="atlasiq-field-label" htmlFor="account-name">Full name</label>
              <div className="atlasiq-input-wrapper">
                <UserCircle size={17} className="atlasiq-input-icon" aria-hidden="true" />
                <input id="account-name" name="name" autoComplete="name" required minLength={2} maxLength={80} placeholder="Jane Doe" className="atlasiq-text-input" />
              </div>
            </div>
          )}
          {isCreate && !inviteToken && (
            <div className="atlasiq-field-group">
              <label className="atlasiq-field-label" htmlFor="account-workspace">Workspace name</label>
              <div className="atlasiq-input-wrapper">
                <Database size={17} className="atlasiq-input-icon" aria-hidden="true" />
                <input id="account-workspace" name="workspace" autoComplete="organization" required minLength={2} placeholder="Acme Analytics" className="atlasiq-text-input" />
              </div>
            </div>
          )}
          {(isLogin || (isCreate && !inviteToken) || isResetRequest) && (
            <div className="atlasiq-field-group">
              <label className="atlasiq-field-label" htmlFor="account-email">Work email</label>
              <div className="atlasiq-input-wrapper">
                <Mail size={17} className="atlasiq-input-icon" aria-hidden="true" />
                <input id="account-email" name="email" type="email" autoComplete="email" required placeholder="name@company.com" className="atlasiq-text-input" />
                {(isLogin || isCreate) && <span className="login-email-badge" aria-hidden="true">Work</span>}
              </div>
            </div>
          )}
          {isCreate && inviteToken && (
            <div className="atlasiq-field-group">
              <label className="atlasiq-field-label">Invited email</label>
              <input value={invitation?.email ?? (error ? "Invitation unavailable" : "Checking invitation…")} disabled readOnly className="atlasiq-text-input" />
            </div>
          )}
          {(isLogin || isCreate || isResetComplete) && <div className="atlasiq-field-group">
            <div className="atlasiq-field-header-row">
              <label className="atlasiq-field-label" htmlFor="account-password">{isResetComplete ? "New password" : "Password"}</label>
              {isLogin && (
                <button
                  type="button"
                  className="atlasiq-forgot-link"
                  onClick={() => changeMode("request-reset")}
                >
                  Forgot password?
                </button>
              )}
            </div>
            <div className="atlasiq-input-wrapper">
              <LockKeyhole size={17} className="atlasiq-input-icon" aria-hidden="true" />
              <input
                id="account-password"
                name={isResetComplete ? "new_password" : "password"}
                type={showPassword ? "text" : "password"}
                autoComplete={isLogin ? "current-password" : "new-password"}
                required
                minLength={isLogin ? undefined : 8}
                placeholder="••••••••••••"
                className="atlasiq-text-input has-eye"
                aria-describedby={isLogin ? undefined : "account-password-hint"}
              />
              <button
                type="button"
                className="atlasiq-eye-btn"
                aria-label={showPassword ? "Hide password" : "Show password"}
                aria-pressed={showPassword}
                onClick={() => setShowPassword((shown) => !shown)}
              >
                {showPassword ? <EyeOff size={17} aria-hidden="true" /> : <Eye size={17} aria-hidden="true" />}
              </button>
            </div>
            {!isLogin && <small id="account-password-hint" className="atlasiq-hint">Use at least 8 characters.</small>}
          </div>}
          {isResetComplete && (
            <div className="atlasiq-field-group">
              <label className="atlasiq-field-label" htmlFor="account-password-confirm">Confirm new password</label>
              <div className="atlasiq-input-wrapper">
                <LockKeyhole size={17} className="atlasiq-input-icon" aria-hidden="true" />
                <input id="account-password-confirm" name="confirm_password" type="password" autoComplete="new-password" required minLength={8} placeholder="••••••••••••" className="atlasiq-text-input" />
              </div>
            </div>
          )}
          {isLogin && (
            <label className="atlasiq-checkbox-label">
              <input type="checkbox" name="remember" className="atlasiq-custom-checkbox" />
              <span>Keep me signed in</span>
            </label>
          )}
          {(isLogin || isCreate) && <label className="atlasiq-checkbox-label consent-row" htmlFor="auth-privacy-consent">
            <input id="auth-privacy-consent" name="privacy_consent" type="checkbox" required className="atlasiq-custom-checkbox" />
            <span>
              I agree to the <a href="/privacy-policy" target="_blank" rel="noopener noreferrer" className="atlasiq-inline-link">Privacy Policy</a> and <a href="/terms" target="_blank" rel="noopener noreferrer" className="atlasiq-inline-link">Terms</a>, and consent to processing my submitted information.
            </span>
          </label>}
          {error && (
            <div className="atlasiq-error-box" role="alert">
              <CircleHelp size={17} aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}
          <button type="submit" className="atlasiq-primary-btn" disabled={busy || Boolean(isCreate && inviteToken && !invitation)}>
            <span>{busy
              ? isLogin ? "Signing in…" : isCreate ? inviteToken ? "Joining workspace…" : "Creating account…" : isResetRequest ? "Sending recovery email…" : "Updating password…"
              : isLogin ? "Sign in →" : isCreate ? inviteToken ? "Join workspace →" : "Create account →" : isResetRequest ? "Send recovery email →" : "Update password →"}</span>
          </button>
        </form>}
        {!inviteToken && (isLogin || isCreate) && <p className="account-switch">{isLogin ? "New to AtlasIQ?" : "Already have an account?"} <button type="button" className="account-link" onClick={switchMode} disabled={busy}>{isLogin ? "Create an account" : "Sign in"}</button></p>}
        {!inviteToken && (isResetRequest || isResetComplete) && <p className="account-switch"><button type="button" className="account-link" onClick={() => changeMode("login")} disabled={busy}>Back to sign in</button></p>}
      </div>
        <footer className="account-footer" aria-label="Legal links">
          <a href="/privacy-policy">Privacy</a><a href="/terms">Terms</a><a href="/cookie-policy">Cookies</a><a href="/legal-notice">Legal notice</a>
        </footer>
      </div>
    </div>
    {signedOut && <div className="auth-signout-toast" role="status"><span><Check size={14} /></span>Signed out</div>}
  </main>
  );
}

function MetricTicker({ value }: { value: string }) {
  const number = value.match(/^([$]?)(-?\d[\d,]*)(\.\d+)?(%?)$/);
  const target = number ? Number((number[2] + (number[3] ?? "")).replaceAll(",", "")) : NaN;
  const [display, setDisplay] = useState(target);
  const previous = useRef(0);
  useEffect(() => {
    if (!Number.isFinite(target) || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      previous.current = Number.isFinite(target) ? target : 0;
      setDisplay(target);
      return;
    }
    const start = performance.now();
    const origin = previous.current;
    let frame: number;
    const tick = (time: number) => {
      const progress = Math.min(1, (time - start) / 340);
      previous.current = origin + (target - origin) * (1 - (1 - progress) ** 3);
      setDisplay(previous.current);
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target]);
  const decimals = number?.[3]?.length ? number[3].length - 1 : 0;
  return <span><span className="sr-only">{value}</span><span aria-hidden="true">{number && Number.isFinite(display) && display !== target
    ? `${number[1]}${display.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}${number[4]}`
    : value}</span></span>;
}

function RevealedAnswer({ text }: { text: string }) {
  const words = text.match(/\S+\s*|\s+/g) ?? [];
  return <><span className="sr-only">{text}</span><span aria-hidden="true">{words.map((word, index) => index < 48
    ? <span key={index} className="answer-word" style={{ animationDelay: `${index * 9}ms` }}>{word}</span>
    : word)}</span></>;
}

function MetricCard({ label, value, note, icon: Icon, tone = "mint" }: { label: string; value: string; note: string; icon: typeof Activity; tone?: string }) {
  return <article className="metric-card">
    <div className="metric-top"><span>{label}</span><span className={`metric-icon ${tone}`}><Icon size={17} strokeWidth={1.8} /></span></div>
    <div className="metric-value"><MetricTicker value={value} /></div>
    <div className="metric-note"><span className="trend-dot" />{note}</div>
  </article>;
}

function RoleCommandCenter({ user, insight, reports, datasets, members, onGo, onGenerate, busy }: {
  user: User;
  insight: Insight | null;
  reports: Report[];
  datasets: Dataset[];
  members: TeamMember[];
  onGo: (view: ViewId) => void;
  onGenerate: () => void;
  busy: boolean;
}) {
  if (user.role === "admin") {
    return <section className="role-command-center admin-command" aria-labelledby="role-command-title">
      <div className="role-command-intro"><p className="overline">ADMIN CONTROL CENTER</p><h2 id="role-command-title">Keep the workspace trustworthy.</h2><p>Access, data footprint, and security signals are in one place so you can act before a decision is blocked.</p></div>
      <div className="role-command-actions">
        <button className="role-action-card" type="button" onClick={() => onGo("team")}><span className="role-action-icon"><Users size={17} /></span><span><b>Review access</b><small>Manage members and invitations</small><span className="role-action-badge">{members.length} {members.length === 1 ? "member" : "members"}</span></span><ArrowRight size={15} /></button>
        <button className="role-action-card" type="button" onClick={() => onGo("audit")}><span className="role-action-icon"><FileClock size={17} /></span><span><b>Inspect audit trail</b><small>See blocked and recent actions</small></span><ArrowRight size={15} /></button>
        <button className="role-action-card" type="button" onClick={() => onGo("catalog")}><span className="role-action-icon"><Database size={17} /></span><span><b>Check data footprint</b><small>{datasets.length} active source{datasets.length === 1 ? "" : "s"}</small></span><ArrowRight size={15} /></button>
      </div>
    </section>;
  }

  if (user.role === "analyst") {
    const quality = insight?.quality_score.overall ?? 0;
    return <section className="role-command-center analyst-command" aria-labelledby="role-command-title">
      <div className="role-command-intro"><p className="overline">ANALYST WORKBENCH</p><h2 id="role-command-title">Turn raw sources into a clear brief.</h2><p>Validate the current source, investigate unusual values, and publish a grounded report when the numbers are ready.</p></div>
      <div className="role-command-actions">
        <button className="role-action-card" type="button" onClick={() => onGo("catalog")}><span className="role-action-icon"><ShieldCheck size={17} /></span><span><b>Resolve data quality</b><small>{quality ? `${quality}% health on the active source` : "Choose a source to begin"}</small></span><ArrowRight size={15} /></button>
        <button className="role-action-card" type="button" onClick={() => onGo("sql")}><span className="role-action-icon"><Table2 size={17} /></span><span><b>Run a read-only query</b><small>Check outliers and repeatable measures</small></span><ArrowRight size={15} /></button>
        <button className="role-action-card primary" type="button" onClick={onGenerate} disabled={busy || !datasets.length}><span className="role-action-icon"><FilePlus2 size={17} /></span><span><b>{busy ? "Publishing brief…" : "Publish a verified brief"}</b><small>{reports.length ? `${reports.length} brief${reports.length === 1 ? "" : "s"} already shared` : "Start with the active dataset"}</small></span><ArrowRight size={15} /></button>
      </div>
    </section>;
  }

  return <section className="role-command-center stakeholder-command" aria-labelledby="role-command-title">
    <div className="role-command-intro"><p className="overline">DECISION BRIEFING</p><h2 id="role-command-title">The context you need to move forward.</h2><p>Read the latest verified report, ask a focused follow-up, and carry evidence into the next conversation.</p></div>
    <div className="role-command-actions">
      <button className="role-action-card primary" type="button" onClick={() => onGo("reports")}><span className="role-action-icon"><FileBarChart2 size={17} /></span><span><b>Open shared reports</b><small>{reports.length ? `${reports.length} verified brief${reports.length === 1 ? "" : "s"} available` : "No briefs published yet"}</small></span><ArrowRight size={15} /></button>
      <button className="role-action-card" type="button" onClick={() => onGo("assistant")}><span className="role-action-icon"><MessageSquareText size={17} /></span><span><b>Ask a follow-up</b><small>Answers cite the evidence behind the brief</small></span><ArrowRight size={15} /></button>
      <div className="role-command-fact"><span className="role-fact-label">CURRENT DATA HEALTH</span><strong>{insight ? `${insight.quality_score.overall}%` : "—"}</strong><small>{insight ? "Automated checks passed" : "Waiting for a published source"}</small></div>
    </div>
  </section>;
}

function ChartViewport({ children, label, minHeight }: { children: ReactNode; label: string; minHeight: number }) {
  const viewport = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const element = viewport.current;
    if (!element) return;
    if (!("IntersectionObserver" in window)) {
      setVisible(true);
      return;
    }
    const scrollRoot = element.closest(".content-area");
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setVisible(true);
        observer.disconnect();
      }
    }, { root: scrollRoot, rootMargin: "180px" });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return <div ref={viewport} className="deferred-chart-viewport" style={{ minHeight }} aria-busy={!visible}>
    {visible
      ? <Suspense fallback={<div className="deferred-chart-placeholder" style={{ minHeight }} role="status">Loading {label}…</div>}>{children}</Suspense>
      : <div className="deferred-chart-placeholder" style={{ minHeight }} aria-label={`Deferred ${label}`} />}
  </div>;
}

function Overview({ user, insight, reports, datasets, members, events, monitorRole, onSelectDataset, onMonitorRoleChange, onGo, onGenerate, busy }: {
  user: User; insight: Insight | null; reports: Report[]; datasets: Dataset[];
  members: TeamMember[]; events: AuditEvent[];
  monitorRole: Role; onSelectDataset: (id: string) => void; onMonitorRoleChange: (role: Role) => void;
  onGo: (view: ViewId) => void;
  onGenerate: () => void; busy: boolean;
}) {
  const firstMetric = insight?.cards[0];
  const categoryData = insight?.charts.category_series ?? [];
  const monthlyData = insight?.charts.monthly_series ?? [];
  const totalAmount = categoryData.reduce((sum, item) => sum + item.value, 0);
  const formatMetric = (value: string | number) => insight?.metric_currency ? money(value) : fmt.format(Number(value) || 0);
  const metricLabel = insight?.metric_name ? insight.metric_name.replace(/_/g, " ") : "tracked value";
  const bestCategory = categoryData[0];
  const dashboardRole = user.role === "admin" ? monitorRole : user.role;
  const [selectedDataset, setSelectedDataset] = useState(insight?.dataset_id ?? "");
  useEffect(() => setSelectedDataset(insight?.dataset_id ?? ""), [insight?.dataset_id]);

  return <div className="page-enter workspace-overview">
    <div className="welcome-row">
      <div><p className="overline portal-context" data-portal-role={user.role}><span className="portal-context-dot" aria-hidden="true" /><span>{roleLabels[user.role]} portal</span>{dashboardRole !== user.role && <span className="portal-context-mode">· Monitoring {roleLabels[dashboardRole]} view</span>}</p><h1>Good morning, {user.name.split(" ")[0]}<span className="greeting-dot">.</span></h1><p className="page-lede">{roleDescription[dashboardRole]}</p></div>
      <div className="welcome-actions">
        {user.role === "admin" && <label className="dataset-select"><ShieldCheck size={15} /><select aria-label="Monitor role" value={monitorRole} onChange={(event) => onMonitorRoleChange(event.target.value as Role)}><option value="admin">Admin view</option><option value="analyst">Monitor Analyst</option><option value="stakeholder">Monitor Stakeholder</option></select><ChevronDown size={14} /></label>}
        {datasets.length > 0 && <label className="dataset-select"><Database size={15} /><select aria-label="Select dataset" value={selectedDataset} onChange={(event) => { setSelectedDataset(event.target.value); onSelectDataset(event.target.value); }}>{datasets.map((dataset) => <option value={dataset.id} key={dataset.id}>{dataset.name}</option>)}</select><ChevronDown size={14} /></label>}
        {can(user, "assistant:ask") && <AnimatedButton variant="primary" onClick={() => onGo("assistant")}><Sparkles size={15} />Open AI analyst <ArrowRight size={15} /></AnimatedButton>}
        {can(user, "report:generate") && <AnimatedButton variant="primary" onClick={onGenerate} disabled={busy}><FilePlus2 size={16} />{busy ? "Preparing…" : "New report"}</AnimatedButton>}
      </div>
    </div>
    <div className="overview-columns">
    <div className="overview-primary">
    {insight && <section className="metric-grid">
      <MetricCard label={dashboardRole === "stakeholder" ? "Data health" : `Tracked ${metricLabel}`} value={dashboardRole === "stakeholder" ? `${insight?.quality_score.overall ?? 0}%` : formatMetric(totalAmount)} note={dashboardRole === "stakeholder" ? "Quality checks passed" : `Verified from ${insight?.dataset_name ?? "workspace data"}`} icon={Gauge} tone="mint" />
      <MetricCard label="Records analyzed" value={fmt.format(insight?.dataset_row_count ?? 0)} note="Across the selected data source" icon={Database} tone="blue" />
      <MetricCard label="Leading category" value={bestCategory?.label ?? "—"} note={bestCategory ? `${formatMetric(bestCategory.value)} verified volume` : "No category breakdown"} icon={BarChart3} tone="lilac" />
      <MetricCard label="Published reports" value={String(reports.length).padStart(2, "0")} note={reports.length ? "Ready for your team" : "Create your first brief"} icon={FileBarChart2} tone="amber" />
    </section>}
    <RoleCommandCenter user={user} insight={insight} reports={reports} datasets={datasets} members={members} onGo={onGo} onGenerate={onGenerate} busy={busy} />
    {insight && <ChartViewport label="executive briefing" minHeight={560}>
      <ExecutiveDashboard
        insight={insight}
        role={dashboardRole}
        isAdmin={user.role === "admin"}
        datasets={datasets}
        members={members}
        events={events}
      />
    </ChartViewport>}
    {insight && <ChartViewport label="role visualizations" minHeight={280}>
      <RoleVisualizations role={dashboardRole} insight={insight} datasets={datasets} reports={reports} />
    </ChartViewport>}
    {!insight ? <section className="surface-card empty-state dashboard-empty overview-empty-state">
      <Database size={27} />
      <b>No data in this workspace yet</b>
      <span>{can(user, "dataset:upload") ? "Add data in a supported tabular, text, or archive format to begin exploring." : "Ask a workspace Admin or Analyst to add data or publish an analysis."}</span>
      {can(user, "dataset:upload") && <AnimatedButton variant="primary" onClick={() => onGo("catalog")}><Upload size={15} /> Add your first dataset</AnimatedButton>}
    </section> : <>
    {dashboardRole !== "stakeholder" && <ChartViewport label="performance charts" minHeight={460}>
      <OverviewCharts monthlyData={monthlyData} categoryData={categoryData} metricLabel={metricLabel} totalAmount={totalAmount}
        isCurrency={Boolean(insight?.metric_currency)} formatMetric={formatMetric} bestCategory={bestCategory}
        onOpenCatalog={() => onGo("catalog")} />
    </ChartViewport>}
    {dashboardRole === "analyst" && insight?.exploratory && <ChartViewport label="exploratory analysis" minHeight={440}>
      <EdaCards exploratory={insight.exploratory} metricLabel={metricLabel} formatMetric={formatMetric} />
    </ChartViewport>}
    <section className="lower-grid">
      <article className="surface-card findings-card">
        <div className="section-heading"><div><p className="overline">SIGNALS, NOT NOISE</p><h2>What stands out</h2></div><span className="evidence-ref">{insight?.evidence_id ?? "—"}</span></div>
        <div className="finding-list">{(insight?.cards ?? []).slice(0, 3).map((finding, index) => <div className="finding" key={finding.title}>
          <span className={`finding-number number-${index + 1}`}>0{index + 1}</span><div><div className="finding-title">{finding.title}<span className="verified-mini"><Check size={11} /> Verified</span></div><p>{finding.detail}</p></div><ChevronRight size={16} className="finding-arrow" />
        </div>)}</div>
        <button className="text-link" onClick={() => onGo("assistant")}>Ask a follow-up question <ArrowRight size={14} /></button>
      </article>

    </section>
    {firstMetric && <div className="evidence-strip"><ShieldCheck size={15} /><span>Every number is computed from your workspace data.</span><span className="evidence-id">EVIDENCE ID · {insight?.evidence_id}</span></div>}
    </>}
    </div>
    </div>
  </div>;
}

function Catalog({ datasets, user, onUpload, onInspect, onCombine, onDelete, onDeleteMany, onOpenTrash, trashCount, busy, uploadMaxMb, uploadProgress }: {
  datasets: Dataset[]; user: User; onUpload: (files: FileList | null) => void;
  onInspect: (id: string) => void; onCombine: () => void; onDelete: (id: string, name: string) => void;
  onDeleteMany: (items: Pick<Dataset, "id" | "name">[]) => void;
  onOpenTrash: () => void; trashCount: number; busy: boolean; uploadMaxMb: number; uploadProgress: UploadProgress | null;
}) {
  const [dragging, setDragging] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [formatFilter, setFormatFilter] = useState("all");
  const [healthFilter, setHealthFilter] = useState<"all" | "healthy" | "review">("all");
  const [sortKey, setSortKey] = useState<DatasetSortKey>("created_at");
  const [sortDirection, setSortDirection] = useState<SortDirection>("desc");
  const canDelete = can(user, "dataset:delete");
  const tableMotion = useTableMotion();
  const selectedDatasets = datasets.filter((dataset) => selectedIds.includes(dataset.id));
  const formats = useMemo(() => [...new Set(datasets.map((dataset) => dataset.format))].sort(), [datasets]);
  const visibleDatasets = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    const filtered = datasets.filter((dataset) => {
      const matchesQuery = !normalizedQuery || [dataset.name, dataset.table_name, dataset.format].some((value) => value.toLowerCase().includes(normalizedQuery));
      const matchesFormat = formatFilter === "all" || dataset.format === formatFilter;
      const matchesHealth = healthFilter === "all"
        || (healthFilter === "healthy" ? dataset.quality_score.overall >= 90 : dataset.quality_score.overall < 90);
      return matchesQuery && matchesFormat && matchesHealth;
    });
    return [...filtered].sort((left, right) => {
      const leftValue = sortKey === "name" ? left.name.toLowerCase()
        : sortKey === "format" ? left.format.toLowerCase()
          : sortKey === "row_count" ? left.row_count
            : sortKey === "column_count" ? left.column_count
              : sortKey === "quality" ? left.quality_score.overall
                : Date.parse(left.created_at);
      const rightValue = sortKey === "name" ? right.name.toLowerCase()
        : sortKey === "format" ? right.format.toLowerCase()
          : sortKey === "row_count" ? right.row_count
            : sortKey === "column_count" ? right.column_count
              : sortKey === "quality" ? right.quality_score.overall
                : Date.parse(right.created_at);
      const comparison = leftValue < rightValue ? -1 : leftValue > rightValue ? 1 : 0;
      return sortDirection === "asc" ? comparison : -comparison;
    });
  }, [datasets, formatFilter, healthFilter, query, sortDirection, sortKey]);
  const allVisibleSelected = visibleDatasets.length > 0 && visibleDatasets.every((dataset) => selectedIds.includes(dataset.id));
  const toggleSort = (nextKey: DatasetSortKey) => {
    if (sortKey === nextKey) setSortDirection((current) => current === "asc" ? "desc" : "asc");
    else {
      setSortKey(nextKey);
      setSortDirection(nextKey === "name" || nextKey === "format" ? "asc" : "desc");
    }
  };
  useEffect(() => {
    const availableIds = new Set(datasets.map((dataset) => dataset.id));
    setSelectedIds((current) => current.filter((id) => availableIds.has(id)));
  }, [datasets]);
  return <div className="page-enter">
    <div className="page-title-row"><div><p className="overline">THE RAW MATERIAL</p><h1>Data catalog</h1><p className="page-lede">One trusted place for the datasets behind your decisions.</p></div>
      <div className="welcome-actions">{can(user, "dataset:delete") && <AnimatedButton variant="secondary" onClick={onOpenTrash} aria-label="Open trash"><Trash2 size={15} /> Trash{trashCount > 0 && <span className="trash-count">{trashCount}</span>}</AnimatedButton>}{can(user, "dataset:combine") && <AnimatedButton variant="secondary" onClick={onCombine}><Plus size={16} /> Combine data</AnimatedButton>}{can(user, "dataset:upload") && <label className="button button-dark upload-button"><Upload size={15} />{busy ? "Preparing…" : "Add dataset"}<input type="file" accept=".csv,.tsv,.xlsx,.xls,.ods,.parquet,.feather,.sqlite,.db,.json,.jsonl,.ndjson,.xml,.yaml,.yml,.txt,.log,.md,.pdf,.zip" multiple disabled={busy} onChange={(event) => { onUpload(event.target.files); event.currentTarget.value = ""; }} /></label>}</div>
    </div>
    {can(user, "dataset:upload") && <div className={`upload-dropzone ${dragging ? "dragging" : ""}`} onDragOver={(event) => { event.preventDefault(); setDragging(true); }} onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false); }} onDrop={(event) => { event.preventDefault(); setDragging(false); onUpload(event.dataTransfer.files); }}>
      <span className="drop-icon"><Upload size={19} /></span><span><b>Drop files here to add data</b><small>CSV, TSV, Excel/ODS, Parquet, Feather, SQLite, JSON/JSONL/NDJSON, XML, YAML, text, PDF, or ZIP · No upload-count cap · {uploadMaxMb} MiB per file</small></span>
    </div>}
    {uploadProgress && <div className="upload-progress" role="status" aria-live="polite"><span>{uploadProgress.label}</span><progress max="100" value={uploadProgress.percent}>{uploadProgress.percent}%</progress><b>{uploadProgress.percent}%</b></div>}
    <div className="catalog-summary"><div className="summary-cell"><span className="summary-icon"><Database size={17} /></span><span><b>{datasets.length}</b><small>Data sources</small></span></div><div className="summary-cell"><span className="summary-icon lavender"><Table2 size={17} /></span><span><b>{fmt.format(datasets.reduce((sum, dataset) => sum + dataset.row_count, 0))}</b><small>Total records</small></span></div><div className="summary-cell"><span className="summary-icon blue"><ShieldCheck size={17} /></span><span><b>{datasets.length ? Math.round(datasets.reduce((sum, dataset) => sum + dataset.quality_score.overall, 0) / datasets.length) : 0}%</b><small>Average data quality</small></span></div></div>
    <section ref={tableMotion} className="surface-card catalog-table-card"><div className="table-heading"><div><h2>Workspace data</h2><p>{canDelete ? "Select datasets for bulk actions. Search and sort update the registry immediately." : can(user, "dataset:upload") ? "Uploaded data is private to this workspace." : "Datasets shared with your workspace."}</p></div>{canDelete && <div className={selectedDatasets.length ? "catalog-selection-actions floating-selection" : "catalog-selection-actions"}>{selectedDatasets.length > 0 ? <><span className="tiny-tag">{selectedDatasets.length} selected</span><AnimatedButton variant="danger" onClick={() => onDeleteMany(selectedDatasets.map(({ id, name }) => ({ id, name })))} disabled={busy}><Trash2 size={15} /> Delete selected</AnimatedButton><AnimatedButton variant="ghost" onClick={() => setSelectedIds([])} disabled={busy}><X size={15} /> Clear selection</AnimatedButton></> : <span className="tiny-tag"><span /> Workspace registry</span>}</div>}</div>
      <div className="catalog-controls" aria-label="Filter datasets"><SearchField value={query} onChange={setQuery} placeholder="Search datasets or table names" label="Search datasets" /><label><span className="sr-only">Filter by format</span><select value={formatFilter} onChange={(event) => setFormatFilter(event.target.value)} aria-label="Filter by format"><option value="all">All formats</option>{formats.map((format) => <option key={format} value={format}>{format.toUpperCase()}</option>)}</select></label><label><span className="sr-only">Filter by quality</span><select value={healthFilter} onChange={(event) => setHealthFilter(event.target.value as typeof healthFilter)} aria-label="Filter by data health"><option value="all">All health</option><option value="healthy">Healthy · 90%+</option><option value="review">Needs review</option></select></label><span className="control-result-count">{visibleDatasets.length} of {datasets.length}</span></div>
      <div className="table-scroll"><table><thead><tr>{canDelete && <th><input type="checkbox" aria-label="Select visible datasets" checked={allVisibleSelected} disabled={!visibleDatasets.length || busy} onChange={(event) => setSelectedIds((current) => event.target.checked ? [...new Set([...current, ...visibleDatasets.map((dataset) => dataset.id)])] : current.filter((id) => !visibleDatasets.some((dataset) => dataset.id === id)))} /></th>}<th><button className="sort-header" type="button" onClick={() => toggleSort("name")}>Dataset{sortKey === "name" && <span>{sortDirection === "asc" ? "↑" : "↓"}</span>}</button></th><th><button className="sort-header" type="button" onClick={() => toggleSort("format")}>Format{sortKey === "format" && <span>{sortDirection === "asc" ? "↑" : "↓"}</span>}</button></th><th><button className="sort-header" type="button" onClick={() => toggleSort("row_count")}>Records{sortKey === "row_count" && <span>{sortDirection === "asc" ? "↑" : "↓"}</span>}</button></th><th><button className="sort-header" type="button" onClick={() => toggleSort("column_count")}>Fields{sortKey === "column_count" && <span>{sortDirection === "asc" ? "↑" : "↓"}</span>}</button></th><th><button className="sort-header" type="button" onClick={() => toggleSort("quality")}>Data health{sortKey === "quality" && <span>{sortDirection === "asc" ? "↑" : "↓"}</span>}</button></th><th><button className="sort-header" type="button" onClick={() => toggleSort("created_at")}>Added{sortKey === "created_at" && <span>{sortDirection === "asc" ? "↑" : "↓"}</span>}</button></th><th /></tr></thead><tbody>
        {visibleDatasets.map((dataset) => <tr key={dataset.id} data-row-id={dataset.id}>{canDelete && <td><input type="checkbox" aria-label={`Select ${dataset.name}`} checked={selectedIds.includes(dataset.id)} disabled={busy} onChange={(event) => setSelectedIds((current) => event.target.checked ? [...current, dataset.id] : current.filter((id) => id !== dataset.id))} /></td>}<td><div className="dataset-cell"><span className="dataset-file"><Table2 size={17} /></span><span><b>{dataset.name}</b><small>{dataset.table_name}</small></span></div></td><td><span className="format-tag">{dataset.format}</span></td><td className="tabular-nums">{fmt.format(dataset.row_count)}</td><td className="tabular-nums">{dataset.column_count}</td><td><span className={`quality-pill ${dataset.quality_score.overall > 90 ? "good" : "review"}`}><span />{dataset.quality_score.overall}%</span></td><td>{new Date(dataset.created_at).toLocaleDateString()}</td><td><button className="icon-quiet" onClick={() => onInspect(dataset.id)} aria-label={`Inspect ${dataset.name}`}><ChevronRight size={17} /></button>{canDelete && <button className="icon-quiet" onClick={(event) => { event.stopPropagation(); onDelete(dataset.id, dataset.name); }} aria-label={`Delete ${dataset.name}`}><Trash2 size={15} /></button>}</td></tr>)}
      </tbody></table></div>
      {!datasets.length && <div className="empty-state"><Database size={25} /><b>No datasets yet</b><span>Add files in supported tabular, text, or archive formats to start exploring.</span></div>}
      {datasets.length > 0 && !visibleDatasets.length && <div className="empty-state"><Search size={25} /><b>No matching datasets</b><span>Try a different search term or clear one of the filters.</span><AnimatedButton variant="ghost" onClick={() => { setQuery(""); setFormatFilter("all"); setHealthFilter("all"); }}><X size={15} /> Clear filters</AnimatedButton></div>}
    </section>
  </div>;
}

function TrashView({ datasets, user, onRestore, onPurge, onBack, busy }: {
  datasets: Dataset[]; user: User; onRestore: (id: string) => void; onPurge: (id: string, name: string) => void; onBack: () => void; busy: boolean;
}) {
  return <div className="page-enter">
    <div className="page-title-row"><div><p className="overline">TRASH / ARCHIVE</p><h1>Deleted datasets</h1><p className="page-lede">Soft-deleted datasets are held here until they are restored or permanently removed.</p></div>
      <div className="welcome-actions"><AnimatedButton variant="secondary" onClick={onBack}><ArrowRight size={15} /> Back to catalog</AnimatedButton></div>
    </div>
    <section className="surface-card catalog-table-card">
      <div className="table-heading"><div><h2>Workspace trash</h2><p>Restoring returns a dataset to the catalog with its data intact.</p></div><span className="tiny-tag"><span /> {datasets.length} in trash</span></div>
      {datasets.length ? <div className="table-scroll"><table><thead><tr><th>Dataset</th><th>Format</th><th>Records</th><th>Fields</th><th>Deleted</th><th>Deleted by</th><th /></tr></thead><tbody>
        {datasets.map((dataset) => <tr key={dataset.id} data-row-id={dataset.id}><td><div className="dataset-cell"><span className="dataset-file trash"><Trash2 size={17} /></span><span><b>{dataset.name}</b><small>{dataset.table_name}</small></span></div></td><td><span className="format-tag">{dataset.format}</span></td><td>{fmt.format(dataset.row_count)}</td><td>{dataset.column_count}</td><td>{dataset.trashed_at ? new Date(dataset.trashed_at).toLocaleDateString() : "—"}</td><td>{dataset.deleted_by ?? "—"}</td><td>
          {can(user, "dataset:restore") && <button className="icon-quiet" onClick={() => onRestore(dataset.id)} disabled={busy} aria-label={`Restore ${dataset.name}`} title="Restore"><ArchiveRestore size={15} /></button>}
          {can(user, "dataset:delete") && <button className="icon-quiet danger" onClick={() => onPurge(dataset.id, dataset.name)} disabled={busy} aria-label={`Permanently delete ${dataset.name}`} title="Delete permanently"><Trash2 size={15} /></button>}
        </td></tr>)}
      </tbody></table></div> : <div className="empty-state"><Trash2 size={25} /><b>Trash is empty</b><span>Soft-deleted datasets will appear here before permanent removal.</span></div>}
    </section>
  </div>;
}

function UploadReview({ items, busy, onCancel, onImport, uploadProgress }: {
  items: UploadPreviewFile[];
  busy: boolean;
  onCancel: () => void;
  onImport: (plans: UploadPlan[]) => void;
  uploadProgress: UploadProgress | null;
}) {
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [overrides, setOverrides] = useState<Record<string, string>>({});
  const keyOf = (fileIndex: number, tableName: string) => `${fileIndex}:${tableName}`;
  const plans = items.map(({ file, tables }, fileIndex) => {
    const selectedTables = tables.filter((table) => selected[keyOf(fileIndex, table.table_name)] !== false);
    const typeOverrides: Record<string, Record<string, string>> = {};
    for (const table of selectedTables) {
      const tableOverrides: Record<string, string> = {};
      for (const column of table.profile.columns) {
        const override = overrides[`${keyOf(fileIndex, table.table_name)}:${column.name}`];
        if (override) tableOverrides[column.name] = override;
      }
      if (Object.keys(tableOverrides).length) typeOverrides[table.table_name] = tableOverrides;
    }
    return { file, selectedTables: selectedTables.map((table) => table.table_name), typeOverrides };
  });
  const importCount = plans.filter((plan) => plan.selectedTables.length > 0).length;
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onCancel(); }}>
    <section className="surface-card upload-review-modal" role="dialog" aria-modal="true" aria-labelledby="upload-review-title">
      <div className="modal-header"><div><p className="overline">INGESTION PREVIEW</p><h2 id="upload-review-title">Review your data</h2><p className="page-lede">Check detected sheets, columns, and field types before importing.</p></div><button className="icon-quiet" onClick={onCancel} disabled={busy} aria-label="Close"><X size={18} /></button></div>
      <div className="upload-review-list">
        {items.map(({ file, tables }, fileIndex) => <section className="upload-file-preview" key={`${file.name}-${file.lastModified}`}>
          <div className="upload-file-heading"><span className="dataset-file"><Table2 size={17} /></span><span><b>{file.name}</b><small>{(file.size / 1024 / 1024).toFixed(2)} MB · {tables.length} table{tables.length === 1 ? "" : "s"}</small></span></div>
          {tables.map((table) => {
            const tableKey = keyOf(fileIndex, table.table_name);
            const included = selected[tableKey] !== false;
            return <article className="upload-table-preview" key={tableKey}>
              <label className="upload-table-heading"><input type="checkbox" checked={included} onChange={(event) => setSelected((current) => ({ ...current, [tableKey]: event.target.checked }))} /><span><b>{table.name}</b><small>{table.profile.archetype} · {fmt.format(table.profile.row_count)} rows · {table.columns.length} columns</small></span></label>
              <div className="upload-overview" aria-label={`${table.name} analytical overview`}>
                <b>{table.overview.schema_summary.archetype}</b>
                <span>{fmt.format(table.overview.schema_summary.row_count)} rows · {table.overview.schema_summary.column_count} columns · {table.profile.quality_score?.overall ?? 0}% quality</span>
                <small>{Object.entries(table.overview.schema_summary.type_counts).map(([type, count]) => `${count} ${type}`).join(" · ") || "No non-sensitive columns to profile"}</small>
                {table.overview.recommended_kpis.length > 0 && <small>Suggested measures: {table.overview.recommended_kpis.slice(0, 3).map((kpi) => kpi.column).join(", ")}</small>}
                {table.overview.grain_candidates.length > 0 && <small>Possible record keys: {table.overview.grain_candidates.slice(0, 3).map((grain) => grain.columns.join(" + ")).join(", ")}</small>}
                {table.overview.anomalies.high_null_columns.length > 0 && <small>Check missing values: {table.overview.anomalies.high_null_columns.slice(0, 3).map((column) => `${column.name} (${column.null_pct}%)`).join(", ")}</small>}
                {table.overview.starter_charts.length > 0 && <small>Starter charts: {table.overview.starter_charts.map((chart) => `${chart.type} by ${chart.xKey}`).join(" · ")}</small>}
              </div>
              <div className="upload-column-list">{table.profile.columns.map((column) => {
                const overrideKey = `${tableKey}:${column.name}`;
                return <label className="upload-column-type" key={column.name}><span><b>{column.name}</b><small>{column.semantic_type} · {column.null_pct}% missing</small></span><select aria-label={`Detected type for ${column.name}`} value={overrides[overrideKey] ?? ""} onChange={(event) => setOverrides((current) => ({ ...current, [overrideKey]: event.target.value }))}><option value="">Automatic: {column.semantic_type}</option>{["numerical", "categorical", "temporal", "identifier", "text", "geospatial"].map((kind) => <option value={kind} key={kind}>{kind}</option>)}</select></label>;
              })}</div>
              {table.sample_rows.length > 0 && <div className="table-scroll upload-sample-table"><table><thead><tr>{table.columns.slice(0, 8).map((column) => <th key={column}>{column}</th>)}</tr></thead><tbody>{table.sample_rows.slice(0, 4).map((row, rowIndex) => <tr key={rowIndex}>{table.columns.slice(0, 8).map((column) => <td key={column}>{String(row[column] ?? "—").slice(0, 100)}</td>)}</tr>)}</tbody></table></div>}
            </article>;
          })}
        </section>)}
      </div>
      {uploadProgress && <div className="upload-progress" role="status" aria-live="polite"><span>{uploadProgress.label}</span><progress max="100" value={uploadProgress.percent}>{uploadProgress.percent}%</progress><b>{uploadProgress.percent}%</b></div>}
      <div className="upload-review-actions"><span>Only selected tables are imported. Each table supports up to 300,000 rows.</span><AnimatedButton variant="ghost" onClick={onCancel} disabled={busy}><X size={15} /> Cancel</AnimatedButton><AnimatedButton variant="primary" loading={busy} onClick={() => onImport(plans)} disabled={busy || importCount === 0}>{!busy && <Upload size={15} />}{busy ? "Importing…" : `Import ${importCount} file${importCount === 1 ? "" : "s"}`}</AnimatedButton></div>
    </section>
  </div>;
}

function ReportsView({ reports, user, hasDatasets, onGenerate, onGenerateDraft, onSaveDraft, onPublishDraft, onSetStatus, onPublishVersion, busy, onDownload }: {
  reports: Report[];
  user: User;
  hasDatasets: boolean;
  onGenerate: () => void;
  onGenerateDraft: () => void;
  onSaveDraft: (report: Report, draft: { title: string; markdown: string }) => Promise<void>;
  onPublishDraft: (report: Report, draft: { title: string; markdown: string }) => Promise<void>;
  onSetStatus: (report: Report, status: "published" | "archived") => Promise<void>;
  onPublishVersion: (report: Report) => Promise<void>;
  busy: boolean;
  onDownload: (report: Report) => void;
}) {
  const [query, setQuery] = useState("");
  const [expandedReport, setExpandedReport] = useState<string | null>(null);
  const [authorFilter, setAuthorFilter] = useState<"all" | Role>("all");
  const [statusFilter, setStatusFilter] = useState<"all" | Report["status"]>(user.role === "stakeholder" ? "published" : "all");
  const [sortDirection, setSortDirection] = useState<SortDirection>("desc");
  const [selectedVersions, setSelectedVersions] = useState<Record<string, number>>({});
  const [draftEdits, setDraftEdits] = useState<Record<string, { title: string; markdown: string }>>({});
  const authors = useMemo(() => [...new Set(reports.map((report) => report.author_role))], [reports]);
  const publishedCount = reports.filter((report) => report.status === "published").length;
  const visibleReports = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return [...reports].filter((report) => {
      const matchesQuery = !normalizedQuery || [report.title, report.dataset_name, report.author_email, report.evidence_id].some((value) => value.toLowerCase().includes(normalizedQuery));
      return matchesQuery && (authorFilter === "all" || report.author_role === authorFilter)
        && (statusFilter === "all" || report.status === statusFilter);
    }).sort((left, right) => {
      const comparison = Date.parse(left.created_at) - Date.parse(right.created_at);
      return sortDirection === "asc" ? comparison : -comparison;
    });
  }, [authorFilter, query, reports, sortDirection, statusFilter]);
  const canManageReport = (report: Report) => user.role === "admin"
    || (user.role === "analyst" && (report.author_id === user.id || report.author_email === user.email));
  return <div className="page-enter">
    <div className="page-title-row">
      <div><p className="overline">DECISIONS, DOCUMENTED</p><h1>{user.role === "stakeholder" ? "Shared reports" : "Reports"}</h1><p className="page-lede">Verified findings your whole team can come back to.</p></div>
      {can(user, "report:generate") && <div className="row-actions">
        <AnimatedButton variant="secondary" onClick={onGenerateDraft} disabled={busy || !hasDatasets}><FilePlus2 size={16} />Create draft</AnimatedButton>
        <AnimatedButton variant="primary" onClick={onGenerate} disabled={busy || !hasDatasets}><FileBarChart2 size={16} />{busy ? "Preparing…" : "Publish report"}</AnimatedButton>
      </div>}
    </div>
    <div className="report-library">
      <div className="library-intro"><span className="library-mark"><FileBarChart2 size={21} /></span><div><b>{publishedCount} published · {reports.length} total</b><span>Drafts stay private to workspace editors; published versions remain unchanged.</span></div></div>
      <div className="report-controls" aria-label="Filter reports">
        <SearchField value={query} onChange={setQuery} placeholder="Search reports, sources, or evidence IDs" label="Search reports" />
        <label><span className="sr-only">Filter by author role</span><select value={authorFilter} onChange={(event) => setAuthorFilter(event.target.value as typeof authorFilter)} aria-label="Filter reports by author role"><option value="all">All authors</option>{authors.map((role) => <option key={role} value={role}>{roleLabels[role]}</option>)}</select></label>
        {user.role !== "stakeholder" && <label><span className="sr-only">Filter by report status</span><select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as typeof statusFilter)} aria-label="Filter reports by status"><option value="all">All statuses</option><option value="draft">Drafts</option><option value="published">Published</option><option value="archived">Archived</option></select></label>}
        <AnimatedButton variant="secondary" type="button" onClick={() => setSortDirection((current) => current === "asc" ? "desc" : "asc")} aria-label="Toggle report date order">{sortDirection === "asc" ? "Oldest first" : "Newest first"}</AnimatedButton>
        <span className="control-result-count">{visibleReports.length} shown</span>
      </div>
      {visibleReports.length ? visibleReports.map((report) => {
        const selectedVersion = report.versions?.find((version) => version.version === selectedVersions[report.id]);
        const displayedReport = selectedVersion ? { ...report, ...selectedVersion } : report;
        const draft = draftEdits[report.id] ?? { title: report.title, markdown: report.markdown };
        const canManage = canManageReport(report);
        return <article className={`report-card ${expandedReport === report.id ? "is-expanded" : ""}`} key={report.id}>
          <div className="report-card-top"><span className="report-cover"><FileBarChart2 size={22} /></span><span className="role-chip">{roleLabels[report.author_role]}</span><span className="tiny-tag">v{report.version} · {report.status}</span></div>
          <h2>{displayedReport.title}</h2>
          <p className="report-meta">Prepared by {displayedReport.author_email} · {displayedReport.published_at ? new Date(displayedReport.published_at).toLocaleDateString() : `Draft created ${new Date(displayedReport.created_at).toLocaleDateString()}`}</p>
          <div className="report-context"><span>{displayedReport.dataset_name}</span><span>Evidence {displayedReport.evidence_id}</span></div>
          {report.versions && report.versions.length > 1 && <label className="report-version-select"><span>Published version</span><select aria-label={`Select version of ${report.title}`} value={selectedVersion?.version ?? report.version} onChange={(event) => setSelectedVersions((current) => ({ ...current, [report.id]: Number(event.target.value) }))}>{[...report.versions].reverse().map((version) => <option key={version.version} value={version.version}>Version {version.version} · {new Date(version.published_at).toLocaleDateString()}</option>)}</select></label>}
          {report.status === "draft" && canManage && <div className="report-draft-editor">
            <label>Draft title<input aria-label={`Draft title for ${report.title}`} maxLength={120} value={draft.title} onChange={(event) => setDraftEdits((current) => ({ ...current, [report.id]: { ...draft, title: event.target.value } }))} /></label>
            <label>Draft report content<textarea aria-label={`Draft content for ${report.title}`} maxLength={50_000} rows={8} value={draft.markdown} onChange={(event) => setDraftEdits((current) => ({ ...current, [report.id]: { ...draft, markdown: event.target.value } }))} /></label>
            <div className="report-actions"><AnimatedButton variant="secondary" disabled={busy} onClick={() => void onSaveDraft(report, draft)}>Save draft</AnimatedButton><AnimatedButton variant="primary" disabled={busy} onClick={() => void onPublishDraft(report, draft)}>Publish draft</AnimatedButton></div>
          </div>}
          <div className="report-reading"><div className="report-reading-inner" id={`brief-${report.id}`} inert={expandedReport !== report.id}><pre>{displayedReport.markdown}</pre></div></div>
          <div className="report-actions">
            <AnimatedButton variant="primary" aria-expanded={expandedReport === report.id} aria-controls={`brief-${report.id}`} onClick={() => setExpandedReport((current) => current === report.id ? null : report.id)}>{expandedReport === report.id ? "Close brief" : report.status === "draft" ? "Preview draft" : "Read brief"}<ChevronDown size={15} /></AnimatedButton>
            <AnimatedButton variant="secondary" onClick={() => onDownload(displayedReport)}><Download size={15} /> Download</AnimatedButton>
            {canManage && report.status === "published" && <AnimatedButton variant="secondary" disabled={busy} onClick={() => void onPublishVersion(report)}>Publish new version</AnimatedButton>}
            {canManage && report.status !== "draft" && <AnimatedButton variant="secondary" disabled={busy} onClick={() => void onSetStatus(report, report.status === "archived" ? "published" : "archived")}>{report.status === "archived" ? "Restore report" : "Archive report"}</AnimatedButton>}
          </div>
        </article>;
      }) : <div className="empty-state"><FileBarChart2 size={25} /><b>{reports.length ? "No matching reports" : "Nothing published yet"}</b><span>{reports.length ? "Try a different search or status filter." : can(user, "report:generate") ? hasDatasets ? "Generate a brief or create a draft to start your report library." : "Add a dataset before creating a report." : "Your team has not shared a report yet."}</span></div>}
    </div>
  </div>;
}

function Assistant({ role, messages, onAsk, busy, hasData, datasetName, datasets, activeDatasetId, onSelectDataset, postgresAvailable, canUpload, knowledgeDocuments, canManageKnowledge, onOpenCatalog, onAddKnowledge, onDeleteKnowledge, userName, onClear }: {
  role: Role;
  messages: ChatMessage[]; onAsk: (question: string, reporting?: ReportingRequest) => void; busy: boolean; hasData: boolean; canUpload: boolean;
  datasetName?: string; datasets: Dataset[]; activeDatasetId: string; onSelectDataset: (id: string) => void; postgresAvailable: boolean;
  knowledgeDocuments: KnowledgeDocument[]; canManageKnowledge: boolean; onOpenCatalog: () => void;
  onAddKnowledge: (document: { title: string; source: string; content: string }) => Promise<boolean>;
  onDeleteKnowledge: (id: string) => void;
  userName: string; onClear: () => void;
}) {
  const [question, setQuestion] = useState("");
  const [assistantConsent, setAssistantConsent] = useState(false);
  const [reporting, setReporting] = useState(postgresAvailable && !hasData);
  const [reportingRole, setReportingRole] = useState<AssistantRole>("auto");
  const [source, setSource] = useState<ReportingSource | null>(null);
  const [sourceError, setSourceError] = useState("");
  const [sourceRetry, setSourceRetry] = useState(0);
  const [table, setTable] = useState("");
  const [filterColumn, setFilterColumn] = useState("");
  const [filterValue, setFilterValue] = useState("");
  const useReporting = postgresAvailable && reporting;
  useEffect(() => {
    if (!useReporting) return;
    const controller = new AbortController();
    void api<ReportingSource>("/api/assistant", { signal: controller.signal })
      .then(setSource)
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setSourceError(error instanceof Error ? error.message : "Could not load reporting tables.");
      });
    return () => controller.abort();
  }, [useReporting, sourceRetry]);
  const experience = assistantExperience[role];
  const activeFilters = table && filterColumn.trim() && filterValue ? [{ column: filterColumn.trim(), value: filterValue }] : [];
  const ready = !useReporting || Boolean(source && (!table || Boolean(filterColumn.trim()) === Boolean(filterValue)));
  const submitQuestion = (value: string) => onAsk(value, useReporting ? { role: reportingRole, table: table || undefined, activeFilters } : undefined);
  const send = (event: FormEvent) => {
    event.preventDefault();
    if (!assistantConsent || !question.trim() || busy || !ready) return;
    submitQuestion(question.trim());
    setQuestion("");
  };
  return <div className="page-enter assistant-page">
    <div className="page-title-row"><div><p className="overline">{experience.eyebrow}</p><h1>{experience.heading}</h1><p className="page-lede">{experience.lede}</p></div><span className="ai-ready"><span /> {busy ? experience.busy : experience.scope}</span></div>
    {hasData || postgresAvailable ? <div className="assistant-layout">
      <section className={`surface-card conversation ${busy ? "conversation-busy" : ""}`}>
        <div className="conversation-header"><span className="ai-avatar"><Sparkles size={17} /></span><div><b>{experience.title}</b><small>{experience.subhead}</small></div>{messages.length > 0 && <button className="icon-quiet" onClick={onClear} disabled={busy} aria-label="Start a new conversation" title="New conversation"><X size={15} /></button>}<span className="online-indicator" data-busy={busy}><i /> {busy ? "Working" : "Ready"}</span></div>
        <div className="message-list" aria-live="polite">
          <div className="message assistant-message"><span className="message-avatar"><Bot size={16} /></span><div><p>Hi {userName.split(" ")[0]}. {experience.welcome}</p><small>Grounded in {experience.scope}</small></div></div>
          {messages.map((message, index) => <div className={`message ${message.role === "user" ? "user-message" : "assistant-message"}`} key={`${index}-${message.text.slice(0, 16)}`}>
            {message.role === "assistant" && <span className="message-avatar"><Bot size={16} /></span>}
            <div className="message-bubble">
              <p>{message.role === "assistant" ? <RevealedAnswer text={message.text} /> : message.text}</p>
              {message.result && <AssistantArtifacts result={message.result} />}
              {message.evidence && <small><ShieldCheck size={12} /> Evidence {message.evidence} · {message.mode === "gemini-generate-content" ? "Live LLM" : message.mode === "evidence-summary" ? "Evidence-only" : "RAG-assisted"}</small>}
              {!!message.sources?.length && <details className="assistant-sources">
                <summary>Sources and evidence ({message.sources.length})</summary>
                <ul>{message.sources.map((source) => <li key={`${source.type}:${source.id}:${source.chunk_id ?? ""}`}>
                  <b>{source.title}</b>{source.source && <span> · {source.source}</span>}
                  {source.evidence_id && <small>Evidence {source.evidence_id}</small>}
                  {source.chunk_id && <small>Retrieved excerpt {source.chunk_id}</small>}
                </li>)}</ul>
              </details>}
            </div>
          </div>)}
          {busy && <div className="thinking"><span /><span /><span /> {experience.busy}</div>}
        </div>
        {!useReporting && !busy && (!messages.length || messages.at(-1)?.role === "assistant") && <div className="suggestion-row">{experience.suggestions.map((suggestion) => <button key={suggestion} disabled={!assistantConsent} onClick={() => submitQuestion(suggestion)}>{suggestion}<ArrowRight size={13} /></button>)}</div>}
        <div className="assistant-reporting-controls">
          {postgresAvailable && hasData && <label>Source<select value={useReporting ? "postgres" : "workspace"} disabled={busy}
            onChange={(event) => { setSourceError(""); setReporting(event.target.value === "postgres"); }}>
            <option value="workspace">Workspace evidence</option><option value="postgres">PostgreSQL</option>
          </select></label>}
          {useReporting && <>
            <label>Assistant role<select value={reportingRole} disabled={busy} onChange={(event) => setReportingRole(event.target.value as AssistantRole)}>
              {Object.entries(assistantRoles).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select></label>
            <label>Reporting table<select value={table} disabled={busy || !source} onChange={(event) => {
              setTable(event.target.value); setFilterColumn(""); setFilterValue("");
            }}><option value="">All available tables</option>{source?.tables.map((name) => <option key={name}>{name}</option>)}</select></label>
            {table && <>
              <label>Filter column<input value={filterColumn} maxLength={63} disabled={busy} onChange={(event) => setFilterColumn(event.target.value)} /></label>
              <label>Equals<input value={filterValue} maxLength={1000} disabled={busy} onChange={(event) => setFilterValue(event.target.value)} /></label>
            </>}
            {!source && !sourceError && <small role="status">Loading reporting tables…</small>}
            {sourceError && <div role="alert">{sourceError} <button type="button" onClick={() => { setSourceError(""); setSourceRetry((attempt) => attempt + 1); }}>Retry</button></div>}
          </>}
          {!useReporting && datasets.length > 1 && <label>Workspace dataset<select value={activeDatasetId} disabled={busy} onChange={(event) => onSelectDataset(event.target.value)}>{datasets.map((dataset) => <option key={dataset.id} value={dataset.id}>{dataset.name}</option>)}</select></label>}
          <div className="assistant-reporting-context">
            <small className="ai-ready">{useReporting ? source ? `${source.schema}${table ? `.${table}` : ""}` : "PostgreSQL reporting" : datasetName ?? "Workspace evidence"}</small>
            {useReporting && <small> {activeFilters.length ? `Active filter · ${activeFilters[0].column} = ${activeFilters[0].value}` : "No active filters"}</small>}
          </div>
        </div>
        <label className="consent-checkbox assistant-consent">
          <input type="checkbox" checked={assistantConsent} onChange={(event) => setAssistantConsent(event.target.checked)} />
          <span>I consent to this question and permitted workspace context being processed, including Gemini processing only when configured. Review the <a href="/privacy-policy" target="_blank" rel="noopener noreferrer">Privacy Policy</a>.</span>
        </label>
        <form className="message-compose" onSubmit={send}><input aria-label={`Ask the ${roleLabels[role]} assistant`} value={question} onChange={(event) => setQuestion(event.target.value)} placeholder={experience.placeholder} maxLength={1000} /><AnimatedButton variant="primary" className="send-button" icon={Send} loading={busy} disabled={!assistantConsent || !question.trim() || !ready} aria-label="Send question" /></form>
        <p className="ai-disclaimer"><LockKeyhole size={12} /> {useReporting ? "Keep personal data and credentials out of questions and filters. Gemini receives masked metadata and filter values. Check query predicates before using results." : "Raw dataset rows are not sent to the LLM. Retrieved workspace notes may be sent when Gemini is configured. Check answers against cited evidence."}</p>
      </section>
      <aside className="assistant-side">
        <div className="surface-card assistant-note"><span className="note-sparkle"><Sparkles size={16} /></span><p className="overline">YOUR {roleLabels[role].toUpperCase()} VIEW</p><h3>Evidence first.<br />Words second.</h3><p>Core metrics are calculated by AtlasIQ. Answers are tailored to your role and use only the verified summaries and source context available to this workspace.</p><div className="note-divider" /><div className="note-step"><span>01</span><p><b>Metrics are computed</b><small>By the workspace analytics engine</small></p><Check size={15} /></div><div className="note-step"><span>02</span><p><b>Answers stay in scope</b><small>With evidence IDs and role-aware context</small></p><Check size={15} /></div></div>
        <div className="assistant-privacy"><ShieldCheck size={17} /><span><b>Your workspace stays yours</b><small>Access follows your assigned role. Each question is recorded in the audit trail.</small></span></div>
      </aside>
    </div> : <section className="surface-card empty-state dashboard-empty"><Database size={27} /><b>No workspace data to analyze yet</b><span>{canUpload ? "Add a dataset before asking AtlasIQ to analyze your data." : "Ask a workspace Admin or Analyst to add data before asking AtlasIQ to analyze it."}</span>{canUpload && <AnimatedButton variant="primary" onClick={onOpenCatalog}><Database size={15} /> Open data catalog</AnimatedButton>}</section>}
    <KnowledgeLibrary documents={knowledgeDocuments} canManage={canManageKnowledge} busy={busy} onAdd={onAddKnowledge} onDelete={onDeleteKnowledge} />
  </div>;
}

function KnowledgeLibrary({ documents, canManage, busy, onAdd, onDelete }: {
  documents: KnowledgeDocument[]; canManage: boolean; busy: boolean;
  onAdd: (document: { title: string; source: string; content: string }) => Promise<boolean>; onDelete: (id: string) => void;
}) {
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    if (!form.reportValidity()) return;
    const values = new FormData(form);
    const saved = await onAdd({ title: String(values.get("title")), source: String(values.get("source")), content: String(values.get("content")) });
    if (saved) form.reset();
  };
  return <section className="surface-card knowledge-library">
    <div className="table-heading"><div><h2>Workspace knowledge</h2><p>Reference notes that can ground answers alongside verified analytics.</p></div><span className="tiny-tag">{documents.length} {documents.length === 1 ? "document" : "documents"}</span></div>
    {documents.length ? <ul className="knowledge-list">{documents.map((document) => <li key={document.id}>
      <span className="knowledge-icon"><FileText size={16} /></span>
      <span className="knowledge-meta"><b>{document.title}</b><small>{document.source} · {document.chunk_count} {document.chunk_count === 1 ? "chunk" : "chunks"}</small></span>
      {canManage && <button className="icon-quiet" type="button" disabled={busy} aria-label={`Delete ${document.title}`} onClick={() => {
        if (window.confirm(`Delete “${document.title}” from workspace knowledge?`)) onDelete(document.id);
      }}><X size={15} /></button>}
    </li>)}</ul> : <p className="knowledge-empty">No reference notes have been added to this workspace.</p>}
    {canManage && <form className="combine-form knowledge-form" onSubmit={submit}>
      <h3>Add a reference note</h3>
      <label>Title<input name="title" required minLength={2} maxLength={120} placeholder="Revenue recognition policy" /></label>
      <label>Source<input name="source" maxLength={160} placeholder="Policy handbook or meeting notes" /></label>
      <label>Content<textarea name="content" required minLength={40} maxLength={100000} rows={5} placeholder="Paste approved workspace guidance or reference text (40–100,000 characters)." /></label>
      <p className="invite-help"><LockKeyhole size={14} /> With Gemini enabled, retrieved note excerpts are sent to Gemini with each question. Avoid confidential material unless your data policy allows it.</p>
      <ConsentCheckbox id="knowledge-privacy-consent" name="knowledge_consent" />
      <AnimatedButton variant="primary" disabled={busy}><Plus size={15} />{busy ? "Adding…" : "Add to workspace knowledge"}</AnimatedButton>
    </form>}
  </section>;
}

function QuerySparkline({ result }: { result: QueryResult }) {
  const rows = result.rows.slice(0, 40);
  const column = result.columns.find(key => rows.filter(row => typeof row[key] === "number" && Number.isFinite(row[key])).length >= 2);
  if (!column) return null;
  const points = rows.map((row, index) => ({
    row: index + 1,
    value: typeof row[column] === "number" && Number.isFinite(row[column]) ? row[column] : null,
  }));
  return <div className="query-sparkline">
    <span>{column} ? first {rows.length} rows</span>
    <ChartViewport label="query result preview" minHeight={48}>
      <div className="query-sparkline-chart"><QueryResultChart column={column} points={points} /></div>
    </ChartViewport>
  </div>;
}

function QueryStudio({ datasets, result, onRun, onExport, busy }: { datasets: Dataset[]; result: QueryResult | null; onRun: (query: string) => void; onExport: () => Promise<boolean>; busy: boolean }) {
  const [exportState, setExportState] = useState<"idle" | "busy" | "done">("idle");
  useEffect(() => { setExportState("idle"); }, [result?.query_hash]);
  const [query, setQuery] = useState("");
  return <div className="page-enter">
    <div className="page-title-row"><div><p className="overline">ASK THE DATA DIRECTLY</p><h1>Query studio</h1><p className="page-lede">Read-only SQL for repeatable, verifiable analysis.</p></div><span className="query-safety"><LockKeyhole size={14} /> Read only · SELECT</span></div>
    <div className="query-layout"><aside className="surface-card schema-panel"><div className="schema-title"><Database size={16} /><b>Available sources</b></div>{datasets.map((dataset) => <div className="schema-dataset" key={dataset.id}><b><Table2 size={14} />{dataset.table_name}</b><small>{dataset.columns.join(" · ")}</small></div>)}<div className="query-tip"><CircleHelp size={15} /><span>Queries are parsed and limited to safe, read-only operations.</span></div></aside>
      <div className="query-main"><section className="surface-card editor-card"><div className="editor-top"><span><span className="editor-live" /> SQL editor</span><span>Ctrl + Enter to run</span></div><textarea spellCheck={false} aria-label="SQL query" placeholder={datasets.length ? "Write a SELECT query using one of the available sources." : "Upload a dataset to query its table."} value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => { if ((event.ctrlKey || event.metaKey) && event.key === "Enter") onRun(query); }} /><div className="editor-actions"><span>{query.length} characters</span><AnimatedButton variant="primary" loading={busy} onClick={() => onRun(query)} disabled={busy || !datasets.length || !query.trim()}>{!busy && <Activity size={15} />}{busy ? "Running…" : "Run query"}</AnimatedButton></div></section>
        {result && <section className="surface-card results-card"><div className="results-heading"><div><p className="overline">QUERY RESULTS</p><h2>{fmt.format(result.row_count)} rows <span>· {result.elapsed_ms} ms</span></h2></div><AnimatedButton variant="secondary" icon={exportState === "done" ? Check : Download} loading={exportState === "busy"} disabled={busy} onClick={async () => {
          setExportState("busy");
          setExportState(await onExport() ? "done" : "idle");
        }}>{exportState === "busy" ? "Exporting..." : exportState === "done" ? "Export again" : "Export CSV"}</AnimatedButton></div><QuerySparkline result={result} /><div className="table-scroll"><table><thead><tr>{result.columns.map((column) => <th key={column}>{column}</th>)}</tr></thead><tbody>{result.rows.map((row, index) => <tr key={index}>{result.columns.map((column) => <td key={column}>{String(row[column] ?? "—")}</td>)}</tr>)}</tbody></table></div><div className="query-hash">Verified query · SHA-256 {result.query_hash}</div></section>}
      </div>
    </div>
  </div>;
}

const assignmentActions = {
  assigned: { in_progress: "Start work" },
  in_progress: { assigned: "Return to assigned", published: "Mark published" },
  published: { archived: "Archive" },
  archived: {},
};
type Assignment = {
  id: string; title: string; description: string; assignee_name: string;
  due_date: string; status: keyof typeof assignmentActions;
};

function Assignments({ members }: { members?: TeamMember[] }) {
  const [items, setItems] = useState<Assignment[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const load = async () => {
    const result = await api<{ assignments: Assignment[] }>("/api/assignments");
    setItems(result.assignments);
  };
  const update = async (path: string, method: string, body: object, form?: HTMLFormElement) => {
    setBusy(true);
    setError("");
    try {
      await api(path, { method, body: JSON.stringify(body) });
      form?.reset();
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not update assignments.");
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    api<{ assignments: Assignment[] }>("/api/assignments")
      .then(({ assignments }) => setItems(assignments))
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Could not load assignments."));
  }, []);
  const analysts = members?.filter(member => member.role === "analyst");
  return <section className="surface-card team-card" aria-label="Assignments">
    <h2>{members ? "Workspace assignments" : "Your assignments"}</h2>
    {error && <p role="alert">{error}</p>}
    {!items && !error && <p role="status">Loading assignments?</p>}
    {items?.length === 0 && <p>No assignments yet.</p>}
    {analysts?.length ? <form className="combine-form" onSubmit={event => {
      event.preventDefault();
      const form = event.currentTarget;
      void update("/api/assignments", "POST", Object.fromEntries(new FormData(form)), form);
    }}>
      <label>Title<input name="title" required minLength={2} maxLength={160} /></label>
      <label>Analyst<select name="assignee_id" required>{analysts.map(analyst => <option key={analyst.id} value={analyst.id}>{analyst.name}</option>)}</select></label>
      <label>Due date<input type="date" name="due_date" required /></label>
      <label>Description<textarea name="description" maxLength={2000} /></label>
      <AnimatedButton variant="primary" disabled={busy}><Plus size={15} /> Create assignment</AnimatedButton>
    </form> : members && <p>Invite an Analyst to create an assignment.</p>}
    {items?.map(item => <article key={item.id}>
      <h3>{item.title}</h3>
      <p>{item.assignee_name} ? Due <time dateTime={item.due_date}>{item.due_date}</time> ? {item.status.replaceAll("_", " ")}</p>
      {item.description && <p>{item.description}</p>}
      <div className="row-actions">{Object.entries(assignmentActions[item.status]).map(([status, label]) =>
        <AnimatedButton key={status} variant="secondary" icon={status === "completed" ? Check : ArrowRight} disabled={busy}
          onClick={() => void update(`/api/assignments/${item.id}`, "PATCH", { status })}>{label}</AnimatedButton>)}</div>
    </article>)}
  </section>;
}

function Team({ members, user, onRoleChange, busy, onNotify }: { members: TeamMember[]; user: User; onRoleChange: (id: string, role: Role) => void; busy: string; onNotify: (message: string) => void }) {
  const [inviteOpen, setInviteOpen] = useState(false);
  const [memberQuery, setMemberQuery] = useState("");
  const [memberRoleFilter, setMemberRoleFilter] = useState<"all" | Role>("all");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<Role>("analyst");
  const [inviteToken, setInviteToken] = useState("");
  const [inviteError, setInviteError] = useState("");
  const [inviteBusy, setInviteBusy] = useState(false);
  useEffect(() => {
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setInviteOpen(false);
    };
    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, []);
  const inviteUrl = `${window.location.origin}/?invite=${encodeURIComponent(inviteToken)}`;
  const visibleMembers = useMemo(() => {
    const normalizedQuery = memberQuery.trim().toLowerCase();
    return members.filter((member) => {
      const matchesQuery = !normalizedQuery || [member.name, member.email].some((value) => value.toLowerCase().includes(normalizedQuery));
      return matchesQuery && (memberRoleFilter === "all" || member.role === memberRoleFilter);
    });
  }, [memberQuery, memberRoleFilter, members]);
  const createInvite = (event: FormEvent) => {
    event.preventDefault();
    setInviteBusy(true);
    setInviteError("");
    void api<{ invitation: { token: string } }>("/api/admin/invitations", {
      method: "POST",
      body: JSON.stringify({ email: inviteEmail, role: inviteRole }),
    }).then(({ invitation }) => {
      setInviteToken(invitation.token);
      onNotify("Invite link created. Share it securely with your teammate.");
    }).catch((reason: unknown) => setInviteError(reason instanceof Error ? reason.message : "Could not create an invitation."))
      .finally(() => setInviteBusy(false));
  };
  const copyInvite = () => {
    void navigator.clipboard.writeText(inviteUrl)
      .then(() => onNotify("Invite link copied."))
      .catch(() => setInviteError("Clipboard access was denied. Select and copy the invitation link."));
  };
  return <div className="page-enter">
    <div className="page-title-row"><div><p className="overline">PEOPLE, WITH THE RIGHT PERMISSIONS</p><h1>Team & access</h1><p className="page-lede">Your workspace is safer when access is thoughtful.</p></div><div className="welcome-actions"><span className="permission-note"><ShieldCheck size={15} /> Admin-managed roles</span><AnimatedButton variant="primary" onClick={() => { setInviteToken(""); setInviteError(""); setInviteOpen(true); }}><Plus size={15} /> Invite teammate</AnimatedButton></div></div>
    <div className="role-summary">{(["admin", "analyst", "stakeholder"] as Role[]).map((role) => <div className="role-summary-card" key={role}><span className={`role-avatar ${role}`}>{role === "admin" ? <ShieldCheck size={16} /> : role === "analyst" ? <BarChart3 size={16} /> : <FileBarChart2 size={16} />}</span><div><b>{roleLabels[role]}</b><small>{role === "admin" ? "Manage members, data, and security" : role === "analyst" ? "Analyze, query, and publish reports" : "View published analysis and ask questions"}</small></div><strong>{members.filter((member) => member.role === role).length}</strong></div>)}</div>
    <section className="surface-card team-card"><div className="table-heading"><div><h2>Workspace members</h2><p>Role changes are logged and apply immediately.</p></div><span className="tiny-tag">{members.length} members</span></div><div className="member-controls" aria-label="Filter workspace members"><SearchField value={memberQuery} onChange={setMemberQuery} placeholder="Search name or email" label="Search workspace members" /><label><span className="sr-only">Filter by role</span><select value={memberRoleFilter} onChange={(event) => setMemberRoleFilter(event.target.value as typeof memberRoleFilter)} aria-label="Filter members by role"><option value="all">All roles</option><option value="admin">Admins</option><option value="analyst">Analysts</option><option value="stakeholder">Stakeholders</option></select></label><span className="control-result-count">{visibleMembers.length} shown</span></div><div className="table-scroll"><table><thead><tr><th>Member</th><th>Email</th><th>Current role</th><th>Change role</th></tr></thead><tbody>
      {visibleMembers.map((member) => <tr key={member.id}><td><div className="member-name"><span className="member-avatar">{initials(member.name)}</span><b>{member.name}{member.id === user.id && <i>YOU</i>}</b></div></td><td>{member.email}</td><td><span className={`member-role ${member.role}`}>{roleLabels[member.role]}</span></td><td><select value={member.role} disabled={member.id === user.id || busy === member.id} onChange={(event) => onRoleChange(member.id, event.target.value as Role)} aria-label={`Set ${member.name}'s role`}>{(["admin", "analyst", "stakeholder"] as Role[]).map((role) => <option key={role} value={role}>{roleLabels[role]}</option>)}</select></td></tr>)}
    </tbody></table></div></section>
    <div className="security-callout"><LockKeyhole size={17} /><span><b>Role changes are deliberate.</b> Only workspace Admins can update teammate permissions. Your own Admin access cannot be removed here.</span></div>
    {inviteOpen && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setInviteOpen(false); }}><section className="surface-card detail-modal combine-modal" role="dialog" aria-modal="true" aria-labelledby="invite-title"><div className="modal-header"><div><p className="overline">GROW YOUR WORKSPACE</p><h2 id="invite-title">{inviteToken ? "Invitation ready" : "Invite a teammate"}</h2></div><button className="icon-quiet" onClick={() => setInviteOpen(false)} aria-label="Close"><X size={18} /></button></div>{inviteToken ? <div className="invite-result"><p>Your invite is limited to <b>{inviteEmail}</b> as <b>{roleLabels[inviteRole]}</b> and expires in 48 hours. Share it through a trusted channel.</p><label>Private invitation link<input aria-label="Private invitation link" readOnly value={inviteUrl} onFocus={(event) => event.currentTarget.select()} /></label><div className="row-actions"><AnimatedButton variant="primary" onClick={copyInvite}><KeyRound size={15} /> Copy invite link</AnimatedButton><AnimatedButton variant="secondary" onClick={() => setInviteOpen(false)}><Check size={15} /> Done</AnimatedButton></div></div> : <form className="combine-form" onSubmit={createInvite}><label>Teammate's work email<input type="email" required value={inviteEmail} onChange={(event) => setInviteEmail(event.target.value)} placeholder="teammate@company.com" /></label><label>Workspace role<select value={inviteRole} onChange={(event) => setInviteRole(event.target.value as Role)}><option value="analyst">Analyst · Analyze and publish reports</option><option value="stakeholder">Stakeholder · View reports and ask questions</option></select></label><p className="invite-help"><LockKeyhole size={14} /> This single-use invitation expires after 48 hours. Admin access can only be assigned from Team & access.</p><label className="consent-checkbox"><input type="checkbox" name="invite_consent" required /><span>I have permission to invite this person and consent to their email being processed for this workspace invitation under the <a href="/privacy-policy" target="_blank" rel="noopener noreferrer">Privacy Policy</a>.</span></label>{inviteError && <div className="form-alert" role="alert">{inviteError}</div>}<AnimatedButton variant="primary" className="full-button" loading={inviteBusy} icon={Plus} disabled={inviteBusy}>{inviteBusy ? "Creating invite…" : "Create secure invite"}</AnimatedButton></form>}</section></div>}
  </div>;
}

function Audit({ events }: { events: AuditEvent[] }) {
  return <div className="page-enter"><div className="page-title-row"><div><p className="overline">ACCOUNTABILITY BY DEFAULT</p><h1>Audit trail</h1><p className="page-lede">A timeline of access and decisions across your workspace.</p></div><span className="permission-note"><ShieldCheck size={15} /> Append-only activity</span></div>
    <section className="surface-card team-card"><div className="table-heading"><div><h2>Recent activity</h2><p>Authentication, access changes, report generation, and analysis.</p></div><span className="tiny-tag">{events.length} events</span></div><div className="table-scroll"><table><thead><tr><th>When</th><th>Person</th><th>Activity</th><th>Reference</th><th>Status</th></tr></thead><tbody>{events.map((event) => <tr key={event.id}><td>{new Date(event.ts).toLocaleString()}</td><td>{event.actor_email}</td><td><span className="audit-action">{event.action}</span></td><td className="mono-cell"><details className="audit-row-details"><summary>Event details</summary><div><span>Reference</span> {event.entity_id}<br /><span>Role</span> {event.actor_role}</div></details></td><td><span className={`quality-pill ${event.status === "succeeded" ? "good" : "review"}`}><span />{event.status}</span></td></tr>)}</tbody></table></div>{!events.length && <div className="empty-state"><FileClock size={23} /><b>Nothing to show yet</b><span>Workspace events will appear here.</span></div>}</section>
  </div>;
}

function LoadingWorkspace() {
  return <div className="loading-workspace" role="status" aria-live="polite" aria-label="Loading workspace">
    <div className="loading-title"><span className="skeleton skeleton-kicker" /><span className="skeleton skeleton-heading" /><span className="skeleton skeleton-copy" /></div>
    <div className="loading-metrics">{[1, 2, 3, 4].map((item) => <span className="skeleton skeleton-metric" key={item} />)}</div>
    <div className="loading-panels"><span className="skeleton skeleton-panel" /><span className="skeleton skeleton-panel" /></div>
    <span className="loading-label"><span className="spinner dark" /> Preparing your workspace…</span>
  </div>;
}

function AccessDenied({ onBack }: { onBack: () => void }) {
  return <section className="surface-card access-denied page-enter" role="alert"><span className="access-denied-icon"><LockKeyhole size={19} /></span><p className="overline">PERMISSION REQUIRED</p><h1>This workspace view is restricted.</h1><p>Your role does not include the capability required for this route. Return to your role home to continue with the work available to you.</p><AnimatedButton variant="primary" onClick={onBack}><ArrowRight size={15} /> Return to overview</AnimatedButton></section>;
}

function ProfileView({ user, theme, onToggleTheme, onSaved }: { user: User; theme: Theme; onToggleTheme: () => void; onSaved: (user: User) => void }) {
  const [name, setName] = useState(user.name);
  const [bio, setBio] = useState(user.bio ?? "");
  const [avatarUrl, setAvatarUrl] = useState(user.avatar_url ?? "");
  const [avatarPreview, setAvatarPreview] = useState("");
  const [avatarRemoved, setAvatarRemoved] = useState(false);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarError, setAvatarError] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => setName(user.name), [user.name]);
  useEffect(() => setBio(user.bio ?? ""), [user.bio]);
  useEffect(() => setAvatarUrl(user.avatar_url ?? ""), [user.avatar_url]);

  const displayedAvatar = avatarRemoved ? "" : avatarPreview || avatarUrl;
  const memberSince = user.created_at ? new Date(user.created_at).toLocaleDateString() : "";

  const onSelectAvatar = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    setAvatarError("");
    setAvatarBusy(true);
    try {
      setAvatarPreview(await readAvatarFile(file));
      setAvatarRemoved(false);
    } catch (reason) {
      setAvatarError(reason instanceof Error ? reason.message : "That image could not be used.");
    } finally {
      setAvatarBusy(false);
    }
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setSaved(false);
    const validation = validateProfileChanges({ name, bio, currentPassword, newPassword, confirmPassword });
    if (!validation.ok) {
      setError(validation.message);
      return;
    }
    const optimisticUser = { ...user, name: name.trim(), bio: bio.trim(), avatar_url: avatarRemoved ? "" : avatarPreview || avatarUrl };
    onSaved(optimisticUser);
    setBusy(true);
    try {
      const response = await api<{ user: User }>("/api/auth/profile", {
        method: "PATCH",
        body: JSON.stringify({
          name,
          bio,
          current_password: currentPassword,
          new_password: newPassword,
          avatar_url: avatarRemoved ? "" : avatarPreview || avatarUrl,
        }),
      });
      onSaved(response.user);
      setAvatarUrl(response.user.avatar_url ?? "");
      setAvatarPreview("");
      setAvatarRemoved(false);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setSaved(true);
    } catch (reason) {
      onSaved(user);
      setError(reason instanceof Error ? reason.message : "Could not update your profile.");
    } finally {
      setBusy(false);
    }
  };

  return <div className="profile-page page-enter">
    <div className="page-title-row"><div><p className="overline">YOUR ACCOUNT</p><h1>Profile & preferences</h1><p className="page-lede">Keep your identity and sign-in details current across this workspace.</p></div><span className="profile-role-badge"><span className={`role-dot ${user.role}`} />{roleLabels[user.role]}</span></div>
    <div className="profile-layout">
      <section className="surface-card profile-identity-card"><div className="profile-hero"><Avatar name={name} src={displayedAvatar} className="profile-hero-avatar" /><div><p className="overline">{avatarRemoved ? "PICTURE REMOVED" : avatarPreview ? "NEW PREVIEW" : memberSince ? `MEMBER SINCE · ${memberSince}` : "PROFILE"}</p><h2>{name}</h2><p>{user.email}</p></div></div>{bio && <p className="profile-bio">{bio}</p>}<div className="profile-detail-list"><div><span>Workspace</span><b>{user.workspace?.name ?? "AtlasIQ workspace"}</b></div><div><span>Access level</span><b>{roleLabels[user.role]} · Admin-managed</b></div><div><span>Account status</span><b className="status-positive"><i /> Active</b></div></div><div className="profile-security-note"><ShieldCheck size={16} /><span><b>Workspace-scoped access</b><small>Your role and permissions are enforced by the AtlasIQ API.</small></span></div></section>
      <form className="surface-card profile-form" onSubmit={submit}><div className="section-heading"><div><p className="overline">PERSONAL DETAILS</p><h2>Account information</h2></div><UserCircle size={19} /></div><div className={`profile-avatar-row ${avatarBusy ? "is-loading" : ""}`} aria-busy={avatarBusy}><Avatar name={name} src={displayedAvatar} className="profile-avatar-preview" /><div className="profile-avatar-controls"><label className="button button-light profile-avatar-button"><Upload size={15} />{avatarBusy ? "Processing…" : "Choose photo"}<input aria-label="Choose profile photo" type="file" accept="image/png,image/jpeg,image/webp" disabled={avatarBusy} onChange={onSelectAvatar} /></label><AnimatedButton variant="secondary" icon={Trash2} type="button" className="profile-avatar-remove" onClick={() => { setAvatarPreview(""); setAvatarRemoved(true); setAvatarError(""); }} disabled={avatarBusy || (!avatarPreview && !avatarRemoved)}>Remove photo</AnimatedButton><small>PNG, JPEG, or WebP · up to 2 MB · saved as a 256 × 256 JPEG</small></div>{avatarError && <div className="form-alert" role="alert">{avatarError}</div>}</div><label className="profile-field"><span>Display name</span><input value={name} onChange={(event) => setName(event.target.value)} minLength={2} maxLength={80} required autoComplete="name" /></label><label className="profile-field"><span>Bio <small>Optional · 280 characters maximum</small></span><textarea value={bio} onChange={(event) => setBio(event.target.value)} maxLength={280} rows={3} aria-describedby="profile-bio-count" /></label><small id="profile-bio-count" className="profile-bio-count">{bio.length}/280</small><label className="profile-field"><span>Email address</span><input value={user.email} readOnly disabled autoComplete="email" /><small>Email changes are managed by your workspace administrator.</small></label><div className="profile-divider" /><div className="profile-form-heading"><KeyRound size={16} /><div><b>Change password</b><small>Leave these fields blank to keep your current password.</small></div></div><label className="profile-field"><span>Current password</span><input type="password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} autoComplete="current-password" /></label><div className="profile-password-grid"><label className="profile-field"><span>New password</span><input type="password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} minLength={newPassword ? 8 : undefined} autoComplete="new-password" /></label><label className="profile-field"><span>Confirm password</span><input type="password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} minLength={newPassword ? 8 : undefined} autoComplete="new-password" /></label></div>{error && <div className="form-alert" role="alert">{error}</div>}{saved && <div className="profile-saved" role="status"><Check size={15} /> Profile updated successfully.</div>}<ConsentCheckbox id="profile-privacy-consent" /><div className="profile-form-actions"><div><p className="overline">APPEARANCE</p><span>Use {theme === "dark" ? "light" : "dark"} mode</span></div><AnimatedButton type="button" variant="secondary" icon={theme === "dark" ? Sun : Moon} onClick={onToggleTheme}>{theme === "dark" ? "Switch to light" : "Switch to dark"}</AnimatedButton><AnimatedButton variant="primary" loading={busy} icon={Check} disabled={busy}>{busy ? "Saving…" : "Save changes"}</AnimatedButton></div></form>
    </div>
  </div>;
}

function WorkspaceToast({ id, message, onDismiss }: { id: number; message: string; onDismiss: (id: number) => void }) {
  useEffect(() => {
    const timer = window.setTimeout(() => onDismiss(id), 5000);
    return () => window.clearTimeout(timer);
  }, [id, onDismiss]);
  return <div className="toast-message"><Check size={16} /><span>{message}</span>
    <button type="button" className="icon-quiet" aria-label="Dismiss notification" onClick={() => onDismiss(id)}><X size={14} /></button>
  </div>;
}

function AppShell({ user, onSignOut, signingOut, theme, onToggleTheme, onUserUpdated }: { user: User; onSignOut: () => void; signingOut: boolean; theme: Theme; onToggleTheme: () => void; onUserUpdated: (user: User) => void }) {
  useWorkspaceMotion();
  const [view, setViewState] = useState<ViewId>(() => roleView(window.location.hash.slice(1) || user.portal?.default_view || "overview"));
  const setView = useCallback((nextView: ViewId) => {
    setViewState(nextView);
    const nextHash = `#${nextView}`;
    if (window.location.hash !== nextHash) window.history.pushState(null, "", nextHash);
  }, []);
  const [menuOpen, setMenuOpen] = useState(false);
  const mobileTrigger = useRef<HTMLButtonElement>(null);
  const drawerClose = useRef<HTMLButtonElement>(null);
  const workspaceMain = useRef<HTMLElement>(null);
  const drawerWasOpen = useRef(false);

  useEffect(() => {
    const mobile = window.matchMedia("(max-width: 700px)");
    const closeOnDesktop = () => { if (!mobile.matches) setMenuOpen(false); };
    mobile.addEventListener("change", closeOnDesktop);
    return () => mobile.removeEventListener("change", closeOnDesktop);
  }, []);

  useLayoutEffect(() => {
    const main = workspaceMain.current;
    if (!main) return;
    // Move focus outside the workspace before its current focused element becomes inert.
    if (menuOpen) drawerClose.current?.focus({ preventScroll: true });
    main.inert = menuOpen;
    if (!menuOpen && drawerWasOpen.current && mobileTrigger.current?.getClientRects().length) {
      mobileTrigger.current.focus({ preventScroll: true });
    }
    drawerWasOpen.current = menuOpen;
    if (menuOpen) {
      // Chromium can clear focus when an open follows a change to motion preferences.
      const recoverFocus = window.setTimeout(() => {
        if (document.activeElement === document.body) drawerClose.current?.focus({ preventScroll: true });
      }, 80);
      return () => window.clearTimeout(recoverFocus);
    }
  }, [menuOpen]);
  const [datasets, setDatasets] = useState<Dataset[]>([]);
  const [trashDatasets, setTrashDatasets] = useState<Dataset[]>([]);
  const [reports, setReports] = useState<Report[]>([]);
  const [insight, setInsight] = useState<Insight | null>(null);
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [knowledgeDocuments, setKnowledgeDocuments] = useState<KnowledgeDocument[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [queryResult, setQueryResult] = useState<QueryResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [actionBusy, setActionBusy] = useState(false);
  const [uploadMaxMb, setUploadMaxMb] = useState(64);
  const [uploadProgress, setUploadProgress] = useState<UploadProgress | null>(null);
  const [busyMember, setBusyMember] = useState("");
  const [toasts, setToasts] = useState<{ id: number; message: string }[]>([]);
  const toastId = useRef(0);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState("");
  const [error, setError] = useState("");
  const [inspect, setInspect] = useState<{ dataset: Dataset; profile: DatasetProfile } | null>(null);
  const [uploadReview, setUploadReview] = useState<UploadPreviewFile[] | null>(null);
  const [relationships, setRelationships] = useState<Relationship[]>([]);
  const [combineOpen, setCombineOpen] = useState(false);
  const [combineMode, setCombineMode] = useState("inner");
  const [leftId, setLeftId] = useState("");
  const [rightId, setRightId] = useState("");
  const [leftKey, setLeftKey] = useState("");
  const [rightKey, setRightKey] = useState("");
  const [combineName, setCombineName] = useState("enriched_data.csv");
  const [activeDatasetId, setActiveDatasetId] = useState("");
  const [monitoringRole, setMonitoringRole] = useState<Role>("admin");
  const [deletingIds, setDeletingIds] = useState<string[]>([]);
  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null);
  const [showTrash, setShowTrash] = useState(false);
  const nav = navItems[user.role].filter((item) => {
    const itemView = roleView(item.id);
    return (itemView === "profile" || !user.portal?.navigation || user.portal.navigation.includes(itemView)) && canView(user, itemView);
  });
  const priority = workspacePriorities[user.role];
  const primaryNav = useNavigationPill(view, sidebarCollapsed);
  const secondaryNav = useNavigationPill(view, sidebarCollapsed);
  nav.sort((a, b) => (priority.includes(a.id) ? priority.indexOf(a.id) : 10) - (priority.includes(b.id) ? priority.indexOf(b.id) : 10));
  const currentPage = nav.find((item) => item.id === view)?.label ?? "Overview";
  const currentLeft = datasets.find((dataset) => dataset.id === leftId);
  const currentRight = datasets.find((dataset) => dataset.id === rightId);

  useEffect(() => {
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setMenuOpen(false);
      setPendingDelete(null);
      setInspect(null);
      setUploadReview(null);
      setCombineOpen(false);
    };
    window.addEventListener("keydown", handleEscape);
    return () => window.removeEventListener("keydown", handleEscape);
  }, []);

  const notify = useCallback((message: string) => {
    const id = ++toastId.current;
    setToasts(current => [...current.slice(-3), { id, message }]);
  }, []);
  const dismissToast = useCallback((id: number) => setToasts(current => current.filter(item => item.id !== id)), []);

  const refresh = useCallback(async (datasetId = activeDatasetId, viewAsRole = monitoringRole) => {
    setLoading(true);
    setError("");
    let hasReadableDatasets = datasets.length > 0;
    let resolvedDatasetId = datasetId;
    try {
      const tasks: Promise<void>[] = [
        api<{ reports: Report[] }>("/api/reports").then((response) => setReports(response.reports)),
      ];
      if (can(user, "dataset:read")) {
        tasks.push(api<{ datasets: Dataset[] }>("/api/datasets").then(({ datasets: items }) => {
          hasReadableDatasets = items.length > 0;
          setDatasets(items);
          const next = datasetId && items.some((item) => item.id === datasetId) ? datasetId : items[0]?.id ?? "";
          resolvedDatasetId = next;
          setActiveDatasetId(next);
        }));
        tasks.push(optionalApi<{ relationships: Relationship[] }>("/api/datasets/relationships", { relationships: [] }).then(({ relationships: items }) => setRelationships(items)));
      }
      if (can(user, "users:manage")) tasks.push(api<{ users: TeamMember[] }>("/api/admin/users").then(({ users }) => setMembers(users)));
      if (can(user, "audit:read")) tasks.push(api<{ events: AuditEvent[] }>("/api/audit").then(({ events: items }) => setEvents(items)));
      if (can(user, "assistant:ask")) tasks.push(optionalApi<{ documents: KnowledgeDocument[] }>("/api/knowledge", { documents: [] }).then(({ documents }) => setKnowledgeDocuments(documents)));
      await Promise.all(tasks);
      await loadTrash();
      if (can(user, "dataset:read") && !hasReadableDatasets) {
        setInsight(null);
        setActiveDatasetId("");
        return;
      }
      const insightParams = new URLSearchParams();
      if (resolvedDatasetId && can(user, "dataset:read")) insightParams.set("dataset_id", resolvedDatasetId);
      if (user.role === "admin" && viewAsRole !== "admin") insightParams.set("view_as", viewAsRole);
      const query = insightParams.toString();
      const insightUrl = `/api/insights/role-view${query ? `?${query}` : ""}`;
      try {
        const result = await api<Insight>(insightUrl);
        setInsight(result);
        if (can(user, "dataset:read") && !resolvedDatasetId) setActiveDatasetId(result.dataset_id);
      } catch (reason) {
        if (reason instanceof ApiResponseError && reason.status === 404 && reason.code === "DATASET_NOT_FOUND") {
          setInsight(null);
          setActiveDatasetId("");
        } else {
          throw reason;
        }
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to load workspace data.");
    } finally {
      setLoading(false);
    }
  }, [activeDatasetId, monitoringRole, user]);

  useEffect(() => { void refresh(""); }, [user.id, user.role]);
  useEffect(() => {
    const handleRouteChange = () => setViewState(roleView(window.location.hash.slice(1) || user.portal?.default_view || "overview"));
    window.addEventListener("hashchange", handleRouteChange);
    window.addEventListener("popstate", handleRouteChange);
    return () => {
      window.removeEventListener("hashchange", handleRouteChange);
      window.removeEventListener("popstate", handleRouteChange);
    };
  }, [user.portal?.default_view]);
  useEffect(() => {
    if (!canView(user, view)) {
      setView(roleView(user.portal?.default_view ?? "overview"));
      setShowTrash(false);
    }
  }, [user, view]);
  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (!menuOpen && !document.querySelector('[role="dialog"]:not(.command-palette)')) {
          setPaletteQuery("");
          setPaletteOpen(open => !open);
        }
      }
    };
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, [menuOpen]);
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (menuOpen && event.key === "Tab") {
        const controls = [...(drawerClose.current?.closest("aside")?.querySelectorAll<HTMLElement>("button:not(:disabled), summary") ?? [])]
          .filter(control => control.getClientRects().length && getComputedStyle(control).visibility === "visible");
        const first = controls[0];
        const last = controls.at(-1);
        const edge = event.shiftKey ? first : last;
        if (edge && document.activeElement === edge) {
          event.preventDefault();
          (event.shiftKey ? last : first)?.focus();
        }
      }
      if (event.key !== "Escape") return;
      if (paletteOpen) setPaletteOpen(false);
      else if (uploadReview) setUploadReview(null);
      else if (pendingDelete) setPendingDelete(null);
      else if (inspect) setInspect(null);
      else if (combineOpen) setCombineOpen(false);
      else if (menuOpen) setMenuOpen(false);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [combineOpen, inspect, menuOpen, paletteOpen, pendingDelete, uploadReview]);

  const runAction = async (action: () => Promise<void>, success?: string) => {
    setActionBusy(true);
    setError("");
    try { await action(); if (success) notify(success); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "That action could not be completed."); }
    finally { setActionBusy(false); }
  };

  const generateReport = (status: "draft" | "published" = "published") => runAction(async () => {
    await api("/api/reports/generate", { method: "POST", body: JSON.stringify({ dataset_id: activeDatasetId || undefined, status }) });
    await refresh(activeDatasetId);
  }, status === "draft" ? "Report draft created." : "Verified report published.");

  const saveReportDraft = (report: Report, draft: { title: string; markdown: string }) => runAction(async () => {
    await api(`/api/reports/${encodeURIComponent(report.id)}`, { method: "PATCH", body: JSON.stringify(draft) });
    await refresh(activeDatasetId);
  }, "Report draft saved.");

  const publishReportDraft = (report: Report, draft: { title: string; markdown: string }) => runAction(async () => {
    await api(`/api/reports/${encodeURIComponent(report.id)}`, { method: "PATCH", body: JSON.stringify({ ...draft, status: "published" }) });
    await refresh(activeDatasetId);
  }, "Report published.");

  const setReportStatus = (report: Report, status: "published" | "archived") => runAction(async () => {
    await api(`/api/reports/${encodeURIComponent(report.id)}`, { method: "PATCH", body: JSON.stringify({ status }) });
    await refresh(activeDatasetId);
  }, status === "archived" ? "Report archived." : "Report restored.");

  const publishReportVersion = (report: Report) => runAction(async () => {
    await api(`/api/reports/${encodeURIComponent(report.id)}/versions`, { method: "POST", body: JSON.stringify({ title: report.title }) });
    await refresh(activeDatasetId);
  }, "New report version published.");

  const prepareUploads = (files: FileList | null) => {
    if (!files) return;
    const selectedFiles = Array.from(files);
    void runAction(async () => {
      try {
        const policy = await api<{ max_file_bytes: number; max_file_mb: number }>("/api/datasets/upload-policy");
        setUploadMaxMb(policy.max_file_mb);
        const tooLarge = selectedFiles.find((file) => file.size > policy.max_file_bytes);
        if (tooLarge) throw new Error(`${tooLarge.name} exceeds the ${policy.max_file_mb} MiB per-file limit.`);
        const previews: UploadPreviewFile[] = [];
        for (const file of selectedFiles) {
          const formData = new FormData();
          formData.append("file", file, file.name);
          setUploadProgress({ label: `Previewing ${file.name}`, percent: 0 });
          const preview = await uploadWithProgress<{ datasets: UploadPreviewTable[] }>("/api/datasets/upload?preview=1", formData, (percent) => {
            setUploadProgress({ label: `Previewing ${file.name}`, percent });
          });
          previews.push({ file, tables: preview.datasets });
        }
        setUploadReview(previews);
      } finally {
        setUploadProgress(null);
      }
    }, "Preview ready. Review the detected data before importing.");
  };

  const importUploads = (plans: UploadPlan[]) => void runAction(async () => {
    try {
      for (const plan of plans) {
        if (!plan.selectedTables.length) continue;
        const formData = new FormData();
        formData.append("file", plan.file, plan.file.name);
        formData.append("selected_sheets", JSON.stringify(plan.selectedTables));
        formData.append("type_overrides", JSON.stringify(plan.typeOverrides));
        setUploadProgress({ label: `Importing ${plan.file.name}`, percent: 0 });
        await uploadWithProgress("/api/datasets/upload", formData, (percent) => {
          setUploadProgress({ label: `Importing ${plan.file.name}`, percent });
        });
      }
      setUploadReview(null);
      await refresh("");
    } finally {
      setUploadProgress(null);
    }
  }, "Your data is ready to explore.");

    const addKnowledge = async (document: { title: string; source: string; content: string }) => {
      setActionBusy(true);
      setError("");
      try {
        await api("/api/knowledge", { method: "POST", body: JSON.stringify(document) });
        notify("Workspace knowledge added.");
        await refresh(activeDatasetId);
        return true;
      } catch (reason) {
        setError(reason instanceof Error ? reason.message : "Could not add workspace knowledge.");
        return false;
      } finally {
        setActionBusy(false);
      }
    };

    const deleteKnowledge = (id: string) => void runAction(async () => {
      await api(`/api/knowledge/${encodeURIComponent(id)}`, { method: "DELETE" });
      await refresh(activeDatasetId);
    }, "Workspace knowledge deleted.");

  const inspectDataset = (id: string) => void runAction(async () => {
    const response = await api<{ dataset: Dataset & { profile: DatasetProfile } }>(`/api/datasets/${id}`);
    setInspect({ dataset: response.dataset, profile: response.dataset.profile });
  });

  const autoCleanDataset = () => {
    if (!inspect) return;
    void runAction(async () => {
      const result = await api<{ removed_rows: number }>(`/api/datasets/${inspect.dataset.id}/clean`, { method: "POST" });
      const response = await api<{ dataset: Dataset & { profile: DatasetProfile } }>(`/api/datasets/${inspect.dataset.id}`);
      setInspect({ dataset: response.dataset, profile: response.dataset.profile });
      await refresh(activeDatasetId);
      notify(`Data cleaned. Removed ${result.removed_rows} duplicate rows.`);
    });
  };

  const loadTrash = useCallback(async () => {
    if (!can(user, "dataset:read")) return;
    try {
      const response = await api<{ datasets: Dataset[] }>("/api/datasets/trash");
      setTrashDatasets(response.datasets);
    } catch (reason) {
      setTrashDatasets([]);
      if (!(reason instanceof ApiResponseError && reason.status === 404)) {
        setError(reason instanceof Error ? reason.message : "Unable to load workspace trash.");
      }
    }
  }, [user]);

  const openDeleteConfirm = (id: string, name: string, fromTrash: boolean) => {
    setPendingDelete({ items: [{ id, name }], fromTrash });
  };

  const closeDeleteConfirm = () => setPendingDelete(null);

  const openBulkDeleteConfirm = (items: Pick<Dataset, "id" | "name">[]) => {
    setPendingDelete({ items, fromTrash: false });
  };

  const performDelete = (items: Pick<Dataset, "id" | "name">[], permanent: boolean, fromTrash: boolean) => {
    const hard = permanent || fromTrash;
    setPendingDelete(null);
    setDeletingIds(items.map(item => item.id));
    void runAction(async () => {
      const failures: string[] = [];
      for (const { id, name } of items) {
        try {
          if (fromTrash) {
            await api(`/api/datasets/trash/${encodeURIComponent(id)}`, { method: "DELETE" });
          } else {
            const url = `/api/datasets/${encodeURIComponent(id)}${permanent ? "?permanent=1" : ""}`;
            await api(url, { method: "DELETE" });
          }
        } catch (reason) {
          failures.push(`${name}: ${reason instanceof Error ? reason.message : "Request failed."}`);
        }
      }
      try {
        await refresh(activeDatasetId);
        await loadTrash();
      } finally {
        setDeletingIds([]);
      }
      if (failures.length) {
        const deletedCount = items.length - failures.length;
        const moreFailures = failures.length > 3 ? ` ${failures.length - 3} more failed.` : "";
        throw new Error(`${deletedCount} of ${items.length} datasets were deleted; ${failures.length} failed. ${failures.slice(0, 3).join(" ")}${moreFailures}`);
      }
    }, hard
      ? `${items.length} ${items.length === 1 ? "dataset" : "datasets"} permanently deleted.`
      : `${items.length} ${items.length === 1 ? "dataset" : "datasets"} moved to trash.`);
  };

  const restoreDataset = (id: string) => void runAction(async () => {
    await api(`/api/datasets/${encodeURIComponent(id)}/restore`, { method: "POST" });
    await refresh(activeDatasetId);
    await loadTrash();
  }, "Dataset restored from trash.");

  const openCombine = () => {
    if (datasets.length < 2) {
      setError("Add at least two datasets before combining them.");
      return;
    }
    const left = datasets[0];
    const right = datasets[1];
    setLeftId(left.id);
    setRightId(right.id);
    const candidate = relationships.find((relation) => relation.left_dataset_id === left.id && relation.right_dataset_id === right.id)
      ?? relationships.find((relation) => relation.left_dataset_id === right.id && relation.right_dataset_id === left.id);
    if (candidate) {
      const reversed = candidate.left_dataset_id === right.id;
      setLeftKey(reversed ? candidate.right_key : candidate.left_key);
      setRightKey(reversed ? candidate.left_key : candidate.right_key);
    } else {
      setLeftKey("");
      setRightKey("");
    }
    setCombineOpen(true);
  };

  const applyRelationship = (relation: Relationship) => {
    setLeftId(relation.left_dataset_id);
    setRightId(relation.right_dataset_id);
    setLeftKey(relation.left_key);
    setRightKey(relation.right_key);
  };

  const combineDatasets = (event: FormEvent) => {
    event.preventDefault();
    void runAction(async () => {
      await api("/api/datasets/combine", { method: "POST", body: JSON.stringify({ left_id: leftId, right_id: rightId, mode: combineMode, left_key: leftKey, right_key: rightKey, output_name: combineName }) });
      setCombineOpen(false);
      await refresh("");
    }, "Combined dataset created.");
  };

  const ask = (question: string, reporting?: ReportingRequest) => {
    const history = messages.filter((message) => !message.result && message.mode !== "postgres-question").slice(-6).map(({ role, text }) => ({ role, text: text.slice(0, 2000) }));
    setMessages((existing) => [...existing, { role: "user", text: question, mode: reporting ? "postgres-question" : undefined }]);
    setActionBusy(true);
    setError("");
    const request = reporting
      ? api<AssistantResult>("/api/assistant", { method: "POST", body: JSON.stringify({ question, ...reporting }) })
          .then((result): ChatMessage => ({ role: "assistant", text: result.executiveSummary, result }))
      : api<{ answer: string; mode: string; evidence_id: string; sources: ChatSource[] }>("/api/assistant/ask", { method: "POST", body: JSON.stringify({ question, dataset_id: activeDatasetId || undefined, history }) })
          .then((response): ChatMessage => ({ role: "assistant", text: response.answer, mode: response.mode, evidence: response.evidence_id, sources: response.sources }));
    void request
      .then((message) => setMessages((existing) => [...existing, message]))
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Assistant could not answer."))
      .finally(() => setActionBusy(false));
  };

  const updateRole = (id: string, role: Role) => {
    setBusyMember(id);
    void api(`/api/admin/users/${id}/role`, { method: "PATCH", body: JSON.stringify({ role }) })
      .then(() => { notify("Workspace role updated."); return refresh(activeDatasetId); })
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Could not update role."))
      .finally(() => setBusyMember(""));
  };

  const downloadReport = (report: Report) => {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([report.markdown], { type: "text/markdown;charset=utf-8" }));
    link.download = `${report.id}.md`;
    link.click();
    URL.revokeObjectURL(link.href);
  };

  const exportQuery = async () => {
    if (!queryResult) return false;
    try {
      const csv = await api<string>("/api/export/csv", { method: "POST", body: JSON.stringify({ columns: queryResult.columns, rows: queryResult.rows }) });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
      link.download = "atlasiq-query.csv";
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      notify("CSV prepared for download.");
      return true;
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Export failed.");
      return false;
    }
  };

  const runQuery = (query: string) => void runAction(async () => {
    const response = await api<{ result: QueryResult }>("/api/query/sql", { method: "POST", body: JSON.stringify({ sql: query }) });
    setQueryResult(response.result);
  });

  const content = (() => {
    if (!canView(user, view)) return <AccessDenied onBack={() => setView(roleView(user.portal?.default_view ?? "overview"))} />;
    if (loading && !insight) return <LoadingWorkspace />;
    if (view === "overview") return <><Overview user={user} insight={insight} reports={reports} datasets={datasets} members={members} events={events} monitorRole={monitoringRole} onSelectDataset={(id) => void refresh(id)} onMonitorRoleChange={(role) => { setMonitoringRole(role); void refresh(activeDatasetId, role); }} onGo={setView} onGenerate={generateReport} busy={actionBusy} />{user.role === "analyst" && <Assignments />}</>;
    if (view === "catalog" && showTrash) return <TrashView datasets={trashDatasets.filter(dataset => !deletingIds.includes(dataset.id))} user={user} onRestore={restoreDataset} onPurge={(id, name) => openDeleteConfirm(id, name, true)} onBack={() => setShowTrash(false)} busy={actionBusy} />;
    if (view === "catalog") return <Catalog datasets={datasets.filter(dataset => !deletingIds.includes(dataset.id))} user={user} onUpload={prepareUploads} onInspect={inspectDataset} onCombine={openCombine} onDelete={(id, name) => openDeleteConfirm(id, name, false)} onDeleteMany={openBulkDeleteConfirm} onOpenTrash={() => { void loadTrash(); setShowTrash(true); }} trashCount={trashDatasets.length} busy={actionBusy} uploadMaxMb={uploadMaxMb} uploadProgress={uploadProgress} />;
    if (view === "reports") return <ReportsView reports={reports} user={user} hasDatasets={datasets.length > 0} onGenerate={() => generateReport("published")} onGenerateDraft={() => generateReport("draft")} onSaveDraft={saveReportDraft} onPublishDraft={publishReportDraft} onSetStatus={setReportStatus} onPublishVersion={publishReportVersion} busy={actionBusy} onDownload={downloadReport} />;
    if (view === "assistant") return <Assistant role={user.role} messages={messages} onAsk={ask} busy={actionBusy} hasData={Boolean(insight)} datasetName={insight?.dataset_name} datasets={datasets} activeDatasetId={activeDatasetId} onSelectDataset={(id) => void refresh(id)} postgresAvailable={Boolean(user.postgres_assistant)} canUpload={can(user, "dataset:upload")} knowledgeDocuments={knowledgeDocuments} canManageKnowledge={can(user, "assistant:manage_knowledge")} onOpenCatalog={() => setView("catalog")} onAddKnowledge={addKnowledge} onDeleteKnowledge={deleteKnowledge} userName={user.name} onClear={() => setMessages([])} />;
    if (view === "profile") return <ProfileView user={user} theme={theme} onToggleTheme={onToggleTheme} onSaved={onUserUpdated} />;
    if (view === "sql" && can(user, "sql:execute")) return <QueryStudio datasets={datasets} result={queryResult} onRun={runQuery} onExport={exportQuery} busy={actionBusy} />;
    if (view === "team" && can(user, "users:manage")) return <><Team members={members} user={user} onRoleChange={updateRole} busy={busyMember} onNotify={notify} /><Assignments members={members} /></>;
    if (view === "audit" && can(user, "audit:read")) return <Audit events={events} />;
    return <Overview user={user} insight={insight} reports={reports} datasets={datasets} members={members} events={events} monitorRole={monitoringRole} onSelectDataset={(id) => void refresh(id)} onMonitorRoleChange={(role) => { setMonitoringRole(role); void refresh(activeDatasetId, role); }} onGo={setView} onGenerate={generateReport} busy={actionBusy} />;
  })();

  return <div className="app-frame" data-role={user.role} data-sidebar-collapsed={sidebarCollapsed} data-navigation-open={menuOpen}>
    <ChartPaint />
    <a tabIndex={menuOpen ? -1 : undefined} className="skip-link" href="#workspace-content" onClick={(event) => { event.preventDefault(); document.getElementById("workspace-content")?.focus(); }}>Skip to workspace</a>
    <aside id="workspace-navigation" aria-label="Workspace sidebar" className={`sidebar ${menuOpen ? "open" : ""}`}>
      <div className="sidebar-brand"><Brand /><button className="sidebar-toggle icon-quiet" type="button" aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"} aria-expanded={!sidebarCollapsed} onClick={() => setSidebarCollapsed(value => !value)}><Menu size={17} /></button><AnimatedButton ref={drawerClose} variant="ghost" icon={X} type="button" className="drawer-close" aria-label="Close navigation" onClick={() => setMenuOpen(false)} /></div>
      <div className="workspace-switch" role="status"><span className="workspace-avatar">{initials(user.workspace?.name ?? "AtlasIQ")}</span><span><b>{user.workspace?.name ?? "AtlasIQ workspace"}</b><small>Business account</small></span><ChevronDown size={14} /></div>
      <p className="nav-caption">{user.role === "admin" ? "WORKSPACE CONTROL" : user.role === "analyst" ? "ANALYSIS WORKBENCH" : "DECISION BRIEFING"}</p><nav ref={primaryNav} className="main-nav animated-nav" aria-label="Workspace navigation"><span className="nav-indicator" aria-hidden="true" />{nav.filter((item) => priority.includes(item.id)).map(({ id, label, icon: Icon }) => <button key={id} aria-label={label} title={label} className={view === id ? "active" : ""} aria-current={view === id ? "page" : undefined} onClick={() => { setView(roleView(id)); setShowTrash(false); setMenuOpen(false); }}><Icon size={17} strokeWidth={1.8} /><span>{label}</span>{id === "assistant" && <span className="nav-spark"><Sparkles size={12} /></span>}</button>)}</nav><details className="secondary-nav" open={priority.includes(view) ? undefined : true}><summary>More workspace tools <ChevronDown size={14} /></summary><nav ref={secondaryNav} className="main-nav animated-nav" aria-label="More workspace tools"><span className="nav-indicator" aria-hidden="true" />{nav.filter((item) => !priority.includes(item.id)).map(({ id, label, icon: Icon }) => <button key={id} aria-label={label} title={label} aria-current={view === id ? "page" : undefined} className={view === id ? "active" : ""} onClick={() => { setView(roleView(id)); setMenuOpen(false); }}><Icon size={17} /><span>{label}</span></button>)}</nav></details>
      <div className="sidebar-bottom"><button type="button" className="help-card" onClick={() => { setView(canView(user, "assistant") ? "assistant" : "reports"); setMenuOpen(false); }}><span className="help-icon"><CircleHelp size={16} /></span><span><b>Need a hand?</b><small>Open a guided workspace view</small></span><ArrowRight size={14} /></button><div className="sidebar-profile"><button type="button" className="profile-summary-button" onClick={() => { setView("profile"); setMenuOpen(false); }} aria-label="Open profile and preferences"><Avatar name={user.name} src={user.avatar_url ?? ""} className="profile-avatar" /><span className="profile-meta"><b>{user.name}</b><small>{roleLabels[user.role]}</small></span></button><button className="profile-menu" title="Sign out" onClick={onSignOut} disabled={signingOut} aria-busy={signingOut} aria-label={signingOut ? "Signing out" : "Sign out"}>{signingOut ? <span className="spinner dark" aria-hidden="true" /> : <LogOut size={16} />}</button></div></div>
    </aside>
    <div className="mobile-backdrop" aria-hidden="true" onClick={() => setMenuOpen(false)} />
    <main className="main-shell" ref={workspaceMain}>
      <header className="topbar">{(loading || actionBusy) && <div className="workspace-progress" aria-hidden="true" />}<div className="topbar-left"><button ref={mobileTrigger} className="mobile-menu" aria-expanded={menuOpen} aria-controls="workspace-navigation" onClick={() => setMenuOpen(true)} aria-label="Open navigation"><Menu size={19} /></button><button className="topbar-search palette-beacon" aria-label="Open command palette" aria-keyshortcuts="Control+K Meta+K" onClick={() => { setPaletteQuery(""); setPaletteOpen(true); }}><Search size={15} /><span className="topbar-search-path"><span>{user.workspace?.name ?? "Workspace"}</span><ChevronRight size={12} /><b key={currentPage} className="breadcrumb-current">{currentPage}</b></span><kbd>⌘K</kbd></button></div><div className="topbar-right"><ThemeToggle theme={theme} onToggle={onToggleTheme} /><span className="topbar-divider" /><span className="role-chip"><span className={`role-dot ${user.role}`} />{roleLabels[user.role]}</span><button className="notification-button" title="Open workspace activity" aria-label="Open workspace activity" onClick={() => setView(user.role === "admin" ? "audit" : "reports")}><Bell size={17} /><i /></button><button type="button" className="top-avatar-button" onClick={() => setView("profile")} aria-label="Open profile and preferences" title="Open profile and preferences"><Avatar name={user.name} src={user.avatar_url ?? ""} className="top-avatar" /><ChevronDown size={12} /></button></div></header>
      <div className="content-area" id="workspace-content" tabIndex={-1} aria-busy={loading}>{loading && insight && <div className="refresh-feedback" role="status"><span className="spinner dark" />Refreshing evidence...</div>}{error && <div className="global-error" role="alert"><CircleHelp size={16} /><span>{error}</span><button onClick={() => setError("")} aria-label="Dismiss"><X size={15} /></button></div>}{content}</div>
      <LegalFooter />
    </main>
    <div className="toast-stack" aria-live="polite">{toasts.map(toast => <WorkspaceToast key={toast.id} {...toast} onDismiss={dismissToast} />)}</div>
    {paletteOpen && <div className="modal-backdrop palette-backdrop" onClick={event => { if (event.target === event.currentTarget) setPaletteOpen(false); }}>
      <section className="surface-card command-palette" role="dialog" aria-modal="true" aria-labelledby="palette-title">
        <h2 id="palette-title">Go to a workspace view</h2>
        <form onKeyDown={event => {
          if (event.key === "Enter" && !event.nativeEvent.isComposing) {
            event.preventDefault();
            event.currentTarget.requestSubmit();
          }
        }} onSubmit={event => {
          event.preventDefault();
          const match = nav.find(item => item.label.toLowerCase().includes(paletteQuery.trim().toLowerCase()));
          if (match) { setView(roleView(match.id)); setShowTrash(false); setPaletteOpen(false); }
        }}>
          <SearchField label="Filter workspace views" placeholder="Search workspace views?" value={paletteQuery} onChange={setPaletteQuery} />
        </form>
        <div className="palette-results">
          {nav.filter(item => item.label.toLowerCase().includes(paletteQuery.trim().toLowerCase())).map(({ id, label, icon: Icon }) =>
            <AnimatedButton variant="secondary" type="button" key={id} onClick={() => { setView(roleView(id)); setShowTrash(false); setPaletteOpen(false); }}><Icon size={16} />{label}<ArrowRight size={14} /></AnimatedButton>)}
          {!nav.some(item => item.label.toLowerCase().includes(paletteQuery.trim().toLowerCase())) && <p role="status">No matching views.</p>}
        </div>
        <AnimatedButton variant="ghost" onClick={() => setPaletteOpen(false)}><X size={15} /> Close</AnimatedButton>
      </section>
    </div>}
    {pendingDelete && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) closeDeleteConfirm(); }}>
      <section className="surface-card detail-modal delete-confirm-modal" role="dialog" aria-modal="true" aria-labelledby="delete-confirm-title">
        <div className="modal-header"><div><p className="overline">CONFIRM DELETION</p><h2 id="delete-confirm-title">{pendingDelete.fromTrash ? "Delete permanently?" : pendingDelete.items.length === 1 ? `Delete “${pendingDelete.items[0].name}”?` : `Delete ${pendingDelete.items.length} datasets?`}</h2></div><button className="icon-quiet" onClick={closeDeleteConfirm} disabled={actionBusy} aria-label="Close"><X size={18} /></button></div>
        <div className="delete-confirm-body">
          <p>{pendingDelete.fromTrash
            ? <>{pendingDelete.items.length === 1 ? <>“<b>{pendingDelete.items[0].name}</b>”</> : <><b>{pendingDelete.items.length} datasets</b></>} will be removed from trash forever. This action cannot be undone.</>
            : <>Choose how to remove {pendingDelete.items.length === 1 ? <b>{pendingDelete.items[0].name}</b> : <b>{pendingDelete.items.length} selected datasets</b>} from this workspace.</>}</p>
          {pendingDelete.items.length > 1 && <ul className="delete-confirm-items">{pendingDelete.items.slice(0, 5).map((item) => <li key={item.id}>{item.name}</li>)}{pendingDelete.items.length > 5 && <li>and {pendingDelete.items.length - 5} more</li>}</ul>}
          {!pendingDelete.fromTrash && <p className="delete-confirm-hint"><Trash2 size={14} /><span><b>Move to trash</b> keeps the data restorable from Trash. <b>Delete permanently</b> removes it immediately — this cannot be undone.</span></p>}
        </div>
        <div className="delete-confirm-actions">
          <AnimatedButton variant="ghost" onClick={closeDeleteConfirm} disabled={actionBusy}><X size={15} /> Cancel</AnimatedButton>
          {!pendingDelete.fromTrash && <AnimatedButton variant="secondary" onClick={() => performDelete(pendingDelete.items, false, false)} disabled={actionBusy}><Trash2 size={15} /> Move to trash</AnimatedButton>}
          <AnimatedButton variant="danger" icon={Trash2} loading={actionBusy} onClick={() => performDelete(pendingDelete.items, true, pendingDelete.fromTrash)} disabled={actionBusy}>Delete permanently</AnimatedButton>
        </div>
      </section>
    </div>}
    {uploadReview && <UploadReview items={uploadReview} busy={actionBusy} onCancel={() => setUploadReview(null)} onImport={importUploads} uploadProgress={uploadProgress} />}
    {inspect && <div className="modal-backdrop drawer-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setInspect(null); }}>
      <section className="surface-card detail-modal analysis-modal inspection-drawer" role="dialog" aria-modal="true" aria-labelledby="detail-title">
        <div className="modal-header"><div><p className="overline">DATA PROFILE</p><h2 id="detail-title">{inspect.dataset.name}</h2><p className="page-lede">{inspect.profile.archetype ?? "Cross-Sectional / Tabular"}</p></div><button className="icon-quiet" onClick={() => setInspect(null)} aria-label="Close"><X size={18} /></button></div>
        <div className="profile-stats"><div><b>{fmt.format(inspect.dataset.row_count)}</b><small>Records</small></div><div><b>{inspect.dataset.quality_score.overall}%</b><small>Quality score</small></div><div><b>{inspect.dataset.column_count}</b><small>Fields</small></div><div><b>{fmt.format(inspect.profile.duplicate_rows ?? 0)}</b><small>Duplicate rows</small></div></div>
        {!!inspect.profile.recommendations?.length && <div className="profile-recommendations"><b>Suggested analysis</b><div>{inspect.profile.recommendations.map((recommendation) => <span key={recommendation}>{recommendation.replace(/-/g, " ")}</span>)}</div></div>}
        <div className="table-scroll"><table><thead><tr><th>Field</th><th>Detected type</th><th>Missing</th><th>Unique</th><th>Outliers</th></tr></thead><tbody>{inspect.profile.columns.map((column) => <tr key={column.name}><td>{column.name}</td><td>{column.semantic_type ?? column.type}{column.subtype ? ` · ${column.subtype}` : ""}</td><td>{column.null_pct}%</td><td>{fmt.format(column.distinct_count)}</td><td>{column.outlier_count ?? "—"}</td></tr>)}</tbody></table></div>
        {can(user, "dataset:upload") && <AnimatedButton variant="primary" className="full-button" onClick={autoCleanDataset} loading={actionBusy} icon={Settings2}>{actionBusy ? "Cleaning…" : "Auto-clean & normalize"}</AnimatedButton>}
        <Suspense fallback={<div className="loading-label" role="status"><span className="spinner dark" />Loading the analysis workbench…</div>}>
          <EnterpriseAnalysis key={`${inspect.dataset.id}:${inspect.dataset.sha256 ?? inspect.dataset.row_count}`} datasetId={inspect.dataset.id} revision={inspect.dataset.sha256} request={api} />
        </Suspense>
      </section>
    </div>}
    {combineOpen && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setCombineOpen(false); }}><section className="surface-card detail-modal combine-modal" role="dialog" aria-modal="true" aria-labelledby="combine-title"><div className="modal-header"><div><p className="overline">DATA PREPARATION</p><h2 id="combine-title">Combine datasets</h2></div><button className="icon-quiet" onClick={() => setCombineOpen(false)} aria-label="Close"><X size={18} /></button></div><form className="combine-form" onSubmit={combineDatasets}>{relationships.length > 0 && <div className="relation-suggestions"><b>Detected join candidates</b>{relationships.slice(0, 5).map((relation) => <button type="button" className="relation-suggestion" key={`${relation.left_dataset_id}:${relation.left_key}:${relation.right_dataset_id}:${relation.right_key}`} onClick={() => applyRelationship(relation)}><span><b>{relation.left_dataset_name}.{relation.left_key}</b><small>↔ {relation.right_dataset_name}.{relation.right_key}</small></span><i>{relation.overlap_pct}% overlap</i></button>)}</div>}<label>First dataset<select value={leftId} onChange={(event) => { setLeftId(event.target.value); setLeftKey(""); }}>{datasets.map((dataset) => <option key={dataset.id} value={dataset.id}>{dataset.name}</option>)}</select></label><label>Second dataset<select value={rightId} onChange={(event) => { setRightId(event.target.value); setRightKey(""); }}>{datasets.map((dataset) => <option key={dataset.id} value={dataset.id}>{dataset.name}</option>)}</select></label><label>How should records be combined?<select value={combineMode} onChange={(event) => setCombineMode(event.target.value)}><option value="inner">Match rows (inner join)</option><option value="left">Keep all from first (left join)</option><option value="union">Append rows (union)</option></select></label>{combineMode !== "union" && <div className="key-pair"><label>First join field<select required value={leftKey} onChange={(event) => setLeftKey(event.target.value)}><option value="">Choose field</option>{(currentLeft?.columns ?? []).map((column) => <option key={column}>{column}</option>)}</select></label><span>=</span><label>Second join field<select required value={rightKey} onChange={(event) => setRightKey(event.target.value)}><option value="">Choose field</option>{(currentRight?.columns ?? []).map((column) => <option key={column}>{column}</option>)}</select></label></div>}<label>New dataset name<input value={combineName} onChange={(event) => setCombineName(event.target.value)} required /></label><AnimatedButton variant="primary" className="full-button" loading={actionBusy} icon={Settings2}>{actionBusy ? "Combining?" : "Create combined dataset"}</AnimatedButton></form></section></div>}
  </div>;
}

function WelcomeTransition({ user, isNew }: { user: User; isNew: boolean }) {
  return <main className="welcome-transition" role="status" aria-live="polite"><div className="welcome-transition-card"><span className="welcome-mark"><Brand /></span><span className="welcome-check"><Check size={16} /></span><p className="overline">{isNew ? "YOUR WORKSPACE IS READY" : "SECURE SESSION ESTABLISHED"}</p><h1>{isNew ? "Welcome to AtlasIQ" : "Welcome back"},<br />{user.name || user.email.split("@")[0]}.</h1><p>{isNew ? "Your team’s decision workspace is ready." : "Getting your workspace ready."}</p><div className="welcome-progress"><span /></div></div></main>;
}

function App() {
  const [theme, setTheme] = useState<Theme>(() => window.localStorage.getItem("atlasiq-theme") === "dark" ? "dark" : "light");
  const [user, setUser] = useState<User | null>(null);
  const [checking, setChecking] = useState(true);
  const [fatalError, setFatalError] = useState("");
  const [welcome, setWelcome] = useState<{ user: User; isNew: boolean } | null>(null);
  const [signedOut, setSignedOut] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", getComputedStyle(document.documentElement).getPropertyValue("--canvas").trim());
    window.localStorage.setItem("atlasiq-theme", theme);
  }, [theme]);

  useEffect(() => {
    if (new URLSearchParams(window.location.search).has("invite")) {
      setChecking(false);
      return;
    }
    api<{ user: User }>("/api/auth/me")
      .then(({ user: current }) => setUser(current))
      .catch(() => setUser(null))
      .finally(() => setChecking(false));
  }, []);

  useEffect(() => {
    if (!welcome) return;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = window.setTimeout(() => {
      setUser(welcome.user);
      setWelcome(null);
    }, reducedMotion ? 0 : 240);
    return () => window.clearTimeout(timer);
  }, [welcome]);

  useEffect(() => {
    if (!signedOut) return;
    const timer = window.setTimeout(() => setSignedOut(false), 3600);
    return () => window.clearTimeout(timer);
  }, [signedOut]);

  const completeAuth = (nextUser: User, isNew: boolean) => {
    setSignedOut(false);
    setWelcome({ user: nextUser, isNew });
  };

  const legalPath = window.location.pathname;
  if (legalPath in LEGAL_PAGES) return <LegalPage path={legalPath} />;

  const signOut = async () => {
    setSigningOut(true);
    try { await api("/api/auth/logout", { method: "POST" }); setUser(null); setSignedOut(true); }
    catch (reason) { setFatalError(reason instanceof Error ? reason.message : "Could not sign out."); }
    finally { setSigningOut(false); }
  };

  if (checking) return <div className="boot-screen" role="status" aria-label="Checking your session"><Brand /><span className="spinner dark" /></div>;
  if (welcome) return <WelcomeTransition user={welcome.user} isNew={welcome.isNew} />;
  return <>{fatalError && <div className="fatal-alert" role="alert">{fatalError}<button onClick={() => setFatalError("")}><X size={15} /></button></div>}{user ? <AppShell user={user} onSignOut={() => void signOut()} signingOut={signingOut} theme={theme} onToggleTheme={() => setTheme((current) => current === "dark" ? "light" : "dark")} onUserUpdated={setUser} /> : <AuthScreen onLogin={completeAuth} signedOut={signedOut} theme={theme} onToggleTheme={() => setTheme((current) => current === "dark" ? "light" : "dark")} />}</>;
}

import { createRoot } from "react-dom/client";
createRoot(document.getElementById("root")!).render(<App />);
