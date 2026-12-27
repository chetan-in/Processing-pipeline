import json
import os
import re
import shutil
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.parse import unquote_plus

import boto3
import cv2
import numpy as np

s3 = boto3.client("s3")

MAX_OUTPUT_STEM_LENGTH = 80
MANIFEST_KEY_RE = re.compile(r"^uploads/([^/]+)/watermark-manifest\.json$")


class JobProcessingError(Exception):
    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code
        self.message = message


def extract_job_id(key: str) -> str | None:
    match = MANIFEST_KEY_RE.match(key)
    return match.group(1) if match else None


def sanitize_stem(raw_name: str) -> str:
    stem = Path(raw_name).stem
    cleaned = re.sub(r"[^\w\-]+", "_", stem, flags=re.ASCII)
    cleaned = re.sub(r"_+", "_", cleaned).strip("_")
    return cleaned or "image"


def build_output_filename(original_name: str, ext: str, suffix: str = "dewatermarked") -> str:
    reserved = len(suffix) + 1
    max_base = max(12, MAX_OUTPUT_STEM_LENGTH - reserved)
    base = sanitize_stem(original_name)[:max_base].rstrip("_") or "image"
    return f"{base}_{suffix}.{ext}"


def resolve_format(mime_type: str) -> tuple[str, str]:
    if mime_type == "image/png":
        return "png", "image/png"
    if mime_type == "image/webp":
        return "webp", "image/webp"
    return "jpg", "image/jpeg"


def remove_watermark_image(
    image_path: str,
    mask_path: str,
    output_path: str,
    method: str = "telea",
    radius: int = 5,
) -> None:
    img = cv2.imread(image_path, cv2.IMREAD_COLOR)
    if img is None:
        raise JobProcessingError(
            "INVALID_IMAGE",
            "Could not decode the uploaded image file.",
        )

    mask = cv2.imread(mask_path, cv2.IMREAD_GRAYSCALE)
    if mask is None:
        raise JobProcessingError(
            "INVALID_MASK",
            "Could not decode the uploaded watermark mask image.",
        )

    h, w = img.shape[:2]
    if mask.shape[:2] != (h, w):
        mask = cv2.resize(mask, (w, h), interpolation=cv2.INTER_NEAREST)

    _, binary_mask = cv2.threshold(mask, 127, 255, cv2.THRESH_BINARY)
    if int(cv2.countNonZero(binary_mask)) == 0:
        raise JobProcessingError(
            "EMPTY_MASK",
            "Please paint over the watermark area before running the eraser.",
        )

    # Slight dilation helps blend the outer edge of painted watermark strokes
    kernel = np.ones((3, 3), np.uint8)
    dilated_mask = cv2.dilate(binary_mask, kernel, iterations=1)

    safe_radius = max(1, min(15, int(radius)))
    flag = cv2.INPAINT_NS if method == "ns" else cv2.INPAINT_TELEA
    result = cv2.inpaint(img, dilated_mask, float(safe_radius), flag)

    ext = Path(output_path).suffix.lower()
    params: list[int] = []
    if ext in (".jpg", ".jpeg"):
        params = [cv2.IMWRITE_JPEG_QUALITY, 92]
    elif ext == ".webp":
        params = [cv2.IMWRITE_WEBP_QUALITY, 92]

    ok = cv2.imwrite(output_path, result, params)
    if not ok:
        raise JobProcessingError(
            "INPAINT_FAILED",
            "Failed to write the cleaned output image.",
        )


def write_error_to_s3(bucket: str, job_id: str, code: str, message: str) -> None:
    payload = {
        "jobId": job_id,
        "code": code,
        "message": message,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }
    s3.put_object(
        Bucket=bucket,
        Key=f"outputs/{job_id}/error.json",
        ContentType="application/json",
        Body=json.dumps(payload).encode("utf-8"),
    )


def handle_record(bucket: str, raw_key: str) -> None:
    key = unquote_plus(raw_key)
    job_id = extract_job_id(key)
    if not job_id:
        print(f"Ignoring unexpected S3 key: {key}")
        return

    workspace = Path(tempfile.gettempdir()) / job_id
    workspace.mkdir(parents=True, exist_ok=True)

    try:
        manifest_obj = s3.get_object(Bucket=bucket, Key=key)
        manifest = json.loads(manifest_obj["Body"].read().decode("utf-8"))

        if manifest.get("jobId") != job_id:
            raise JobProcessingError(
                "INVALID_MANIFEST",
                "Manifest jobId does not match upload path.",
            )

        files = manifest.get("files") or []
        if len(files) != 2:
            raise JobProcessingError(
                "INVALID_MANIFEST",
                "Watermark removal requires exactly an image and a mask PNG.",
            )

        for entry in files:
            if not str(entry.get("key", "")).startswith(f"uploads/{job_id}/"):
                raise JobProcessingError(
                    "INVALID_MANIFEST_KEY",
                    "Manifest contains a file key outside the job upload prefix.",
                )

        image_meta, mask_meta = files[0], files[1]
        local_image = workspace / "input-image"
        local_mask = workspace / "input-mask.png"

        s3.download_file(bucket, image_meta["key"], str(local_image))
        s3.download_file(bucket, mask_meta["key"], str(local_mask))

        options = manifest.get("options") or {}
        method = str(options.get("inpaintMethod") or "telea")
        radius = int(options.get("inpaintRadius") or 5)

        ext, content_type = resolve_format(str(image_meta.get("mimeType") or "image/jpeg"))
        output_filename = f"result.{ext}"
        output_path = workspace / output_filename

        remove_watermark_image(
            str(local_image),
            str(local_mask),
            str(output_path),
            method=method,
            radius=radius,
        )

        download_filename = build_output_filename(
            str(image_meta.get("originalName") or "image"),
            ext,
            "dewatermarked",
        )
        output_key = f"outputs/{job_id}/{output_filename}"

        with open(output_path, "rb") as f:
            s3.put_object(
                Bucket=bucket,
                Key=output_key,
                ContentType=content_type,
                Metadata={"download-filename": download_filename},
                Body=f,
            )

        print(f"Job {job_id} completed -> {output_key} (download as: {download_filename})")
    except JobProcessingError as err:
        print(f"Job {job_id} failed [{err.code}]: {err.message}")
        write_error_to_s3(bucket, job_id, err.code, err.message)
    except Exception as exc:
        print(f"Job {job_id} failed unexpectedly: {exc}")
        write_error_to_s3(
            bucket,
            job_id,
            "PROCESSING_FAILED",
            "An unexpected error occurred while erasing the watermark.",
        )
    finally:
        shutil.rmtree(workspace, ignore_errors=True)


def handler(event: dict[str, Any], _context: Any) -> None:
    configured_bucket = os.environ.get("BUCKET_NAME", "")
    for record in event.get("Records", []):
        bucket = configured_bucket or record["s3"]["bucket"]["name"]
        handle_record(bucket, record["s3"]["object"]["key"])
