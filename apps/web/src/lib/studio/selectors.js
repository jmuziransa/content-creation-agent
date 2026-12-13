export const ALL = "all";

export function channelOf(state, id) {
  return state.channels.find((c) => c.id === id) || null;
}

export function inScope(items, activeChannelId) {
  if (!activeChannelId || activeChannelId === ALL) return items;
  return items.filter((i) => i.channelId === activeChannelId);
}

export function pendingReview(state, activeChannelId) {
  return inScope(state.productions, activeChannelId)
    .filter((p) => p.status === "needs_review")
    .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
}

export function publishQueue(state, activeChannelId) {
  return inScope(state.productions, activeChannelId)
    .filter((p) => ["publish_queued", "scheduled"].includes(p.status))
    .sort((a, b) => new Date(a.scheduledFor || 0) - new Date(b.scheduledFor || 0));
}

export function published(state, activeChannelId) {
  return inScope(state.productions, activeChannelId)
    .filter((p) => p.status === "published")
    .sort((a, b) => new Date(b.publishedAt) - new Date(a.publishedAt));
}

export function failures(state, activeChannelId) {
  return inScope(state.productions, activeChannelId).filter((p) => p.status === "failed");
}

export function monthlySpend(state, activeChannelId) {
  return inScope(state.productions, activeChannelId)
    .filter((p) => p.status !== "rejected")
    .reduce((sum, p) => sum + (Number(p.cost) || 0), 0);
}

export function monthlyCap(state, activeChannelId) {
  if (activeChannelId === ALL) {
    return state.channels.reduce((sum, c) => sum + (Number(c.monthlyBudgetCap) || 0), 0);
  }
  const channel = channelOf(state, activeChannelId);
  return channel ? Number(channel.monthlyBudgetCap) || 0 : 0;
}

export function scopeLabel(state, activeChannelId) {
  if (activeChannelId === ALL) return "All channels";
  return channelOf(state, activeChannelId)?.name || "All channels";
}

export function modeOf(modeId) {
  return (
    {
      stock_slideshow: "Stock Slideshow",
      kinetic: "Kinetic Captions",
      animations: "Map Animations",
      stickman: "Stickman",
      screen_demo: "Screen Demo",
      ai_image_slideshow: "AI-Image Slideshow",
      clips: "Clip Studio",
    }[modeId] || modeId
  );
}

export function qualityTone(score) {
  if (score >= 0.85) return "live";
  if (score >= 0.7) return "review";
  return "failed";
}