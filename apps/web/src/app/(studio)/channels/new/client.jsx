"use client";

import { useState } from "react";
import { useNavigate } from "@/lib/nav";
import { ArrowLeft, ArrowRight, Check } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import PageHeader from "@/components/studio/PageHeader";
import StepCadence from "@/components/studio/wizard/StepCadence";
import StepGuardrails from "@/components/studio/wizard/StepGuardrails";
import StepMode from "@/components/studio/wizard/StepMode";
import StepVoice from "@/components/studio/wizard/StepVoice";
import WizardProgress from "@/components/studio/wizard/WizardProgress";
import { useStudio } from "@/lib/studio/StudioProvider";

const LABELS = ["Mode", "Brand voice", "Formats & schedule", "Guardrails"];

const INITIAL = {
  name: "",
  niche: "Education & how-tos",
  description: "",
  modeId: "stock_slideshow",
  tone: "Calm & precise",
  voice: "",
  pillars: [],
  bannedTopics: [],
  cta: "",
  formats: [{ format: "short", videosPerWeek: 5, publishWindows: ["09:00"], platforms: ["youtube"] }],
  monthlyBudgetCap: 60,
  perVideoCap: 1.5,
  approvalRequired: true,
  dryRun: false,
  disclosureGate: false,
};

function NewChannelPage() {
  const navigate = useNavigate();
  const { createChannel, setActiveChannel } = useStudio();
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState(INITIAL);

  const update = (patch) => setDraft((d) => ({ ...d, ...patch }));
  const canContinue = step === 0 ? draft.name.trim().length > 1 : step === 2 ? draft.formats.length > 0 : true;

  const next = () => setStep((s) => Math.min(LABELS.length - 1, s + 1));
  const back = () => (step === 0 ? navigate({ to: "/channels" }) : setStep((s) => s - 1));

  const create = () => {
    const channel = createChannel(draft);
    setActiveChannel(channel.id);
    toast.success(`${channel.name} is live`, {
      description: "The first production is queued for research.",
    });
    navigate({ to: "/channels" });
  };

  const Step = [StepMode, StepVoice, StepCadence, StepGuardrails][step];

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        eyebrow="Guided setup"
        title="New channel"
        description="Four decisions. Everything else has a sensible default you can change later."
      />

      <div className="mb-8">
        <WizardProgress step={step} labels={LABELS} />
      </div>

      <div className="panel p-5 sm:p-7">
        <Step draft={draft} update={update} />
      </div>

      <div className="mt-5 flex items-center justify-between gap-3">
        <Button variant="ghost" size="sm" className="h-9 gap-1.5 text-muted-foreground" onClick={back}>
          <ArrowLeft className="h-3.5 w-3.5" />
          {step === 0 ? "Cancel" : "Back"}
        </Button>
        <div className="flex items-center gap-2">
          <span className="hidden text-[11.5px] text-muted-foreground sm:block">
            {step === 3 ? "Creates the channel and queues its first production" : "You can change any of this later"}
          </span>
          {step < LABELS.length - 1 ? (
            <Button size="sm" className="h-9 gap-1.5" disabled={!canContinue} onClick={next}>
              Continue
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          ) : (
            <Button size="sm" className="h-9 gap-1.5" onClick={create}>
              <Check className="h-3.5 w-3.5" />
              Create channel
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
export default NewChannelPage;
