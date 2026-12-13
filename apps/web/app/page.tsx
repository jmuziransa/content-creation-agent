import Link from "next/link";

export const metadata = { title: "Content Creation Agent — one studio, every channel" };

const MODES = [
  ["Stickman", "2D cast acting out your script"],
  ["Kinetic", "word-by-word typography"],
  ["Stock Slideshow", "Ken Burns motion, always free"],
  ["AI-Image", "generated stills, your look"],
  ["Hybrid", "stock evidence + AI inserts"],
  ["AI Video", "generated clips, stitched"],
  ["Screen Demo", "browser walkthroughs"],
  ["Satisfying Process", "the transformation is the video"],
  ["Ambient Loop", "atmosphere as content"],
  ["Programmatic", "code-rendered scenes"],
  ["Paper Explainer", "animated diagrams"],
  ["Stickman Hybrid", "cast + 3D sets"]
];

const PIPELINE = [
  ["Plan", "Pick a niche, platforms, one visual mode — and lock it."],
  ["Script", "The story skeleton: hook, escalation, twist, callback."],
  ["Voice", "Real narration with word-level timing. Free voices work."],
  ["Render", "A real MP4 assembled by FFmpeg on your machine."],
  ["Review", "Facts, rights, disclosure — your approval on every video."],
  ["Publish", "Scheduled per platform. Then it learns from the numbers."]
];

const GUARANTEES = [
  ["⊘", "Nothing publishes without you", "Approval gates stay on even in full autonomy. Simulated output can never be uploaded."],
  ["▣", "Mode-locked channels", "A stickman channel structurally has no image or video providers. No accidental spend."],
  ["⚿", "Secrets encrypted at rest", "Provider keys live in Postgres under AES-256-GCM — not in .env files."],
  ["⌾", "Real output or honest failure", "Every render is a genuine MP4 or a truthful error. No placeholders, no fake success."]
];

function Logo({ small = false }: { small?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <span className="grid place-items-center w-8 h-8 rounded-[10px] bg-primary text-canvas font-bold text-sm">C</span>
      {!small && <span className="t-heading-md text-white">Content Creation Agent</span>}
    </span>
  );
}

