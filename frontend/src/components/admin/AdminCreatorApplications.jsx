// done by freebuff — Applications tab: pending creator applications with Approve / Reject
import React from "react";

const fmtDate = (iso) => {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
};

const SOCIAL_FIELDS = [
  ["youtube", "YouTube"],
  ["instagram", "Instagram"],
  ["tiktok", "TikTok"],
  ["twitter", "Twitter/X"],
  ["linkedin", "LinkedIn"],
  ["website", "Website"],
];

const socialHref = (value) => {
  const v = String(value || "").trim();
  if (!v) return "";
  return /^https?:\/\//i.test(v) ? v : `https://${v}`;
};

export const AdminCreatorApplications = ({
  applications = [],
  actionBusyId,
  handleApplicationDecision,
}) => {
  return (
    <div className="space-y-5">
      <div className="cp-card p-5" data-testid="creator-applications-section">
        <div className="mb-4">
          <h2 className="text-[20px] font-bold leading-[1.4] text-[var(--text)]">
            Creator applications
          </h2>
          <p className="text-[13px] text-[var(--muted)] mt-0.5">
            Pending applications from the Apply as Creator form.
          </p>
        </div>

        {applications.length === 0 ? (
          <p className="text-[13px] text-[var(--muted)] py-10 text-center">
            No pending applications.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse" data-testid="creator-applications-table">
              <thead>
                <tr className="border-b border-[var(--border)] text-[12px] font-medium text-[var(--muted)]">
                  <th className="pb-3 pr-3 font-medium">Name</th>
                  <th className="pb-3 pr-3 font-medium">Email</th>
                  <th className="pb-3 pr-3 font-medium">Niche</th>
                  <th className="pb-3 pr-3 font-medium">Social links</th>
                  <th className="pb-3 pr-3 font-medium">Date</th>
                  <th className="pb-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody>
                {applications.map((app) => {
                  const appId = app.application_id;
                  const links = SOCIAL_FIELDS.filter(([key]) => app[key] && String(app[key]).trim());
                  const busy = actionBusyId === appId;
                  return (
                    <tr
                      key={appId}
                      className="border-b border-[var(--border)] last:border-0 hover:bg-[var(--nav-hover)] transition-colors align-top"
                      data-testid={`creator-application-row-${appId}`}
                    >
                      <td className="py-3.5 pr-3 text-[13.5px] font-semibold text-[var(--text)] whitespace-nowrap">
                        {app.name || "—"}
                      </td>
                      <td className="py-3.5 pr-3 text-[13px] text-[var(--text)] break-all min-w-[180px]">
                        {app.email || "—"}
                      </td>
                      <td className="py-3.5 pr-3 text-[13px] text-[var(--text)] whitespace-nowrap">
                        {app.content_type || "—"}
                      </td>
                      <td className="py-3.5 pr-3 text-[12.5px] min-w-[180px] max-w-[260px]">
                        {links.length === 0 ? (
                          <span className="text-[var(--muted)]">—</span>
                        ) : (
                          <div className="flex flex-col gap-0.5">
                            {links.map(([key, label]) => (
                              <a
                                key={key}
                                href={socialHref(app[key])}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-[var(--accent)] hover:underline truncate"
                                title={app[key]}
                              >
                                {label}
                              </a>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 pr-3 text-[12.5px] text-[var(--muted)] whitespace-nowrap">
                        {fmtDate(app.created_at)}
                      </td>
                      <td className="py-3.5 text-right shrink-0">
                        <div className="flex gap-2 justify-end">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleApplicationDecision(appId, "APPROVED")}
                            className="h-8 px-3 rounded-[9px] text-[12px] font-medium transition-opacity hover:opacity-90 disabled:opacity-40 whitespace-nowrap"
                            style={{ background: "var(--accent)", color: "var(--on-accent)" }}
                            data-testid={`approve-application-btn-${appId}`}
                          >
                            {busy ? "..." : "Approve"}
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleApplicationDecision(appId, "REJECTED")}
                            className="h-8 px-3 rounded-[9px] text-[12px] font-medium border border-red-500/40 bg-red-500/10 text-red-400 hover:bg-red-500/20 disabled:opacity-40 whitespace-nowrap"
                            data-testid={`reject-application-btn-${appId}`}
                          >
                            Reject
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

export default AdminCreatorApplications;
