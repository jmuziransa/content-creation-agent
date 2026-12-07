"use client";

import { AuthGate } from "@/components/auth-gate";
import { useApi, fmtDateTime } from "@/lib/api";

export default function AuditPage() {
  return <AuthGate><Audit /></AuthGate>;
}

function Audit() {
  const { data } = useApi<any>("/api/audit");
  const entries = data?.entries || [];

  return (
    <main className="max-w-5xl mx-auto px-6 py-10">
      <h1 className="t-heading-lg">Audit log</h1>
      <p className="t-body-md text-[#8a8781] mt-1">Who changed what — channels, modes, providers, approvals, publishes, users.</p>
      {entries.length === 0 ? (
        <p className="t-caption mt-6">No audit entries yet — they appear as the studio is used.</p>
      ) : (
        <table className="tbl mt-6">
          <thead><tr><th>When</th><th>Who</th><th>Action</th><th>Target</th><th>Detail</th></tr></thead>
          <tbody>
            {entries.map((e: any) => (
              <tr key={e.id}>
                <td className="t-caption">{fmtDateTime(e.created_at)}</td>
                <td className="text-white">{e.user_email || "system"}</td>
                <td><span className="chip">{e.action}</span></td>
                <td className="mono t-caption">{e.target_type}:{(e.target_id || "").slice(0, 14)}</td>
                <td className="t-caption max-w-64 truncate">{JSON.stringify(e.detail || {}).slice(0, 90)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </main>
  );
}
