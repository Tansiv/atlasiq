type WorkspaceRole = "admin" | "analyst" | "stakeholder";

export const workspacePriorities: Record<WorkspaceRole, string[]> = {
  admin: ["overview", "team", "audit"],
  analyst: ["overview", "catalog", "sql"],
  stakeholder: ["overview", "reports", "assistant"],
};

export function reportAuthorCounts(reports: readonly { author_role: WorkspaceRole }[]) {
  return (["admin", "analyst", "stakeholder"] as const).map((role) => ({
    role,
    value: reports.filter((report) => report.author_role === role).length,
  }));
}
