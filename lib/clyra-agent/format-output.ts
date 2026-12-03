type MissionOutput = { data?: Record<string, unknown>; evidence?: Array<{ kind?: string; value?: string }> };

function outputAt(outputs: Record<string, unknown>, key: string): MissionOutput | null {
  const value = outputs[key];
  return value && typeof value === "object" ? value as MissionOutput : null;
}

/** Human-readable, source-grounded results shared by Chat and Voice. */
export function summariseMissionOutputs(outputs: Record<string, unknown> = {}, maxChars = 5_000): string {
  const clip = outputAt(outputs, "clip")?.data;
  const clips = Array.isArray(clip?.projects) ? clip!.projects as Array<Record<string, unknown>> : [];
  if (clips.length) {
    const source = clip?.source as Record<string, unknown> | undefined;
    return "Created " + clips.length + " AI clips from " + String(source?.title || "the selected video") + ":\n"
      + clips.map((item, index) => (index + 1) + ". " + String(item.title || "Clip " + (index + 1))
        + " (" + [item.sourceStart, item.sourceEnd].filter(Boolean).join("–") + ")"
        + (item.reason ? " — " + String(item.reason) : "")).join("\n");
  }

  const fileRead = outputAt(outputs, "read-file")?.data;
  if (typeof fileRead?.content === "string") {
    return "Read file: " + String(fileRead.path || "selected file") + (fileRead.truncated ? " (first section; file is larger than the read limit)" : "") + "\n\n" + fileRead.content.slice(0, maxChars);
  }

  const fileSearch = outputAt(outputs, "file-search")?.data || outputAt(outputs, "recent-files")?.data;
  if (Array.isArray(fileSearch?.entries)) {
    const entries = fileSearch.entries as Array<Record<string, unknown>>;
    return (entries.length ? "Found " + entries.length + " files:\n" : "No matching files were found.")
      + entries.map((entry) => "- " + String(entry.path || entry.name || "File")
        + " — modified " + new Date(Number(entry.modifiedAt)).toLocaleString()
        + " (" + Number(entry.size || 0) + " bytes)").join("\n");
  }

  const video = outputAt(outputs, "video")?.data;
  if (video?.url) return "Found " + String(video.title || "the video") + " by " + String(video.channel || "the matching channel") + ": " + String(video.url);

  const note = outputAt(outputs, "note")?.data;
  if (note) return "Created the note " + String(note.title || note.id || "requested note") + ".";

  const research = outputAt(outputs, "research")?.data || outputAt(outputs, "search")?.data;
  if (Array.isArray(research?.urls)) return "Collected " + research.urls.length + " verified source links:\n" + research.urls.slice(0, 8).map(String).join("\n");

  return "Done — I completed and verified the task.";
}
