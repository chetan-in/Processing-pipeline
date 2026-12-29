import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowRight,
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
  Menu,
  Minimize2,
  Moon,
  RotateCcw,
  ShieldCheck,
  Sun,
  Trash2,
  Unlock,
  Upload,
  X,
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

const HERO_VIDEO_URL =
  'https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20260818_072341_50851634-bbc3-4c33-9acc-7647d4db44aa.mp4';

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

function BrandMark() {
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="text-ink dark:text-white"
    >
      <g transform="rotate(-22 12 12)">
        <rect x="6" y="4.5" width="4" height="15" rx="2" fill="currentColor" />
        <rect
          x="14"
          y="4.5"
          width="4"
          height="15"
          rx="2"
          fill="currentColor"
          opacity="0.45"
        />
      </g>
    </svg>
  );
}

export default function App() {
  const [route, setRoute] = useState<'app' | 'terms'>(() =>
    window.location.hash === '#/terms' ? 'terms' : 'app',
  );
  const [isDark, setIsDark] = useState<boolean>(() =>
    document.documentElement.classList.contains('dark'),
  );
  const [menuOpen, setMenuOpen] = useState(false);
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
  const workspaceRef = useRef<HTMLElement>(null);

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
      // Ignore storage errors
    }
  }, [isDark]);

  useEffect(() => {
    const onHashChange = () => {
      setRoute(window.location.hash === '#/terms' ? 'terms' : 'app');
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    const onResize = () => {
      if (window.innerWidth >= 900) setMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onResize);
    };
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
    setMenuOpen(false);
    window.location.hash = target === 'terms' ? '#/terms' : '#/';
    setRoute(target);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const scrollToWorkspace = () => {
    setMenuOpen(false);
    if (route !== 'app') {
      navigateTo('app');
      window.setTimeout(() => {
        workspaceRef.current?.scrollIntoView({ behavior: 'smooth' });
      }, 60);
      return;
    }
    workspaceRef.current?.scrollIntoView({ behavior: 'smooth' });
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

  const Header = (
    <header className="relative z-40 mx-auto grid w-full max-w-[1440px] grid-cols-[1fr_auto] items-center gap-3 px-5 pt-5 md:grid-cols-[1fr_auto_1fr] md:px-10 md:pt-6">
      {/* Left: Brand */}
      <button
        type="button"
        onClick={() => navigateTo('app')}
        style={{ '--d': '0.06s' } as React.CSSProperties}
        className="appear-scale inline-flex items-center gap-2 justify-self-start rounded-md text-[15.5px] tracking-[-0.03em] text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black/30 dark:text-white dark:focus-visible:ring-white/40"
      >
        <BrandMark />
        <span>
          <span className="font-semibold">File</span>
          <span className="font-normal text-muted dark:text-muted-dark">
            Forge
          </span>
        </span>
      </button>

      {/* Center: Liquid-metal nav pills */}
      <nav
        aria-label="Primary"
        className="hidden items-center justify-self-center gap-2 md:flex"
      >
        <button type="button" onClick={scrollToWorkspace} className="nav-pill">
          Tools
        </button>
        <button type="button" onClick={scrollToWorkspace} className="nav-pill">
          Workspace
        </button>
        <button
          type="button"
          onClick={() => navigateTo('terms')}
          className="nav-pill"
        >
          Privacy
        </button>
      </nav>

      {/* Right: Theme switch + primary CTA */}
      <div className="flex items-center justify-self-end gap-2">
        <button
          type="button"
          onClick={() => setIsDark((prev) => !prev)}
          aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
          title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
          className="inline-flex h-9 w-9 items-center justify-center rounded-[7px] border border-black/15 bg-white/80 text-ink backdrop-blur-md transition-colors hover:border-black/35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black/30 dark:border-white/20 dark:bg-white/[0.06] dark:text-white dark:hover:border-white/40 dark:focus-visible:ring-white/40"
        >
          {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>

        <button
          type="button"
          onClick={scrollToWorkspace}
          className="btn-solid-wave hidden h-9 px-4 text-[13.5px] sm:inline-flex"
        >
          Launch tool
        </button>

        <button
          type="button"
          aria-label={menuOpen ? 'Close menu' : 'Open menu'}
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((prev) => !prev)}
          className="inline-flex h-9 w-9 items-center justify-center rounded-[7px] border border-black/15 bg-white/80 text-ink md:hidden dark:border-white/20 dark:bg-black/60 dark:text-white"
        >
          {menuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
        </button>
      </div>
    </header>
  );

  const MobileMenu = menuOpen ? (
    <div className="fixed inset-0 z-50 flex flex-col bg-surface/95 px-6 pt-24 backdrop-blur-2xl dark:bg-black/90 md:hidden">
      <button
        type="button"
        aria-label="Close menu"
        onClick={() => setMenuOpen(false)}
        className="absolute right-5 top-5 inline-flex h-9 w-9 items-center justify-center rounded-[7px] border border-black/15 text-ink dark:border-white/20 dark:text-white"
      >
        <X className="h-4 w-4" />
      </button>
      <div className="flex flex-col gap-3">
        <button
          type="button"
          onClick={scrollToWorkspace}
          className="nav-pill h-12 w-full text-base"
        >
          Tools &amp; Workspace
        </button>
        <button
          type="button"
          onClick={() => navigateTo('terms')}
          className="nav-pill h-12 w-full text-base"
        >
          Privacy &amp; Terms
        </button>
        <button
          type="button"
          onClick={scrollToWorkspace}
          className="btn-solid-wave mt-2 h-12 w-full text-base"
        >
          Launch tool
        </button>
      </div>
    </div>
  ) : null;

  if (route === 'terms') {
    return (
      <div className="relative flex min-h-screen flex-col bg-surface text-ink transition-colors dark:bg-black dark:text-white">
        <div className="grain-overlay" aria-hidden="true" />
        {Header}
        {MobileMenu}
        <main className="relative z-10 flex-1">
          <TermsPage onBack={() => navigateTo('app')} />
        </main>
      </div>
    );
  }

  return (
    <div className="relative min-h-screen bg-surface text-ink transition-colors dark:bg-black dark:text-white">
      <div className="grain-overlay" aria-hidden="true" />
      {MobileMenu}

      {/* =================================================================== */}
      {/* HERO (Agent Wave single-frame cinematic composition)                */}
      {/* =================================================================== */}
      <section className="relative flex min-h-[90svh] flex-col justify-between overflow-hidden">
        {/* Ambient wave video background */}
        <div className="pointer-events-none absolute inset-0 z-0 overflow-hidden">
          <video
            className={`hero-video h-full w-full object-cover transition-opacity duration-700 ${
              isDark ? 'opacity-90' : 'opacity-20 invert'
            }`}
            autoPlay
            loop
            muted
            playsInline
            preload="metadata"
            aria-hidden="true"
          >
            <source src={HERO_VIDEO_URL} type="video/mp4" />
          </video>
          {/* Scrim fading seamlessly into surface color */}
          <div className="absolute inset-0 bg-gradient-to-b from-surface/50 via-transparent to-surface dark:from-black/30 dark:via-transparent dark:to-black" />
        </div>

        {Header}

        {/* Bottom-centered hero copy */}
        <div className="relative z-10 mx-auto flex w-full max-w-[900px] flex-1 flex-col items-center justify-end px-5 pb-12 pt-20 text-center md:pb-16">
          {/* Badge */}
          <div
            style={{ '--d': '0.16s' } as React.CSSProperties}
            className="appear-soft mb-5 inline-flex items-center gap-2 rounded-[5px] border border-black/10 bg-white/80 px-3.5 py-2 text-[12.5px] tracking-[-0.01em] text-ink backdrop-blur-md dark:border-white/10 dark:bg-gradient-to-r dark:from-[#404040]/80 dark:via-[#1e1e1e]/90 dark:to-[#0a0a0a]/95 dark:text-[#f2f2f2]"
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="currentColor"
              aria-hidden="true"
              className="opacity-80"
            >
              <path d="M12 2.6C12.55 2.6 12.88 3.15 13.08 4.7c.62 4.7 1.52 5.6 6.22 6.22 1.55.2 2.1.53 2.1 1.08s-.55.88-2.1 1.08c-4.7.62-5.6 1.52-6.22 6.22-.2 1.55-.53 2.1-1.08 2.1s-.88-.55-1.08-2.1c-.62-4.7-1.52-5.6-6.22-6.22C3.15 12.88 2.6 12.55 2.6 12s.55-.88 2.1-1.08c4.7-.62 5.6-1.52 6.22-6.22C11.12 3.15 11.45 2.6 12 2.6Z" />
            </svg>
            Serverless File Infrastructure
          </div>

          {/* Two-line masked H1 with Instrument Serif italic accent */}
          <h1 className="flex flex-col items-center text-[clamp(34px,5.2vw,64px)] font-medium leading-[1.08] tracking-[-0.045em] text-ink dark:text-white">
            <span className="headline-line">
              <span
                style={{ '--d': '0.3s' } as React.CSSProperties}
                className="appear-mask inline-block"
              >
                Process <em className="hero-em">every file</em> without
              </span>
            </span>
            <span className="headline-line">
              <span
                style={{ '--d': '0.46s' } as React.CSSProperties}
                className="appear-mask inline-block"
              >
                sacrificing your privacy.
              </span>
            </span>
          </h1>

          {/* Lede */}
          <p
            style={{ '--d': '0.62s' } as React.CSSProperties}
            className="appear-soft mt-4 max-w-[490px] text-[15.5px] leading-[1.55] tracking-[-0.015em] text-muted dark:text-muted-dark md:text-[16.5px]"
          >
            Merge, repair, protect, and unlock PDFs, compress images, and strip
            hidden metadata — uploaded directly to AES-256 storage and
            auto-deleted in 24 hours.
          </p>

          {/* Actions */}
          <div
            style={{ '--d': '0.78s' } as React.CSSProperties}
            className="appear-soft mt-7 flex w-full flex-col items-center justify-center gap-2.5 sm:w-auto sm:flex-row"
          >
            <button
              type="button"
              onClick={scrollToWorkspace}
              className="btn-solid-wave h-[44px] w-full px-6 text-[14px] sm:w-auto"
            >
              Open workspace
              <ArrowRight className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => navigateTo('terms')}
              className="btn-ghost-wave h-[44px] w-full px-6 text-[14px] sm:w-auto"
            >
              How privacy works
            </button>
          </div>
        </div>

        {/* Bottom 3-stat strip */}
        <div
          style={{ '--d': '0.92s' } as React.CSSProperties}
          className="appear-soft relative z-10 mx-auto flex w-full max-w-[1440px] flex-col items-center justify-between gap-4 px-6 pb-8 text-[13.5px] tracking-[-0.015em] text-ink/80 dark:text-[#d8d8d8] md:flex-row md:px-14 md:pb-10"
        >
          <div className="inline-flex items-center gap-3">
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-black/15 bg-white/80 dark:border-white/20 dark:bg-white/10">
              <Layers className="h-3.5 w-3.5" />
            </span>
            <span className="tabular-nums">7 tools for PDF, image &amp; text</span>
          </div>

          <div className="inline-flex items-center gap-3">
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-black/15 bg-white/80 dark:border-white/20 dark:bg-white/10">
              <Download className="h-3.5 w-3.5" />
            </span>
            <span className="tabular-nums">25 MB per file · up to 10 per job</span>
          </div>

          <div className="inline-flex items-center gap-3">
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-black/15 bg-white/80 dark:border-white/20 dark:bg-white/10">
              <ShieldCheck className="h-3.5 w-3.5" />
            </span>
            <span className="tabular-nums">24h auto-deletion · AES-256 S3</span>
          </div>
        </div>
      </section>

      {/* =================================================================== */}
      {/* INTERACTIVE WORKSPACE                                               */}
      {/* =================================================================== */}
      <main
        id="workspace"
        ref={workspaceRef}
        className="relative z-10 mx-auto w-full max-w-5xl px-5 pb-20 pt-16 sm:px-6 md:pt-24"
      >
        <div className="mb-8 flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <p className="font-mono text-[11px] text-muted dark:text-muted-dark">
              // Workspace
            </p>
            <h2 className="mt-1.5 text-2xl font-medium tracking-[-0.03em] text-ink dark:text-white sm:text-3xl">
              Choose a tool and drop your files
            </h2>
          </div>
          <HeroGraphic operation={operation} />
        </div>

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
                className={`flex items-start gap-3 rounded-xl border px-3.5 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black/30 dark:focus-visible:ring-white/40 ${
                  active
                    ? 'border-black bg-black/[0.04] dark:border-white/55 dark:bg-white/[0.09]'
                    : 'border-black/10 bg-white hover:border-black/25 dark:border-white/10 dark:bg-[#0a0a0c] dark:hover:border-white/25 dark:hover:bg-white/[0.04]'
                } ${isBusy ? 'cursor-not-allowed opacity-50' : ''}`}
              >
                <div
                  className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors ${
                    active
                      ? 'bg-ink text-white dark:bg-white dark:text-black'
                      : 'bg-black/[0.05] text-ink/70 dark:bg-white/[0.07] dark:text-white/75'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <span className="block text-sm font-medium text-ink dark:text-white">
                    {tool.label}
                  </span>
                  <span className="mt-0.5 block text-xs leading-snug text-muted dark:text-muted-dark">
                    {tool.shortDesc}
                  </span>
                </div>
              </button>
            );
          })}
        </section>

        {/* Workspace Panel */}
        <section className="rounded-2xl border border-black/10 bg-white p-5 dark:border-white/12 dark:bg-[#0a0a0c] sm:p-6">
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
            className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed px-6 py-12 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black/30 dark:focus-visible:ring-white/40 ${
              isDraggingOver
                ? 'border-black bg-black/[0.04] dark:border-white/60 dark:bg-white/[0.06]'
                : 'border-black/20 bg-black/[0.015] hover:border-black/35 hover:bg-black/[0.03] dark:border-white/20 dark:bg-white/[0.02] dark:hover:border-white/35 dark:hover:bg-white/[0.04]'
            } ${isBusy ? 'pointer-events-none opacity-50' : ''}`}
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
            <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-lg border border-black/15 bg-white dark:border-white/15 dark:bg-white/[0.05]">
              <Upload className="h-4 w-4 text-ink dark:text-white" />
            </div>
            <p className="text-sm font-medium text-ink dark:text-white">
              Drop {maxFiles === 1 ? 'a file' : 'files'} here or{' '}
              <span className="underline decoration-black/40 underline-offset-4 dark:decoration-white/40">
                browse
              </span>
            </p>
            <p className="mt-1.5 font-mono text-xs tabular-nums text-muted dark:text-muted-dark">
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
            <div className="mt-5 grid gap-5 rounded-xl border border-black/10 bg-black/[0.02] p-4 dark:border-white/10 dark:bg-white/[0.03] sm:grid-cols-2">
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <label
                    htmlFor="quality-slider"
                    className="text-xs font-medium text-ink dark:text-white"
                  >
                    Compression quality
                  </label>
                  <span className="rounded border border-black/10 bg-white px-2 py-0.5 font-mono text-xs font-medium tabular-nums text-ink dark:border-white/15 dark:bg-black dark:text-white">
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
                <div className="mt-1.5 flex justify-between font-mono text-[11px] text-muted dark:text-muted-dark">
                  <span>Smaller size</span>
                  <span>Higher detail</span>
                </div>
              </div>

              <div>
                <span className="mb-2 block text-xs font-medium text-ink dark:text-white">
                  Output format
                </span>
                <div className="flex flex-wrap gap-2">
                  {OUTPUT_FORMATS.map((fmt) => (
                    <button
                      key={fmt.value}
                      type="button"
                      disabled={isBusy}
                      onClick={() => setOutputFormat(fmt.value)}
                      className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black/30 dark:focus-visible:ring-white/40 ${
                        outputFormat === fmt.value
                          ? 'border-ink bg-ink text-white dark:border-white dark:bg-white dark:text-black'
                          : 'border-black/10 bg-white text-ink/70 hover:border-black/30 dark:border-white/10 dark:bg-white/[0.04] dark:text-white/75 dark:hover:border-white/25'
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
            <div className="mt-5 grid gap-4 rounded-xl border border-black/10 bg-black/[0.02] p-4 dark:border-white/10 dark:bg-white/[0.03] sm:grid-cols-2">
              <div className={operation === 'unlock-pdf' ? 'sm:col-span-2' : ''}>
                <label
                  htmlFor="pdf-password"
                  className="mb-1.5 block text-xs font-medium text-ink dark:text-white"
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
                    className="w-full rounded-lg border border-black/15 bg-white px-3 py-2 pr-10 text-sm text-ink outline-none transition-colors placeholder:text-gray-400 focus:border-ink dark:border-white/15 dark:bg-black dark:text-white dark:placeholder:text-white/35 dark:focus:border-white"
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted transition-colors hover:text-ink dark:text-muted-dark dark:hover:text-white"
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
                    className="mb-1.5 block text-xs font-medium text-ink dark:text-white"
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
                    className="w-full rounded-lg border border-black/15 bg-white px-3 py-2 text-sm text-ink outline-none transition-colors placeholder:text-gray-400 focus:border-ink dark:border-white/15 dark:bg-black dark:text-white dark:placeholder:text-white/35 dark:focus:border-white"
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
                <p className="text-xs font-medium tabular-nums text-ink/80 dark:text-white/80">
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
                    className="text-xs font-medium text-muted transition-colors hover:text-red-600 dark:text-muted-dark dark:hover:text-red-400"
                  >
                    Clear all
                  </button>
                )}
              </div>

              <ul className="divide-y divide-black/[0.07] rounded-xl border border-black/10 bg-white dark:divide-white/[0.07] dark:border-white/10 dark:bg-black/60">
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
                      dragIndex === idx ? 'bg-black/[0.04] dark:bg-white/[0.06]' : ''
                    }`}
                  >
                    {!isSingleFileTool && operation !== 'compress-image' && (
                      <GripVertical
                        className="h-4 w-4 shrink-0 cursor-grab text-black/25 active:cursor-grabbing dark:text-white/25"
                        aria-hidden="true"
                      />
                    )}

                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-black/[0.04] text-ink/70 dark:bg-white/[0.06] dark:text-white/70">
                      {item.file.type === 'application/pdf' ? (
                        <FileText className="h-4 w-4" />
                      ) : (
                        <ImageIcon className="h-4 w-4" />
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-ink dark:text-white">
                        {item.file.name}
                      </p>
                      <p className="font-mono text-xs tabular-nums text-muted dark:text-muted-dark">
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
                                className="rounded p-1 text-muted transition-colors hover:bg-black/[0.06] hover:text-ink disabled:opacity-30 dark:text-muted-dark dark:hover:bg-white/10 dark:hover:text-white"
                              >
                                <ArrowUp className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                aria-label={`Move ${item.file.name} down`}
                                disabled={idx === files.length - 1}
                                onClick={() => moveFile(idx, idx + 1)}
                                className="rounded p-1 text-muted transition-colors hover:bg-black/[0.06] hover:text-ink disabled:opacity-30 dark:text-muted-dark dark:hover:bg-white/10 dark:hover:text-white"
                              >
                                <ArrowDown className="h-4 w-4" />
                              </button>
                            </>
                          )}
                        <button
                          type="button"
                          aria-label={`Remove ${item.file.name}`}
                          onClick={() => handleRemoveFile(item.id)}
                          className="rounded p-1 text-muted transition-colors hover:bg-red-50 hover:text-red-600 dark:text-muted-dark dark:hover:bg-red-500/15 dark:hover:text-red-400"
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
            <div className="mt-5 rounded-xl border border-black/15 bg-black/[0.03] p-4 animate-fade-in-up dark:border-white/20 dark:bg-white/[0.05]">
              <div className="flex items-center justify-between text-xs font-medium text-ink dark:text-white">
                <span className="inline-flex items-center gap-2">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  {phase === 'initializing' && 'Preparing secure upload…'}
                  {phase === 'uploading' &&
                    `Uploading files directly to S3 (${uploadProgress}%)…`}
                  {phase === 'starting' && 'Starting worker job…'}
                  {phase === 'processing' && 'Processing your files…'}
                </span>
                <span className="font-mono tabular-nums text-muted dark:text-muted-dark">
                  {phase === 'uploading' ? `${uploadProgress}%` : ''}
                </span>
              </div>
              <div className="mt-2.5 h-1 w-full overflow-hidden rounded-full bg-black/10 dark:bg-white/15">
                {phase === 'uploading' ? (
                  <div
                    className="h-full rounded-full bg-ink transition-[width] duration-200 dark:bg-white"
                    style={{ width: `${uploadProgress}%` }}
                  />
                ) : (
                  <div className="h-full w-1/3 rounded-full bg-ink animate-progress-slide dark:bg-white" />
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
                  className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-emerald-700 sm:flex-none"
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
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-emerald-200 bg-white px-3 py-2 text-xs font-medium text-emerald-800 transition-colors hover:bg-emerald-50 dark:border-emerald-500/30 dark:bg-transparent dark:text-emerald-200 dark:hover:bg-emerald-500/10"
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
                className="shrink-0 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-medium text-red-700 transition-colors hover:bg-red-100 dark:border-red-500/30 dark:bg-transparent dark:text-red-200 dark:hover:bg-red-500/15"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Action Bar */}
          <div className="mt-6 flex flex-col items-center justify-between gap-3 border-t border-black/[0.07] pt-5 dark:border-white/[0.08] sm:flex-row">
            <p className="text-xs text-muted dark:text-muted-dark">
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
              className="btn-solid-wave h-[42px] w-full px-6 text-[13.5px] sm:w-auto"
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
      <footer className="relative z-10 border-t border-black/10 dark:border-white/10">
        <div className="mx-auto flex max-w-[1440px] flex-col items-center justify-between gap-3 px-6 py-6 text-xs text-muted dark:text-muted-dark sm:flex-row md:px-10">
          <p>FileForge · Serverless on AWS Lambda &amp; S3 (ap-south-1)</p>
          <button
            type="button"
            onClick={() => navigateTo('terms')}
            className="font-medium text-ink/75 underline decoration-black/25 underline-offset-4 transition-colors hover:text-ink dark:text-white/75 dark:decoration-white/25 dark:hover:text-white"
          >
            Terms &amp; privacy policy
          </button>
        </div>
      </footer>
    </div>
  );
}
