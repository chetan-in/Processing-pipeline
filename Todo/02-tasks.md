# Implementation Tasks

## Phase 1: Project Scaffolding & Infrastructure (`infra/`)
- [x] Initialize monorepo structure (`frontend/`, `backend/api/`, `backend/worker/`, `infra/`, `.github/workflows/`).
- [x] Configure TypeScript (`tsconfig.base.json` + per-workspace configs) and shared types (`types/job.ts`) for API payloads and `manifest.json`.
- [x] Finalize `infra/template.yaml` (AWS SAM) with:
  - [x] Storage S3 bucket with CORS (CloudFront origin + localhost) and 24-hour lifecycle expiration.
  - [x] Frontend S3 bucket + CloudFront distribution with Origin Access Control (OAC).
  - [x] HTTP API Gateway + API Lambda (`nodejs20.x`, `arm64`, 256 MB RAM, `.zip` package).
  - [x] Worker Lambda (`nodejs20.x`, `arm64`, 2048 MB RAM, `.zip` package) + S3 event notification (`prefix: uploads/`, `suffix: manifest.json`).
  - [x] Stack outputs for `FrontendURL`, `ApiEndpoint`, `FrontendBucketName`, `FrontendDistributionId`, and `StorageBucketName`.

## Phase 2: AWS & GitHub Actions CI/CD Setup (`.github/workflows/deploy.yml`)
- [x] Configure AWS IAM OIDC Identity Provider (`githubusercontent.com`) for passwordless GitHub authentication. *(See `infra/OIDC_SETUP.md`.)*
- [x] Create IAM Deploy Role trusting the GitHub repository (`main` branch) with permissions for CloudFormation, S3, Lambda, API Gateway, CloudFront, and IAM. *(Uses immutable GitHub `sub` ID format.)*
- [x] Add `AWS_DEPLOY_ROLE_ARN` to GitHub Repository Secrets.
- [x] Create `.github/workflows/deploy.yml` to run on push to `main`:
  - [x] Install dependencies and build `backend/api` and `backend/worker` (installing `sharp` with `--cpu=arm64 --os=linux`).
  - [x] Run `sam build` and `sam deploy --resolve-s3 --no-confirm-changeset`.
  - [x] Extract `ApiEndpoint`, `FrontendBucketName`, and `FrontendURL` from CloudFormation outputs.
  - [x] Build `frontend/` with `VITE_API_URL` injected, run `aws s3 sync`, and create a CloudFront invalidation (`/*`).

## Phase 3: API Lambda (`backend/api/`)
- [x] Implement `POST /api/jobs/init`:
  - [x] Validate operation type, file count, file sizes, and MIME types.
  - [x] Generate UUID `jobId` and sanitize filenames.
  - [x] Generate 10-minute presigned `PUT` URLs for input files and `manifest.json`.
- [x] Implement `GET /api/jobs/{jobId}`:
  - [x] Check for `outputs/{jobId}/error.json` -> return `FAILED` with error message.
  - [x] Check for `outputs/{jobId}/result.*` -> generate 15-minute presigned `GET` URL with download filename header and return `COMPLETED`.
  - [x] Otherwise return `PROCESSING`.

## Phase 4: Worker Lambda (`backend/worker/`)
- [x] Build S3 event parser to fetch and validate `uploads/{jobId}/manifest.json`.
- [x] Create `/tmp/{jobId}` workspace utility with guaranteed `fs.rm(..., { recursive: true, force: true })` cleanup in a `finally` block.
- [x] Implement **`merge-pdf`** handler using `pdf-lib` (`PDFDocument.create()` + `copyPages` in manifest order).
- [x] Implement **`images-to-pdf`** handler using `pdf-lib` (`embedJpg` / `embedPng`; convert WebP inputs to PNG via `sharp` first).
- [x] Implement **`compress-image`** handler using `sharp` (apply `quality` option; package multiple compressed outputs into a `.zip` via `archiver` or return a single file).
- [x] Wrap execution in `try/catch` to write structured failure details to `outputs/{jobId}/error.json` on unexpected errors.

## Phase 5: Frontend UI (`frontend/`)
- [x] Create an attractive and user-friendly UI (showcase the purpose through animations).
- [x] Create a Terms & Policy page (`#/terms`).
- [x] Build tool selector UI (`Merge PDFs`, `Images to PDF`, `Compress Images`).
- [x] Build drag-and-drop file uploader with client-side size/type validation and drag-to-reorder list (for PDF merging & page ordering).
- [x] Add compression quality slider (`10–100`) and output format selector when `Compress Images` is selected.
- [x] Implement upload orchestrator:
  - [x] Call `POST /api/jobs/init`.
  - [x] Upload all files concurrently via `PUT` to their presigned URLs with progress tracking.
  - [x] Upload `manifest.json` last to trigger processing.
