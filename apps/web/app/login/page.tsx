"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { api, setCsrf } from "@/lib/api";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [setupRequired, setSetupRequired] = useState(false);
  // invite redemption (QA round 2): /login?invite=TOKEN → set a password,
  // land logged in. Read from window.location (not useSearchParams) so the
  // page stays statically prerenderable.
  const [invite, setInvite] = useState<{ token: string; email: string } | null>(null);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [redeeming, setRedeeming] = useState(false);

  useEffect(() => {
    const token = new URLSearchParams(window.location.search).get("invite");
    if (!token) return;
    api(`/api/auth/invite/${encodeURIComponent(token)}`)
      .then((r: any) => setInvite({ token, email: r.email }))
      .catch((e: any) => setInviteError(e.message));
  }, []);

  async function redeem(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!invite) return;
    if (newPassword.length < 12) {
      setInviteError("Password must be at least 12 characters.");
      return;
    }
    setRedeeming(true);
    try {
      const res = await api("/api/auth/invite/redeem", {
        method: "POST",
        body: JSON.stringify({ token: invite.token, password: newPassword })
      });
      setCsrf(res.csrfToken ?? null);
      router.replace("/overview");
    } catch (err: any) {
      setInviteError(err.message);
    } finally {
      setRedeeming(false);
    }
  }

  useEffect(() => {
    api("/api/auth/me").then(me => {
      if (me.setupRequired) setSetupRequired(true);
      else if (me.user) router.replace("/overview");
    }).catch(() => {});
  }, [router]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    // noValidate on the form: browser-native tooltips fought the controlled
    // inputs (QA note). We validate here instead, with one clear message.
    if (!email.trim() || !password) {
      setError("Enter your email and password.");
      return;
    }
    setBusy(true);
    try {
      const res = await api("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ email: email.trim(), password })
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

        {setupRequired && (
          <div className="card p-5 mb-6">
            <p className="t-body-md text-on-canvas-subdued">No owner account yet. Create the studio owner first.</p>
            <Link href="/setup" className="btn-primary mt-4 w-full">Create owner account</Link>
          </div>
        )}

        {invite && (
          <form onSubmit={redeem} noValidate className="card p-7 flex flex-col gap-4">
            <h1 className="t-heading-md">You're invited</h1>
            <p className="t-body-md text-on-canvas-subdued">
              Set a password for <span className="text-white">{invite.email}</span> — you'll be signed straight into the studio.
            </p>
            <label className="flex flex-col gap-1.5">
              <span className="t-caption">Choose a password (12+ characters)</span>
              <input className="field" type="password" value={newPassword}
                onChange={e => setNewPassword(e.target.value)} placeholder="12+ characters" autoComplete="new-password"
                aria-invalid={inviteError ? true : undefined}
                aria-describedby={inviteError ? "invite-error" : undefined} />
            </label>
            {inviteError && <p id="invite-error" role="alert" className="text-[13px] text-error">{inviteError}</p>}
            <button className="btn-primary w-full mt-2" disabled={redeeming}>
              {redeeming ? "Setting up…" : "Set password & enter"}
            </button>
          </form>
        )}

        {inviteError && !invite && (
          <div className="card p-5 mb-6">
            <p className="t-body-md text-error">{inviteError}</p>
            <p className="t-caption mt-2">This link may have been used already. Log in below if you already have a password.</p>
          </div>
        )}

        {!invite && (
          <form onSubmit={submit} noValidate className="card p-7 flex flex-col gap-4">
          <h1 className="t-heading-md">Log in</h1>
          <label className="flex flex-col gap-1.5">
            <span className="t-caption">Email</span>
            <input className="field" type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="your email" autoComplete="email" inputMode="email"
              aria-invalid={error ? true : undefined} aria-describedby={error ? "login-error" : undefined} />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="t-caption">Password</span>
            <input className="field" type="password" value={password} onChange={e => setPassword(e.target.value)} placeholder="your password" autoComplete="current-password"
              aria-invalid={error ? true : undefined} aria-describedby={error ? "login-error" : undefined} />
          </label>
          {error && <p id="login-error" role="alert" className="text-[13px] text-error">{error}</p>}
          <button className="btn-primary w-full mt-2" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
          <button
            type="button"
            className="btn-ghost w-full"
            onClick={() => { setEmail("owner@studio.local"); setPassword("studio-demo-2026"); setError(null); }}
          >
            Fill demo credentials
          </button>
          <p className="t-caption">Demo sandbox: owner@studio.local / studio-demo-2026</p>
        </form>
        )}

        <p className="t-caption mt-6 text-center">
          <Link href="/" className="a-lime">← back to the landing page</Link>
        </p>
      </div>
    </main>
  );
}
