# Architectural Decisions Log

| # | Decision | Choice | Rationale |
|---|----------|--------|-----------|
| 1 | Init endpoint path | `POST /api/jobs/init` | Matches `02-tasks.md` and cleanly separates job initialization from status polling (`GET /api/jobs/{jobId}`). |
| 2 | Frontend stack | React + Vite + TypeScript + Tailwind CSS | Fast static builds for S3/CloudFront, typed contracts shared with backend via `types/job.ts`. |
| 3 | File size & batch limits | 25 MB per file, max 10 files per job | Balances practical document/photo use cases with fast uploads and safe Lambda `/tmp` (1024 MB) and memory (2048 MB) bounds. |
| 4 | Compress image output format | Keep original by default, optional `webp` / `jpeg` / `png` | Preserves expected behavior while letting users convert to smaller formats like WebP on demand. |
| 5 | Multi-file compression output | Single file returns `result.<ext>`; 2+ files return `result.zip` | Avoids unnecessary zipping for single images while keeping downloads single-click for batches. |
| 6 | AWS region | `ap-south-1` (Mumbai) | Default target region in `.github/workflows/deploy.yml` and `infra/OIDC_SETUP.md`. |
| 7 | Lambda bundling | `esbuild` for both Lambdas; `sharp` externalized for Worker | Tiny cold-start bundles; Linux `arm64` `sharp` binaries installed in CI and copied into `backend/worker/dist/node_modules`. |
| 8 | S3 circular dependency avoidance | Compute bucket ARN via `!Sub` with explicit bucket name | Allows `WorkerFunction` S3 event trigger on `StorageBucket` without CloudFormation dependency cycles. |
| 9 | Client-side routing for Terms page | Hash route (`#/terms`) | Zero extra CloudFront routing rules needed for direct refreshes or deep links. |
