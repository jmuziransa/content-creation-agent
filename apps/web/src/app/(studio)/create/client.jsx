"use client";

import { useState } from "react";
import { useNavigate } from "@/lib/nav";
import { Clapperboard, Link2, Scissors, Sparkles, Wand2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import PageHeader from "@/components/studio/PageHeader";
import { Field, inputClass, selectClass, textareaClass, ToggleChip } from "@/components/studio/wizard/Chips";
import { useStudio } from "@/lib/studio/StudioProvider";
import { MODES } from "@/lib/studio/data";
import { modeOf } from "@/lib/studio/selectors";
import { cn } from "@/lib/utils";

// What each mode actually needs from you, and what it does on its own.
const MODE_FLOW = {
  clips: {
    input: "source",
    blurb: "Paste a source video and it finds the moments worth cutting, or paste a script and it cuts around it.",
    steps: ["Fetch the source video", "Transcribe and score the moments", "Cut and render 9:16 clips", "QA, then your review"],
  },
  stock_slideshow: {
    input: "topic",
    blurb: "Give it a topic. It writes, narrates and builds the slideshow from stock stills.",
    steps: ["Research the topic", "Write the hook and script", "Narrate the voiceover", "Search stock stills", "Render with motion", "QA, then your review"],
  },
  kinetic: {
    input: "topic",
    blurb: "A topic is enough. Captions do the visual work, so it renders fast and free.",
    steps: ["Research the topic", "Write the script", "Narrate", "Layer b-roll and word-synced captions", "Render", "QA, then your review"],
  },
  animations: {
    input: "topic",
    blurb: "A topic is enough. It builds the map scenes and the chibi cast itself.",
    steps: ["Research the topic", "Write the script", "Narrate", "Animate the map scenes", "Render", "QA, then your review"],
  },
  stickman: {
    input: "topic",
    blurb: "A topic is enough. The stick-figure cast acts out the script in deterministic scenes.",
    steps: ["Research the topic", "Write the script", "Narrate", "Direct the stick-figure scenes", "Render", "QA, then your review"],
  },
  screen_demo: {
    input: "topic",
    blurb: "Name the product or page. It records the walkthrough itself, with callouts and captions.",
    steps: ["Open the product", "Script the walkthrough", "Narrate", "Record the screens with callouts", "Render", "QA, then your review"],
  },
  ai_image_slideshow: {
    input: "topic",
    blurb: "Every frame is generated. The highest visual ceiling, and the only mode that spends per frame.",
    steps: ["Research the topic", "Write the script", "Narrate", "Generate every frame", "Render", "QA, then your review"],
  },
};

const RECIPES = [
  { label: "Faceless history", topic: "How the pneumatic subway almost replaced the New York metro" },
  { label: "AI news", topic: "Three AI releases this week that actually matter" },
  { label: "Storytime", topic: "The weekend I rebuilt my studio desk for under $100" },
  { label: "Repo walkthrough", topic: "A tour of the youtube-automation-agent repository" },
  { label: "Quiz", topic: "Five questions that test whether you really understand compound interest" },
];

function firstLine(text) {
  return text.trim().split("\n")[0].slice(0, 80) || "Untitled idea";
}

function CreatePage() {
  const { state, activeChannelId, setActiveChannel, startImport, createJob } = useStudio();
  const navigate = useNavigate();

  const [channelId, setChannelId] = useState(
    activeChannelId !== "all" ? activeChannelId : state.channels[0]?.id || "",
  );
  const [topic, setTopic] = useState("");
  const [sourceUrl, setSourceUrl] = useState("");
  const [script, setScript] = useState("");
  const [format, setFormat] = useState("short");
  const [cuts, setCuts] = useState("3");

  const channel = state.channels.find((c) => c.id === channelId);
  const lockedToChannel = activeChannelId !== "all";
  const mode = channel?.modeId || "stock_slideshow";
  const flow = MODE_FLOW[mode] || MODE_FLOW.stock_slideshow;
  const isClips = mode === "clips";
  const canSubmit = Boolean(channel) && (isClips ? sourceUrl.trim() || script.trim() : topic.trim() || script.trim());

  const submit = () => {
    if (!canSubmit) return;
    setActiveChannel(channel.id);

    if (isClips) {
      if (sourceUrl.trim()) {
        startImport({ url: sourceUrl.trim(), cuts: Number(cuts), channelId: channel.id });
        toast.success("Import started", { description: `${cuts} scored cuts will land in Clip Studio.` });
        navigate({ to: "/clips" });
      } else {
        createJob({ channelId: channel.id, topic: firstLine(script), modeId: mode, script, format: "short" });
        toast.success("Cut run queued", { description: "It will appear in the pipeline for review." });
        navigate({ to: "/pipeline" });
      }
      return;
    }

    createJob({
      channelId: channel.id,
      topic: topic.trim() || firstLine(script),
      modeId: mode,
      script,
      format,
    });
    toast.success("Generation queued", {
      description: `${modeOf(mode)} · ${format === "long" ? "long-form" : "short"} for ${channel.name}.`,
    });
    navigate({ to: "/pipeline" });
  };

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Create"
        title="Create a video"
        description="Most of the time you do not need this page: every channel runs on its own schedule. Use it when you have a specific idea."
      />

      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="space-y-6">
          <section className="panel p-5">
            <h2 className="font-heading text-[15px] font-semibold tracking-[-0.01em]">
              {lockedToChannel ? "Creating for" : "Channel"}
            </h2>
            <p className="mt-1 text-[12px] text-muted-foreground">
              {lockedToChannel
                ? "The mode, engine and guardrails come from the channel you are already inside."
                : "The channel decides the mode, the engine and the guardrails. Nothing else to pick."}
            </p>
            {!lockedToChannel && (
            <div className="mt-4 flex flex-wrap gap-1.5">
              {state.channels.map((c) => (
                <ToggleChip
                  key={c.id}
                  active={c.id === channelId}
                  onClick={() => {
                    setChannelId(c.id);
                    setFormat("short");
                  }}
                >
                  {c.name}
                </ToggleChip>
              ))}
            </div>
            )}
            {channel && (
              <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-border/70 bg-white/[0.015] px-3 py-2.5 text-[11.5px] text-muted-foreground">
                <span className="text-foreground">{modeOf(mode)}</span>
                <span className="text-border">·</span>
                <span>{channel.engineId} engine</span>
                <span className="text-border">·</span>
                <span>{channel.formats?.length || 0} formats</span>
                <span className="text-border">·</span>
                <span>{channel.gates?.approvalRequired ? "review required" : "publishes after QA"}</span>
              </div>
            )}
          </section>

          <section className="panel p-5">
            <div className="flex items-center gap-2">
              {isClips ? <Scissors className="h-3.5 w-3.5 text-muted-foreground" /> : <Wand2 className="h-3.5 w-3.5 text-muted-foreground" />}
              <h2 className="font-heading text-[15px] font-semibold tracking-[-0.01em]">
                {isClips ? "Source" : "The idea"}
              </h2>
            </div>
            <p className="mt-1 text-[12px] text-muted-foreground">{flow.blurb}</p>

            {isClips ? (
              <div className="mt-5 space-y-4">
                <Field label="Video URL" hint="A YouTube link, a direct file, or anything yt-dlp can read.">
                  <div className="relative">
                    <Link2 className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                    <input
                      value={sourceUrl}
                      onChange={(e) => setSourceUrl(e.target.value)}
                      placeholder="https://www.youtube.com/watch?v=…"
                      className={cn(inputClass, "pl-8")}
                    />
                  </div>
                </Field>
                <div className="flex items-center gap-3">
                  <span className="h-px flex-1 bg-border/70" />
                  <span className="text-[10.5px] uppercase tracking-[0.14em] text-muted-foreground">or paste a script</span>
                  <span className="h-px flex-1 bg-border/70" />
                </div>
                <Field label="Script or transcript">
                  <textarea
                    value={script}
                    onChange={(e) => setScript(e.target.value)}
                    placeholder="Paste the words. It finds the hooks and cuts around them."
                    className={cn(textareaClass, "min-h-[120px]")}
                  />
                </Field>
                <Field label="Cuts to make">
                  <select value={cuts} onChange={(e) => setCuts(e.target.value)} className={selectClass}>
                    {[2, 3, 4, 5, 6].map((n) => (
                      <option key={n} value={n} className="bg-[#14161a]">
                        {n} cuts
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
            ) : (
              <div className="mt-5 space-y-4">
                <Field label="Topic or idea">
                  <input
                    value={topic}
                    onChange={(e) => setTopic(e.target.value)}
                    placeholder="What is this video about?"
                    className={inputClass}
                  />
                </Field>
                <div>
                  <p className="mb-2 text-[11px] text-muted-foreground">Start from a recipe</p>
                  <div className="flex flex-wrap gap-1.5">
                    {RECIPES.map((recipe) => (
                      <ToggleChip key={recipe.label} active={topic === recipe.topic} onClick={() => setTopic(recipe.topic)}>
                        {recipe.label}
                      </ToggleChip>
                    ))}
                  </div>
                </div>
                <Field label="Script" hint="Optional. Leave it empty and the channel writes it in your voice.">
                  <textarea
                    value={script}
                    onChange={(e) => setScript(e.target.value)}
                    placeholder="Paste a script if you already have one…"
                    className={cn(textareaClass, "min-h-[96px]")}
                  />
                </Field>
                <Field label="Format">
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { id: "short", label: "Short · 9:16" },
                      { id: "long", label: "Long-form · 16:9" },
                    ].map((f) => (
                      <ToggleChip key={f.id} active={format === f.id} onClick={() => setFormat(f.id)}>
                        {f.label}
                      </ToggleChip>
                    ))}
                  </div>
                </Field>
              </div>
            )}

            <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-4">
              <p className="text-[11.5px] text-muted-foreground">
                {canSubmit ? "Everything after this point runs without you." : "Add a topic or a source to start."}
              </p>
              <Button size="sm" className="h-8 gap-1.5 text-[12.5px]" disabled={!canSubmit} onClick={submit}>
                <Sparkles className="h-3.5 w-3.5" />
                {isClips ? "Start the cuts" : "Start generation"}
              </Button>
            </div>
          </section>
        </div>

        <aside className="space-y-6">
          <section className="panel p-5">
            <div className="flex items-center gap-2">
              <Clapperboard className="h-3.5 w-3.5 text-muted-foreground" />
              <h2 className="font-heading text-[13.5px] font-semibold tracking-[-0.01em]">How this mode runs</h2>
            </div>
            <ol className="mt-4 space-y-3">
              {flow.steps.map((step, i) => (
                <li key={step} className="flex gap-2.5">
                  <span className="num mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-border/80 text-[9.5px] text-muted-foreground">
                    {i + 1}
                  </span>
                  <span className="text-[11.5px] leading-relaxed text-muted-foreground">{step}</span>
                </li>
              ))}
            </ol>
          </section>

          <section className="panel p-5">
            <p className="label-caps">Autonomy</p>
            <p className="mt-2 text-[11.5px] leading-relaxed text-muted-foreground">
              Each channel creates on its own at the publish windows you set. Manual runs land in the same queue and
              follow the same gates: nothing publishes without passing QA, and nothing bypasses your approval if the
              channel requires it.
            </p>
            <p className="mt-3 text-[11.5px] leading-relaxed text-muted-foreground">
              {MODES.find((m) => m.id === mode)?.cost === "Paid"
                ? "This mode bills per frame, so the per-production cap applies before it starts."
                : "This mode renders locally, so a manual run costs nothing extra."}
            </p>
          </section>
        </aside>
      </div>
    </div>
  );
}
export default CreatePage;
