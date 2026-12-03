import { useState } from "react";
import { motion } from "motion/react";
import { Download, LoaderCircle, X } from "lucide-react";
import { studioApi } from "../../lib/studio/client";
import type { StudioPageRef, StudioProjectMeta } from "../../lib/studio/types";
import { formatDimensionLabel } from "./studio-utils";

interface StudioExportDialogProps {
  project: StudioProjectMeta;
  pages: StudioPageRef[];
  onClose: () => void;
  onToast: (message: string) => void;
  reduceMotion: boolean | null;
}

const RASTER_FORMATS = [
  { id: "png", label: "PNG", hint: "Sharp, supports transparency" },
  { id: "jpeg", label: "JPG", hint: "Smaller file" },
  { id: "webp", label: "WebP", hint: "Modern, compact" },
] as const;

export function StudioExportDialog({ project, pages, onClose, onToast, reduceMotion }: StudioExportDialogProps) {
  const [format, setFormat] = useState<"png" | "jpeg" | "webp" | "pdf">("png");
  const [scale, setScale] = useState(100);
  const [pageIndex, setPageIndex] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isPdf = format === "pdf";

  const runExport = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const input: { format: string; scale?: number; pageIndex?: number } = { format };
      if (!isPdf) input.scale = scale;
      if (typeof pageIndex === "number") input.pageIndex = pageIndex;
      const data = await studioApi.exportProject(project.id, input);
      const anchor = document.createElement("a");
      anchor.href = data.downloadUrl;
      anchor.download = data.fileName;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      onToast(`Exported ${data.fileName}`);
      onClose();
    } catch (exportError) {
      setError(exportError instanceof Error ? exportError.message : "The export failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="studio-dialog">
      <motion.div
        className="studio-scrim"
        onClick={onClose}
        initial={reduceMotion ? false : { opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        aria-hidden="true"
      />
      <motion.div
        className="studio-dialog__card"
        role="dialog"
        aria-modal="true"
        aria-label="Export design"
        initial={reduceMotion ? false : { opacity: 0, y: 10, scale: 0.985 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 6, scale: 0.99 }}
        transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
      >
        <div className="studio-dialog__head">
          <h2>Export “{project.name}”</h2>
          <button type="button" className="studio-icon-btn" onClick={onClose} aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="studio-field">
          <label>Format</label>
          <div className="studio-export-grid">
            {RASTER_FORMATS.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`studio-export-option ${format === item.id ? "is-selected" : ""}`}
                onClick={() => setFormat(item.id)}
                title={item.hint}
              >
                {item.label}
                <span className="font-normal text-[9.5px] text-[var(--clyra-text-tertiary,#929292)]">{item.hint}</span>
              </button>
            ))}
            <button
              type="button"
              className={`studio-export-option ${isPdf ? "is-selected" : ""}`}
              onClick={() => setFormat("pdf")}
              title="One file, all pages"
            >
              PDF
              <span className="font-normal text-[9.5px] text-[var(--clyra-text-tertiary,#929292)]">All pages</span>
            </button>
          </div>
        </div>

        {!isPdf ? (
          <div className="studio-field">
            <label htmlFor="export-scale">Resolution — {scale}%</label>
            <input
              id="export-scale"
              type="range"
              min={50}
              max={300}
              step={50}
              value={scale}
              onChange={(event) => setScale(Number(event.target.value))}
              style={{ width: "100%" }}
            />
            <span className="studio-export-note">
              {formatDimensionLabel(Math.round((project.width * scale) / 100), Math.round((project.height * scale) / 100))} px output ·{" "}
              {scale === 100 ? "original size" : `${scale / 100}× the canvas`}
            </span>
          </div>
        ) : null}

        {pages.length > 1 && !isPdf ? (
          <div className="studio-field">
            <label htmlFor="export-page">Page</label>
            <select
              id="export-page"
              className="studio-select"
              value={pageIndex ?? "all"}
              onChange={(event) => setPageIndex(event.target.value === "all" ? null : Number(event.target.value))}
            >
              <option value="all">All pages (one file each)</option>
              {pages.map((page, index) => (
                <option key={page.id || index} value={index}>
                  {page.name}
                </option>
              ))}
            </select>
          </div>
        ) : null}

        {error ? <p className="mt-3 text-[12px] text-[var(--clyra-danger,#c0392b)]">{error}</p> : null}

        <div className="studio-dialog__actions">
          <button type="button" className="studio-btn" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="studio-btn studio-btn--primary" onClick={() => void runExport()} disabled={busy}>
            {busy ? (
              <>
                <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                Exporting…
              </>
            ) : (
              <>
                <Download className="h-3.5 w-3.5" />
                Export {isPdf ? "PDF" : format.toUpperCase()}
              </>
            )}
          </button>
        </div>
      </motion.div>
    </div>
  );
}
