"use client";

import { useState } from "react";
import { AuthGate } from "@/components/auth-gate";
import { api, useApi } from "@/lib/api";

export default function UsersPage() {
  return <AuthGate><UsersAccess /></AuthGate>;
}

function UsersAccess() {
  const { data, refresh } = useApi<any>("/api/users");
  const { data: tokensData, refresh: refreshTokens } = useApi<any>("/api/tokens");
  const [inviting, setInviting] = useState(false);
  const [form, setForm] = useState({ email: "", name: "", password: "", role: "editor" });
  const [tokenForm, setTokenForm] = useState({ name: "mcp token", scopes: ["read"] as string[] });
  const [createdToken, setCreatedToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function invite() {
    setError(null);
    try {
      await api("/api/users", { method: "POST", body: JSON.stringify(form) });
      setInviting(false);
      refresh();
    } catch (e: any) { setError(e.message); }
  }

  async function createToken() {
    setError(null);
    try {
      const res = await api("/api/tokens", { method: "POST", body: JSON.stringify(tokenForm) });
      setCreatedToken(res.token);
      refreshTokens();
    } catch (e: any) { setError(e.message); }
  }

  const users = data?.users || [];
  const tokens = tokensData?.tokens || [];

  return (
    <main className="max-w-4xl mx-auto px-6 py-10">
      <h1 className="t-heading-lg">Users & access</h1>
      <p className="t-body-md text-[#8a8781] mt-1">owner · admin · editor · viewer — roles from day one.</p>

      <section className="mt-8">
        <div className="flex items-center justify-between">
          <h2 className="t-heading-md">Team</h2>
          <button className="btn-primary" onClick={() => setInviting(a => !a)}>+ Invite user</button>
        </div>
        {inviting && (
          <div className="card p-5 mt-4 grid sm:grid-cols-2 gap-4">
            <input className="field" placeholder="email" value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} />
            <input className="field" placeholder="name" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} />
            <input className="field" type="password" placeholder="password (12+ chars)" value={form.password} onChange={e => setForm({ ...form, password: e.target.value })} />
            <select className="field" value={form.role} onChange={e => setForm({ ...form, role: e.target.value })}>
              {["admin", "editor", "viewer"].map(r => <option key={r}>{r}</option>)}
            </select>
            {error && <p className="text-[13px] text-[#ff6b5e] sm:col-span-2">{error}</p>}
            <div className="sm:col-span-2"><button className="btn-secondary" onClick={invite}>Create user</button></div>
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
        <h2 className="t-heading-md">API tokens</h2>
        <p className="t-caption mt-1">Scoped tokens for MCP / CLI. Hashed at rest; shown once.</p>
        <div className="card p-5 mt-4 flex flex-col gap-4">
          <div className="flex gap-3 flex-wrap">
            <input className="field max-w-64" value={tokenForm.name} onChange={e => setTokenForm({ ...tokenForm, name: e.target.value })} />
            {["read", "write", "publish"].map(s => (
              <label key={s} className="flex items-center gap-2 t-body-md text-[#d9d9d9]">
                <input type="checkbox" checked={tokenForm.scopes.includes(s)}
                  onChange={e => setTokenForm({
                    ...tokenForm,
                    scopes: e.target.checked ? [...tokenForm.scopes, s] : tokenForm.scopes.filter(x => x !== s)
                  })} />
                {s}
              </label>
            ))}
            <button className="btn-secondary" onClick={createToken}>Create token</button>
          </div>
          {createdToken && (
            <div className="tile p-4">
              <p className="t-caption">store this now — it is never shown again:</p>
              <p className="mono text-[#ccff00] break-all mt-1">{createdToken}</p>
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
                    <button className="btn-ghost" onClick={async () => { await api(`/api/tokens/${t.id}`, { method: "DELETE" }); refreshTokens(); }}>
                      revoke
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </main>
  );
}
