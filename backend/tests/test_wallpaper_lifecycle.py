"""Wallpaper JPEGs follow their photo's lifecycle exactly like v3 previews.

The Photo API's S3 grant relies on the ``visibility`` tag, so every tracked
wallpaper object must be retagged on visibility changes and deleted with its
photo. Only exact canonical keys for the image's own media ID are honored.
"""

import json
import re
import unittest
from unittest.mock import Mock, patch

from test_support import response_body

import delete_images
import media_access
import media_mutation


ALBUM_ID = "33333333-3333-4333-8333-333333333333"
OTHER_ALBUM_ID = "44444444-4444-4444-8444-444444444444"
RAW_KEY = f"albums/{ALBUM_ID}/original/photo.jpg"
RAW_KEY_2 = f"albums/{ALBUM_ID}/original/photo-2.jpg"
LEGACY_PREFIX = "albums/legacy-trip/"
KEY_PATTERN = re.compile(r"^albums/[0-9a-f-]{36}/wallpaper/v1/[0-9a-f]{24}-w(2560|3840|5120)\.jpg$")


def album(**overrides):
    value = {
        "albumId": ALBUM_ID,
        "type": "photo",
        "status": "active",
        "visibility": "public",
        "images": [{"rawKey": RAW_KEY, "thumbKey": f"albums/{ALBUM_ID}/thumbnail/photo.jpg"}],
        "coverImageUrl": RAW_KEY,
        "coverThumbKey": f"albums/{ALBUM_ID}/thumbnail/photo.jpg",
    }
    value.update(overrides)
    return value


def row(raw_key=RAW_KEY, album_id=ALBUM_ID, **overrides):
    wallpapers = media_access.expected_wallpaper_keys(album_id, raw_key)
    value = {
        "albumId": album_id,
        "mediaId": media_access.media_id_for_key(raw_key),
        "status": "ready",
        "previewVersion": 3,
        "previewKeys": media_access.expected_preview_keys(album_id, raw_key),
        "sourceSha256": "a" * 64,
        "wallpaperVersion": 1,
        "wallpaperSourceSha256": "a" * 64,
        "wallpaperKeys": {"2560": wallpapers["2560"], "3840": wallpapers["3840"]},
        "wallpaperDimensions": {"2560": {"width": 2560, "height": 1707}, "3840": {"width": 3840, "height": 2560}},
    }
    value.update(overrides)
    return value


