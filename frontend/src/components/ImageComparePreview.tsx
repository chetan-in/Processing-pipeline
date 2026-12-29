import { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Loader2,
  MoveHorizontal,
} from 'lucide-react';
import type { ImageOutputFormat } from '../../../types/job';
import { formatBytes } from '../lib/api';

interface ImageComparePreviewProps {
  files: Array<{ id: string; file: File }>;
  quality: number;
  outputFormat: ImageOutputFormat;
}

function resolveCanvasMime(
  originalMime: string,
  outputFormat: ImageOutputFormat,
): { mime: string; label: string; isApproximate: boolean } {
  const chosen =
    outputFormat === 'original'
      ? originalMime === 'image/png'
        ? 'png'
        : originalMime === 'image/webp'
          ? 'webp'
          : 'jpeg'
      : outputFormat;

  switch (chosen) {
    case 'jpeg':
      return { mime: 'image/jpeg', label: 'JPEG', isApproximate: false };
    case 'webp':
      return { mime: 'image/webp', label: 'WebP', isApproximate: false };
    case 'png':
      // Canvas PNG ignores quality argument; server uses sharp palette quantization
      return { mime: 'image/png', label: 'PNG', isApproximate: true };
    case 'avif':
      return { mime: 'image/avif', label: 'AVIF', isApproximate: false };
    case 'tiff':
      return { mime: 'image/webp', label: 'TIFF', isApproximate: true };
    case 'gif':
      return { mime: 'image/webp', label: 'GIF', isApproximate: true };
    default:
      return { mime: 'image/jpeg', label: 'JPEG', isApproximate: false };
  }
}

async function encodePreviewBlob(
  imageUrl: string,
  mime: string,
  quality: number,
): Promise<{ blob: Blob; usedFallback: boolean }> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Could not decode image preview.'));
    el.src = imageUrl;
  });

  // Cap preview canvas dimension for snappy live feedback while preserving aspect ratio
  const maxDim = 1600;
  const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
  const width = Math.max(1, Math.round(img.naturalWidth * scale));
  const height = Math.max(1, Math.round(img.naturalHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context is unavailable.');
  }

  ctx.drawImage(img, 0, 0, width, height);

  const tryEncode = (targetMime: string) =>
    new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, targetMime, quality / 100),
    );

  const primary = await tryEncode(mime);
  // Some browsers silently fall back to image/png when asked for unsupported MIME (e.g. image/avif)
  if (primary && (mime === 'image/png' || primary.type === mime)) {
    return { blob: primary, usedFallback: false };
  }

  const fallback = await tryEncode('image/webp');
  if (fallback) {
    return { blob: fallback, usedFallback: true };
  }

  const jpegFallback = await tryEncode('image/jpeg');
  if (jpegFallback) {
    return { blob: jpegFallback, usedFallback: true };
  }

  throw new Error('Browser could not encode preview image.');
}

