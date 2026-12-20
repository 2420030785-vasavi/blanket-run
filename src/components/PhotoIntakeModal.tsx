"use client";

import { useEffect, useState } from "react";
import { Camera, CheckCircle2, Loader2, Sparkles, Upload, X } from "lucide-react";
import { FALLBACK_IMAGE, PHOTO_PRESETS } from "@/lib/presets";
import { Bundle, CityName } from "@/lib/types";

/**
 * Downscales uploaded photos to a crisp JPEG (~50-90KB) so the actual uploaded photo
 * fits safely inside DynamoDB's 400KB item limit and renders directly on the bundle card.
 */
function compressImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read image file"));
    reader.onload = () => {
      const rawUrl = typeof reader.result === "string" ? reader.result : "";
      const img = new Image();
      img.onerror = () => resolve(rawUrl);
      img.onload = () => {
        const maxSide = 720;
        let { width, height } = img;
        if (width > maxSide || height > maxSide) {
          const scale = maxSide / Math.max(width, height);
          width = Math.round(width * scale);
          height = Math.round(height * scale);
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) return resolve(rawUrl);
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL("image/jpeg", 0.78));
      };
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  });
}

export function PhotoIntakeModal({
  open,
  defaultCity,
  onClose,
  onVerified,
}: {
  open: boolean;
  defaultCity: CityName;
  onClose: () => void;
  onVerified: (bundle: Bundle) => void;
}) {
  const [selectedPresetId, setSelectedPresetId] = useState<string>(
    PHOTO_PRESETS.find((p) => p.city === defaultCity)?.id || PHOTO_PRESETS[0].id
  );
  const [uploadDataUrl, setUploadDataUrl] = useState<string | null>(null);
  const [city, setCity] = useState<CityName>(defaultCity);
  const [caption, setCaption] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open && !uploadDataUrl) {
      setCity(defaultCity);
      const match = PHOTO_PRESETS.find((p) => p.city === defaultCity);
      if (match) setSelectedPresetId(match.id);
    }
  }, [open, defaultCity, uploadDataUrl]);

  if (!open) return null;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 10_000_000) {
      setError("Please select an image under 10 MB.");
      return;
    }
    setError(null);
    try {
      const compressed = await compressImageToDataUrl(file);
      setUploadDataUrl(compressed);
      setSelectedPresetId("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to process image");
    }
  };

  const handleVerify = async () => {
    setLoading(true);
    setError(null);
    try {
      const usePreset = uploadDataUrl ? undefined : selectedPresetId;
      const presetObj = PHOTO_PRESETS.find((p) => p.id === usePreset);
      const res = await fetch("/api/bundles/verify-photo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          presetId: usePreset,
          imageDataUrl: usePreset ? undefined : uploadDataUrl,
          city: presetObj?.city || city,
          collectionPointId: presetObj?.collectionPointId,
          collectionPointName: presetObj?.collectionPointName,
          caption: caption || presetObj?.description,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Verification failed");
      }
      onVerified(data.bundle);
      setUploadDataUrl(null);
      setCaption("");
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to verify photo");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-start justify-between">
          <div>
            <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-violet-700">
              <Sparkles className="h-3.5 w-3.5" />
              Amazon Bedrock Nova Lite Vision Intake
            </div>
            <h2 className="mt-0.5 text-lg font-semibold text-slate-900">
              Verify Donation Photo
            </h2>
            <p className="text-xs text-slate-500">
              Upload a real photo from your computer or pick a verified sample preset to publish stock.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Sample Photography Presets */}
        <div className="mb-4">
          <div className="mb-2 text-xs font-medium text-slate-700">Quick Sample Photos</div>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {PHOTO_PRESETS.map((preset) => {
              const selected = !uploadDataUrl && selectedPresetId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    setSelectedPresetId(preset.id);
                    setUploadDataUrl(null);
                    setCity(preset.city);
                  }}
                  className={`group overflow-hidden rounded-xl border text-left transition cursor-pointer ${
                    selected
                      ? "border-slate-900 bg-slate-50 ring-1 ring-slate-900"
                      : "border-slate-200 bg-white hover:border-slate-300"
                  }`}
                >
                  <div className="relative h-20 w-full overflow-hidden bg-slate-100">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={preset.svgDataUrl}
                      alt={preset.title}
                      onError={(e) => {
                        (e.currentTarget as HTMLImageElement).src = FALLBACK_IMAGE;
                      }}
                      className="h-full w-full object-cover"
                    />
                    {selected && (
                      <span className="absolute right-1.5 top-1.5 rounded-full bg-white p-0.5 shadow-sm">
                        <CheckCircle2 className="h-3.5 w-3.5 text-slate-900" />
                      </span>
                    )}
                  </div>
                  <div className="p-2">
                    <div className="truncate text-[11px] font-semibold text-slate-900">
                      {preset.title}
                    </div>
                    <div className="truncate text-[10px] text-slate-500">{preset.city}</div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Upload Dropzone + Target City */}
        <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-3.5 py-3 transition hover:border-slate-400 hover:bg-slate-100/70">
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={handleFileChange}
              className="hidden"
            />
            {uploadDataUrl ? (
              <>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={uploadDataUrl}
                  alt="Uploaded preview"
                  className="h-14 w-14 shrink-0 rounded-lg border border-slate-200 object-cover"
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-1 text-xs font-semibold text-emerald-700">
                    <CheckCircle2 className="h-3.5 w-3.5" /> Photo Ready
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Click to choose a different photo
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white border border-slate-200 text-slate-600">
                  <Upload className="h-4 w-4" />
                </div>
                <div>
                  <div className="text-xs font-semibold text-slate-900">
                    Upload photo from computer
                  </div>
                  <div className="text-[11px] text-slate-500">
                    JPG, PNG or WebP • Analyzed by Nova Lite
                  </div>
                </div>
              </>
            )}
          </label>

          <div className="flex flex-col justify-between gap-2">
            <div>
              <div className="mb-1 text-[11px] font-medium text-slate-600">Destination City</div>
              <div className="flex gap-1.5">
                {(["Hyderabad", "Delhi"] as CityName[]).map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setCity(c)}
                    className={`flex-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium cursor-pointer ${
                      city === c
                        ? "border-slate-900 bg-slate-900 text-white"
                        : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                    }`}
                  >
                    {c}
                  </button>
                ))}
              </div>
            </div>
            <input
              type="text"
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              placeholder="Optional note (e.g., 10 knit wool sweaters)"
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-slate-400 focus:outline-none"
            />
          </div>
        </div>

        {error && (
          <div className="mb-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {error}
          </div>
        )}

        <div className="flex items-center justify-end gap-2 border-t border-slate-100 pt-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={handleVerify}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
          >
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Camera className="h-3.5 w-3.5" />}
            Verify & Publish Bundle
          </button>
        </div>
      </div>
    </div>
  );
}
