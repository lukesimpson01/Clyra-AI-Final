export type VoiceMissionSurfaceKind = "browser" | "email" | "document" | "file" | "map" | "app";

export type VoiceMissionSurface = {
  tool: string;
  kind: VoiceMissionSurfaceKind;
  title: string;
};

/** Give the in-call surface the actual Clyra tool that the shared mission plan selected. */
export function resolveVoiceMissionSurface(steps: Array<{ toolId?: string | null }>, _prompt = ""): VoiceMissionSurface {
  const categories = steps.map((step) => String(step.toolId || "").split(".")[0].toLowerCase());
  const preferred = [
    "computer", "vibe", "media", "notes", "email", "files", "browser",
    "spotify", "terminal", "git", "memory", "skill", "session", "chat",
  ];
  const category = preferred.find((candidate) => categories.includes(candidate)) || "agent";
  const titles: Record<string, string> = {
    computer: "Computer Use", vibe: "Vibe Coder", media: "AI Clipper",
    notes: "Clyra Notes", email: "Gmail", files: "Files",
    browser: "Clyra Browser", spotify: "Clyra Music", terminal: "Terminal",
    git: "Git", memory: "Memory", skill: "Skills", session: "Chat history",
    chat: "Clyra Chat", agent: "Clyra Agent",
  };
  const kinds: Record<string, VoiceMissionSurfaceKind> = {
    email: "email", notes: "document", files: "file", browser: "browser",
  };
  const tool = category === "computer"
    ? "computer.use"
    : category === "browser"
      ? "browser.research"
      : category === "email"
        ? "gmail.email"
        : "clyra." + category;
  return { tool, kind: kinds[category] || "app", title: titles[category] || titles.agent };
}

export type VoiceWorkspaceId = "vibe" | "clip" | "browser" | "notes" | "spotify" | "maps" | "study";

export function resolveVoiceWorkspace(toolId?: string | null): VoiceWorkspaceId | null {
  const category = String(toolId || "").split(".")[0].toLowerCase();
  const workspaces: Record<string, VoiceWorkspaceId> = {
    vibe: "vibe", media: "clip", browser: "browser", notes: "notes",
    spotify: "spotify", maps: "maps", study: "study",
  };
  return workspaces[category] || null;
}
