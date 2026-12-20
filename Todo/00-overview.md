# Project Overview: Serverless File Utility (PDF & Image Tools)

## 1. Goal & Scope
Build a fast, stateless, serverless web application for file manipulation without routing binary payloads through API servers.
**Core MVP Features:**
1. **Merge PDFs:** Combine multiple uploaded PDF files into a single PDF in user-specified order.
2. **Images to PDF:** Convert one or more uploaded images (JPG, PNG, WebP) into a single PDF document.
3. **Compress Images:** Optimize and reduce file sizes for uploaded images (JPG, PNG, WebP) with configurable quality.

## 2. Tech Stack & AWS Infrastructure
- **Frontend:** Static web app (HTML/JS/TS) hosted on **Amazon S3**, distributed via **Amazon CloudFront** (HTTPS).
- **Backend Runtime:** **Node.js (v20+ / TypeScript)** running on **AWS Lambda (`arm64` Graviton2)**.
- **Storage:** **Amazon S3** (single bucket with isolated `uploads/{jobId}/` and `outputs/{jobId}/` prefixes, plus a 24-hour lifecycle expiration rule).
- **API & Routing:** **Amazon API Gateway (HTTP API)** for lightweight JSON endpoints (generating presigned URLs, triggering batch jobs, checking job status).
- **Core Node.js Libraries:**
  - `pdf-lib` — Pure JS PDF merging and image-to-PDF embedding (zero native binary issues).
  - `sharp` — High-speed image compression (must target Linux `arm64` for Lambda).
  - `@aws-sdk/client-s3` & `@aws-sdk/s3-request-presigner` — S3 operations and presigned URLs.

## 3. High-Level Architecture & Data Flow
1. **Upload Init:** Client requests presigned `PUT` URLs from API Lambda (`POST /api/jobs`) and receives a `jobId` + upload URLs.
2. **Direct Upload:** Browser uploads raw files directly to `s3://<bucket>/uploads/{jobId}/{index}-{filename}`.
3. **Processing Trigger:**
   - *Single-file image compression:* Triggered automatically via S3 `ObjectCreated` event on `uploads/{jobId}/` (or via explicit start call for consistency).
   - *Multi-file jobs (Merge PDF / Images to PDF):* Browser uploads a `manifest.json` last (or hits `POST /api/jobs/{jobId}/start`) containing ordered file keys and operation parameters.
4. **Execution:** Worker Lambda downloads inputs to `/tmp/{jobId}/`, processes via `pdf-lib` or `sharp`, uploads output to `outputs/{jobId}/result.<ext>`, and cleans up `/tmp/{jobId}/`.
5. **Completion & Download:** Client polls `GET /api/jobs/{jobId}` (checks S3 `HeadObject` on `outputs/{jobId}/` or `error.json`) and downloads via a presigned `GET` URL.

## 4. Non-Functional Constraints & Guardrails
- **No Payload Through API Gateway:** Never pass file bytes through API Gateway (10 MB limit). All file transfers use S3 presigned URLs.
- **No Infinite Loops:** Worker Lambda reads exclusively from `uploads/` and writes exclusively to `outputs/`.
- **Ephemeral Cleanup:** Always delete `/tmp/{jobId}` in a `finally` block to prevent warm-container disk exhaustion.
- **Security:** Strict S3 CORS rules restricted to the CloudFront origin; short-lived presigned URLs (e.g., 5–15 minutes); validate file MIME types and max file sizes before processing.
- **Stateless MVP:** Avoid introducing DynamoDB unless job metadata requires it—use S3 object existence (`outputs/{jobId}/...` and `outputs/{jobId}/error.json`) as the source of truth for job status.

## 5. Planned `todo/` File Structure
- `00-overview.md` — System goals, stack, flow, and architectural guardrails (this file).
- `01-architecture.md` — S3 key schemas, API request/response contracts, IAM permissions, and CORS/lifecycle rules.
- `02-tasks.md` — Step-by-step implementation checklist (IaC setup, API Lambda, Worker Lambda, Frontend UI).
- `decisions.md` — Log of architectural trade-offs and resolved edge cases.
