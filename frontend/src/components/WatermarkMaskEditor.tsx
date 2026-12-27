import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import { Eraser, RotateCcw, Undo2 } from 'lucide-react';
import type { InpaintMethod } from '../../../types/job';

interface Point {
  /** Normalized X coordinate in [0, 1] relative to the image natural width */
  x: number;
  /** Normalized Y coordinate in [0, 1] relative to the image natural height */
  y: number;
}

interface Stroke {
  /** Brush radius normalized to image width */
  radiusRatio: number;
  points: Point[];
}

export interface WatermarkMaskEditorHandle {
  exportMaskBlob: () => Promise<Blob | null>;
  hasMask: () => boolean;
}

interface WatermarkMaskEditorProps {
  file: File;
  disabled?: boolean;
  inpaintMethod: InpaintMethod;
  onMethodChange: (method: InpaintMethod) => void;
  onMaskChange: (hasMask: boolean) => void;
}

export const WatermarkMaskEditor = forwardRef<
  WatermarkMaskEditorHandle,
  WatermarkMaskEditorProps
>(function WatermarkMaskEditor(
  { file, disabled = false, inpaintMethod, onMethodChange, onMaskChange },
  ref,
) {
  const imageCanvasRef = useRef<HTMLCanvasElement>(null);
  const maskCanvasRef = useRef<HTMLCanvasElement>(null);
  const loadedImageRef = useRef<HTMLImageElement | null>(null);
  const isDrawingRef = useRef(false);
  const currentStrokeRef = useRef<Stroke | null>(null);

  const [brushSize, setBrushSize] = useState(28);
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [dimensions, setDimensions] = useState<{ width: number; height: number } | null>(
    null,
  );

  const redrawOverlay = useCallback((strokeList: Stroke[]) => {
    const canvas = maskCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = 'rgba(239, 68, 68, 0.55)';
    ctx.fillStyle = 'rgba(239, 68, 68, 0.55)';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (const stroke of strokeList) {
      if (stroke.points.length === 0) continue;
      const lineWidth = Math.max(2, stroke.radiusRatio * canvas.width * 2);
      ctx.lineWidth = lineWidth;
      if (stroke.points.length === 1) {
        ctx.beginPath();
        ctx.arc(
          stroke.points[0].x * canvas.width,
          stroke.points[0].y * canvas.height,
          lineWidth / 2,
          0,
          Math.PI * 2,
        );
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.moveTo(
          stroke.points[0].x * canvas.width,
          stroke.points[0].y * canvas.height,
        );
        for (let i = 1; i < stroke.points.length; i++) {
          ctx.lineTo(
            stroke.points[i].x * canvas.width,
            stroke.points[i].y * canvas.height,
          );
        }
        ctx.stroke();
      }
    }
  }, []);

  // Load image into display canvas whenever file changes
  useEffect(() => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      loadedImageRef.current = img;
      const maxDisplayW = 760;
      const scale = Math.min(1, maxDisplayW / img.naturalWidth);
      const displayW = Math.max(1, Math.round(img.naturalWidth * scale));
      const displayH = Math.max(1, Math.round(img.naturalHeight * scale));

      const imgCanvas = imageCanvasRef.current;
      const mskCanvas = maskCanvasRef.current;
      if (imgCanvas && mskCanvas) {
        imgCanvas.width = displayW;
        imgCanvas.height = displayH;
        mskCanvas.width = displayW;
        mskCanvas.height = displayH;
        const ctx = imgCanvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, displayW, displayH);
        }
        const mctx = mskCanvas.getContext('2d');
        mctx?.clearRect(0, 0, displayW, displayH);
      }

      setDimensions({ width: img.naturalWidth, height: img.naturalHeight });
      setStrokes([]);
      onMaskChange(false);
    };
    img.src = url;

    return () => {
      URL.revokeObjectURL(url);
    };
  }, [file, onMaskChange]);

  useEffect(() => {
    redrawOverlay(strokes);
    onMaskChange(strokes.length > 0);
  }, [strokes, redrawOverlay, onMaskChange]);

  useImperativeHandle(
    ref,
    () => ({
      hasMask: () => strokes.length > 0,
      exportMaskBlob: async () => {
        const img = loadedImageRef.current;
        if (!img || strokes.length === 0) return null;

        const out = document.createElement('canvas');
        out.width = img.naturalWidth;
        out.height = img.naturalHeight;
        const ctx = out.getContext('2d');
        if (!ctx) return null;

        // Pure black background, pure white mask strokes
        ctx.fillStyle = '#000000';
        ctx.fillRect(0, 0, out.width, out.height);
        ctx.strokeStyle = '#ffffff';
        ctx.fillStyle = '#ffffff';
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        for (const stroke of strokes) {
          if (stroke.points.length === 0) continue;
          const lineWidth = Math.max(2, stroke.radiusRatio * out.width * 2);
          ctx.lineWidth = lineWidth;
          if (stroke.points.length === 1) {
            ctx.beginPath();
            ctx.arc(
              stroke.points[0].x * out.width,
              stroke.points[0].y * out.height,
              lineWidth / 2,
              0,
              Math.PI * 2,
            );
            ctx.fill();
          } else {
            ctx.beginPath();
            ctx.moveTo(
              stroke.points[0].x * out.width,
              stroke.points[0].y * out.height,
            );
            for (let i = 1; i < stroke.points.length; i++) {
              ctx.lineTo(
                stroke.points[i].x * out.width,
                stroke.points[i].y * out.height,
              );
            }
            ctx.stroke();
          }
        }

        return new Promise<Blob | null>((resolve) =>
          out.toBlob((blob) => resolve(blob), 'image/png'),
        );
      },
    }),
    [strokes],
  );

  const getNormalizedPoint = (
    e: React.PointerEvent<HTMLCanvasElement>,
  ): Point | null => {
    const canvas = maskCanvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return null;
    return {
      x: Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)),
      y: Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height)),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (disabled) return;
    const canvas = maskCanvasRef.current;
    if (!canvas) return;
    const pt = getNormalizedPoint(e);
    if (!pt) return;

    canvas.setPointerCapture(e.pointerId);
    isDrawingRef.current = true;
    const stroke: Stroke = {
      radiusRatio: brushSize / 2 / canvas.width,
      points: [pt],
    };
    currentStrokeRef.current = stroke;
    redrawOverlay([...strokes, stroke]);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current || !currentStrokeRef.current || disabled) return;
    const pt = getNormalizedPoint(e);
    if (!pt) return;
    currentStrokeRef.current.points.push(pt);
    redrawOverlay([...strokes, currentStrokeRef.current]);
  };

  const finishStroke = () => {
    if (!isDrawingRef.current || !currentStrokeRef.current) return;
    const completed = currentStrokeRef.current;
    isDrawingRef.current = false;
    currentStrokeRef.current = null;
    setStrokes((prev) => [...prev, completed]);
  };

  return (
    <div className="mt-5 rounded-xl border border-gray-200 bg-white p-4 shadow-sm animate-fade-in-up">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-1.5 text-xs font-semibold text-ink">
            <Eraser className="h-3.5 w-3.5 text-accent" />
            Paint over the watermark
          </h2>
          <p className="text-[11px] text-gray-500">
            Brush over logos or text you own the rights to remove.
            {dimensions ? ` (${dimensions.width} × ${dimensions.height}px)` : ''}
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={disabled || strokes.length === 0}
            onClick={() => setStrokes((prev) => prev.slice(0, -1))}
            className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-2.5 py-1 text-xs font-medium text-gray-600 transition hover:bg-gray-50 disabled:opacity-40"
          >
            <Undo2 className="h-3 w-3" />
            Undo
          </button>
          <button
            type="button"
            disabled={disabled || strokes.length === 0}
            onClick={() => setStrokes([])}
            className="inline-flex items-center gap-1 rounded-lg border border-gray-200 px-2.5 py-1 text-xs font-medium text-gray-600 transition hover:bg-gray-50 disabled:opacity-40"
          >
            <RotateCcw className="h-3 w-3" />
            Clear
          </button>
        </div>
      </div>

      {/* Controls */}
      <div className="mb-3 grid gap-4 rounded-lg border border-gray-100 bg-gray-50/70 p-3 sm:grid-cols-2">
        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label
              htmlFor="brush-size"
              className="text-xs font-semibold text-gray-700"
            >
              Brush size
            </label>
            <span className="rounded bg-white px-1.5 py-0.5 font-mono text-[11px] font-medium text-accent ring-1 ring-gray-200">
              {brushSize}px
            </span>
          </div>
          <input
            id="brush-size"
            type="range"
            min={8}
            max={80}
            step={2}
            value={brushSize}
            disabled={disabled}
            onChange={(e) => setBrushSize(Number(e.target.value))}
            className="quality-slider"
          />
        </div>

        <div>
          <span className="mb-1.5 block text-xs font-semibold text-gray-700">
            Inpainting method
          </span>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                { value: 'telea', label: 'Telea (Fast)' },
                { value: 'ns', label: 'Navier-Stokes' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.value}
                type="button"
                disabled={disabled}
                onClick={() => onMethodChange(opt.value)}
                className={`rounded-lg border px-2 py-1.5 text-xs font-medium transition ${
                  inpaintMethod === opt.value
                    ? 'border-accent bg-accent text-white shadow-sm'
                    : 'border-gray-200 bg-white text-gray-600 hover:border-gray-300'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Canvas Stage */}
      <div className="flex justify-center overflow-hidden rounded-xl border border-gray-200 bg-[repeating-conic-gradient(#f3f4f6_0%_25%,#ffffff_0%_50%)_50%_/_16px_16px] p-2">
        <div className="relative inline-block max-w-full">
          <canvas
            ref={imageCanvasRef}
            className="block max-h-[420px] max-w-full rounded-lg object-contain"
          />
          <canvas
            ref={maskCanvasRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={finishStroke}
            onPointerCancel={finishStroke}
            onPointerLeave={finishStroke}
            className={`absolute inset-0 h-full w-full touch-none rounded-lg ${
              disabled ? 'cursor-not-allowed' : 'cursor-crosshair'
            }`}
          />
        </div>
      </div>

      <p className="mt-2.5 text-[11px] text-gray-500">
        {strokes.length === 0
          ? 'No area masked yet — drag across the watermark on the image above.'
          : `${strokes.length} mask ${strokes.length === 1 ? 'stroke' : 'strokes'} ready. Click Erase Watermark to process.`}
      </p>
    </div>
  );
});
