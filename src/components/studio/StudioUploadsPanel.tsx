import { useCallback, useEffect, useRef, useState } from "react";
import { ImagePlus, Plus, Trash2, UploadCloud } from "lucide-react";
import { studioApi } from "../../lib/studio/client";
import type { StudioAsset } from "../../lib/studio/types";
import { formatBytes } from "./studio-utils";

interface StudioUploadsPanelProps {
  projectId: string;
  onToast: (message: string) => void;
}

const MAX_BYTES = 18_000_000;
const ALLOWED = ["image/png", "image/jpeg", "image/webp", "image/gif", "image/svg+xml"];

export function StudioUploadsPanel({ projectId, onToast }: StudioUploadsPanelProps) {
  const [assets, setAssets] = useState<StudioAsset[]>([]);
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const refresh = useCallback(() => {
    void studioApi
      .listUploads()
      .then((data) => setAssets(data.assets))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const uploadFile = useCallback(
    async (file: File) => {
      if (uploading) return;
      if (!ALLOWED.includes(file.type)) {
        onToast("Supported formats: PNG, JPEG, WebP, GIF and SVG.");
        return;
      }
      if (file.size > MAX_BYTES) {
        onToast("Images larger than ~18 MB cannot be uploaded yet.");
        return;
      }
      setUploading(true);
      try {
        const buffer = await file.arrayBuffer();
        const bytes = new Uint8Array(buffer);
        let binary = "";
        const chunk = 0x8000;
        for (let index = 0; index < bytes.length; index += chunk) {
          binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
        }
        const dataBase64 = btoa(binary);
        const data = await studioApi.uploadAsset({ name: file.name, mime: file.type, dataBase64 });
        setAssets((current) => [data.asset, ...current]);
        onToast(`“${file.name}” added to your assets.`);
      } catch (error) {
        onToast(error instanceof Error ? error.message : "The upload failed.");
      } finally {
        setUploading(false);
      }
    },
    [onToast, uploading],
  );

  const addToDesign = async (asset: StudioAsset) => {
    if (busy) return;
    setBusy(asset.id);
    try {
      await studioApi.addAssetToDesign(projectId, { assetId: asset.id, width: 600, height: 400 });
      onToast("Image added to the canvas.");
    } catch (error) {
      onToast(error instanceof Error ? error.message : "The image could not be added.");
    } finally {
      setBusy(null);
    }
  };

  const removeAsset = async (asset: StudioAsset) => {
    if (busy) return;
    setBusy(asset.id);
    try {
      await studioApi.deleteUpload(asset.id);
      setAssets((current) => current.filter((item) => item.id !== asset.id));
    } catch {
      onToast("The upload could not be removed.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <div className="studio-panel__head">
        <h2>Uploads</h2>
        <button
          type="button"
          className="studio-icon-btn"
          onClick={() => fileRef.current?.click()}
          disabled={uploading}
          aria-label="Upload an image"
        >
          <Plus className="h-4 w-4" />
        </button>
      </div>
      <div className="studio-panel__body">
        <input
          ref={fileRef}
          type="file"
          accept={ALLOWED.join(",")}
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void uploadFile(file);
            event.target.value = "";
          }}
        />
        <button
          type="button"
          className={`studio-upload-zone ${dragging ? "is-dragging" : ""}`}
          onClick={() => fileRef.current?.click()}
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            const file = event.dataTransfer.files?.[0];
            if (file) void uploadFile(file);
          }}
          disabled={uploading}
        >
          {uploading ? (
            <>
              <span className="h-4 w-4 animate-spin rounded-full border-[1.5px] border-[var(--clyra-border-strong,rgba(0,0,0,0.1))] border-t-[var(--clyra-accent,#0052fb)]" />
              Uploading…
            </>
          ) : (
            <>
              <UploadCloud className="h-5 w-5" strokeWidth={1.7} />
              Drop an image here or click to browse
              <span style={{ color: "var(--clyra-text-tertiary,#929292)", fontSize: 10.5 }}>PNG · JPEG · WebP · GIF · SVG</span>
            </>
          )}
        </button>

        {assets.length === 0 ? (
          <p className="mt-4 text-center text-[11.5px] leading-relaxed text-[var(--clyra-text-tertiary,#929292)]">
            Images you upload stay reusable across your projects.
          </p>
        ) : (
          <div className="studio-asset-grid">
            {assets.map((asset) => (
              <div key={asset.id} className="studio-asset">
                <img src={`/api/studio/assets/${asset.id}`} alt={asset.name} loading="lazy" />
                <div className="studio-asset__actions">
                  <button
                    type="button"
                    className="studio-icon-btn"
                    onClick={() => void addToDesign(asset)}
                    disabled={busy !== null}
                    aria-label={`Add ${asset.name} to design`}
                    title="Add to design"
                  >
                    <ImagePlus className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    className="studio-icon-btn"
                    onClick={() => void removeAsset(asset)}
                    disabled={busy !== null}
                    aria-label={`Delete ${asset.name}`}
                    title="Delete"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
        {assets.length > 0 ? (
          <p className="mt-3 text-[10.5px] text-[var(--clyra-text-tertiary,#929292)]">
            Hover an image to add it to the canvas or delete it. {assets.length} asset{assets.length === 1 ? "" : "s"} ·{" "}
            {formatBytes(assets.reduce((total, asset) => total + asset.bytes, 0))}
          </p>
        ) : null}
      </div>
    </>
  );
}