export default function LandingPage() {
  return (
    <main className="bg-canvas text-white min-h-screen">
      {/* ── top nav ─────────────────────────────────────────────────── */}
      <nav className="flex items-center justify-between px-8 h-16 border-b border-hairline max-w-7xl mx-auto">
        <Logo />
        <div className="hidden md:flex items-center gap-1 t-body-md text-on-canvas-subdued">
          <a href="#modes" className="nav-link">Modes</a>
          <a href="#pipeline" className="nav-link">Pipeline</a>
          <a href="#guarantees" className="nav-link">Guarantees</a>
        </div>
        <div className="flex items-center gap-3">
          <Link href="/login" className="btn-ghost">Log in</Link>
          <Link href="/overview" className="btn-primary">Open the studio</Link>
        </div>
      </nav>

      {/* ── hero band ────────────────────────────────────────────────── */}
      <section className="band max-w-7xl mx-auto flex flex-col lg:flex-row items-center gap-14">
        <div className="flex-1 max-w-2xl hero-enter">
          <h1 className="t-display-hero text-white">
            One studio.<br />Every channel.
          </h1>
          <p className="t-body-lg text-on-canvas-subdued mt-6 max-w-xl">
            Content Creation Agent runs your channels end to end — research, script,
            narration, rendering, review and publishing — on your own machine, with your
            approval on every video. Multi-channel. Mode-locked. Multi-platform.
          </p>
          <div className="flex items-center gap-5 mt-10">
            <Link href="/overview" className="btn-primary">Open the studio</Link>
            <span className="t-caption">self-hosted · Postgres · your keys, or none</span>
          </div>
        </div>

        {/* phone-frame product mockup */}
        <div className="flex-1 flex justify-center hero-enter-3">
          <div className="floaty relative w-[280px] h-[560px] rounded-[36px] border border-hairline-warm bg-hairline p-3 shadow-2xl">
            <div className="w-full h-full rounded-[28px] bg-canvas border border-hairline overflow-hidden">
              <div className="p-4 border-b border-hairline flex items-center justify-between">
                <span className="text-primary text-xs font-medium">CCA</span>
                <span className="text-[10px] text-ink-subdued">channels · 3</span>
              </div>
              {[
                ["What If Lab", "Stickman", "var(--primary)"],
                ["Money Curiosities", "Kinetic", "var(--on-canvas-subdued)"],
                ["Deep Divers", "Stock", "var(--on-canvas-subdued)"]
              ].map(([name, mode, accent], i) => (
                <div key={i} className="m-3 p-3 rounded-xl border border-hairline bg-canvas-deep">
                  <div className="flex justify-between items-center">
                    <span className="text-xs text-white">{name}</span>
                    <span className="text-[9px] px-1.5 py-0.5 rounded-full border" style={{ borderColor: accent, color: accent }}>{mode}</span>
                  </div>
                  <div className="mt-2 h-1.5 rounded bg-hairline overflow-hidden">
                    <div className="h-full bg-primary" style={{ width: `${[78, 54, 31][i]}%` }} />
                  </div>
                  <div className="text-[9px] text-ink-subdued mt-1.5">{[12.4, 8.1, 5.2][i]}K views · 30d</div>
                </div>
              ))}
              <div className="absolute inset-x-0 bottom-4 flex justify-center">
                <span className="text-[9px] text-ink-subdued">1 video awaiting your review</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── feature band: the global console ─────────────────────────── */}
      <section className="band-feature">
        <div className="max-w-7xl mx-auto">
          <h2 className="t-heading-xl text-white max-w-2xl">
            A global console across every channel — and each one stays itself.
          </h2>
          <div className="grid md:grid-cols-2 xl:grid-cols-4 gap-5 mt-12">
            {[
              ["Channels", "Add a channel, pick niche, platforms, format, one visual mode, one engine — locked."],
              ["Modes", "Twelve visual modes from free stickman to AI video. The mode decides which providers even exist."],
              ["Review", "One badge across the studio: N items awaiting review, grouped by channel."],
              ["Analytics", "Every platform rolls up — globally and per channel, normalized."]
            ].map(([title, body], i) => (
              <div key={i} className="tile p-8">
                <h3 className="t-heading-md text-white">{title}</h3>
                <p className="t-body-md text-on-canvas-subdued mt-3">{body}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── mode spectrum ────────────────────────────────────────────── */}
      <section id="modes" className="band-deep">
        <div className="max-w-7xl mx-auto">
          <h2 className="t-heading-lg text-white">The mode spectrum</h2>
          <p className="t-body-md text-on-canvas-subdued mt-2 max-w-xl">
            A channel locks one mode. The stickman channel has text + voice + its own
            renderer — images and video are not optional, they are <em>structurally absent</em>.
          </p>
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3 mt-10">
            {MODES.map(([name, desc]) => (
              <div key={name} className="tile p-4">
                <div className="text-[13px] text-white">{name}</div>
                <div className="text-[11px] text-ink-subdued leading-relaxed mt-1">{desc}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── pipeline ─────────────────────────────────────────────────── */}
      <section id="pipeline" className="band max-w-7xl mx-auto">
        <h2 className="t-heading-lg text-white">Idea to published, in your control</h2>
        <div className="grid md:grid-cols-3 xl:grid-cols-6 gap-4 mt-10">
          {PIPELINE.map(([title, body], i) => (
            <div key={title} className="card p-6">
              <div className="mono text-[11px] text-primary">{String(i + 1).padStart(2, "0")}</div>
              <div className="t-heading-md text-white mt-2">{title}</div>
              <p className="t-caption mt-2">{body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ── guarantee band (protection-guarantee style) ──────────────── */}
      <section id="guarantees" className="band-feature">
        <div className="max-w-7xl mx-auto">
          <h2 className="t-heading-xl text-white">Your guardrails, built in</h2>
          <div className="grid md:grid-cols-2 gap-5 mt-12">
            {GUARANTEES.map(([icon, title, body]) => (
              <div key={title} className="flex gap-5 items-start bg-canvas border border-hairline-warm rounded-[12px] p-8">
                <span className="plate text-lg">{icon}</span>
                <div>
                  <h3 className="t-heading-md text-white">{title}</h3>
                  <p className="t-body-md text-on-canvas-subdued mt-2">{body}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── closing CTA band ─────────────────────────────────────────── */}
      <section className="band-deep text-center">
        <h2 className="t-display-lg text-white max-w-2xl mx-auto">
          Run channels like a studio, not a spreadsheet.
        </h2>
        <p className="t-body-lg text-on-canvas-subdued mt-4 max-w-xl mx-auto">
          Start with zero API keys — free voices and free rendering — and add providers
          when a channel needs them.
        </p>
        <div className="mt-10">
          <Link href="/overview" className="btn-primary">Open the studio</Link>
        </div>
      </section>

      <footer className="border-t border-hairline py-10 max-w-7xl mx-auto px-8 flex items-center justify-between">
        <Logo small />
        <span className="t-caption">Content Creation Agent v3 · self-hosted</span>
      </footer>
    </main>
  );
}