export function ImageComparePreview({
  files,
  quality,
  outputFormat,
}: ImageComparePreviewProps) {
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [splitPercent, setSplitPercent] = useState(50);

  const [originalUrl, setOriginalUrl] = useState<string | null>(null);
  const [compressedUrl, setCompressedUrl] = useState<string | null>(null);
  const [compressedSize, setCompressedSize] = useState<number | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isApproximate, setIsApproximate] = useState(false);
  const [formatLabel, setFormatLabel] = useState('JPEG');
  const [previewError, setPreviewError] = useState<string | null>(null);

  const safeIndex = Math.min(selectedIndex, Math.max(0, files.length - 1));
  const activeEntry = files[safeIndex];

  useEffect(() => {
    if (selectedIndex >= files.length && files.length > 0) {
      setSelectedIndex(files.length - 1);
    }
  }, [files.length, selectedIndex]);

  // Create/revoke object URL for original image and clear stale compressed preview immediately
  useEffect(() => {
    setCompressedUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setCompressedSize(null);

    if (!activeEntry) {
      setOriginalUrl(null);
      return;
    }
    const url = URL.createObjectURL(activeEntry.file);
    setOriginalUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [activeEntry]);

  // Generate live compressed preview (debounced) whenever file, quality, or format changes
  useEffect(() => {
    if (!activeEntry || !originalUrl) {
      setCompressedUrl(null);
      setCompressedSize(null);
      return;
    }

    let cancelled = false;
    let createdCompressedUrl: string | null = null;
    const { mime, label, isApproximate: approxByFormat } = resolveCanvasMime(
      activeEntry.file.type,
      outputFormat,
    );

    setFormatLabel(label);
    setIsGenerating(true);
    setPreviewError(null);

    const timer = window.setTimeout(() => {
      encodePreviewBlob(originalUrl, mime, quality)
        .then(({ blob, usedFallback }) => {
          if (cancelled) return;
          createdCompressedUrl = URL.createObjectURL(blob);
          setCompressedUrl((prev) => {
            if (prev) URL.revokeObjectURL(prev);
            return createdCompressedUrl;
          });
          setCompressedSize(blob.size);
          setIsApproximate(approxByFormat || usedFallback);
          setIsGenerating(false);
        })
        .catch(() => {
          if (cancelled) return;
          setPreviewError('Could not generate live preview for this image.');
          setIsGenerating(false);
        });
    }, 150);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [activeEntry, originalUrl, quality, outputFormat]);

  // Clean up last compressed URL on unmount
  useEffect(() => {
    return () => {
      setCompressedUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
    };
  }, []);

  if (!activeEntry || !originalUrl) return null;

  const originalSize = activeEntry.file.size;
  const savingsPct =
    compressedSize !== null && originalSize > 0
      ? Math.round(((originalSize - compressedSize) / originalSize) * 100)
      : null;

  return (
    <div className="mt-5 rounded-xl border border-gray-200 bg-panel p-4 animate-fade-in-up dark:border-white/10 dark:bg-panel-dark">
      {/* Header */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-xs font-medium text-ink dark:text-ink-dark">
            Before &amp; after preview
          </h2>
          <p className="text-[11px] text-gray-500 dark:text-gray-400">
            Drag the dividing line to compare original and compressed output
          </p>
        </div>

        {files.length > 1 && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              aria-label="Previous image"
              disabled={safeIndex === 0}
              onClick={() => setSelectedIndex((i) => Math.max(0, i - 1))}
              className="rounded-lg border border-gray-200 p-1 text-gray-600 transition-colors hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:opacity-35 dark:border-white/10 dark:text-gray-300 dark:hover:bg-white/5"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <span className="font-mono text-[11px] tabular-nums text-gray-500 dark:text-gray-400">
              {safeIndex + 1} / {files.length}
            </span>
            <button
              type="button"
              aria-label="Next image"
              disabled={safeIndex === files.length - 1}
              onClick={() =>
                setSelectedIndex((i) => Math.min(files.length - 1, i + 1))
              }
              className="rounded-lg border border-gray-200 p-1 text-gray-600 transition-colors hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:opacity-35 dark:border-white/10 dark:text-gray-300 dark:hover:bg-white/5"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Comparison Stage */}
      <div className="checkerboard relative h-72 w-full select-none overflow-hidden rounded-lg border border-gray-200 sm:h-80 dark:border-white/10">
        {/* Right / Compressed layer (base) */}
        {compressedUrl ? (
          <img
            src={compressedUrl}
            alt={`Compressed preview of ${activeEntry.file.name}`}
            draggable={false}
            className="pointer-events-none absolute inset-0 h-full w-full object-contain"
          />
        ) : (
          <img
            src={originalUrl}
            alt={`Preview of ${activeEntry.file.name}`}
            draggable={false}
            className="pointer-events-none absolute inset-0 h-full w-full object-contain opacity-60"
          />
        )}

        {/* Left / Original layer clipped to splitPercent */}
        <div
          className="pointer-events-none absolute inset-0 overflow-hidden"
          style={{ clipPath: `inset(0 ${100 - splitPercent}% 0 0)` }}
        >
          <img
            src={originalUrl}
            alt={`Original ${activeEntry.file.name}`}
            draggable={false}
            className="h-full w-full object-contain"
          />
        </div>

        {/* Full-height dividing line (top to bottom) */}
        <div
          className="pointer-events-none absolute inset-y-0 z-10 w-0.5 -translate-x-1/2 bg-white shadow-[0_0_8px_rgba(0,0,0,0.55)]"
          style={{ left: `${splitPercent}%` }}
        >
          <div className="absolute left-1/2 top-1/2 flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-white bg-black text-white shadow-md dark:bg-white dark:text-black">
            <MoveHorizontal className="h-4 w-4" />
          </div>
        </div>

        {/* Labels */}
        <div className="pointer-events-none absolute left-3 top-3 z-20 rounded-md bg-black/80 px-2.5 py-1 font-mono text-[11px] font-medium tabular-nums text-white backdrop-blur-sm">
          Original · {formatBytes(originalSize)}
        </div>

        <div className="pointer-events-none absolute right-3 top-3 z-20 flex items-center gap-1.5 rounded-md bg-white/95 px-2.5 py-1 font-mono text-[11px] font-medium tabular-nums text-black backdrop-blur-sm dark:bg-white/90">
          {isGenerating ? (
            <>
              <Loader2 className="h-3 w-3 animate-spin" />
              Updating…
            </>
          ) : (
            <>
              <span>{formatLabel}</span>
              {compressedSize !== null && (
                <span>· {isApproximate ? '~' : ''}{formatBytes(compressedSize)}</span>
              )}
              {savingsPct !== null && savingsPct > 0 && (
                <span className="rounded bg-black/10 px-1 text-[10px]">
                  -{savingsPct}%
                </span>
              )}
            </>
          )}
        </div>

        {/* Accessible drag/keyboard overlay */}
        <input
          type="range"
          min={0}
          max={100}
          value={splitPercent}
          onChange={(e) => setSplitPercent(Number(e.target.value))}
          aria-label="Comparison slider between original and compressed image"
          className="absolute inset-0 z-30 h-full w-full cursor-ew-resize opacity-0"
        />
      </div>

      {/* Footer caption */}
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-gray-500 dark:text-gray-400">
        <span className="truncate font-mono">{activeEntry.file.name}</span>
        {previewError ? (
          <span className="text-red-600 dark:text-red-400">{previewError}</span>
        ) : isApproximate ? (
          <span>
            Approximate preview — exact {formatLabel} output is encoded by the
            server
          </span>
        ) : (
          <span className="tabular-nums">Live preview at {quality}% quality</span>
        )}
      </div>
    </div>
  );
}
