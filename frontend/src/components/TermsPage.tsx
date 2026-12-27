import { ArrowLeft, Clock, Lock, Server, ShieldCheck } from 'lucide-react';

interface TermsPageProps {
  onBack: () => void;
}

export function TermsPage({ onBack }: TermsPageProps) {
  return (
    <div className="mx-auto w-full max-w-3xl px-6 py-12 animate-fade-in-up">
      <button
        type="button"
        onClick={onBack}
        className="mb-8 inline-flex items-center gap-2 rounded-lg border border-gray-200 bg-panel px-3.5 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 dark:border-white/10 dark:bg-panel-dark dark:text-gray-200 dark:hover:bg-white/5"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to FileForge
      </button>

      <div className="rounded-2xl border border-gray-200 bg-panel p-8 dark:border-white/10 dark:bg-panel-dark sm:p-10">
        <div className="mb-8 border-b border-gray-100 pb-6 dark:border-white/10">
          <p className="font-mono text-xs font-medium text-accent dark:text-blue-400">
            Legal &amp; privacy
          </p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-ink dark:text-ink-dark sm:text-3xl">
            Terms of service &amp; privacy policy
          </h1>
          <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">
            Last updated: December 28, 2026
          </p>
        </div>

        <div className="mb-8 grid gap-4 sm:grid-cols-2">
          <div className="flex gap-3 rounded-xl border border-gray-100 bg-gray-50/70 p-4 dark:border-white/5 dark:bg-white/[0.03]">
            <Clock className="mt-0.5 h-4 w-4 shrink-0 text-accent dark:text-blue-400" />
            <div>
              <h2 className="text-sm font-medium text-ink dark:text-ink-dark">
                24-hour auto-deletion
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-gray-600 dark:text-gray-400">
                All uploaded inputs and processed outputs are automatically
                expired and deleted from storage within 24 hours.
              </p>
            </div>
          </div>
          <div className="flex gap-3 rounded-xl border border-gray-100 bg-gray-50/70 p-4 dark:border-white/5 dark:bg-white/[0.03]">
            <Lock className="mt-0.5 h-4 w-4 shrink-0 text-accent dark:text-blue-400" />
            <div>
              <h2 className="text-sm font-medium text-ink dark:text-ink-dark">
                Direct encrypted uploads
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-gray-600 dark:text-gray-400">
                Files transfer directly to encrypted Amazon S3 storage over
                HTTPS using short-lived presigned URLs.
              </p>
            </div>
          </div>
          <div className="flex gap-3 rounded-xl border border-gray-100 bg-gray-50/70 p-4 dark:border-white/5 dark:bg-white/[0.03]">
            <Server className="mt-0.5 h-4 w-4 shrink-0 text-accent dark:text-blue-400" />
            <div>
              <h2 className="text-sm font-medium text-ink dark:text-ink-dark">
                Stateless processing
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-gray-600 dark:text-gray-400">
                No user accounts, no tracking databases, and ephemeral Lambda
                cleanup after every single job completes.
              </p>
            </div>
          </div>
          <div className="flex gap-3 rounded-xl border border-gray-100 bg-gray-50/70 p-4 dark:border-white/5 dark:bg-white/[0.03]">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-accent dark:text-blue-400" />
            <div>
              <h2 className="text-sm font-medium text-ink dark:text-ink-dark">
                No third-party sharing
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-gray-600 dark:text-gray-400">
                We never inspect, sell, train models on, or share the contents
                of your documents, text files, or images.
              </p>
            </div>
          </div>
        </div>

        <div className="space-y-6 text-sm leading-relaxed text-gray-600 dark:text-gray-300">
          <section>
            <h2 className="text-base font-medium text-ink dark:text-ink-dark">
              1. Acceptable use
            </h2>
            <p className="mt-2">
              You may only upload PDF, text, and image files that you own or have
              the legal right to process. You agree not to upload malicious
              files, attempt to abuse or circumvent file size limits (25 MB per
              file, 10 files per job), or interfere with the availability of the
              service.
            </p>
          </section>

          <section>
            <h2 className="text-base font-medium text-ink dark:text-ink-dark">
              2. Data handling &amp; retention
            </h2>
            <p className="mt-2">
              When you run a job, FileForge generates a random job identifier
              and short-lived presigned URLs (10 minutes for uploads, 15 minutes
              for downloads). Input files and generated outputs are stored
              temporarily under isolated job prefixes in Amazon S3 (ap-south-1
              region) with server-side encryption (AES-256). Passwords used for
              PDF encryption or decryption are handled only in memory during job
              execution and never logged. An automated lifecycle policy
              permanently deletes all files after 24 hours.
            </p>
          </section>

          <section>
            <h2 className="text-base font-medium text-ink dark:text-ink-dark">
              3. Cookies &amp; local storage
            </h2>
            <p className="mt-2">
              FileForge does not require accounts and does not use advertising
              cookies or cross-site trackers. Your light/dark theme choice is
              stored locally in your browser via <code className="font-mono text-xs">localStorage</code>.
              Standard infrastructure logs (such as request timestamps and error
              codes) may be retained temporarily by AWS for reliability and
              troubleshooting.
            </p>
          </section>

          <section>
            <h2 className="text-base font-medium text-ink dark:text-ink-dark">
              4. Availability &amp; warranty disclaimer
            </h2>
            <p className="mt-2">
              FileForge is provided &ldquo;as is&rdquo; without warranties of
              any kind. Always keep your own original backups of important
              documents and images before converting, repairing, or compressing
              them.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
