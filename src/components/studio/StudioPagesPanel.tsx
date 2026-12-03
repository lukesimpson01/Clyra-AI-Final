import { useCallback, useState } from "react";
import { ChevronDown, ChevronUp, Copy, Plus, Trash2 } from "lucide-react";
import { studioApi } from "../../lib/studio/client";
import type { StudioPageRef } from "../../lib/studio/types";

interface StudioPagesPanelProps {
  projectId: string;
  pages: StudioPageRef[];
  activeIndex: number;
  onActivate: (index: number) => Promise<void>;
  onChanged: () => void;
  onToast: (message: string) => void;
}

export function StudioPagesPanel({ projectId, pages, activeIndex, onActivate, onChanged, onToast }: StudioPagesPanelProps) {
  const [busy, setBusy] = useState(false);
  const [renaming, setRenaming] = useState<number | null>(null);
  const [renameValue, setRenameValue] = useState("");

  const run = useCallback(
    async (action: () => Promise<void>) => {
      if (busy) return;
      setBusy(true);
      try {
        await action();
        onChanged();
      } catch (error) {
        onToast(error instanceof Error ? error.message : "That could not be applied.");
      } finally {
        setBusy(false);
      }
    },
    [busy, onChanged, onToast],
  );

  const addPage = () =>
    void run(async () => {
      await studioApi.mcpTool(projectId, "add_page");
      onToast("Page added");
    });

  const duplicatePage = (index: number) =>
    void run(async () => {
      await studioApi.mcpTool(projectId, "duplicate_page", { index: String(index) });
      onToast("Page duplicated");
    });

  const removePage = (index: number) =>
    void run(async () => {
      await studioApi.mcpTool(projectId, "remove_page", { index: String(index) });
      onToast("Page removed");
    });

  const movePage = (from: number, to: number) =>
    void run(async () => {
      await studioApi.mcpTool(projectId, "reorder_page", { from: String(from), to: String(to) });
    });

  const commitRename = (index: number) =>
    void run(async () => {
      const name = renameValue.trim();
      setRenaming(null);
      if (name) {
        await studioApi.mcpTool(projectId, "rename_page", { index: String(index), name });
      }
    });

  return (
    <>
      <div className="studio-panel__head">
        <h2>Pages</h2>
        <button type="button" className="studio-icon-btn" onClick={addPage} disabled={busy} aria-label="Add page">
          <Plus className="h-4 w-4" />
        </button>
      </div>
      <div className="studio-panel__body">
        {pages.length === 0 ? (
          <p className="text-[12px] text-[var(--clyra-text-tertiary,#929292)]">Pages appear here as you add them to the canvas.</p>
        ) : (
          <div className="studio-pages__list">
            {pages.map((page, index) => (
              <div
                key={page.id || index}
                className={`studio-page-row ${index === activeIndex ? "is-active" : ""}`}
                onClick={() => void onActivate(index)}
                role="button"
                tabIndex={0}
                onKeyDown={(event) => {
                  if (event.key === "Enter") void onActivate(index);
                }}
                aria-label={`Go to ${page.name}`}
              >
                {renaming === index ? (
                  <input
                    className="studio-input"
                    style={{ height: 24, fontSize: 12 }}
                    value={renameValue}
                    onChange={(event) => setRenameValue(event.target.value)}
                    onBlur={() => void commitRename(index)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") void commitRename(index);
                      if (event.key === "Escape") setRenaming(null);
                    }}
                    onClick={(event) => event.stopPropagation()}
                    aria-label="Page name"
                  />
                ) : (
                  <span className="studio-page-row__name">{page.name}</span>
                )}
                <span className="studio-page-row__tools" onClick={(event) => event.stopPropagation()}>
                  <button
                    type="button"
                    className="studio-icon-btn"
                    onClick={() => {
                      setRenaming(index);
                      setRenameValue(page.name);
                    }}
                    aria-label={`Rename ${page.name}`}
                  >
                    <span className="text-[10px] font-semibold">Aa</span>
                  </button>
                  <button type="button" className="studio-icon-btn" onClick={() => duplicatePage(index)} aria-label="Duplicate page" disabled={busy}>
                    <Copy className="h-3 w-3" />
                  </button>
                  <button type="button" className="studio-icon-btn" onClick={() => void movePage(index, index - 1)} aria-label="Move page up" disabled={busy || index === 0}>
                    <ChevronUp className="h-3.5 w-3.5" />
                  </button>
                  <button type="button" className="studio-icon-btn" onClick={() => void movePage(index, index + 1)} aria-label="Move page down" disabled={busy || index === pages.length - 1}>
                    <ChevronDown className="h-3.5 w-3.5" />
                  </button>
                  <button type="button" className="studio-icon-btn" onClick={() => removePage(index)} aria-label="Delete page" disabled={busy || pages.length <= 1}>
                    <Trash2 className="h-3 w-3" />
                  </button>
                </span>
              </div>
            ))}
          </div>
        )}
        <button type="button" className="studio-panel-add" style={{ marginTop: 12 }} onClick={addPage} disabled={busy}>
          <Plus className="h-3.5 w-3.5" />
          Add page
        </button>
      </div>
    </>
  );
}
