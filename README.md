# FileForge — Serverless File Utility

Stateless serverless web application for PDF and image manipulation on AWS (Lambda `arm64`, S3 presigned URLs, HTTP API Gateway, CloudFront).

## Live Demo (Temporary)

- **Frontend:** https://d3qfi8wpjatssv.cloudfront.net/

## Features

- **Merge PDFs:** Combine multiple PDFs in custom order.
- **Images to PDF:** Convert JPG, PNG, or WebP images into a single PDF.
- **Compress Images:** Compress and convert images (JPEG, PNG, WebP, AVIF, TIFF, GIF) with adjustable quality and an interactive before/after split preview.
- **Smart Output Names:** Automatically derives output filenames from input names with action suffixes (`_merged`, `_compressed`, `_converted-to-pdf`).
- **Auto-Deletion:** All uploaded inputs and processed outputs are automatically deleted after 24 hours via S3 lifecycle rules.

## Local Development

```bash
npm install
npm run typecheck
npm run build
```

For local frontend testing, create `frontend/.env.local` with:

```env
VITE_API_URL=https://<your-api-id>.execute-api.ap-south-1.amazonaws.com
```

Then run:

```bash
npm run dev:frontend
```

## Deployment

Pushes to `main` deploy automatically via GitHub Actions (`.github/workflows/deploy.yml`) using AWS SAM (`infra/template.yaml`) and passwordless OIDC authentication (see `infra/OIDC_SETUP.md`).
