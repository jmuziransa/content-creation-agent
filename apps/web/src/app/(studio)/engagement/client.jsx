"use client";

import { Check, Lightbulb, MessageSquare } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import EmptyState from "@/components/studio/EmptyState";
import PageHeader from "@/components/studio/PageHeader";
import StatTile from "@/components/studio/StatTile";
import { useStudio } from "@/lib/studio/StudioProvider";
import { fmtDateTime } from "@/lib/studio/format";
import { channelOf } from "@/lib/studio/selectors";

function EngagementPage() {
  const { state, activeChannelId, updateComment, addIdea } = useStudio();
  const comments = (state.comments || []).filter(
    (c) => activeChannelId === "all" || c.channelId === activeChannelId,
  );
  const unanswered = comments.filter((c) => !c.replied).length;

  const themes = [...new Set(comments.map((c) => c.theme))];
  const productionTitle = (id) => state.productions.find((p) => p.id === id)?.title || "Unknown production";

  const approveReply = (comment) => {
    updateComment(comment.id, { replied: true });
    toast.success("Reply approved", { description: `For ${comment.author}.` });
  };

  const turnIntoIdea = (comment) => {
    addIdea({
      channelId: comment.channelId,
      title: comment.text.slice(0, 80),
      angle: `Audience request from ${comment.author}`,
      source: "Audience request",
      score: 0.7,
    });
    toast.success("Added to the backlog", { description: "The operator will plan it in the next run." });
  };

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Audience"
        title="Engagement"
        description="Comments grouped by theme, with a drafted reply. Nothing posts until you approve it."
      />

      <div className="grid gap-3 sm:grid-cols-3">
        <StatTile label="Comments in scope" value={comments.length} hint="Since the last sync" />
        <StatTile label="Awaiting a reply" value={unanswered} tone="review" hint="Drafted, not posted" />
        <StatTile label="Themes" value={themes.length} hint="Questions, requests, testimonials" />
      </div>

      {comments.length === 0 ? (
        <EmptyState
          icon={MessageSquare}
          title="No comments yet"
          body="Comments appear here after a channel is connected and the first video goes live."
        />
      ) : (
        <div className="space-y-6">
          {themes.map((theme) => {
            const group = comments.filter((c) => c.theme === theme);
            return (
              <section key={theme}>
                <div className="mb-3 flex items-center gap-2">
                  <h2 className="font-heading text-[15px] font-semibold tracking-[-0.01em]">{theme}</h2>
                  <span className="num text-[11px] text-muted-foreground">{group.length}</span>
                </div>
                <div className="space-y-3">
                  {group.map((comment) => (
                    <article key={comment.id} className="panel p-4">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-[12.5px] font-medium text-foreground">{comment.author}</p>
                          <p className="mt-0.5 text-[10.5px] text-muted-foreground">
                            on {productionTitle(comment.productionId)} · {channelOf(state, comment.channelId)?.name} ·{" "}
                            {fmtDateTime(comment.createdAt)}
                          </p>
                        </div>
                        {comment.replied && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[hsl(var(--status-live)/0.1)] px-2 py-0.5 text-[10px] text-[hsl(var(--status-live))]">
                            <Check className="h-3 w-3" />
                            Replied
                          </span>
                        )}
                      </div>
                      <p className="mt-2 text-[12.5px] leading-relaxed text-foreground/90">{comment.text}</p>
                      <div className="mt-3 rounded-lg border border-border/70 bg-white/[0.015] px-3 py-2.5">
                        <p className="label-caps mb-1">Drafted reply</p>
                        <p className="text-[11.5px] leading-relaxed text-muted-foreground">{comment.suggestedReply}</p>
                      </div>
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        {!comment.replied && (
                          <Button size="sm" className="h-7 text-[11.5px]" onClick={() => approveReply(comment)}>
                            Approve reply
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-7 gap-1 text-[11.5px] text-muted-foreground"
                          onClick={() => turnIntoIdea(comment)}
                        >
                          <Lightbulb className="h-3 w-3" />
                          Turn into idea
                        </Button>
                        <span className="num ml-auto text-[10.5px] text-muted-foreground">{comment.likes} likes</span>
                      </div>
                    </article>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
export default EngagementPage;
