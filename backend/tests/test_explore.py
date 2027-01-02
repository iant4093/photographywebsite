import os
import unittest
from unittest.mock import ANY, Mock, patch

from test_support import response_body

import get_public_album
from media_access import expected_preview_keys, media_id_for_key
from explore_index import (
    INDEX_RECORD_TYPE,
    INDEX_VERSION,
    READY_RECORD_TYPE,
    TEMPORAL_VERSION,
    facet_partition,
    index_sort_key,
)


ALBUM_ID = "11111111-1111-4111-8111-111111111111"
RAW_KEY = f"albums/{ALBUM_ID}/original/photo.jpg"
MEDIA_ID = media_id_for_key(RAW_KEY)


def album(visibility="public"):
    return {
        "albumId": ALBUM_ID,
        "status": "active",
        "visibility": visibility,
        "type": "photo",
        "title": "Blue Mountain",
        "category": "Hikes",
        "createdAt": "2026-08-15T00:00:00Z",
        "images": [{
            "rawKey": RAW_KEY,
            "blurhash": "LEHV6nWB2yk8pyo0adR*.7kCMdnj",
            "width": 3000,
            "height": 2000,
            "exif": {
                "model": "Canon EOS R7",
                "lens": "Sigma 18-50mm F2.8",
                "focalLength": "18mm",
                "focalRatio": "f/4",
                "shutterSpeed": "1/250s",
                "iso": "ISO 100",
                "gps": "must never be public",
            },
        }],
    }


def legacy_album():
    record = album()
    record["legacyS3Prefix"] = "albums/blue-mountain-11111111/"
    record["images"][0]["rawKey"] = "albums/blue-mountain-11111111/photo.jpg"
    return record


def metadata():
    return {
        "albumId": ALBUM_ID,
        "mediaId": MEDIA_ID,
        "status": "ready",
        "previewVersion": 3,
        "previewKeys": expected_preview_keys(ALBUM_ID, RAW_KEY),
        "dimensions": {
            str(width): {"width": width, "height": int(width * 2 / 3)}
            for width in (640, 960, 1440, 1920)
        },
        "exploreVersion": 2,
        "palette": ["#123456", "#456789"],
        "colorFamilies": ["blue"],
        "lens": "Sigma 18-50mm F2.8",
        "lensKey": "sigma 18-50mm f2.8",
        "exposureBuckets": ["aperture:middle", "shutter:handheld", "iso:clean", "focal:wide"],
        "temporalVersion": 1,
        "timeOfDayBucket": "morning",
        "seasonBucket": "autumn",
        "capturedAtLocal": "must never be public",
    }


