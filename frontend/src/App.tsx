import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Download,
  Eraser,
  Eye,
  EyeOff,
  FileImage,
  FileText,
  GripVertical,
  Image as ImageIcon,
  Layers,
  LifeBuoy,
  Loader2,
  Lock,
  Minimize2,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Unlock,
  Upload,
} from 'lucide-react';
import {
  ALLOWED_MIME_TYPES,
  type ImageOutputFormat,
  type InpaintMethod,
  JOB_LIMITS,
  type JobOperation,
  type JobStatusResponse,
  MAX_FILES_BY_OPERATION,
  MIN_FILES_BY_OPERATION,
} from '../../types/job';
import { HeroGraphic } from './components/HeroGraphic';
import { ImageComparePreview } from './components/ImageComparePreview';
import { TermsPage } from './components/TermsPage';
import {
  WatermarkMaskEditor,
  type WatermarkMaskEditorHandle,
} from './components/WatermarkMaskEditor';
import {
  formatBytes,
  pollJobUntilComplete,
  runUploadPipeline,
  triggerDownload,
} from './lib/api';

type ToolMeta = {
  id: JobOperation;
  label: string;
  shortDesc: string;
  accept: string;
  icon: React.ComponentType<{ className?: string }>;
  cta: string;
};

const TOOLS: ToolMeta[] = [
  {
    id: 'merge-pdf',
    label: 'Merge PDFs',
    shortDesc: 'Combine multiple PDFs in the exact order you arrange.',
    accept: '.pdf,application/pdf',
    icon: Layers,
    cta: 'Merge PDFs',
  },
  {
    id: 'images-to-pdf',
    label: 'Images to PDF',
    shortDesc: 'Convert JPG, PNG, or WebP images into a single PDF.',
    accept: '.jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp',
    icon: FileImage,
    cta: 'Create PDF',
  },
  {
    id: 'compress-image',
    label: 'Compress Images',
    shortDesc: 'Shrink JPG, PNG, or WebP files with adjustable quality.',
    accept: '.jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp',
    icon: Minimize2,
    cta: 'Compress Images',
  },
  {
    id: 'recover-pdf',
    label: 'Recover PDF',
    shortDesc: 'Extract surviving pages from a corrupted PDF into a clean file.',
    accept: '.pdf,application/pdf',
    icon: LifeBuoy,
    cta: 'Recover PDF',
  },
  {
    id: 'protect-pdf',
    label: 'Protect PDF',
    shortDesc: 'Lock a PDF with AES-256 password encryption.',
    accept: '.pdf,application/pdf',
    icon: Lock,
    cta: 'Protect PDF',
  },
  {
    id: 'unlock-pdf',
    label: 'Unlock PDF',
    shortDesc: 'Remove password protection from a PDF you own.',
    accept: '.pdf,application/pdf',
    icon: Unlock,
    cta: 'Unlock PDF',
  },
  {
    id: 'clean-metadata',
    label: 'Clean Metadata',
    shortDesc: 'Strip AI provenance tags, EXIF/XMP, and hidden Unicode.',
    accept:
      '.pdf,.jpg,.jpeg,.png,.webp,.txt,.md,application/pdf,image/jpeg,image/png,image/webp,text/plain,text/markdown',
    icon: ShieldCheck,
    cta: 'Clean File',
  },
  {
    id: 'remove-watermark',
    label: 'Erase Watermark',
    shortDesc: 'Brush over a visible watermark on images you own to erase it.',
    accept: '.jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp',
    icon: Eraser,
    cta: 'Erase Watermark',
  },
];

function resolveUploadMimeType(file: File): string {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.md') || file.type === 'text/x-markdown') {
    return 'text/markdown';
  }
  if (lower.endsWith('.txt') && !file.type) {
    return 'text/plain';
  }
  if (lower.endsWith('.pdf') && !file.type) {
    return 'application/pdf';
  }
  return file.type;
}

