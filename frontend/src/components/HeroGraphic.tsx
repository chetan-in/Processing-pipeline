import type { JobOperation } from '../../../types/job';

interface HeroGraphicProps {
  operation: JobOperation;
}

export function HeroGraphic({ operation }: HeroGraphicProps) {
  return (
    <div
      className="relative mx-auto flex h-36 w-full max-w-sm items-center justify-center overflow-hidden rounded-2xl border border-gray-200/80 bg-white/80 shadow-sm backdrop-blur-sm"
      aria-hidden="true"
    >
      {/* Subtle architectural dot grid */}
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.35]"
        style={{
          backgroundImage: 'radial-gradient(#cbd5e1 1px, transparent 1px)',
          backgroundSize: '16px 16px',
        }}
      />

      {operation === 'merge-pdf' && (
        <div className="relative flex h-24 w-48 items-center justify-center">
          <div className="absolute h-20 w-16 rounded-lg border border-gray-200 bg-white p-2 shadow-sm animate-sheet-left">
            <div className="mb-1.5 h-1.5 w-6 rounded-full bg-red-400/80" />
            <div className="mb-1 h-1 w-full rounded bg-gray-200" />
            <div className="mb-1 h-1 w-4/5 rounded bg-gray-200" />
            <div className="h-1 w-3/5 rounded bg-gray-200" />
          </div>
          <div className="absolute h-20 w-16 rounded-lg border border-gray-200 bg-white p-2 shadow-sm animate-sheet-right">
            <div className="mb-1.5 h-1.5 w-6 rounded-full bg-amber-400/80" />
            <div className="mb-1 h-1 w-full rounded bg-gray-200" />
            <div className="mb-1 h-1 w-3/4 rounded bg-gray-200" />
            <div className="h-1 w-5/6 rounded bg-gray-200" />
          </div>
          <div className="relative z-10 flex h-24 w-[72px] flex-col justify-between rounded-lg border border-blue-200 bg-white p-2.5 shadow-md animate-sheet-pulse">
            <div className="flex items-center justify-between gap-2">
              <div className="h-1.5 w-7 rounded-full bg-accent" />
              <span className="font-mono text-[9px] font-medium text-accent">
                PDF
              </span>
            </div>
            <div className="space-y-1.5">
              <div className="h-1 w-12 rounded bg-blue-100" />
              <div className="h-1 w-10 rounded bg-blue-100" />
              <div className="h-1 w-11 rounded bg-blue-100" />
            </div>
          </div>
        </div>
      )}

      {operation === 'images-to-pdf' && (
        <div className="relative flex h-24 w-48 items-center justify-center">
          <div className="absolute h-16 w-16 overflow-hidden rounded-lg border border-gray-200 bg-gradient-to-br from-emerald-50 to-sky-100 shadow-sm animate-sheet-left">
            <div className="mt-8 h-8 w-full rotate-6 bg-emerald-300/60" />
          </div>
          <div className="absolute h-16 w-16 overflow-hidden rounded-lg border border-gray-200 bg-gradient-to-br from-amber-50 to-orange-100 shadow-sm animate-sheet-right">
            <div className="ml-8 mt-3 h-4 w-4 rounded-full bg-amber-300/80" />
            <div className="mt-4 h-6 w-full -rotate-6 bg-orange-200/70" />
          </div>
          <div className="relative z-10 flex h-24 w-[72px] flex-col gap-1.5 rounded-lg border border-blue-200 bg-white p-2 shadow-md animate-sheet-pulse">
            <div className="h-7 w-14 rounded bg-gradient-to-tr from-blue-100 to-sky-50" />
            <div className="h-7 w-14 rounded bg-gradient-to-tr from-emerald-100 to-teal-50" />
            <span className="text-center font-mono text-[8px] font-medium text-accent">
              PAGE 1–N
            </span>
          </div>
        </div>
      )}

      {operation === 'compress-image' && (
        <div className="relative flex h-24 w-56 items-center justify-center gap-4">
          <div className="flex flex-col items-center gap-1.5">
            <div className="flex h-16 w-16 items-center justify-center rounded-xl border border-gray-200 bg-gradient-to-br from-slate-100 to-blue-100 shadow-sm">
              <span className="font-mono text-[10px] font-medium text-gray-600">
                4.8 MB
              </span>
            </div>
          </div>
          <div className="h-1 w-10 overflow-hidden rounded-full bg-gray-200">
            <div className="h-full w-4 rounded-full bg-accent animate-progress-slide" />
          </div>
          <div className="flex flex-col items-center gap-1.5">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-blue-200 bg-accent-soft shadow-md animate-sheet-pulse">
              <span className="font-mono text-[9px] font-semibold text-accent">
                680 KB
              </span>
            </div>
          </div>
        </div>
      )}

      {(operation === 'recover-pdf' ||
        operation === 'protect-pdf' ||
        operation === 'unlock-pdf' ||
        operation === 'clean-metadata' ||
        operation === 'remove-watermark') && (
        <div className="relative flex h-24 w-48 items-center justify-center">
          <div className="relative z-10 flex h-24 w-[76px] flex-col justify-between rounded-lg border border-blue-200 bg-white p-2.5 shadow-md animate-sheet-pulse">
            <div className="flex items-center justify-between">
              <div className="h-1.5 w-7 rounded-full bg-accent" />
              <span className="font-mono text-[9px] font-medium text-accent">
                {operation === 'clean-metadata'
                  ? 'FILE'
                  : operation === 'remove-watermark'
                    ? 'IMG'
                    : 'PDF'}
              </span>
            </div>
            <div className="space-y-1.5">
              <div className="h-1 w-full rounded bg-blue-100" />
              <div className="h-1 w-4/5 rounded bg-blue-100" />
              <div className="h-1 w-11 rounded bg-blue-100" />
            </div>
            <span className="text-center font-mono text-[8px] font-semibold uppercase tracking-wide text-accent">
              {operation === 'recover-pdf'
                ? 'REPAIR'
                : operation === 'protect-pdf'
                  ? 'AES-256'
                  : operation === 'clean-metadata'
                    ? 'CLEAN'
                    : operation === 'remove-watermark'
                      ? 'ERASE'
                      : 'UNLOCK'}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
