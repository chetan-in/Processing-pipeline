import unittest

from handler import build_output_filename, extract_job_id, resolve_format


class WatermarkWorkerTests(unittest.TestCase):
    def test_extract_job_id(self) -> None:
        self.assertEqual(
            extract_job_id("uploads/550e8400-e29b-41d4-a716-446655440000/watermark-manifest.json"),
            "550e8400-e29b-41d4-a716-446655440000",
        )
        self.assertIsNone(extract_job_id("uploads/abc/manifest.json"))
        self.assertIsNone(extract_job_id("outputs/abc/result.png"))

    def test_build_output_filename(self) -> None:
        self.assertEqual(
            build_output_filename("product shot (1).png", "png"),
            "product_shot_1_dewatermarked.png",
        )
        long_name = "a" * 120 + ".jpg"
        out = build_output_filename(long_name, "jpg")
        stem = out.removesuffix(".jpg")
        self.assertLessEqual(len(stem), 80)
        self.assertTrue(out.endswith("_dewatermarked.jpg"))

    def test_resolve_format(self) -> None:
        self.assertEqual(resolve_format("image/png"), ("png", "image/png"))
        self.assertEqual(resolve_format("image/webp"), ("webp", "image/webp"))
        self.assertEqual(resolve_format("image/jpeg"), ("jpg", "image/jpeg"))


if __name__ == "__main__":
    unittest.main()