class ExploreApiTests(unittest.TestCase):
    def setUp(self):
        get_public_album._reset_explore_index_cache_for_tests()
        self.exposure_ready = patch.object(get_public_album, "_exposure_index_ready", return_value=False)
        self.exposure_ready.start()
        self.addCleanup(self.exposure_ready.stop)

    def test_batch_album_projection_keeps_approved_legacy_prefix(self):
        batch_client = Mock()
        batch_client.batch_get_item.return_value = {
            "Responses": {get_public_album.table.name: [album()]},
        }

        with patch.object(get_public_album, "dynamodb", batch_client):
            get_public_album._batch_albums([ALBUM_ID])

        projection = batch_client.batch_get_item.call_args.kwargs["RequestItems"][
            get_public_album.table.name
        ]["ProjectionExpression"]
        self.assertIn("legacyS3Prefix", projection)

    def test_legacy_album_media_is_included_when_prefix_is_approved(self):
        record = legacy_album()
        raw_key = record["images"][0]["rawKey"]
        preview = metadata()
        preview.update({
            "mediaId": media_id_for_key(raw_key),
            "previewKeys": expected_preview_keys(ALBUM_ID, raw_key),
        })

        with patch.object(
            get_public_album,
            "_preview_table",
            return_value=Mock(scan=Mock(return_value={"Items": [preview]})),
        ), patch.object(
            get_public_album,
            "_batch_albums",
            return_value={ALBUM_ID: record},
        ):
            response = get_public_album._explore_response({
                "queryStringParameters": {"mode": "color", "value": "blue"},
            })

        self.assertEqual(len(response_body(response)["items"]), 1)

    def test_color_results_use_public_previews_and_allowlisted_metadata(self):
        with patch.object(
            get_public_album,
            "_preview_table",
            return_value=Mock(scan=Mock(return_value={"Items": [metadata()]})),
        ), patch.object(
            get_public_album,
            "_batch_albums",
            return_value={ALBUM_ID: album()},
        ):
            response = get_public_album.handler({
                "requestContext": {"routeKey": "GET /public/explore"},
                "rawPath": "/public/explore",
                "queryStringParameters": {"mode": "color", "value": "blue"},
            }, None)

        self.assertEqual(response["statusCode"], 200)
        self.assertIn("s-maxage=3600", response["headers"]["Cache-Control"])
        item = response_body(response)["items"][0]
        self.assertEqual(item["albumTitle"], "Blue Mountain")
        self.assertEqual(item["lens"], "Sigma 18-50mm F2.8")
        self.assertEqual(item["imageIndex"], 0)
        self.assertEqual(item["exif"]["model"], "Canon EOS R7")
        self.assertEqual(item["exif"]["shutterSpeed"], "1/250s")
        self.assertEqual(item["blurhash"], "LEHV6nWB2yk8pyo0adR*.7kCMdnj")
        self.assertNotIn("gps", item["exif"])
        self.assertIn("/public-previews/", item["url"])
        self.assertNotIn("rawKey", item)
        self.assertEqual(item["downloadUrl"], f"https://media.example.test/albums/{ALBUM_ID}/original/photo.jpg")

    def test_current_album_visibility_is_authoritative(self):
        with patch.object(
            get_public_album,
            "_preview_table",
            return_value=Mock(scan=Mock(return_value={"Items": [metadata()]})),
        ), patch.object(
            get_public_album,
            "_batch_albums",
            return_value={ALBUM_ID: album("private")},
        ):
            response = get_public_album._explore_response({
                "queryStringParameters": {"mode": "lens", "value": "Sigma 18-50mm F2.8"},
            })
        self.assertEqual(response_body(response)["items"], [])

    def test_lens_options_are_aggregated_only_from_current_public_media(self):
        with patch.object(
            get_public_album,
            "_preview_table",
            return_value=Mock(scan=Mock(return_value={"Items": [metadata()]})),
        ), patch.object(
            get_public_album,
            "_batch_albums",
            return_value={ALBUM_ID: album()},
        ):
            response = get_public_album._explore_response({
                "queryStringParameters": {"mode": "lenses"},
            })
        self.assertEqual(response_body(response)["items"], [
            {"name": "Sigma 18-50mm F2.8", "photos": 1},
        ])
        self.assertIn("s-maxage=3600", response["headers"]["Cache-Control"])

    def test_color_options_only_include_populated_current_public_facets(self):
        with patch.object(
            get_public_album,
            "_preview_table",
            return_value=Mock(scan=Mock(return_value={"Items": [metadata()]})),
        ), patch.object(
            get_public_album,
            "_batch_albums",
            return_value={ALBUM_ID: album()},
        ):
            response = get_public_album._explore_response({
                "queryStringParameters": {"mode": "colors"},
            })
        self.assertEqual(response_body(response)["items"], [{"id": "blue", "photos": 1}])
        self.assertIn("s-maxage=3600", response["headers"]["Cache-Control"])

    def test_exposure_options_count_the_complete_public_archive_and_bundle_a_page(self):
        items = [
            {
                "albumId": ALBUM_ID,
                "mediaId": f"media-{index}",
                "exif": settings,
            }
            for index, settings in enumerate((
                {"focalRatio": "f/2.8", "shutterSpeed": "1/500s", "iso": "ISO 100", "focalLength": "18mm"},
                {"focalRatio": "f/8", "shutterSpeed": "1/30s", "iso": "ISO 1600", "focalLength": "400mm"},
                {"focalRatio": "f/4", "shutterSpeed": "1/250s", "iso": "ISO 400", "focalLength": "56mm"},
            ))
        ]
        with patch.object(get_public_album, "_all_public_explore_items", return_value=items), patch.object(
            get_public_album.secrets, "token_hex", return_value="0123456789abcdef"
        ):
            response = get_public_album._explore_response({
                "queryStringParameters": {"mode": "exposures"},
            })

        body = response_body(response)
        aperture = next(group for group in body["items"] if group["id"] == "aperture")
        self.assertEqual(aperture["options"], [
            {"id": "wide", "photos": 1},
            {"id": "middle", "photos": 1},
            {"id": "deep", "photos": 1},
        ])
        self.assertEqual(body["initialPage"]["value"], "aperture:wide")
        self.assertEqual(body["initialPage"]["total"], 1)
        self.assertEqual(len(body["initialPage"]["items"]), 1)
        self.assertIn("s-maxage=3600", response["headers"]["Cache-Control"])

    def test_exposure_snapshot_is_reused_for_filter_changes_and_pagination(self):
        preview_table = Mock(scan=Mock(return_value={"Items": [metadata()]}))
        with patch.object(get_public_album, "_preview_table", return_value=preview_table), patch.object(
            get_public_album, "_batch_albums", return_value={ALBUM_ID: album()}
        ) as batch:
            first = get_public_album._all_public_explore_items()
            second = get_public_album._all_public_explore_items()

        self.assertIs(first, second)
        self.assertEqual(len(first), 1)
        preview_table.scan.assert_called_once()
        batch.assert_called_once()

    def test_exposure_results_page_through_a_stable_random_order_with_true_total(self):
        items = [
            {
                "albumId": ALBUM_ID,
                "mediaId": f"media-{index}",
                "exif": {"focalRatio": "f/2"},
            }
            for index in range(3)
        ]
        with patch.object(get_public_album, "_all_public_explore_items", return_value=items), patch.object(
            get_public_album.secrets, "token_hex", return_value="0123456789abcdef"
        ):
            first = response_body(get_public_album._explore_response({
                "queryStringParameters": {
                    "mode": "exposure", "value": "aperture:wide", "limit": "2",
                },
            }))
            second = response_body(get_public_album._explore_response({
                "queryStringParameters": {
                    "mode": "exposure",
                    "value": "aperture:wide",
                    "limit": "2",
                    "cursor": first["nextCursor"],
                },
            }))

        self.assertEqual(first["total"], 3)
        self.assertEqual(second["total"], 3)
        ids = [item["mediaId"] for item in first["items"] + second["items"]]
        self.assertEqual(len(ids), 3)
        self.assertEqual(len(set(ids)), 3)
        self.assertIsNone(second["nextCursor"])

    def test_explicit_exposure_seed_is_stable_without_bypassing_pagination_rules(self):
        items = [
            {
                "albumId": ALBUM_ID,
                "mediaId": f"media-{index}",
                "exif": {"focalRatio": "f/2"},
            }
            for index in range(6)
        ]
        params = {
            "mode": "exposure", "value": "aperture:wide", "limit": "3",
            "seed": "0123456789abcdef",
        }
        with patch.object(get_public_album, "_all_public_explore_items", return_value=items):
            first = response_body(get_public_album._explore_response({"queryStringParameters": params}))
            repeated = response_body(get_public_album._explore_response({"queryStringParameters": params}))

        self.assertEqual(
            [item["mediaId"] for item in first["items"]],
            [item["mediaId"] for item in repeated["items"]],
        )
        invalid = get_public_album.handler({
            "requestContext": {"routeKey": "GET /public/explore"},
            "rawPath": "/public/explore",
            "queryStringParameters": {**params, "cursor": first["nextCursor"]},
        }, None)
        self.assertEqual(invalid["statusCode"], 400)

    def test_randomized_result_cursor_is_stable_and_has_no_duplicates(self):
        raw_keys = [f"albums/{ALBUM_ID}/original/photo-{index}.jpg" for index in range(3)]
        full_album = album()
        full_album["images"] = [{"rawKey": key, "width": 3000, "height": 2000} for key in raw_keys]
        records = []
        for key in raw_keys:
            record = metadata()
            record.update({
                "mediaId": media_id_for_key(key),
                "previewKeys": expected_preview_keys(ALBUM_ID, key),
            })
            records.append(record)
        preview_table = Mock(scan=Mock(return_value={"Items": records}))

        with patch.object(get_public_album, "_preview_table", return_value=preview_table), patch.object(
            get_public_album, "_batch_albums", return_value={ALBUM_ID: full_album},
        ), patch.object(get_public_album.secrets, "token_hex", return_value="0123456789abcdef"):
            first = response_body(get_public_album._explore_response({
                "queryStringParameters": {"mode": "color", "value": "blue", "limit": "2"},
            }))
            second = response_body(get_public_album._explore_response({
                "queryStringParameters": {
                    "mode": "color", "value": "blue", "limit": "2", "cursor": first["nextCursor"],
                },
            }))

        first_ids = [item["mediaId"] for item in first["items"]]
        second_ids = [item["mediaId"] for item in second["items"]]
        self.assertEqual(len(first_ids), 2)
        self.assertEqual(len(second_ids), 1)
        self.assertEqual(len(set(first_ids + second_ids)), 3)
        self.assertIsNone(second["nextCursor"])

    def test_invalid_filters_are_rejected_without_provider_details(self):
        for params in (
            {"mode": "color", "value": "chartreuse"},
            {"mode": "lens", "value": ""},
            {"mode": "camera", "value": "R7"},
            {"mode": "lenses", "cursor": "x"},
            {"mode": "colors", "cursor": "x"},
            {"mode": "exposure", "value": "aperture:unknown"},
            {"mode": "exposures", "cursor": "x"},
            {"mode": "time", "value": "golden-hour"},
            {"mode": "season", "value": "monsoon"},
            {"mode": "times", "cursor": "x"},
            {"mode": "color", "value": "blue", "seed": "UPPERCASE0000000"},
        ):
            with self.subTest(params=params):
                response = get_public_album.handler({
                    "requestContext": {"routeKey": "GET /public/explore"},
                    "rawPath": "/public/explore",
                    "queryStringParameters": params,
                }, None)
                self.assertEqual(response["statusCode"], 400)
                self.assertEqual(response_body(response)["code"], "invalid_request")

    def test_materialized_results_query_without_scanning_and_revalidate_public_album(self):
        reference = {
            "albumId": facet_partition("color", "blue"),
            "mediaId": index_sort_key(ALBUM_ID, MEDIA_ID),
            "recordType": INDEX_RECORD_TYPE,
            "indexVersion": INDEX_VERSION,
            "sourceAlbumId": ALBUM_ID,
            "sourceMediaId": MEDIA_ID,
        }
        preview_table = Mock()
        with patch.object(get_public_album, "_explore_index_ready", return_value=True), patch.object(
            get_public_album, "_index_query_page", return_value={"Items": [reference]}
        ) as query, patch.object(
            get_public_album, "_batch_preview_metadata", return_value={(ALBUM_ID, MEDIA_ID): metadata()}
        ), patch.object(
            get_public_album, "_batch_albums", return_value={ALBUM_ID: album()}
        ), patch.object(get_public_album, "_preview_table", return_value=preview_table):
            response = get_public_album._explore_response({
                "queryStringParameters": {
                    "mode": "color", "value": "blue", "limit": "1",
                    "seed": "0123456789abcdef",
                },
            })

        self.assertEqual(len(response_body(response)["items"]), 1)
        query.assert_called_once()
        self.assertEqual(query.call_args.kwargs["seed"], "0123456789abcdef")
        preview_table.scan.assert_not_called()

    def test_albums_read_for_the_page_are_not_read_again_for_the_hint(self):
        reference = {
            "albumId": facet_partition("color", "blue"), "mediaId": index_sort_key(ALBUM_ID, MEDIA_ID),
            "recordType": INDEX_RECORD_TYPE, "indexVersion": INDEX_VERSION,
            "sourceAlbumId": ALBUM_ID, "sourceMediaId": MEDIA_ID,
        }
        with patch.object(get_public_album, "_explore_index_ready", return_value=True), patch.object(
            get_public_album, "original_comparisons_enabled", return_value=True
        ), patch.object(get_public_album, "original_comparison_hint", return_value={"status": "unresolved"}), patch.object(
            get_public_album, "_index_query_page", return_value={"Items": [reference]}
        ), patch.object(
            get_public_album, "_batch_preview_metadata", return_value={(ALBUM_ID, MEDIA_ID): metadata()}
        ), patch.object(get_public_album, "_batch_albums", return_value={ALBUM_ID: album()}) as albums:
            body = response_body(get_public_album._explore_response({
                "queryStringParameters": {"mode": "color", "value": "blue", "limit": "1", "seed": "0123456789abcdef"},
            }))
        albums.assert_called_once()
        self.assertIn("before", body["items"][0])

    def _indexed_pages(self, stale, limit=24, total=300):
        """Read one Explore filter to its end over an index where some entries are stale."""
        keys = [f"{index:016x}#photo-{index}" for index in range(total)]

        def query(partition, *, seed, phase, after, limit):
            keep = [key for key in keys if (key >= seed) == (phase == 0) and (not after or key > after)]
            return {
                "Items": [{"mediaId": key, "recordType": INDEX_RECORD_TYPE, "indexVersion": INDEX_VERSION,
                           "sourceAlbumId": ALBUM_ID, "sourceMediaId": key} for key in keep[:limit]],
                **({"LastEvaluatedKey": {"mediaId": keep[limit - 1]}} if len(keep) > limit else {}),
            }

        pages, cursor = [], None
        with patch.object(get_public_album, "_index_query_page", side_effect=query) as reads, patch.object(
            get_public_album, "_batch_preview_metadata",
            side_effect=lambda references: {(ALBUM_ID, item["sourceMediaId"]): item["sourceMediaId"] for item in references},
        ), patch.object(get_public_album, "_batch_albums", return_value={ALBUM_ID: album()}), patch.object(
            get_public_album, "_explore_item", side_effect=lambda key, _album: None if key in stale(keys) else {"mediaId": key}
        ), patch.object(get_public_album, "decode_cursor", side_effect=lambda value, _scope: value), patch.object(
            get_public_album, "encode_cursor", side_effect=lambda value, _scope: value
        ), patch.object(get_public_album, "EXPLORE_INDEX_CURSOR_PATTERN", Mock(fullmatch=Mock(return_value=True))):
            while True:
                before = reads.call_count
                page = get_public_album._indexed_media_payload(
                    "color", "blue", limit, cursor, None if cursor else f"{100:016x}",
                )
                pages.append((page["items"], reads.call_count - before, [call.kwargs["limit"] for call in reads.call_args_list[before:]]))
                cursor = page["nextCursor"]
                if not cursor:
                    return keys, pages

    def test_a_page_reads_a_few_spare_entries_and_covers_everything_once(self):
        keys, pages = self._indexed_pages(lambda _keys: set())
        self.assertEqual((len(pages[0][0]), pages[0][1], pages[0][2]), (24, 1, [32]))
        shown = [item["mediaId"] for items, _reads, _limits in pages for item in items]
        self.assertEqual(shown, keys[100:] + keys[:100])

    def test_stale_entries_take_another_read_and_three_reads_at_most(self):
        # Ten stale entries in the first batch leave the page short; one more read fills it.
        keys, pages = self._indexed_pages(lambda keys: set(keys[100:110]))
        self.assertEqual((len(pages[0][0]), pages[0][1]), (24, 2))
        shown = [item["mediaId"] for items, _reads, _limits in pages for item in items]
        self.assertEqual(shown, keys[110:] + keys[:100])
        # A long stale run ends after three reads, with a cursor to go on from.
        keys, pages = self._indexed_pages(lambda keys: set(keys[100:220]))
        self.assertEqual((pages[0][0], pages[0][1]), ([], 3))
        shown = [item["mediaId"] for items, _reads, _limits in pages for item in items]
        self.assertEqual(shown, keys[220:] + keys[:100])

    def test_materialized_exposure_options_never_scan_the_archive(self):
        counts = {
            facet_partition("exposure", "aperture:wide"): 4,
            facet_partition("exposure", "aperture:middle"): 2,
        }
        counts.update({
            facet_partition("exposure", f"{group}:{option}"): counts.get(
                facet_partition("exposure", f"{group}:{option}"), 0
            )
            for group, options in get_public_album.EXPOSURE_DEFINITIONS.items()
            for option in options
        })
        with patch.object(get_public_album, "_exposure_index_ready", return_value=True), patch.object(
            get_public_album, "_parallel_partition_counts", return_value=counts
        ), patch.object(
            get_public_album,
            "_indexed_media_payload",
            return_value={"items": [{"mediaId": MEDIA_ID}], "total": 4, "nextCursor": None},
        ) as page, patch.object(get_public_album, "_all_public_explore_items") as archive:
            response = get_public_album._explore_response({
                "queryStringParameters": {"mode": "exposures"},
            })

        body = response_body(response)
        aperture = next(group for group in body["items"] if group["id"] == "aperture")
        self.assertEqual(aperture["options"][0], {"id": "wide", "photos": 4})
        self.assertEqual(body["initialPage"]["total"], 4)
        page.assert_called_once_with(
            "exposure", "aperture:wide", get_public_album.EXPLORE_DEFAULT_LIMIT, total=4, seen_albums=ANY
        )
        archive.assert_not_called()

    def test_temporal_modes_fail_closed_until_the_guarded_index_is_ready(self):
        for params in (
            {"mode": "times"},
            {"mode": "seasons"},
            {"mode": "time", "value": "morning"},
            {"mode": "season", "value": "autumn"},
        ):
            with self.subTest(params=params), patch.object(
                get_public_album, "_temporal_index_ready", return_value=False
            ):
                response = get_public_album._explore_response({"queryStringParameters": params})
                self.assertEqual(response["statusCode"], 503)
                self.assertEqual(response_body(response)["code"], "temporal_index_not_ready")
                self.assertEqual(response["headers"]["Cache-Control"], "no-store")

    def test_temporal_readiness_requires_the_current_temporal_version(self):
        preview_table = Mock()
        preview_table.get_item.return_value = {
            "Item": {
                "recordType": READY_RECORD_TYPE,
                "indexVersion": INDEX_VERSION,
            },
        }
        with patch.object(get_public_album, "_preview_table", return_value=preview_table):
            self.assertFalse(get_public_album._temporal_index_ready())
            get_public_album._reset_explore_index_cache_for_tests()
            preview_table.get_item.return_value["Item"]["temporalVersion"] = TEMPORAL_VERSION
            self.assertTrue(get_public_album._temporal_index_ready())
        self.assertIn(
            "temporalVersion",
            preview_table.get_item.call_args.kwargs["ProjectionExpression"],
        )

    def test_indexed_explore_skips_an_eventually_missing_preview_record(self):
        self.assertIsNone(get_public_album._explore_item(None, album()))

    def test_temporal_options_keep_fixed_zero_count_choices_and_bundle_the_first_page(self):
        counts = {
            facet_partition("time", "morning"): 4,
            facet_partition("time", "night"): 2,
        }
        with patch.object(get_public_album, "_temporal_index_ready", return_value=True), patch.object(
            get_public_album, "_parallel_partition_counts", return_value=counts
        ), patch.object(
            get_public_album,
            "_indexed_media_payload",
            return_value={"items": [{"mediaId": MEDIA_ID}], "nextCursor": None, "seed": "0123456789abcdef"},
        ) as page:
            response = get_public_album._explore_response({
                "queryStringParameters": {"mode": "times"},
            })

        body = response_body(response)
        self.assertEqual([item["id"] for item in body["items"]], list(get_public_album.EXPLORE_TIME_ORDER))
        self.assertEqual(body["items"][0], {"id": "dawn", "photos": 0})
        self.assertEqual(body["initialPage"]["value"], "morning")
        self.assertEqual(body["initialPage"]["seed"], "0123456789abcdef")
        page.assert_called_once_with("time", "morning", get_public_album.EXPLORE_DEFAULT_LIMIT, seen_albums=ANY)

    def test_temporal_results_use_the_sparse_index_and_expose_only_coarse_buckets(self):
        reference = {
            "albumId": facet_partition("season", "autumn"),
            "mediaId": index_sort_key(ALBUM_ID, MEDIA_ID),
            "recordType": INDEX_RECORD_TYPE,
            "indexVersion": INDEX_VERSION,
            "sourceAlbumId": ALBUM_ID,
            "sourceMediaId": MEDIA_ID,
        }
        with patch.object(get_public_album, "_temporal_index_ready", return_value=True), patch.object(
            get_public_album, "_index_query_page", return_value={"Items": [reference]}
        ), patch.object(
            get_public_album, "_batch_preview_metadata", return_value={(ALBUM_ID, MEDIA_ID): metadata()}
        ), patch.object(
            get_public_album, "_batch_albums", return_value={ALBUM_ID: album()}
        ):
            response = get_public_album._explore_response({
                "queryStringParameters": {
                    "mode": "season", "value": "autumn", "limit": "1",
                    "seed": "0123456789abcdef",
                },
            })

        item = response_body(response)["items"][0]
        self.assertEqual(item["timeOfDay"], "morning")
        self.assertEqual(item["season"], "autumn")
        self.assertNotIn("capturedAtLocal", item)

    def test_materialized_exposure_accepts_a_legacy_in_flight_cursor(self):
        expected = {"statusCode": 200, "body": "legacy"}
        params = {
            "mode": "exposure", "value": "aperture:wide", "cursor": "legacy-cursor",
        }
        with patch.object(get_public_album, "_indexed_media_payload", return_value=None), patch.object(
            get_public_album, "_exposure_media_response", return_value=expected
        ) as legacy:
            response = get_public_album._indexed_media_response(params)

        self.assertIs(response, expected)
        legacy.assert_called_once_with(params)

    def test_materialized_options_bundle_the_first_random_page(self):
        counts = {facet_partition("color", "blue"): 4}
        with patch.object(get_public_album, "_explore_index_ready", return_value=True), patch.object(
            get_public_album, "_parallel_partition_counts", return_value=counts
        ), patch.object(
            get_public_album,
            "_indexed_media_payload",
            return_value={"items": [{"mediaId": MEDIA_ID}], "nextCursor": "next"},
        ) as page:
            response = get_public_album._explore_response({
                "queryStringParameters": {"mode": "colors"},
            })

        body = response_body(response)
        self.assertEqual(body["items"], [{"id": "blue", "photos": 4}])
        self.assertEqual(body["initialPage"]["value"], "blue")
        self.assertEqual(body["initialPage"]["items"][0]["mediaId"], MEDIA_ID)
        page.assert_called_once_with("color", "blue", get_public_album.EXPLORE_DEFAULT_LIMIT, seen_albums=ANY)
        self.assertIn("s-maxage=3600", response["headers"]["Cache-Control"])

    def test_materialized_count_uses_a_true_low_level_dynamodb_client(self):
        partition = facet_partition("color", "blue")
        with patch.dict(os.environ, {"PREVIEW_METADATA_TABLE": "previews"}), patch.object(
            get_public_album, "dynamodb_client"
        ) as client:
            client.query.return_value = {"Count": 4}

            self.assertEqual(get_public_album._index_partition_count(partition), 4)

        client.query.assert_called_once_with(
            TableName="previews",
            KeyConditionExpression="albumId = :partition",
            ExpressionAttributeValues={":partition": {"S": partition}},
            Select="COUNT",
            Limit=1000,
        )


if __name__ == "__main__":
    unittest.main()
