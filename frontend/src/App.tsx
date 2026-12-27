import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Download,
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
  Moon,
  RotateCcw,
  ShieldCheck,
  Sun,
  Trash2,
  Unlock,
  Upload,
} from 'lucide-react';
import {
  ALLOWED_MIME_TYPES,
  type ImageOutputFormat,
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
    shortDesc: 'Combine PDFs in custom order',
    accept: '.pdf,application/pdf',
    icon: Layers,
    cta: 'Merge PDFs',
  },
  {
    id: 'images-to-pdf',
    label: 'Images to PDF',
    shortDesc: 'JPG, PNG, or WebP into one PDF',
    accept: '.jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp',
    icon: FileImage,
    cta: 'Create PDF',
  },
  {
    id: 'compress-image',
    label: 'Compress images',
    shortDesc: 'Resize quality across 7 formats',
    accept: '.jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp',
    icon: Minimize2,
    cta: 'Compress images',
  },
  {
    id: 'recover-pdf',
    label: 'Recover PDF',
    shortDesc: 'Extract surviving pages safely',
    accept: '.pdf,application/pdf',
    icon: LifeBuoy,
    cta: 'Recover PDF',
  },
  {
    id: 'protect-pdf',
    label: 'Protect PDF',
    shortDesc: 'Encrypt with AES-256 password',
    accept: '.pdf,application/pdf',
    icon: Lock,
    cta: 'Protect PDF',
  },
  {
    id: 'unlock-pdf',
    label: 'Unlock PDF',
    shortDesc: 'Remove password protection',
    accept: '.pdf,application/pdf',
    icon: Unlock,
    cta: 'Unlock PDF',
  },
  {
    id: 'clean-metadata',
    label: 'Clean metadata',
    shortDesc: 'Strip EXIF, XMP, and hidden Unicode',
    accept:
      '.pdf,.jpg,.jpeg,.png,.webp,.txt,.md,application/pdf,image/jpeg,image/png,image/webp,text/plain,text/markdown',
    icon: ShieldCheck,
    cta: 'Clean file',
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
  { value: 'original', label: 'Original' },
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

const THEME_STORAGE_KEY = 'fileforge-theme';

export default function App() {
  const [route, setRoute] = useState<'app' | 'terms'>(() =>
    window.location.hash === '#/terms' ? 'terms' : 'app',
  );
  const [isDark, setIsDark] = useState<boolean>(() =>
    document.documentElement.classList.contains('dark'),
  );
  const [operation, setOperation] = useState<JobOperation>('merge-pdf');
  const [files, setFiles] = useState<SelectedFile[]>([]);
  const [quality, setQuality] = useState<number>(80);
  const [outputFormat, setOutputFormat] =
    useState<ImageOutputFormat>('original');
  const [pdfPassword, setPdfPassword] = useState<string>('');
  const [confirmPassword, setConfirmPassword] = useState<string>('');
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);

  const [phase, setPhase] = useState<JobPhase>('idle');
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [result, setResult] = useState<JobStatusResponse | null>(null);
  const [jobError, setJobError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem(THEME_STORAGE_KEY, isDark ? 'dark' : 'light');
    } catch {
      // Ignore storage errors (e.g. private mode restrictions)
    }
  }, [isDark]);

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
  const isSingleFileTool =
    operation === 'recover-pdf' ||
    operation === 'protect-pdf' ||
    operation === 'unlock-pdf' ||
    operation === 'clean-metadata';
  const passwordReady =
    operation !== 'protect-pdf' ||
    (pdfPassword.length > 0 && pdfPassword === confirmPassword);
  const canSubmit = files.length >= minFiles && passwordReady && !isBusy;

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
    resetJobState();
  };

  const addFiles = useCallback(
    (incoming: FileList | File[]) => {
      setValidationError(null);
      const allowed = new Set<string>(ALLOWED_MIME_TYPES[operation]);
      const list = Array.from(incoming);
      const rejected: string[] = [];
      const accepted: SelectedFile[] = [];

      const remainingSlots = maxFiles - files.length;
      if (remainingSlots <= 0) {
        setValidationError(
          `Maximum of ${maxFiles} ${maxFiles === 1 ? 'file' : 'files'} per job reached`,
        );
        return;
      }

      for (const file of list) {
        if (accepted.length >= remainingSlots) {
          rejected.push(
            `Only ${maxFiles} ${maxFiles === 1 ? 'file is' : 'files are'} allowed for this tool`,
          );
          break;
        }
        if (!allowed.has(resolveUploadMimeType(file))) {
          rejected.push(`"${file.name}" is not a supported file type`);
          continue;
        }
        if (file.size === 0) {
          rejected.push(`"${file.name}" is empty`);
          continue;
        }
        if (file.size > JOB_LIMITS.MAX_FILE_SIZE_BYTES) {
          rejected.push(
            `"${file.name}" exceeds ${JOB_LIMITS.MAX_FILE_SIZE_LABEL}`,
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
        setValidationError(rejected.join('. '));
      }
    },
    [files.length, maxFiles, operation, phase],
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
      const jobId = await runUploadPipeline({
        operation,
        files: files.map((f) => f.file),
        mimeTypes: files.map((f) => resolveUploadMimeType(f.file)),
        options:
          operation === 'compress-image'
            ? { quality, outputFormat }
            : operation === 'protect-pdf' || operation === 'unlock-pdf'
              ? { password: pdfPassword }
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

  const ThemeToggleButton = (
    <button
      type="button"
      onClick={() => setIsDark((prev) => !prev)}
      aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
      title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-gray-200 bg-panel text-gray-600 transition-colors hover:bg-gray-50 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 dark:border-white/10 dark:bg-panel-dark dark:text-gray-300 dark:hover:bg-white/5 dark:hover:text-white"
    >
      {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
    </button>
  );

  const Header = (
    <header className="border-b border-gray-200/80 bg-panel/90 backdrop-blur-sm transition-colors dark:border-white/10 dark:bg-panel-dark/90">
      <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-6">
        <button
          type="button"
          onClick={() => navigateTo('app')}
          className="flex items-center gap-2.5 rounded-lg text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
        >
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent text-white">
            <Layers className="h-4 w-4" />
          </div>
          <span className="text-base font-semibold tracking-tight text-ink dark:text-ink-dark">
            FileForge
          </span>
        </button>

        <div className="flex items-center gap-3">
          <span className="hidden font-mono text-xs tabular-nums text-gray-500 dark:text-gray-400 sm:inline-block">
            Auto-deleted after 24h
          </span>
          {ThemeToggleButton}
        </div>
      </div>
    </header>
  );

  if (route === 'terms') {
    return (
      <div className="flex min-h-screen flex-col bg-surface text-ink transition-colors dark:bg-surface-dark dark:text-ink-dark">
        {Header}
        <main className="flex-1">
          <TermsPage onBack={() => navigateTo('app')} />
        </main>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-surface text-ink transition-colors dark:bg-surface-dark dark:text-ink-dark">
      {Header}

      {/* Main Content */}
      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col px-6 py-8 sm:py-10">
        {/* Compact Hero */}
        <section className="mb-8 text-center">
          <h1 className="text-2xl font-semibold tracking-tight text-ink dark:text-ink-dark sm:text-3xl">
            Stateless PDF, image &amp; metadata tools
          </h1>
          <p className="mx-auto mt-2 max-w-xl text-sm leading-relaxed text-gray-600 dark:text-gray-400">
            Files upload directly to encrypted storage, process in seconds, and
            expire automatically after 24 hours.
          </p>
          <div className="mt-4">
            <HeroGraphic operation={operation} />
          </div>
        </section>

        {/* Tool Selector */}
        <section
          aria-label="Choose a tool"
          className="mb-6 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4"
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
                className={`flex items-start gap-3 rounded-xl border px-3.5 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${
                  active
                    ? 'border-accent bg-accent-soft/80 dark:border-blue-500/60 dark:bg-blue-500/10'
                    : 'border-gray-200 bg-panel hover:border-gray-300 hover:bg-gray-50/80 dark:border-white/10 dark:bg-panel-dark dark:hover:border-white/20 dark:hover:bg-white/[0.03]'
                } ${isBusy ? 'cursor-not-allowed opacity-60' : ''}`}
              >
                <div
                  className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors ${
                    active
                      ? 'bg-accent text-white'
                      : 'bg-gray-100 text-gray-600 dark:bg-white/[0.06] dark:text-gray-300'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <span className="block text-sm font-medium text-ink dark:text-ink-dark">
                    {tool.label}
                  </span>
                  <span className="mt-0.5 block text-xs leading-snug text-gray-500 dark:text-gray-400">
                    {tool.shortDesc}
                  </span>
                </div>
              </button>
            );
          })}
        </section>

        {/* Workspace Card */}
        <section className="rounded-2xl border border-gray-200 bg-panel p-5 dark:border-white/10 dark:bg-panel-dark sm:p-6">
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
            className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed px-6 py-10 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${
              isDraggingOver
                ? 'border-accent bg-accent-soft/60 dark:border-blue-400 dark:bg-blue-500/10'
                : 'border-gray-300 bg-gray-50/60 hover:border-gray-400 hover:bg-gray-50 dark:border-white/15 dark:bg-white/[0.02] dark:hover:border-white/25 dark:hover:bg-white/[0.04]'
            } ${isBusy ? 'pointer-events-none opacity-60' : ''}`}
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple={maxFiles > 1}
              accept={activeTool.accept}
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) {
                  addFiles(e.target.files);
                }
                e.target.value = '';
              }}
            />
            <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg border border-gray-200 bg-panel dark:border-white/10 dark:bg-white/[0.04]">
              <Upload className="h-4 w-4 text-accent dark:text-blue-400" />
            </div>
            <p className="text-sm font-medium text-ink dark:text-ink-dark">
              Drop {maxFiles === 1 ? 'a file' : 'files'} here or{' '}
              <span className="text-accent underline decoration-accent/40 underline-offset-2 dark:text-blue-400">
                browse
              </span>
            </p>
            <p className="mt-1.5 font-mono text-xs tabular-nums text-gray-500 dark:text-gray-400">
              {operation === 'images-to-pdf' || operation === 'compress-image'
                ? 'JPG, PNG, WebP'
                : operation === 'clean-metadata'
                  ? 'PDF, JPG, PNG, WebP, TXT, MD'
                  : 'PDF only'}{' '}
              · Max {JOB_LIMITS.MAX_FILE_SIZE_LABEL}
              {maxFiles === 1 ? ' · 1 file' : ` each · Up to ${maxFiles} files`}
            </p>
          </div>

          {/* Validation Error */}
          {validationError && (
            <div
              role="alert"
              className="mt-4 flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{validationError}</span>
            </div>
          )}

          {/* Compression Options */}
          {operation === 'compress-image' && (
            <div className="mt-5 grid gap-5 rounded-xl border border-gray-100 bg-gray-50/70 p-4 dark:border-white/5 dark:bg-white/[0.02] sm:grid-cols-2">
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <label
                    htmlFor="quality-slider"
                    className="text-xs font-medium text-gray-700 dark:text-gray-300"
                  >
                    Compression quality
                  </label>
                  <span className="rounded bg-panel px-2 py-0.5 font-mono text-xs font-medium tabular-nums text-accent ring-1 ring-gray-200 dark:bg-white/[0.06] dark:text-blue-400 dark:ring-white/10">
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
                <div className="mt-1.5 flex justify-between font-mono text-[11px] text-gray-500 dark:text-gray-400">
                  <span>Smaller size</span>
                  <span>Higher detail</span>
                </div>
              </div>

              <div>
                <span className="mb-2 block text-xs font-medium text-gray-700 dark:text-gray-300">
                  Output format
                </span>
                <div className="flex flex-wrap gap-2">
                  {OUTPUT_FORMATS.map((fmt) => (
                    <button
                      key={fmt.value}
                      type="button"
                      disabled={isBusy}
                      onClick={() => setOutputFormat(fmt.value)}
                      className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 ${
                        outputFormat === fmt.value
                          ? 'border-accent bg-accent text-white'
                          : 'border-gray-200 bg-panel text-gray-600 hover:border-gray-300 dark:border-white/10 dark:bg-white/[0.04] dark:text-gray-300 dark:hover:border-white/20'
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

          {/* Password Options for Protect / Unlock PDF */}
          {(operation === 'protect-pdf' || operation === 'unlock-pdf') && (
            <div className="mt-5 grid gap-4 rounded-xl border border-gray-100 bg-gray-50/70 p-4 dark:border-white/5 dark:bg-white/[0.02] sm:grid-cols-2">
              <div className={operation === 'unlock-pdf' ? 'sm:col-span-2' : ''}>
                <label
                  htmlFor="pdf-password"
                  className="mb-1.5 block text-xs font-medium text-gray-700 dark:text-gray-300"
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
                    className="w-full rounded-lg border border-gray-200 bg-panel px-3 py-2 pr-10 text-sm text-ink outline-none transition-colors placeholder:text-gray-400 focus:border-accent focus:ring-2 focus:ring-accent/20 dark:border-white/10 dark:bg-surface-dark dark:text-ink-dark dark:placeholder:text-gray-500"
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 transition-colors hover:text-gray-600 focus-visible:outline-none dark:hover:text-gray-200"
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
                    className="mb-1.5 block text-xs font-medium text-gray-700 dark:text-gray-300"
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
                    className="w-full rounded-lg border border-gray-200 bg-panel px-3 py-2 text-sm text-ink outline-none transition-colors placeholder:text-gray-400 focus:border-accent focus:ring-2 focus:ring-accent/20 dark:border-white/10 dark:bg-surface-dark dark:text-ink-dark dark:placeholder:text-gray-500"
                  />
                  {confirmPassword.length > 0 && pdfPassword !== confirmPassword && (
                    <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                      Passwords do not match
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
                <p className="text-xs font-medium tabular-nums text-gray-700 dark:text-gray-300">
                  {files.length} {files.length === 1 ? 'file' : 'files'} queued
                  {!isSingleFileTool &&
                  operation !== 'compress-image' &&
                  files.length > 1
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
                    className="text-xs font-medium text-gray-500 transition-colors hover:text-red-600 dark:text-gray-400 dark:hover:text-red-400"
                  >
                    Clear all
                  </button>
                )}
              </div>

              <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200 bg-panel dark:divide-white/5 dark:border-white/10 dark:bg-surface-dark/50">
                {files.map((item, idx) => (
                  <li
                    key={item.id}
                    draggable={
                      !isBusy &&
                      !isSingleFileTool &&
                      operation !== 'compress-image'
                    }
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
                    className={`flex items-center gap-3 px-3.5 py-2.5 transition-colors ${
                      dragIndex === idx
                        ? 'bg-accent-soft/60 opacity-70 dark:bg-blue-500/10'
                        : ''
                    }`}
                  >
                    {!isSingleFileTool && operation !== 'compress-image' && (
                      <GripVertical
                        className="h-4 w-4 shrink-0 cursor-grab text-gray-300 active:cursor-grabbing dark:text-gray-600"
                        aria-hidden="true"
                      />
                    )}

                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gray-100 text-gray-500 dark:bg-white/[0.06] dark:text-gray-400">
                      {item.file.type === 'application/pdf' ? (
                        <FileText className="h-4 w-4" />
                      ) : (
                        <ImageIcon className="h-4 w-4" />
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-ink dark:text-ink-dark">
                        {item.file.name}
                      </p>
                      <p className="font-mono text-xs tabular-nums text-gray-500 dark:text-gray-400">
                        {formatBytes(item.file.size)}
                      </p>
                    </div>

                    {!isBusy && (
                      <div className="flex items-center gap-1">
                        {!isSingleFileTool &&
                          operation !== 'compress-image' &&
                          files.length > 1 && (
                            <>
                              <button
                                type="button"
                                aria-label={`Move ${item.file.name} up`}
                                disabled={idx === 0}
                                onClick={() => moveFile(idx, idx - 1)}
                                className="rounded p-1 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-700 disabled:opacity-30 dark:hover:bg-white/10 dark:hover:text-gray-200"
                              >
                                <ArrowUp className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                aria-label={`Move ${item.file.name} down`}
                                disabled={idx === files.length - 1}
                                onClick={() => moveFile(idx, idx + 1)}
                                className="rounded p-1 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-700 disabled:opacity-30 dark:hover:bg-white/10 dark:hover:text-gray-200"
                              >
                                <ArrowDown className="h-4 w-4" />
                              </button>
                            </>
                          )}
                        <button
                          type="button"
                          aria-label={`Remove ${item.file.name}`}
                          onClick={() => handleRemoveFile(item.id)}
                          className="rounded p-1 text-gray-400 transition-colors hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-500/10 dark:hover:text-red-400"
                        >
                          <Trash2 className="h-4 w-4" />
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
            <div className="mt-5 rounded-xl border border-blue-200/70 bg-accent-soft/60 p-4 animate-fade-in-up dark:border-blue-500/30 dark:bg-blue-500/10">
              <div className="flex items-center justify-between text-xs font-medium text-ink dark:text-ink-dark">
                <span className="inline-flex items-center gap-2">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-accent dark:text-blue-400" />
                  {phase === 'initializing' && 'Preparing secure upload…'}
                  {phase === 'uploading' &&
                    `Uploading files directly to S3 (${uploadProgress}%)…`}
                  {phase === 'starting' && 'Starting worker job…'}
                  {phase === 'processing' && 'Processing your files…'}
                </span>
                <span className="font-mono tabular-nums text-accent dark:text-blue-400">
                  {phase === 'uploading' ? `${uploadProgress}%` : ''}
                </span>
              </div>
              <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-blue-100 dark:bg-blue-950">
                {phase === 'uploading' ? (
                  <div
                    className="h-full rounded-full bg-accent transition-[transform] duration-200"
                    style={{ width: `${uploadProgress}%` }}
                  />
                ) : (
                  <div className="h-full w-1/3 rounded-full bg-accent animate-progress-slide" />
                )}
              </div>
            </div>
          )}

          {phase === 'completed' && result?.downloadUrl && (
            <div className="mt-5 flex flex-col items-start justify-between gap-4 rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 animate-fade-in-up dark:border-emerald-500/30 dark:bg-emerald-500/10 sm:flex-row sm:items-center">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <div>
                  <p className="text-sm font-medium text-emerald-900 dark:text-emerald-200">
                    Your file is ready
                  </p>
                  <p className="mt-0.5 font-mono text-xs tabular-nums text-emerald-700 dark:text-emerald-300">
                    {result.fileName}
                    {result.fileSize ? ` · ${formatBytes(result.fileSize)}` : ''}
                  </p>
                </div>
              </div>
              <div className="flex w-full gap-2 sm:w-auto">
                <a
                  href={result.downloadUrl}
                  download={result.fileName}
                  className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40 sm:flex-none"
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
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-emerald-200 bg-panel px-3 py-2 text-xs font-medium text-emerald-800 transition-colors hover:bg-emerald-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40 dark:border-emerald-500/30 dark:bg-transparent dark:text-emerald-200 dark:hover:bg-emerald-500/10"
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
              className="mt-5 flex items-start justify-between gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 animate-fade-in-up dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-200"
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />
                <div>
                  <p className="font-medium">Processing failed</p>
                  <p className="mt-0.5 text-xs text-red-700 dark:text-red-300">
                    {jobError}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={resetJobState}
                className="shrink-0 rounded-lg border border-red-200 bg-panel px-3 py-1.5 text-xs font-medium text-red-700 transition-colors hover:bg-red-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500/40 dark:border-red-500/30 dark:bg-transparent dark:text-red-200 dark:hover:bg-red-500/15"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Action Bar */}
          <div className="mt-6 flex flex-col items-center justify-between gap-3 border-t border-gray-100 pt-5 dark:border-white/5 sm:flex-row">
            <p className="text-xs text-gray-500 dark:text-gray-400">
              {files.length < minFiles
                ? `Add at least ${minFiles} ${minFiles === 1 ? 'file' : 'files'} to continue`
                : operation === 'protect-pdf' && !passwordReady
                  ? 'Enter and confirm a matching password to continue'
                  : operation === 'compress-image' && files.length > 1
                    ? 'Multiple compressed images will download as a single .zip'
                    : 'Ready to process'}
            </p>
            <button
              type="button"
              onClick={handleStartJob}
              disabled={!canSubmit}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-accent px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-accent-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:cursor-not-allowed disabled:bg-gray-200 disabled:text-gray-400 dark:disabled:bg-white/10 dark:disabled:text-gray-500 sm:w-auto"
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
      <footer className="border-t border-gray-200/80 bg-panel/60 dark:border-white/10 dark:bg-panel-dark/60">
        <div className="mx-auto flex max-w-5xl flex-col items-center justify-between gap-3 px-6 py-5 text-xs text-gray-500 dark:text-gray-400 sm:flex-row">
          <p>FileForge · Serverless on AWS Lambda &amp; S3 (ap-south-1)</p>
          <button
            type="button"
            onClick={() => navigateTo('terms')}
            className="font-medium text-gray-600 underline decoration-gray-300 underline-offset-2 transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 dark:text-gray-300 dark:decoration-white/20 dark:hover:text-white"
          >
            Terms &amp; privacy policy
          </button>
        </div>
      </footer>
    </div>
  );
}
