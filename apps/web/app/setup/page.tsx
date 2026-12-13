"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api, setCsrf } from "@/lib/api";

export default function SetupPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api("/api/auth/me").then(me => {
      if (!me.setupRequired) router.replace(me.user ? "/overview" : "/login");
    }).catch(() => {});
  }, [router]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api("/api/auth/setup", {
        method: "POST",
        body: JSON.stringify({ name, email, password })
      });
      setCsrf(res.csrfToken);
      router.replace("/overview");
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="min-h-screen grid place-items-center bg-canvas text-white px-4">
      <div className="w-full max-w-sm">
        <div className="flex items-center gap-3 justify-center mb-10">
          <span className="grid place-items-center w-10 h-10 rounded-[12px] bg-primary text-canvas font-bold">C</span>
          <span className="t-heading-md">Content Creation Agent</span>
        </div>
        <form onSubmit={submit} className="card p-7 flex flex-col gap-4">
          <h1 className="t-heading-md">Create the studio owner</h1>
          <p className="t-caption -mt-2">First boot: this account owns the studio (role: owner).</p>
          <label className="flex flex-col gap-1.5">
            <span className="t-caption">Your name</span>
            <input className="field" required minLength={2} value={name} onChange={e => setName(e.target.value)} placeholder="Studio Owner" />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="t-caption">Email</span>
            <input className="field" type="email" required value={email} onChange={e => setEmail(e.target.value)} placeholder="you@studio.local" autoComplete="email"
              aria-invalid={error ? true : undefined} aria-describedby={error ? "setup-error" : undefined} />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="t-caption">Password (12+ characters)</span>
            <input className="field" type="password" required minLength={12} value={password} onChange={e => setPassword(e.target.value)} placeholder="••••••••••••" autoComplete="new-password"
              aria-invalid={error ? true : undefined} aria-describedby={error ? "setup-error" : undefined} />
          </label>
          {error && <p id="setup-error" role="alert" className="text-[13px] text-error">{error}</p>}
          <button className="btn-primary w-full mt-2" disabled={busy}>{busy ? "Creating…" : "Create owner"}</button>
        </form>
      </div>
    </main>
  );
}