- [x] Implement polling loop (`GET /api/jobs/{jobId}` every 1.5s with max 5 minute timeout) and trigger automatic download on `COMPLETED`.

## Phase 6: Verification & Hardening
- [x] Push to `main` and verify end-to-end GitHub Actions deployment and CloudFront cache invalidation (`https://d1hlhkfq4l15t4.cloudfront.net/`).
- [x] Review & confirm edge-case handling in code:
  - [x] Password-protected & corrupt PDFs (`PDF_ENCRYPTED` / `INVALID_PDF` in `backend/worker/src/processors.ts`).
  - [x] Oversized files (`25 MB`) & max batch count (`10` files) enforced on both client and API Lambda.
  - [x] WebP-to-PDF conversion & EXIF orientation normalization via `sharp`.
- [x] Confirm `/tmp/{jobId}` cleanup uses `finally { await rm(dir, { recursive: true, force: true }); }` in `backend/worker/src/workspace.ts`.
- [x] Confirm 24-hour S3 lifecycle expiration rules (`ExpireUploadsAfter1Day`, `ExpireOutputsAfter1Day`) are defined in `infra/template.yaml`.
  *(Optional live verification via CloudShell: `aws s3api get-bucket-lifecycle-configuration --bucket file-utility-storage-prod-112301475577 --region ap-south-1`.)*

## Phase 7: Features (Images before and after resizing preview)
- [x] In the Compress Images feature , When the user selects the image to compress, show a preview of the image with a dividing line on top and bottom. Before the dividing line, show the original image and after the dividing line, show the compressed image.
- [x] Keep compression quality and output format give option more formats for image compression. *(Added `AVIF`, `TIFF`, and `GIF` end-to-end.)*

## Phase 8: Modify (output name)
- [x] In all the three features, when the user uploads the files, create a file name for the output file on the basis of the input file name (merger of multiple files, then file1_file2_file3.pdf if this breaks the limit of naming then shorten the name of each file take some part of name of the file and append them with underscore saperation). *(Max stem length 80 chars, passed via S3 `download-filename` metadata to `Content-Disposition` and UI.)*
- [x] In the output of the file mention the action also like merged, compresed, convert-to-pdf. *(Uses `_merged`, `_compressed`, and `_converted-to-pdf` suffixes.)*

## Phase 9: Additional Features v1.0
- [x] Recover currupted pdf files check the pdf (Programatically extract the content page by page, Copy surviving pages into a fresh output document). *(`recover-pdf`, outputs `_recovered.pdf`.)*
- [x] Add password protection for pdf files. *(`protect-pdf` via `@cantoo/pdf-lib` AES-256, outputs `_protected.pdf`.)*
- [x] Remove pdf password protection. *(`unlock-pdf` via `@cantoo/pdf-lib`, outputs `_unlocked.pdf`.)*

## Phase 10: Watermark Removal (Invisible AI Marks & Visible Eraser)
### 10A: Invisible AI Watermark & Metadata Cleaner (`clean-metadata` — fits existing Node.js Lambda)
- [x] Add `clean-metadata` operation to `types/job.ts`, API validation, and Worker Lambda (zero extra infra).
- [x] **Images (JPG, PNG, WebP):** Re-encode via `sharp` without `.keepMetadata()` to strip EXIF, XMP, IPTC, and C2PA provenance tags (`_cleaned.<ext>`).
- [x] **PDFs:** Strip document metadata / Info dictionary / XMP streams via `@cantoo/pdf-lib` (`_cleaned.pdf`).
- [x] **Text / Markdown (`.txt`, `.md`):** Port deterministic Layer A Unicode stripper from `guillaumemeyer/watermarks-remover` (zero-width spaces, bidi overrides, exotic spaces, tag chars).
- [ ] Optional upgrade: deploy a separate Python container Lambda (ECR + `exiftool` + `qpdf`) running the exact upstream `guillaumemeyer/watermarks-remover` repo for deep container scrubbing & Office files.

### 10B: Visible Image Watermark Eraser (`remove-watermark` — brush mask + inpainting)
- [x] Build interactive frontend canvas brush tool allowing users to paint over the visible watermark region on an image (adjustable brush size, undo/clear, exports binary mask PNG).
- [x] Add a Python `arm64` Lambda **container image** (ECR) with OpenCV (`cv2.inpaint` Telea/Navier-Stokes — CPU-only, fast, zero GPU needed) triggered by S3 `watermark-manifest.json` (reading both image + mask PNG).
  - *Alternative high-quality mode:* Plug in an optional external AI inpainting API (e.g., LaMa / Replicate / Clipdrop) behind an env flag for complex photo backgrounds.
- [x] Update `infra/template.yaml` and `.github/workflows/deploy.yml` with `WatermarkWorkerFunction`, QEMU `arm64` build setup, and `sam deploy --resolve-image-repos`.
- [x] Return cleaned image with `_dewatermarked.<ext>` suffix and add an explicit ownership/rights notice on `#/terms`.