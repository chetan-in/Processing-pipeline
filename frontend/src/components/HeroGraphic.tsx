import { ArrowRight, FileImage, FileText, Layers, LifeBuoy, Lock, ShieldCheck, Unlock } from 'lucide-react';
import type { JobOperation } from '../../../types/job';

interface HeroGraphicProps {
  operation: JobOperation;
}

const META: Record<
  JobOperation,
  {
    badge: string;
    leftLabel: string;
    rightLabel: string;
    icon: typeof Layers;
  }
> = {
  'merge-pdf': {
    badge: 'Merged output',
    leftLabel: 'a.pdf + b.pdf',
    rightLabel: 'a_b_merged.pdf',
    icon: Layers,
  },
  'images-to-pdf': {
    badge: 'Pages 1–N',
    leftLabel: 'JPG · PNG · WebP',
    rightLabel: 'converted.pdf',
    icon: FileImage,
  },
  'compress-image': {
    badge: '7 formats',
    leftLabel: '4.8 MB',
    rightLabel: '680 KB',
    icon: FileImage,
  },
  'recover-pdf': {
    badge: 'Page-by-page',
    leftLabel: 'Damaged PDF',
    rightLabel: 'recovered.pdf',
    icon: LifeBuoy,
  },
  'protect-pdf': {
    badge: 'AES-256',
    leftLabel: 'Open PDF',
    rightLabel: 'protected.pdf',
    icon: Lock,
  },
  'unlock-pdf': {
    badge: 'Decrypted',
    leftLabel: 'Locked PDF',
    rightLabel: 'unlocked.pdf',
    icon: Unlock,
  },
  'clean-metadata': {
    badge: 'Layer A clean',
    leftLabel: 'EXIF · XMP · ZWSP',
    rightLabel: 'cleaned',
    icon: ShieldCheck,
  },
};

export function HeroGraphic({ operation }: HeroGraphicProps) {
  const info = META[operation];
  const Icon = info.icon;

  return (
    <div
      className="inline-flex flex-wrap items-center justify-center gap-3 rounded-[7px] border border-black/10 bg-white px-3.5 py-2 text-xs transition-colors dark:border-white/12 dark:bg-[#0a0a0c]"
      aria-hidden="true"
    >
      <span className="inline-flex items-center gap-1.5 font-mono tabular-nums text-muted dark:text-muted-dark">
        {operation === 'merge-pdf' ||
        operation === 'recover-pdf' ||
        operation === 'protect-pdf' ||
        operation === 'unlock-pdf' ? (
          <FileText className="h-3.5 w-3.5 opacity-70" />
        ) : (
          <Icon className="h-3.5 w-3.5 opacity-70" />
        )}
        {info.leftLabel}
      </span>

      <ArrowRight className="h-3.5 w-3.5 text-black/25 dark:text-white/25" />

      <span className="inline-flex items-center gap-1.5 font-mono font-medium tabular-nums text-ink dark:text-white">
        <Icon className="h-3.5 w-3.5" />
        {info.rightLabel}
      </span>

      <span className="hidden h-3 w-px bg-black/10 dark:bg-white/15 sm:inline-block" />

      <span className="font-mono text-[11px] text-muted dark:text-muted-dark">
        {info.badge}
      </span>
    </div>
  );
}