class WallpaperKeyContractTests(unittest.TestCase):
    def test_expected_keys_are_canonical_and_match_the_worker_contract(self):
        media_id = media_access.media_id_for_key(RAW_KEY)
        self.assertEqual(media_access.WALLPAPER_WIDTHS, (2560, 3840, 5120))
        self.assertEqual(media_access.expected_wallpaper_keys(ALBUM_ID, RAW_KEY), {
            "2560": f"albums/{ALBUM_ID}/wallpaper/v1/{media_id}-w2560.jpg",
            "3840": f"albums/{ALBUM_ID}/wallpaper/v1/{media_id}-w3840.jpg",
            "5120": f"albums/{ALBUM_ID}/wallpaper/v1/{media_id}-w5120.jpg",
        })
        # Same digest as backend/preview_worker/contract.mjs mediaIdForKey.
        self.assertEqual(media_id, "7bc22a73a9c1ce3deabcff07")
        legacy_raw = f"{LEGACY_PREFIX}IMG_0001.jpg"
        for key in media_access.expected_wallpaper_keys(ALBUM_ID, legacy_raw).values():
            self.assertRegex(key, KEY_PATTERN)
            self.assertTrue(key.startswith(f"albums/{ALBUM_ID}/wallpaper/v1/"))

    def test_validated_keys_union_committed_and_pending_regardless_of_status(self):
        image = {"rawKey": RAW_KEY}
        expected = media_access.expected_wallpaper_keys(ALBUM_ID, RAW_KEY)
        metadata = row(status="pending", wallpaperPendingKeys=expected)
        self.assertEqual(
            sorted(media_access.validated_wallpaper_keys(image, album(), metadata)),
            sorted(expected.values()),
        )
        committed_only = row()
        self.assertEqual(
            media_access.validated_wallpaper_keys(image, album(), committed_only),
            [expected["2560"], expected["3840"]],
        )
        # An empty, finished state tracks nothing.
        self.assertEqual(media_access.validated_wallpaper_keys(image, album(), row(wallpaperKeys={})), [])

    def test_validation_drops_every_mismatched_or_foreign_entry(self):
        image = {"rawKey": RAW_KEY}
        expected = media_access.expected_wallpaper_keys(ALBUM_ID, RAW_KEY)
        other_media = media_access.expected_wallpaper_keys(ALBUM_ID, RAW_KEY_2)
        foreign = media_access.expected_wallpaper_keys(OTHER_ALBUM_ID, RAW_KEY)
        media_id = media_access.media_id_for_key(RAW_KEY)
        hostile = {
            "2560": other_media["2560"],
            "3840": foreign["3840"],
            "5120": expected["3840"],
            "1920": f"albums/{ALBUM_ID}/wallpaper/v1/{media_id}-w1920.jpg",
            "x": RAW_KEY,
        }
        for field in ("wallpaperKeys", "wallpaperPendingKeys"):
            with self.subTest(field=field):
                metadata = row(**{"wallpaperKeys": {}, field: hostile})
                self.assertEqual(media_access.validated_wallpaper_keys(image, album(), metadata), [])
        for metadata in (
            row(albumId=OTHER_ALBUM_ID),
            row(mediaId="0" * 24),
            row(wallpaperKeys=[expected["2560"]]),
            row(wallpaperKeys={"2560": f"albums/{ALBUM_ID}/wallpaper/v1/{media_id}-w2560.webp"}),
            row(wallpaperKeys={"2560": f"albums/{ALBUM_ID}/wallpaper/v2/{media_id}-w2560.jpg"}),
            None,
        ):
            with self.subTest(metadata=metadata):
                self.assertEqual(media_access.validated_wallpaper_keys(image, album(), metadata), [])
        self.assertEqual(media_access.validated_wallpaper_keys(None, album(), row()), [])
        self.assertEqual(media_access.validated_wallpaper_keys(image, None, row()), [])
        # A source outside the album namespace yields nothing.
        outside = {"rawKey": f"albums/{OTHER_ALBUM_ID}/original/photo.jpg"}
        self.assertEqual(media_access.validated_wallpaper_keys(outside, album(), row(raw_key=outside["rawKey"])), [])


class WallpaperRetagTests(unittest.TestCase):
    def _metadata(self, *rows):
        return {item["mediaId"]: item for item in rows}

    def test_preview_known_keys_include_tracked_wallpapers(self):
        record = album(images=[{"rawKey": RAW_KEY}, {"rawKey": RAW_KEY_2}, None])
        pending = media_access.expected_wallpaper_keys(ALBUM_ID, RAW_KEY_2)
        metadata = self._metadata(row(), row(raw_key=RAW_KEY_2, status="pending", wallpaperKeys={}, wallpaperPendingKeys=pending))
        with patch.object(media_access, "load_preview_metadata", return_value=metadata):
            keys = media_access.preview_known_keys(record)
        wallpapers = {key for key in keys if "/wallpaper/" in key}
        expected = set(media_access.expected_wallpaper_keys(ALBUM_ID, RAW_KEY)[width] for width in ("2560", "3840"))
        expected.update(pending.values())
        self.assertEqual(wallpapers, expected)
        self.assertEqual(len(keys), 8 + len(expected))

    def test_visibility_retag_paths_cover_wallpapers(self):
        record = album(visibility="private")
        with patch.object(media_access, "load_preview_metadata", return_value=self._metadata(row())), patch.object(
            media_access, "_merge_visibility_tag", return_value=True,
        ) as merge:
            self.assertEqual(media_access.tag_preview_visibility(record, "private"), 6)
            tagged = {call.args[0] for call in merge.call_args_list}
            self.assertTrue(set(row()["wallpaperKeys"].values()) <= tagged)
            self.assertTrue({call.args[1] for call in merge.call_args_list} == {"private"})

            merge.reset_mock()
            media_access.tag_album_visibility(record, "private")
            tagged = {call.args[0] for call in merge.call_args_list}
            self.assertTrue(set(row()["wallpaperKeys"].values()) <= tagged)
            self.assertIn(RAW_KEY, tagged)

    def test_prefix_retag_treats_wallpapers_of_saved_photos_as_committed(self):
        record = album()
        keys = media_access.expected_wallpaper_keys(ALBUM_ID, RAW_KEY)
        for key in keys.values():
            self.assertTrue(media_mutation.object_is_committed(record, key))
        media_id = media_access.media_id_for_key(RAW_KEY)
        for key in (
            media_access.expected_wallpaper_keys(ALBUM_ID, RAW_KEY_2)["2560"],
            f"albums/{ALBUM_ID}/wallpaper/v1/{media_id}-w1920.jpg",
            f"albums/{ALBUM_ID}/wallpaper/v1/{media_id}-w2560.png",
        ):
            self.assertFalse(media_mutation.object_is_committed(record, key))
        self.assertFalse(media_mutation.object_is_committed({**record, "type": "video"}, keys["2560"]))

        # A public prefix retag publishes committed wallpapers instead of
        # quarantining them as abandoned uploads.
        with patch.object(media_access, "_merge_visibility_tag", return_value=True) as merge:
            media_access.retag_album_objects(record, [keys["2560"], media_access.expected_wallpaper_keys(ALBUM_ID, RAW_KEY_2)["2560"]], "public")
        calls = {call.args[0]: (call.args[1], call.kwargs) for call in merge.call_args_list}
        self.assertEqual(calls[keys["2560"]], ("public", {"preserve_pending": False}))
        self.assertEqual(calls[media_access.expected_wallpaper_keys(ALBUM_ID, RAW_KEY_2)["2560"]], ("pending", {"preserve_pending": True}))


