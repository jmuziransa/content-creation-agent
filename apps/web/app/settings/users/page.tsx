"use client";

import { useState } from "react";
import { api, useApi } from "@/lib/api";
import { useCopy } from "@/components/states";

// Users & access (admin). QA round 2: creating a user closes the form,
// confirms with a toast and resets it; accounts can be created with a
// temporary invite link (the invitee sets their own password at
// /login?invite=TOKEN) instead of the admin typing one; and a permission
// matrix documents what each role can actually do.

export default function UsersPage() {
  return <UsersAccess />;
}

const EMPTY_FORM = { email: "", name: "", password: "", role: "editor" };

function UsersAccess() {
  const { data, refresh } = useApi<any>("/api/users");
  const { data: tokensData, refresh: refreshTokens } = useApi<any>("/api/tokens");
  const [inviting, setInviting] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  // 'password' — admin sets it; 'invite' — a one-time link is returned
  const [inviteMode, setInviteMode] = useState<"password" | "invite">("invite");
  const [inviteLink, setInviteLink] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [tokenForm, setTokenForm] = useState({ name: "mcp token", scopes: ["read"] as string[] });
  const [createdToken, setCreatedToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // double-click guards: a second click during the request used to mint a
  // duplicate user / token — the buttons never disabled in flight
  const [inviteBusy, setInviteBusy] = useState(false);
  const [tokenBusy, setTokenBusy] = useState(false);
  const { copy, copied } = useCopy();

  function showToast(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(null), 5000);
  }

  async function invite() {
    setInviteBusy(true);
    setError(null);
    try {
      if (inviteMode === "invite") {
        const res = await api("/api/users", { method: "POST", body: JSON.stringify({ email: form.email, name: form.name, role: form.role, mode: "invite" }) });
        // the invitee opens this and sets their own password on first use
        setInviteLink(`${window.location.origin}/login?invite=${res.inviteToken}`);
        showToast(`Invite created for ${form.email} — share the link below.`);
      } else {
        await api("/api/users", { method: "POST", body: JSON.stringify(form) });
        showToast(`User ${form.email} created.`);
      }
      // QA round 2: auto-close, reset and show the new row immediately
      setInviting(false);
      setForm(EMPTY_FORM);
      refresh();
    } catch (e: any) { setError(e.message); }
    finally { setInviteBusy(false); }
  }

  async function createToken() {
    setTokenBusy(true);
    setError(null);
    try {
      const res = await api("/api/tokens", { method: "POST", body: JSON.stringify(tokenForm) });
      setCreatedToken(res.token);
      refreshTokens();
    } catch (e: any) { setError(e.message); }
    finally { setTokenBusy(false); }
  }

  const users = data?.users || [];
  const tokens = tokensData?.tokens || [];

  return (
    <div>
      <h2 className="t-heading-md">Users & access</h2>
      <p className="t-body-md text-ink-subdued mt-1">owner · admin · editor · viewer — roles from day one.</p>

      {toast && (
        <div className="card p-4 mt-4 border-ok flex items-center gap-3">
          <span className="chip chip-ok">✓</span>
          <span className="t-body-md text-on-canvas-subdued">{toast}</span>
        </div>
      )}

      <section className="mt-8">
        <div className="flex items-center justify-between">
          <h2 className="t-heading-md">Team</h2>
          <button className="btn-primary" onClick={() => { setInviting(a => !a); setInviteLink(null); setError(null); }}>+ Invite user</button>
        </div>

        {inviting && (
          <div className="card p-5 mt-4">
            <div className="flex items-center gap-2 mb-4">
              {(["invite", "password"] as const).map(m => (
                <button key={m}
                  className={`chip cursor-pointer ${inviteMode === m ? "chip-ok" : ""}`}
                  onClick={() => { setInviteMode(m); setError(null); }}>
                  {m === "invite" ? "Invite link (they set a password)" : "Set a password now"}
                </button>
              ))}
            </div>
            <div className="grid sm:grid-cols-2 gap-4">
              <input className="field" placeholder="email" value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} />
              <input className="field" placeholder="name" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} />
              {inviteMode === "password" && (
                <input className="field" type="password" placeholder="password (12+ chars)" value={form.password} onChange={e => setForm({ ...form, password: e.target.value })} />
              )}
              <select className="field" value={form.role} onChange={e => setForm({ ...form, role: e.target.value })}>
                {["admin", "editor", "viewer"].map(r => <option key={r}>{r}</option>)}
              </select>
            </div>
            {error && <p role="alert" className="text-[13px] text-error mt-3">{error}</p>}
            <div className="flex gap-3 mt-4">
              <button className="btn-secondary" disabled={inviteBusy} onClick={invite}>
                {inviteBusy ? "Creating…" : `Create ${inviteMode === "invite" ? "invite" : "user"}`}
              </button>
              <button className="btn-ghost" onClick={() => setInviting(false)}>Cancel</button>
            </div>
          </div>
        )}

        {inviteLink && (
          <div className="card p-5 mt-4 border-ok">
            <p className="t-caption">one-time invite link — the new teammate opens it and sets their own password:</p>
            <div className="flex flex-wrap items-center gap-3 mt-2">
              <code className="mono text-[12px] text-primary break-all flex-1 min-w-[240px]">{inviteLink}</code>
              {/* useCopy: navigator.clipboard is undefined on plain-http
                  LAN origins — the old optional chain made this a silent
                  no-op that looked like a copied link */}
              <button className="btn-ghost" onClick={() => copy(inviteLink)}>{copied || "Copy link"}</button>
            </div>
            <p className="t-caption text-ink-subdued mt-2">It expires after 7 days and stops working once used (or when the password is reset by an admin).</p>
          </div>
        )}

        <table className="tbl mt-4">
          <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Joined</th></tr></thead>
          <tbody>
            {users.map((u: any) => (
              <tr key={u.id}>
                <td className="text-white">{u.name}</td>
                <td>{u.email}</td>
                <td><span className={`chip ${u.role === "owner" ? "chip-lime" : ""}`}>{u.role}</span></td>
                <td className="t-caption">{new Date(u.created_at).toLocaleDateString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="mt-12">
        <h2 className="t-heading-md">Roles & permissions</h2>
        <p className="t-caption mt-1">What each role can do — the checks are enforced server-side per route.</p>
        <div className="card p-0 mt-4 overflow-x-auto">
          <table className="tbl">
            <thead><tr><th>Action</th><th>Owner</th><th>Admin</th><th>Editor</th><th>Viewer</th></tr></thead>
            <tbody>
              {[
                ["View dashboards, analytics, notifications", "✓", "✓", "✓", "✓"],
                ["Generate videos, approve / reject reviews", "✓", "✓", "✓", ""],
                ["Edit channels, formats, platform accounts", "✓", "✓", "✓", ""],
                ["Create / edit prompts, activate versions", "✓", "✓", "✓", ""],
                ["Manage users, roles, API tokens", "✓", "✓", "", ""],
                ["Manage providers & secrets, audit log, settings", "✓", "✓", "", ""],
                ["Delete channels, wipe studio data", "✓", "", "", ""]
              ].map(([label, o, a, e, v]) => (
                <tr key={String(label)}>
                  <td className="text-white">{label}</td>
                  {[o, a, e, v].map((cell, i) => (
                    <td key={i} className={cell ? "text-ok" : "text-hairline-warm"}>{cell ? "✓" : "—"}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="mt-12">
        <h2 className="t-heading-md">API tokens</h2>
        <p className="t-caption mt-1">Scoped tokens for MCP / CLI. Hashed at rest; shown once.</p>
        <div className="card p-5 mt-4 flex flex-col gap-4">
          <div className="flex gap-3 flex-wrap">
            <input className="field max-w-64" value={tokenForm.name} onChange={e => setTokenForm({ ...tokenForm, name: e.target.value })} />
            {["read", "write", "publish"].map(s => (
              <label key={s} className="flex items-center gap-2 t-body-md text-on-canvas-subdued">
                <input type="checkbox" checked={tokenForm.scopes.includes(s)}
                  onChange={e => setTokenForm({
                    ...tokenForm,
                    scopes: e.target.checked ? [...tokenForm.scopes, s] : tokenForm.scopes.filter(x => x !== s)
                  })} />
                {s}
              </label>
            ))}
            <button className="btn-secondary" disabled={tokenBusy} onClick={createToken}>
              {tokenBusy ? "Creating…" : "Create token"}
            </button>
          </div>
          {createdToken && (
            <div className="tile p-4">
              <p className="t-caption">store this now — it is never shown again:</p>
              <p className="mono text-primary break-all mt-1">{createdToken}</p>
            </div>
          )}
        </div>
        {tokens.length > 0 && (
          <table className="tbl mt-4">
            <thead><tr><th>Name</th><th>Hint</th><th>Scopes</th><th>Last used</th><th></th></tr></thead>
            <tbody>
              {tokens.map((t: any) => (
                <tr key={t.id}>
                  <td className="text-white">{t.name}</td>
                  <td className="mono">…{t.token_hint}</td>
                  <td><span className="chip">{JSON.parse(t.scopes || "[]").join(" · ")}</span></td>
                  <td className="t-caption">{t.last_used_at ? new Date(t.last_used_at).toLocaleString() : "never"}</td>
                  <td>
                    <button className="btn-ghost" onClick={async () => {
                      // a failed revoke (network, role revoked) used to
                      // reject with no handler while the row looked gone
                      try {
                        await api(`/api/tokens/${t.id}`, { method: "DELETE" });
                        refreshTokens();
                      } catch (e: any) { setError(e.message); }
                    }}>
                      revoke
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
