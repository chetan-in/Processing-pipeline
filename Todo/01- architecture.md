# System Architecture & Contracts

## 1. S3 Bucket Layout & Lifecycle
Use a single storage bucket (`file-utility-storage-<env>`) with isolated prefixes to prevent infinite trigger loops:
- `uploads/{jobId}/{index}-{sanitizedFilename}` — Raw client uploads (e.g., `001-docA.pdf`).
- `uploads/{jobId}/manifest.json` — Uploaded *last* by the client for multi-file jobs; triggers the Worker Lambda via S3 `ObjectCreated` (Suffix: `manifest.json`).
- `outputs/{jobId}/result.{pdf|jpg|png|webp|zip}` — Final processed artifact.
- `outputs/{jobId}/error.json` — Written if processing fails, allowing status polling to surface errors immediately.

**Bucket Policies:**
- **Lifecycle Rule:** Expire and delete all objects under `uploads/` and `outputs/` after `1` day (24 hours).
- **CORS Policy:** Allow `PUT`, `GET`, `HEAD` from the CloudFront origin (and `http://localhost:*` during dev), exposing `ETag`.

## 2. Manifest Schema (`manifest.json`)
Uploaded to `uploads/{jobId}/manifest.json` to start processing:
```json
{
  "jobId": "uuid-v4",
  "operation": "merge-pdf | images-to-pdf | compress-image",
  "files": [
    { "key": "uploads/{jobId}/001-file1.pdf", "originalName": "file1.pdf", "mimeType": "application/pdf" }
  ],
  "options": {
    "quality": 80,
    "outputFormat": "webp"
  }
}