class WallpaperDeletionTests(unittest.TestCase):
    def _delete(self, record, metadata):
        table = Mock()
        table.meta.client.exceptions.ConditionalCheckFailedException = type("ConditionalCheckFailedException", (Exception,), {})
        table.get_item.return_value = {"Item": record}
        with patch.object(delete_images, "require_admin", return_value=None), patch.object(
            delete_images, "table", table
        ), patch.object(delete_images, "load_preview_metadata", return_value=metadata), patch.object(
            delete_images, "preflight_deletion"
        ) as preflight, patch.object(
            delete_images, "delete_keys_all_versions", return_value=7
        ) as delete_keys, patch.object(delete_images, "delete_prefix_all_versions", return_value=0), patch.object(
            delete_images, "delete_preview_metadata"
        ), patch.object(delete_images, "_audit"):
            response = delete_images.handler({
                "pathParameters": {"albumId": ALBUM_ID},
                "body": json.dumps({"keys": [RAW_KEY]}),
            }, None)
        return response, delete_keys, preflight, table

    def test_deleting_a_photo_deletes_committed_and_pending_wallpapers(self):
        pending = media_access.expected_wallpaper_keys(ALBUM_ID, RAW_KEY)
        retained = row(raw_key=RAW_KEY_2)
        record = album(images=[{"rawKey": RAW_KEY}, {"rawKey": RAW_KEY_2}])
        metadata = {
            row()["mediaId"]: row(wallpaperPendingKeys={"5120": pending["5120"]}),
            retained["mediaId"]: retained,
        }
        response, delete_keys, preflight, table = self._delete(record, metadata)
        self.assertEqual(response["statusCode"], 200, response_body(response))
        deleted = set(delete_keys.call_args.args[0])
        self.assertTrue(set(pending.values()) <= deleted)
        self.assertTrue(set(media_access.expected_preview_keys(ALBUM_ID, RAW_KEY).values()) <= deleted)
        # The other photo's wallpapers are untouched.
        self.assertFalse(set(retained["wallpaperKeys"].values()) & deleted)
        self.assertTrue(set(pending.values()) <= set(preflight.call_args.kwargs["keys"]))
        receipt = table.update_item.call_args_list[0].kwargs["ExpressionAttributeValues"][":pending"]
        self.assertTrue(set(pending.values()) <= set(receipt["keys"]))

    def test_hostile_wallpaper_metadata_never_widens_deletion(self):
        hostile = row(wallpaperKeys={"2560": RAW_KEY_2, "3840": f"albums/{OTHER_ALBUM_ID}/wallpaper/v1/x-w3840.jpg"})
        record = album(images=[{"rawKey": RAW_KEY}, {"rawKey": RAW_KEY_2}])
        response, delete_keys, _preflight, _table = self._delete(record, {hostile["mediaId"]: hostile})
        self.assertEqual(response["statusCode"], 200, response_body(response))
        deleted = set(delete_keys.call_args.args[0])
        self.assertNotIn(RAW_KEY_2, deleted)
        self.assertFalse(any("/wallpaper/" in key for key in deleted))


if __name__ == "__main__":
    unittest.main()
