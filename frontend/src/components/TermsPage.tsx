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
        className="mb-8 inline-flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-3.5 py-2 text-sm font-medium text-gray-700 transition hover:border-gray-300 hover:bg-gray-50"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to FileForge
      </button>

      <div className="rounded-2xl border border-gray-200 bg-white p-8 shadow-sm sm:p-10">
        <div className="mb-8 border-b border-gray-100 pb-6">
          <p className="font-mono text-xs font-medium text-accent">
            Legal &amp; Privacy
          </p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-ink">
            Terms of Service &amp; Privacy Policy
          </h1>
          <p className="mt-2 text-sm text-gray-500">
            Last updated: December 20, 2026
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 mb-8">
          <div className="flex gap-3 rounded-xl border border-gray-100 bg-gray-50/70 p-4">
            <Clock className="mt-0.5 h-5 w-5 shrink-0 text-accent" />
            <div>
              <h2 className="text-sm font-semibold text-ink">
                24-Hour Auto-Deletion
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-gray-600">
                All uploaded inputs and processed outputs are automatically
                expired and deleted from storage within 24 hours.
              </p>
            </div>
          </div>
          <div className="flex gap-3 rounded-xl border border-gray-100 bg-gray-50/70 p-4">
            <Lock className="mt-0.5 h-5 w-5 shrink-0 text-accent" />
            <div>
              <h2 className="text-sm font-semibold text-ink">
                Direct Encrypted Uploads
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-gray-600">
                Files transfer directly to encrypted Amazon S3 storage over
                HTTPS using short-lived presigned URLs.
              </p>
            </div>
          </div>
          <div className="flex gap-3 rounded-xl border border-gray-100 bg-gray-50/70 p-4">
            <Server className="mt-0.5 h-5 w-5 shrink-0 text-accent" />
            <div>
              <h2 className="text-sm font-semibold text-ink">
                Stateless Processing
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-gray-600">
                No user accounts, no tracking databases, and ephemeral Lambda
                cleanup after every single job completes.
              </p>
            </div>
          </div>
          <div className="flex gap-3 rounded-xl border border-gray-100 bg-gray-50/70 p-4">
            <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-accent" />
            <div>
              <h2 className="text-sm font-semibold text-ink">
                No Third-Party Sharing
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-gray-600">
                We never inspect, sell, train models on, or share the contents
                of your documents or images.
              </p>
            </div>
          </div>
        </div>

        <div className="space-y-6 text-sm leading-relaxed text-gray-600">
          <section>
            <h2 className="text-base font-semibold text-ink">
              1. Acceptable Use
            </h2>
            <p className="mt-2">
              You may only upload PDF, text, and image files that you own or have
              the legal right to edit — including when removing watermarks or
              cleaning metadata. You agree not to upload malicious files,
              attempt to abuse or circumvent file size limits (25 MB per file,
              10 files per job), or interfere with the availability of the
              service.
            </p>
          </section>

          <section>
            <h2 className="text-base font-semibold text-ink">
              2. Data Handling &amp; Retention
            </h2>
            <p className="mt-2">
              When you run a job, FileForge generates a random job identifier
              and short-lived presigned URLs (10 minutes for uploads, 15 minutes
              for downloads). Input files and generated outputs are stored
              temporarily under isolated job prefixes in Amazon S3 (ap-south-1
              region) with server-side encryption (AES-256). An automated
              lifecycle policy permanently deletes all files after 24 hours.
            </p>
          </section>

          <section>
            <h2 className="text-base font-semibold text-ink">
              3. Cookies &amp; Analytics
            </h2>
            <p className="mt-2">
              FileForge does not require accounts and does not use advertising
              cookies or cross-site trackers. Standard infrastructure logs (such
              as request timestamps and error codes) may be retained temporarily
              by AWS for reliability and troubleshooting.
            </p>
          </section>

          <section>
            <h2 className="text-base font-semibold text-ink">
              4. Availability &amp; Warranty Disclaimer
            </h2>
            <p className="mt-2">
              FileForge is provided &ldquo;as is&rdquo; without warranties of
              any kind. Always keep your own original backups of important
              documents and images before converting or compressing them.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