const OUTPUT_FORMATS: Array<{ value: ImageOutputFormat; label: string }> = [
  { value: 'original', label: 'Keep original' },
  { value: 'webp', label: 'WebP' },
  { value: 'jpeg', label: 'JPEG' },
  { value: 'png', label: 'PNG' },
  { value: 'avif', label: 'AVIF' },
  { value: 'tiff', label: 'TIFF' },
  { value: 'gif', label: 'GIF' },
];

type JobPhase =
  | 'idle'
  | 'initializing'
  | 'uploading'
  | 'starting'
  | 'processing'
  | 'completed'
  | 'failed';

interface SelectedFile {
  id: string;
  file: File;
}

export default function App() {
  const [route, setRoute] = useState<'app' | 'terms'>(() =>
    window.location.hash === '#/terms' ? 'terms' : 'app',
  );
  const [operation, setOperation] = useState<JobOperation>('merge-pdf');
  const [files, setFiles] = useState<SelectedFile[]>([]);
  const [quality, setQuality] = useState<number>(80);
  const [outputFormat, setOutputFormat] =
    useState<ImageOutputFormat>('original');
  const [pdfPassword, setPdfPassword] = useState<string>('');
  const [confirmPassword, setConfirmPassword] = useState<string>('');
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [inpaintMethod, setInpaintMethod] = useState<InpaintMethod>('telea');
  const [hasWatermarkMask, setHasWatermarkMask] = useState<boolean>(false);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);

  const [phase, setPhase] = useState<JobPhase>('idle');
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [result, setResult] = useState<JobStatusResponse | null>(null);
  const [jobError, setJobError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const maskEditorRef = useRef<WatermarkMaskEditorHandle | null>(null);

  useEffect(() => {
    const onHashChange = () => {
      setRoute(window.location.hash === '#/terms' ? 'terms' : 'app');
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const activeTool = useMemo(
    () => TOOLS.find((t) => t.id === operation) ?? TOOLS[0],
    [operation],
  );

  const isBusy =
    phase === 'initializing' ||
    phase === 'uploading' ||
    phase === 'starting' ||
    phase === 'processing';

  const minFiles = MIN_FILES_BY_OPERATION[operation];
  const maxFiles = MAX_FILES_BY_OPERATION[operation];
  // User selects 1 image in the UI; the mask PNG is exported automatically on submit
  const uiMaxFiles = operation === 'remove-watermark' ? 1 : maxFiles;
  const uiMinFiles = operation === 'remove-watermark' ? 1 : minFiles;
  const isPdfSingleTool =
    operation === 'recover-pdf' ||
    operation === 'protect-pdf' ||
    operation === 'unlock-pdf' ||
    operation === 'clean-metadata' ||
    operation === 'remove-watermark';
  const passwordReady =
    operation !== 'protect-pdf' ||
    (pdfPassword.length > 0 && pdfPassword === confirmPassword);
  const maskReady = operation !== 'remove-watermark' || hasWatermarkMask;
  const canSubmit =
    files.length >= uiMinFiles && passwordReady && maskReady && !isBusy;

  const navigateTo = (target: 'app' | 'terms') => {
    window.location.hash = target === 'terms' ? '#/terms' : '#/';
    setRoute(target);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const resetJobState = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setPhase('idle');
    setUploadProgress(0);
    setResult(null);
    setJobError(null);
    setValidationError(null);
  };

  const handleSelectTool = (nextOp: JobOperation) => {
    if (nextOp === operation || isBusy) return;
    setOperation(nextOp);
    setFiles([]);
    setPdfPassword('');
    setConfirmPassword('');
    setShowPassword(false);
    setHasWatermarkMask(false);
    resetJobState();
  };

  const addFiles = useCallback(
    (incoming: FileList | File[]) => {
      setValidationError(null);
      const allowed = new Set<string>(ALLOWED_MIME_TYPES[operation]);
      const list = Array.from(incoming);
      const rejected: string[] = [];
      const accepted: SelectedFile[] = [];

      const remainingSlots = uiMaxFiles - files.length;
      if (remainingSlots <= 0) {
        setValidationError(
          `Maximum of ${uiMaxFiles} ${uiMaxFiles === 1 ? 'file' : 'files'} per job reached.`,
        );
        return;
      }

      for (const file of list) {
        if (accepted.length >= remainingSlots) {
          rejected.push(
            `Only ${uiMaxFiles} ${uiMaxFiles === 1 ? 'file is' : 'files are'} allowed for this tool.`,
          );
          break;
        }
        if (!allowed.has(resolveUploadMimeType(file))) {
          rejected.push(`"${file.name}" is not a supported file type.`);
          continue;
        }
        if (file.size === 0) {
          rejected.push(`"${file.name}" is empty.`);
          continue;
        }
        if (file.size > JOB_LIMITS.MAX_FILE_SIZE_BYTES) {
          rejected.push(
            `"${file.name}" exceeds ${JOB_LIMITS.MAX_FILE_SIZE_LABEL}.`,
          );
          continue;
        }
        accepted.push({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
          file,
        });
      }

      if (accepted.length > 0) {
        setFiles((prev) => [...prev, ...accepted]);
        if (phase === 'completed' || phase === 'failed') {
          setPhase('idle');
          setResult(null);
          setJobError(null);
        }
      }

      if (rejected.length > 0) {
        setValidationError(rejected.join(' '));
      }
    },
    [files.length, operation, phase, uiMaxFiles],
  );

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDraggingOver(false);
    if (isBusy) return;
    if (e.dataTransfer.files?.length) {
      addFiles(e.dataTransfer.files);
    }
  };

  const handleRemoveFile = (id: string) => {
    setFiles((prev) => prev.filter((item) => item.id !== id));
    setValidationError(null);
  };

  const moveFile = (fromIndex: number, toIndex: number) => {
    if (toIndex < 0 || toIndex >= files.length || fromIndex === toIndex) return;
    setFiles((prev) => {
      const next = [...prev];
      const [moved] = next.splice(fromIndex, 1);
      next.splice(toIndex, 0, moved);
      return next;
    });
  };

  const handleStartJob = async () => {
    if (!canSubmit) return;

    setValidationError(null);
    setJobError(null);
    setResult(null);
    setUploadProgress(0);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      let uploadFiles = files.map((f) => f.file);
      let uploadMimeTypes = files.map((f) => resolveUploadMimeType(f.file));

      if (operation === 'remove-watermark') {
        const maskBlob = await maskEditorRef.current?.exportMaskBlob();
        if (!maskBlob) {
          throw new Error('Please paint over the watermark area before submitting.');
        }
        const maskFile = new File([maskBlob], 'mask.png', { type: 'image/png' });
        uploadFiles = [uploadFiles[0], maskFile];
        uploadMimeTypes = [uploadMimeTypes[0], 'image/png'];
      }

      const jobId = await runUploadPipeline({
        operation,
        files: uploadFiles,
        mimeTypes: uploadMimeTypes,
        options:
          operation === 'compress-image'
            ? { quality, outputFormat }
            : operation === 'protect-pdf' || operation === 'unlock-pdf'
              ? { password: pdfPassword }
              : operation === 'remove-watermark'
                ? { inpaintMethod, inpaintRadius: 5 }
                : undefined,
        onUploadProgress: setUploadProgress,
        onPhaseChange: setPhase,
        signal: controller.signal,
      });

      const finalStatus = await pollJobUntilComplete(jobId, controller.signal);
      if (finalStatus.status === 'FAILED') {
        setPhase('failed');
        setJobError(
          finalStatus.error?.message ?? 'Processing failed. Please try again.',
        );
        return;
      }

      setPhase('completed');
      setResult(finalStatus);
      if (finalStatus.downloadUrl) {
        triggerDownload(finalStatus.downloadUrl, finalStatus.fileName);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      setPhase('failed');
      setJobError(
        err instanceof Error
          ? err.message
          : 'An unexpected error occurred. Please try again.',
      );
    } finally {
      abortRef.current = null;
    }
  };

  if (route === 'terms') {
    return (
      <div className="min-h-screen bg-surface text-ink">
        <TermsPage onBack={() => navigateTo('app')} />
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-surface text-ink">
      {/* Header */}
      <header className="border-b border-gray-200/80 bg-white/80 backdrop-blur-sm">
        <div className="mx-auto flex h-16 max-w-4xl items-center justify-between px-6">
          <button
            type="button"
            onClick={() => navigateTo('app')}
            className="flex items-center gap-2.5 text-left"
          >
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent text-white shadow-sm">
              <Layers className="h-4 w-4" />
            </div>
            <span className="text-base font-semibold tracking-tight text-ink">
              FileForge
            </span>
          </button>
          <span className="hidden rounded-full border border-gray-200 bg-gray-50 px-3 py-1 font-mono text-xs text-gray-500 sm:inline-block">
            Auto-deleted after 24h
          </span>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto flex w-full max-w-4xl flex-1 flex-col px-6 py-10 sm:py-14">
        {/* Hero */}
        <section className="mb-10 text-center">
          <HeroGraphic operation={operation} />
          <h1 className="mt-6 text-3xl font-bold tracking-tight text-ink sm:text-4xl">
            Fast, stateless PDF &amp; image tools
          </h1>
          <p className="mx-auto mt-3 max-w-xl text-sm leading-relaxed text-gray-600 sm:text-base">
            Files upload directly to encrypted temporary storage, process in
            seconds, and automatically expire after 24 hours.
          </p>
        </section>

        {/* Tool Selector */}
        <section
          aria-label="Choose a tool"
          className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
        >
          {TOOLS.map((tool) => {
            const Icon = tool.icon;
            const active = tool.id === operation;
            return (
              <button
                key={tool.id}
                type="button"
                onClick={() => handleSelectTool(tool.id)}
                disabled={isBusy}
                className={`group flex flex-col items-start rounded-xl border p-4 text-left transition ${
                  active
                    ? 'border-accent bg-accent-soft/70 ring-1 ring-accent/30'
                    : 'border-gray-200 bg-white hover:border-gray-300 hover:bg-gray-50/70'
                } ${isBusy ? 'cursor-not-allowed opacity-60' : ''}`}
              >
                <div
                  className={`mb-2.5 flex h-9 w-9 items-center justify-center rounded-lg transition ${
                    active
                      ? 'bg-accent text-white shadow-sm'
                      : 'bg-gray-100 text-gray-600 group-hover:bg-gray-200/80'
                  }`}
                >
                  <Icon className="h-[18px] w-[18px]" />
                </div>
                <span className="text-sm font-semibold text-ink">
                  {tool.label}
                </span>
                <span className="mt-1 text-xs leading-relaxed text-gray-500">
                  {tool.shortDesc}
                </span>
              </button>
            );
          })}
        </section>

        {/* Workspace Card */}
        <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm sm:p-6">
          {/* Dropzone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              if (!isBusy) setIsDraggingOver(true);
            }}
            onDragLeave={() => setIsDraggingOver(false)}
            onDrop={handleDrop}
            onClick={() => !isBusy && fileInputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if ((e.key === 'Enter' || e.key === ' ') && !isBusy) {
                e.preventDefault();
                fileInputRef.current?.click();
              }
            }}
            className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-10 text-center transition ${
              isDraggingOver
                ? 'border-accent bg-accent-soft/60'
                : 'border-gray-200 bg-gray-50/50 hover:border-gray-300 hover:bg-gray-50'
            } ${isBusy ? 'pointer-events-none opacity-60' : ''}`}
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple={uiMaxFiles > 1}
              accept={activeTool.accept}
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) {
                  addFiles(e.target.files);
                }
                e.target.value = '';
              }}
            />
            <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl border border-gray-200 bg-white shadow-sm">
              <Upload className="h-5 w-5 text-accent" />
            </div>
            <p className="text-sm font-medium text-ink">
              Drop {uiMaxFiles === 1 ? 'a file' : 'files'} here or{' '}
              <span className="text-accent underline decoration-accent/40 underline-offset-2">
                browse
              </span>
            </p>
            <p className="mt-1.5 font-mono text-xs text-gray-500">
              {operation === 'images-to-pdf' ||
              operation === 'compress-image' ||
              operation === 'remove-watermark'
                ? 'JPG, PNG, WebP'
                : operation === 'clean-metadata'
                  ? 'PDF, JPG, PNG, WebP, TXT, MD'
                  : 'PDF only'}{' '}
              · Max {JOB_LIMITS.MAX_FILE_SIZE_LABEL}
              {uiMaxFiles === 1
                ? ' · 1 file'
                : ` each · Up to ${uiMaxFiles} files`}
            </p>
          </div>

          {/* Validation Error */}
          {validationError && (
            <div
              role="alert"
              className="mt-4 flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{validationError}</span>
            </div>
          )}

          {/* Compression Options */}
          {operation === 'compress-image' && (
            <div className="mt-5 grid gap-5 rounded-xl border border-gray-100 bg-gray-50/70 p-4 sm:grid-cols-2">
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <label
                    htmlFor="quality-slider"
                    className="text-xs font-semibold text-gray-700"
                  >
                    Compression quality
                  </label>
                  <span className="rounded bg-white px-2 py-0.5 font-mono text-xs font-medium text-accent shadow-sm ring-1 ring-gray-200">
                    {quality}%
                  </span>
                </div>
                <input
                  id="quality-slider"
                  type="range"
                  min={10}
                  max={100}
                  step={1}
                  value={quality}
                  disabled={isBusy}
                  onChange={(e) => setQuality(Number(e.target.value))}
                  className="quality-slider"
                />
                <div className="mt-1.5 flex justify-between font-mono text-[10px] text-gray-400">
                  <span>Smaller size</span>
                  <span>Higher detail</span>
                </div>
              </div>

              <div>
                <span className="mb-2 block text-xs font-semibold text-gray-700">
                  Output format
                </span>
                <div className="flex flex-wrap gap-2">
                  {OUTPUT_FORMATS.map((fmt) => (
                    <button
                      key={fmt.value}
                      type="button"
                      disabled={isBusy}
                      onClick={() => setOutputFormat(fmt.value)}
                      className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                        outputFormat === fmt.value
                          ? 'border-accent bg-accent text-white shadow-sm'
                          : 'border-gray-200 bg-white text-gray-600 hover:border-gray-300'
                      }`}
                    >
                      {fmt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Before / After Preview for Compress Images */}
          {operation === 'compress-image' && files.length > 0 && (
            <ImageComparePreview
              files={files}
              quality={quality}
              outputFormat={outputFormat}
            />
          )}

          {/* Brush-Mask Editor for Erase Watermark */}
          {operation === 'remove-watermark' && files.length > 0 && (
            <WatermarkMaskEditor
              ref={maskEditorRef}
              file={files[0].file}
              disabled={isBusy}
              inpaintMethod={inpaintMethod}
              onMethodChange={setInpaintMethod}
              onMaskChange={setHasWatermarkMask}
            />
          )}

          {/* Password Options for Protect / Unlock PDF */}
          {(operation === 'protect-pdf' || operation === 'unlock-pdf') && (
            <div className="mt-5 grid gap-4 rounded-xl border border-gray-100 bg-gray-50/70 p-4 sm:grid-cols-2">
              <div className={operation === 'unlock-pdf' ? 'sm:col-span-2' : ''}>
                <label
                  htmlFor="pdf-password"
                  className="mb-1.5 block text-xs font-semibold text-gray-700"
                >
                  {operation === 'protect-pdf'
                    ? 'Set PDF password'
                    : 'Current PDF password'}
                </label>
                <div className="relative">
                  <input
                    id="pdf-password"
                    type={showPassword ? 'text' : 'password'}
                    value={pdfPassword}
                    maxLength={128}
                    disabled={isBusy}
                    onChange={(e) => setPdfPassword(e.target.value)}
                    placeholder={
                      operation === 'protect-pdf'
                        ? 'Enter a strong password'
                        : 'Leave blank if only editing-restricted'
                    }
                    className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 pr-10 text-sm text-ink outline-none transition focus:border-accent focus:ring-2 focus:ring-accent/20"
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>

              {operation === 'protect-pdf' && (
                <div>
                  <label
                    htmlFor="pdf-password-confirm"
                    className="mb-1.5 block text-xs font-semibold text-gray-700"
                  >
                    Confirm password
                  </label>
                  <input
                    id="pdf-password-confirm"
                    type={showPassword ? 'text' : 'password'}
                    value={confirmPassword}
                    maxLength={128}
                    disabled={isBusy}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter password"
                    className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-ink outline-none transition focus:border-accent focus:ring-2 focus:ring-accent/20"
                  />
                  {confirmPassword.length > 0 && pdfPassword !== confirmPassword && (
                    <p className="mt-1 text-xs text-red-600">
                      Passwords do not match.
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {/* File Queue */}
          {files.length > 0 && (
            <div className="mt-5">
              <div className="mb-2.5 flex items-center justify-between">
                <p className="text-xs font-semibold text-gray-700">
                  {files.length} {files.length === 1 ? 'file' : 'files'} queued
                  {!isPdfSingleTool && operation !== 'compress-image' && files.length > 1
                    ? ' — drag to reorder'
                    : ''}
                </p>
                {!isBusy && (
                  <button
                    type="button"
                    onClick={() => {
                      setFiles([]);
                      resetJobState();
                    }}
                    className="text-xs font-medium text-gray-500 transition hover:text-red-600"
                  >
                    Clear all
                  </button>
                )}
              </div>

              <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200 bg-white">
                {files.map((item, idx) => (
                  <li
                    key={item.id}
                    draggable={!isBusy && !isPdfSingleTool && operation !== 'compress-image'}
                    onDragStart={() => setDragIndex(idx)}
                    onDragOver={(e) => {
                      if (dragIndex !== null && dragIndex !== idx) {
                        e.preventDefault();
                      }
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (dragIndex !== null) {
                        moveFile(dragIndex, idx);
                        setDragIndex(null);
                      }
                    }}
                    onDragEnd={() => setDragIndex(null)}
                    className={`flex items-center gap-3 px-3.5 py-2.5 transition ${
                      dragIndex === idx ? 'bg-accent-soft/60 opacity-70' : ''
                    }`}
                  >
                    {!isPdfSingleTool && operation !== 'compress-image' && (
                      <GripVertical
                        className="h-4 w-4 shrink-0 cursor-grab text-gray-300 active:cursor-grabbing"
                        aria-hidden="true"
                      />
                    )}

                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gray-100 text-gray-500">
                      {item.file.type === 'application/pdf' ? (
                        <FileText className="h-4 w-4 text-red-500" />
                      ) : (
                        <ImageIcon className="h-4 w-4 text-blue-500" />
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-ink">
                        {item.file.name}
                      </p>
                      <p className="font-mono text-xs text-gray-400">
                        {formatBytes(item.file.size)}
                      </p>
                    </div>

                    {!isBusy && (
                      <div className="flex items-center gap-1">
                        {!isPdfSingleTool && operation !== 'compress-image' && files.length > 1 && (
                          <>
                            <button
                              type="button"
                              aria-label={`Move ${item.file.name} up`}
                              disabled={idx === 0}
                              onClick={() => moveFile(idx, idx - 1)}
                              className="rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700 disabled:opacity-30"
                            >
                              <ArrowUp className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label={`Move ${item.file.name} down`}
                              disabled={idx === files.length - 1}
                              onClick={() => moveFile(idx, idx + 1)}
                              className="rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700 disabled:opacity-30"
                            >
                              <ArrowDown className="h-3.5 w-3.5" />
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          aria-label={`Remove ${item.file.name}`}
                          onClick={() => handleRemoveFile(item.id)}
                          className="rounded p-1 text-gray-400 hover:bg-red-50 hover:text-red-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Status & Progress Panel */}
          {isBusy && (
            <div className="mt-5 rounded-xl border border-blue-100 bg-accent-soft/60 p-4 animate-fade-in-up">
              <div className="flex items-center justify-between text-xs font-medium text-ink">
                <span className="inline-flex items-center gap-2">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" />
                  {phase === 'initializing' && 'Preparing secure upload…'}
                  {phase === 'uploading' &&
                    `Uploading files directly to S3 (${uploadProgress}%)…`}
                  {phase === 'starting' && 'Starting worker job…'}
                  {phase === 'processing' && 'Processing your files…'}
                </span>
                <span className="font-mono text-accent">
                  {phase === 'uploading' ? `${uploadProgress}%` : ''}
                </span>
              </div>
              <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-blue-100">
                {phase === 'uploading' ? (
                  <div
                    className="h-full rounded-full bg-accent transition-all duration-200"
                    style={{ width: `${uploadProgress}%` }}
                  />
                ) : (
                  <div className="h-full w-1/3 rounded-full bg-accent animate-progress-slide" />
                )}
              </div>
            </div>
          )}

          {phase === 'completed' && result?.downloadUrl && (
            <div className="mt-5 flex flex-col items-start justify-between gap-4 rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 sm:flex-row sm:items-center animate-fade-in-up">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
                <div>
                  <p className="text-sm font-semibold text-emerald-900">
                    Your file is ready
                  </p>
                  <p className="mt-0.5 font-mono text-xs text-emerald-700">
                    {result.fileName}
                    {result.fileSize ? ` · ${formatBytes(result.fileSize)}` : ''}
                  </p>
                </div>
              </div>
              <div className="flex w-full gap-2 sm:w-auto">
                <a
                  href={result.downloadUrl}
                  download={result.fileName}
                  className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-emerald-700 sm:flex-none"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download
                </a>
                <button
                  type="button"
                  onClick={() => {
                    setFiles([]);
                    resetJobState();
                  }}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-emerald-200 bg-white px-3 py-2 text-xs font-medium text-emerald-800 transition hover:bg-emerald-50"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  New job
                </button>
              </div>
            </div>
          )}

          {phase === 'failed' && jobError && (
            <div
              role="alert"
              className="mt-5 flex items-start justify-between gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 animate-fade-in-up"
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle className="mt-0.5 h-[18px] w-[18px] shrink-0 text-red-600" />
                <div>
                  <p className="font-semibold">Processing failed</p>
                  <p className="mt-0.5 text-xs text-red-700">{jobError}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={resetJobState}
                className="shrink-0 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-medium text-red-700 transition hover:bg-red-100"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Action Bar */}
          <div className="mt-6 flex flex-col items-center justify-between gap-3 border-t border-gray-100 pt-5 sm:flex-row">
            <p className="text-xs text-gray-500">
              {files.length < uiMinFiles
                ? `Add at least ${uiMinFiles} ${uiMinFiles === 1 ? 'file' : 'files'} to continue.`
                : operation === 'protect-pdf' && !passwordReady
                  ? 'Enter and confirm a matching password to continue.'
                  : operation === 'remove-watermark' && !maskReady
                    ? 'Paint over the watermark region on the image to continue.'
                    : operation === 'compress-image' && files.length > 1
                      ? 'Multiple compressed images will download as a single .zip.'
                      : 'Ready to process.'}
            </p>
            <button
              type="button"
              onClick={handleStartJob}
              disabled={!canSubmit}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-accent px-6 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-accent-hover disabled:cursor-not-allowed disabled:bg-gray-200 disabled:text-gray-400 disabled:shadow-none sm:w-auto"
            >
              {isBusy ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Working…
                </>
              ) : (
                activeTool.cta
              )}
            </button>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-gray-200/80 bg-white/60">
        <div className="mx-auto flex max-w-4xl flex-col items-center justify-between gap-3 px-6 py-6 text-xs text-gray-500 sm:flex-row">
          <p>
            FileForge · Serverless on AWS Lambda &amp; S3 (ap-south-1)
          </p>
          <button
            type="button"
            onClick={() => navigateTo('terms')}
            className="font-medium text-gray-600 underline decoration-gray-300 underline-offset-2 transition hover:text-ink"
          >
            Terms &amp; Privacy Policy
          </button>
        </div>
      </footer>
    </div>
  );
}
