import io
import json
import os
from pathlib import Path
import subprocess
import sys
import unittest
from unittest.mock import Mock, patch


ROOT = Path(__file__).resolve().parents[2]
OPS = ROOT / "ops"
if str(OPS) not in sys.path:
    sys.path.insert(0, str(OPS))

import cloudfront_frontend


class CloudFrontHelperTests(unittest.TestCase):
    def test_aws_wrappers_success_redacted_failure_and_temp_payload(self):
        with patch.object(
            cloudfront_frontend.subprocess, "run", return_value=Mock(stdout='{"ok":true}')
        ) as run:
            self.assertEqual(cloudfront_frontend.aws_json(["s", "o"], profile="p"), {"ok": True})
        self.assertIn("--profile", run.call_args.args[0])
        failure = subprocess.CalledProcessError(1, ["aws"], output="private config", stderr="safe failure")
        with patch.object(cloudfront_frontend.subprocess, "run", side_effect=failure), self.assertRaisesRegex(
            RuntimeError, "safe failure"
        ) as raised:
            cloudfront_frontend.aws_json(["s", "o"])
        self.assertNotIn("private config", str(raised.exception))

        handle = Mock()
        handle.name = "/tmp/payload.json"
        handle.__enter__ = Mock(return_value=handle)
        handle.__exit__ = Mock(return_value=False)
        with patch.object(cloudfront_frontend.tempfile, "NamedTemporaryFile", return_value=handle), patch.object(
            cloudfront_frontend.json, "dump"
        ) as dump, patch.object(cloudfront_frontend, "aws_json", return_value={"done": True}) as aws:
            self.assertEqual(
                cloudfront_frontend.aws_with_json_file(["cmd", "file://{json_file}"], {"x": 1}),
                {"done": True},
            )
        dump.assert_called_once()
        handle.flush.assert_called_once()
        self.assertEqual(aws.call_args.args[0][-1], "file:///tmp/payload.json")

    def test_normalize_certificate_cache_policy_and_associations(self):
        self.assertEqual(
            list(cloudfront_frontend.normalize({"b": [{"z": 1}], "a": 2})), ["a", "b"]
        )
        provider_policy = {
            "SecurityHeadersConfig": {
                "ContentTypeOptions": {"Override": True},
                "ContentSecurityPolicy": {},
                "XSSProtection": {},
                # CloudFront may report an omitted header as an empty object.
                "FrameOptions": {},
            },
            "HeadersConfig": {
                "HeadersBehavior": "whitelist",
                "Headers": {"Quantity": 2, "Items": ["Zeta", "Alpha"]},
            },
        }
        source_policy = {
            "SecurityHeadersConfig": {"ContentTypeOptions": {"Override": True}},
            "HeadersConfig": {
                "HeadersBehavior": "whitelist",
                "Headers": {"Quantity": 2, "Items": ["Alpha", "Zeta"]},
            },
        }
        self.assertEqual(
            cloudfront_frontend.normalize_policy(provider_policy),
            cloudfront_frontend.normalize_policy(source_policy),
        )
        self.assertEqual(
            cloudfront_frontend.normalize_policy(
                {"Headers": {"Items": ["Alpha", {"not": "a header name"}]}}
            ),
            {"Headers": {"Items": ["Alpha", {"not": "a header name"}]}},
        )
        self.assertTrue(cloudfront_frontend.certificate_covers("WWW.Example.test.", ["www.example.test"]))
        self.assertTrue(cloudfront_frontend.certificate_covers("www.example.test", ["*.example.test"]))
        self.assertFalse(cloudfront_frontend.certificate_covers("deep.www.example.test", ["*.example.test"]))
        self.assertFalse(cloudfront_frontend.certificate_covers("other.test", ["example.test"]))

        baseline = {"cache_policies": {"html": "id", "static": "other"}}
        with patch.object(cloudfront_frontend, "aws_json", return_value={}):
            cloudfront_frontend.validate_cache_policy_ids(baseline, None)
        with patch.object(cloudfront_frontend, "aws_json", side_effect=RuntimeError("missing")), self.assertRaises(
            SystemExit
        ):
            cloudfront_frontend.validate_cache_policy_ids(baseline, None)

        behavior = {
            "FunctionAssociations": {
                "Items": [
                    {"EventType": "viewer-response", "FunctionARN": "keep"},
                    {"EventType": "viewer-request", "FunctionARN": "old"},
                ]
            }
        }
        cloudfront_frontend.associate_viewer_request(behavior, "new")
        self.assertEqual(behavior["FunctionAssociations"]["Quantity"], 2)
        self.assertEqual(behavior["FunctionAssociations"]["Items"][-1]["FunctionARN"], "new")

    def test_legacy_spa_errors_are_removed_without_touching_other_errors(self):
        config = {
            "CustomErrorResponses": {
                "Quantity": 3,
                "Items": [
                    {
                        "ErrorCode": 403,
                        "ResponsePagePath": "/index.html",
                        "ResponseCode": "200",
                        "ErrorCachingMinTTL": 0,
                    },
                    {
                        "ErrorCode": 404,
                        "ResponsePagePath": "/index.html",
                        "ResponseCode": "200",
                        "ErrorCachingMinTTL": 0,
                    },
                    {"ErrorCode": 503, "ErrorCachingMinTTL": 1},
                ],
            }
        }
        cloudfront_frontend.remove_legacy_spa_error_responses(config)
        self.assertEqual(
            config["CustomErrorResponses"],
            {"Quantity": 1, "Items": [{"ErrorCode": 503, "ErrorCachingMinTTL": 1}]},
        )
        cloudfront_frontend.remove_legacy_spa_error_responses(
            {"CustomErrorResponses": {"Quantity": 0}}
        )

    def test_dependency_refresh_accepts_etag_rotation_but_rejects_config_drift(self):
        expected = {"Enabled": True, "Comment": "stable"}
        refreshed = {"ETag": "new-etag", "DistributionConfig": expected}
        with patch.object(cloudfront_frontend, "aws_json", return_value=refreshed):
            self.assertEqual(
                cloudfront_frontend.refresh_distribution_after_dependencies(
                    "distribution", expected, profile=None
                ),
                ("new-etag", expected),
            )
        changed = {
            "ETag": "foreign-etag",
            "DistributionConfig": {**expected, "Comment": "changed"},
        }
        with patch.object(cloudfront_frontend, "aws_json", return_value=changed), self.assertRaisesRegex(
            SystemExit, "configuration changed"
        ):
            cloudfront_frontend.refresh_distribution_after_dependencies(
                "distribution", expected, profile=None
            )

    def test_redirect_function_dry_run_duplicate_create_and_update(self):
        existing = {
            "Name": "managed",
            "FunctionMetadata": {"FunctionARN": "arn:function/managed"},
        }
        with patch.object(
            cloudfront_frontend, "aws_json", return_value={"FunctionList": {"Items": [existing]}}
        ):
            self.assertEqual(
                cloudfront_frontend.ensure_www_redirect_function(
                    name="managed", apex="example.test", www="www.example.test", apply=False, profile=None
                ),
                ("arn:function/managed", "update-and-publish"),
            )
        with patch.object(
            cloudfront_frontend, "aws_json", return_value={"FunctionList": {"Items": []}}
        ):
            self.assertEqual(
                cloudfront_frontend.ensure_www_redirect_function(
                    name="managed", apex="example.test", www="www.example.test", apply=False, profile=None
                ),
                (None, "create-and-publish"),
            )
        with patch.object(
            cloudfront_frontend,
            "aws_json",
            return_value={"FunctionList": {"Items": [existing, existing]}},
        ), self.assertRaises(RuntimeError):
            cloudfront_frontend.ensure_www_redirect_function(
                name="managed", apex="a", www="w", apply=False, profile=None
            )

        temp = Mock()
        temp.name = "/tmp/function.js"
        temp.__enter__ = Mock(return_value=temp)
        temp.__exit__ = Mock(return_value=False)

        def apply_create(arguments, *, profile=None):
            if arguments[:2] == ["cloudfront", "list-functions"]:
                return {"FunctionList": {"Items": []}}
            if arguments[:2] == ["cloudfront", "create-function"]:
                return {"ETag": "created-etag"}
            if arguments[:2] == ["cloudfront", "publish-function"]:
                return {"FunctionSummary": {"FunctionMetadata": {"FunctionARN": "arn:published"}}}
            raise AssertionError(arguments)

        with patch.object(cloudfront_frontend.tempfile, "NamedTemporaryFile", return_value=temp), patch.object(
            cloudfront_frontend, "aws_json", side_effect=apply_create
        ):
            self.assertEqual(
                cloudfront_frontend.ensure_www_redirect_function(
                    name="managed", apex="a", www="w", apply=True, profile=None
                ),
                ("arn:published", "published"),
            )
        self.assertIn("a", temp.write.call_args.args[0])

        def apply_update(arguments, *, profile=None):
            if arguments[:2] == ["cloudfront", "list-functions"]:
                return {"FunctionList": {"Items": [existing]}}
            if arguments[:2] == ["cloudfront", "describe-function"]:
                return {"ETag": "old"}
            if arguments[:2] == ["cloudfront", "update-function"]:
                return {"ETag": "new"}
            if arguments[:2] == ["cloudfront", "publish-function"]:
                return {"FunctionSummary": {"FunctionMetadata": {"FunctionARN": "arn:updated"}}}
            raise AssertionError(arguments)

        with patch.object(cloudfront_frontend.tempfile, "NamedTemporaryFile", return_value=temp), patch.object(
            cloudfront_frontend, "aws_json", side_effect=apply_update
        ):
            self.assertEqual(
                cloudfront_frontend.ensure_www_redirect_function(
                    name="managed", apex="a", www="w", apply=True, profile=None
                )[0],
                "arn:updated",
            )

    def test_policy_crud_and_cache_behavior(self):
        baseline = {
            "content_security_policy": "default-src 'self'",
            "permissions_policy": "camera=()",
            "cache_policies": {"immutable": "immutable", "static": "static"},
        }
        desired = cloudfront_frontend.policy_config("policy", baseline, "max-age=1")
        self.assertEqual(desired["CustomHeadersConfig"]["Quantity"], 3)
        self.assertIn(
            {
                "Header": "Cross-Origin-Opener-Policy",
                "Value": "same-origin",
                "Override": True,
            },
            desired["CustomHeadersConfig"]["Items"],
        )
        hsts = desired["SecurityHeadersConfig"]["StrictTransportSecurity"]
        self.assertTrue(hsts["IncludeSubdomains"])
        self.assertTrue(hsts["Preload"])
        listing = {
            "ResponseHeadersPolicyList": {
                "Items": [
                    {
                        "ResponseHeadersPolicy": {
                            "Id": "policy-id",
                            "ResponseHeadersPolicyConfig": {"Name": "policy"},
                        }
                    }
                ]
            }
        }
        with patch.object(cloudfront_frontend, "aws_json", return_value=listing):
            self.assertEqual(cloudfront_frontend.list_custom_response_policies(None), {"policy": {"Id": "policy-id"}})

        with patch.object(cloudfront_frontend, "list_custom_response_policies", return_value={}):
            self.assertEqual(
                cloudfront_frontend.ensure_response_policy(desired, apply=False, profile=None),
                (None, "create"),
            )
        with patch.object(cloudfront_frontend, "list_custom_response_policies", return_value={}), patch.object(
            cloudfront_frontend,
            "aws_with_json_file",
            return_value={"ResponseHeadersPolicy": {"Id": "new"}},
        ):
            self.assertEqual(
                cloudfront_frontend.ensure_response_policy(desired, apply=True, profile=None),
                ("new", "created"),
            )
        current = {"ResponseHeadersPolicyConfig": desired, "ETag": "etag"}
        with patch.object(
            cloudfront_frontend, "list_custom_response_policies", return_value={"policy": {"Id": "id"}}
        ), patch.object(cloudfront_frontend, "aws_json", return_value=current):
            self.assertEqual(
                cloudfront_frontend.ensure_response_policy(desired, apply=True, profile=None),
                ("id", "unchanged"),
            )
        changed = {**desired, "Comment": "changed"}
        with patch.object(
            cloudfront_frontend, "list_custom_response_policies", return_value={"policy": {"Id": "id"}}
        ), patch.object(cloudfront_frontend, "aws_json", return_value=current):
            self.assertEqual(
                cloudfront_frontend.ensure_response_policy(changed, apply=False, profile=None),
                ("id", "update"),
            )
        with patch.object(
            cloudfront_frontend, "list_custom_response_policies", return_value={"policy": {"Id": "id"}}
        ), patch.object(cloudfront_frontend, "aws_json", return_value=current), patch.object(
            cloudfront_frontend, "aws_with_json_file"
        ) as update:
            self.assertEqual(
                cloudfront_frontend.ensure_response_policy(changed, apply=True, profile=None),
                ("id", "updated"),
            )
        update.assert_called_once()
        behavior = cloudfront_frontend.cache_behavior(
            {"TargetOriginId": "origin", "ForwardedValues": {}, "MinTTL": 0},
            "assets/*",
            "headers",
            baseline,
        )
        self.assertNotIn("ForwardedValues", behavior)
        self.assertEqual(behavior["CachePolicyId"], "immutable")



class CloudFrontMainTests(unittest.TestCase):
    def setUp(self):
        self.baseline = {
            "canonical_alias": "example.test",
            "optional_www_alias": "www.example.test",
            "content_security_policy_template": "default-src 'self'; connect-src {media_origin} {api_origin} {cognito_origin} {s3_origins}",
            "permissions_policy": "camera=()",
            "html_cache_control": "no-cache",
            "static_cache_control": "max-age=1",
            "immutable_cache_control": "max-age=2, immutable",
            "response_policy_names": {"html": "html", "static": "static", "immutable": "immutable"},
            "cache_policies": {"html": "html-cache", "static": "static-cache", "immutable": "immutable-cache"},
            "shell_cache_policy": {"name": "shell", "min_ttl": 86400, "default_ttl": 86400, "max_ttl": 86400},
            "immutable_path_patterns": ["assets/*"],
            "static_path_patterns": ["images/*"],
        }
        self.baseline_file = Mock()
        self.baseline_file.read_text.return_value = json.dumps(self.baseline)
        self.config = {
            "Origins": {
                "Items": [
                    {
                        "Id": "origin",
                        "DomainName": "bucket.s3-website-us-west-2.amazonaws.com",
                        "CustomOriginConfig": {},
                    }
                ]
            },
            "DefaultCacheBehavior": {
                "TargetOriginId": "origin",
                "ForwardedValues": {},
                "MinTTL": 0,
                "FunctionAssociations": {"Items": []},
            },
            "CacheBehaviors": {
                "Items": [
                    {"PathPattern": "preserve/*", "FunctionAssociations": {"Items": []}},
                    {"PathPattern": "assets/*"},
                ]
            },
            "ViewerCertificate": {"ACMCertificateArn": "arn:aws:acm:us-east-1:123:certificate/id"},
        }

    def fake_aws(self, arguments, *, profile=None, config=None, certificate_good=True):
        if arguments[:2] == ["cloudfront", "get-distribution"]:
            return {"Distribution": {"DomainName": "media.example"}}
        if arguments[:2] == ["cloudfront", "get-distribution-config"]:
            return {"ETag": "etag", "DistributionConfig": config or self.config}
        if arguments[:2] == ["sts", "get-caller-identity"]:
            return {"Account": "123"}
        if arguments[:2] == ["cloudfront", "list-cache-policies"]:
            return {"CachePolicyList": {"Items": [{
                "CachePolicy": {"Id": "shell-cache", "CachePolicyConfig": {"Name": "shell"}}
            }]}}
        if arguments[:2] == ["cloudfront", "get-cache-policy-config"]:
            self.assertEqual(arguments[-1], "shell-cache")
            return {"ETag": "shell-etag", "CachePolicyConfig": cloudfront_frontend.shell_cache_policy_config(self.baseline)}
        if arguments[:2] == ["acm", "describe-certificate"]:
            return {
                "Certificate": {
                    "Status": "ISSUED" if certificate_good else "PENDING_VALIDATION",
                    "DomainName": "example.test",
                    "SubjectAlternativeNames": ["www.example.test"],
                }
            }
        raise AssertionError(arguments)

    def run_main(
        self, *arguments, config=None, certificate_good=True, apply_update=None,
        stack_extra=None, aws_extra=None, response_policies=None,
    ):
        stack_values = {
            "ImagesCloudFront": "MEDIA",
            "Api": "API",
            "ImagesBucket": "BUCKET",
            "OriginalPreviewBucket": "ORIGINAL-BUCKET",
            **(stack_extra or {}),
        }

        def fake_aws(args, profile=None):
            handled = aws_extra(args) if aws_extra else None
            if handled is not None:
                return handled
            return self.fake_aws(args, profile=profile, config=config, certificate_good=certificate_good)

        def fake_stack_resource(stack, logical_id, *unused):
            if logical_id not in stack_values:
                raise RuntimeError(f"Stack resource {logical_id} has no physical ID")
            return stack_values[logical_id]
        with patch.object(sys, "argv", [cloudfront_frontend.__file__, "--stack-name", "stack", *arguments]), patch.object(
            cloudfront_frontend.argparse.ArgumentParser, "parse_args", wraps=None
        ) if False else patch.object(
            cloudfront_frontend, "discover_distribution_by_alias", return_value={"Id": "FRONT"}
        ), patch.object(cloudfront_frontend, "stack_resource", side_effect=fake_stack_resource), patch.object(
            cloudfront_frontend, "aws_json", side_effect=fake_aws
        ), patch.object(cloudfront_frontend, "validate_cache_policy_ids"), patch.object(
            cloudfront_frontend,
            "ensure_response_policy",
            side_effect=response_policies or [
                ("html-id", "unchanged"), ("static-id", "unchanged"), ("immutable-id", "unchanged"),
            ],
        ), patch.object(cloudfront_frontend, "ensure_www_redirect_function", return_value=("arn:function/redirect", "published")), patch.object(
            cloudfront_frontend, "aws_with_json_file", side_effect=apply_update
        ) as update, patch.object(
            cloudfront_frontend.Path, "read_text", return_value=json.dumps(self.baseline)
        ), patch("sys.stdout", new_callable=io.StringIO) as output:
            result = cloudfront_frontend.main()
        return result, output.getvalue(), update

    def test_main_keeps_the_reviewed_multiplayer_origin_and_allows_an_override(self):
        self.baseline["multiplayer_origin"] = "wss://room.example.test"
        with patch.object(cloudfront_frontend, "render_csp", wraps=cloudfront_frontend.render_csp) as render:
            self.assertEqual(self.run_main()[0], 0)
            self.assertEqual(render.call_args.kwargs["multiplayer_origin"], "wss://room.example.test")
            self.run_main("--multiplayer-origin", "wss://other.example.test")
            self.assertEqual(render.call_args.kwargs["multiplayer_origin"], "wss://other.example.test")

    def test_main_dry_run_invalid_origin_and_certificate_guards(self):
        result, output, update = self.run_main()
        self.assertEqual(result, 0)
        self.assertIn("Dry run only", output)
        update.assert_not_called()
        invalid = {
            **self.config,
            "Origins": {"Items": [{"Id": "origin", "DomainName": "custom.example"}]},
        }
        with self.assertRaisesRegex(SystemExit, "frontend origin"):
            self.run_main(config=invalid)
        missing_cert = {**self.config, "ViewerCertificate": {}}
        with self.assertRaisesRegex(SystemExit, "ACM certificate"):
            self.run_main("--include-www", config=missing_cert)
        with self.assertRaisesRegex(SystemExit, "does not cover www"):
            self.run_main("--include-www", certificate_good=False)

    def test_main_apply_updates_exact_distribution_and_optional_logging(self):
        result, output, update = self.run_main(
            "--apply",
            "--expected-etag",
            "etag",
            "--expected-account-id",
            "123",
            "--include-www",
            "--logging-bucket-domain",
            "logs.example.",
        )
        self.assertEqual(result, 0)
        desired = update.call_args.args[1]
        self.assertEqual(desired["Aliases"]["Items"], ["example.test", "www.example.test"])
        self.assertEqual(desired["Logging"]["Bucket"], "logs.example")
        self.assertEqual(desired["HttpVersion"], "http2and3")
        self.assertEqual(desired["CacheBehaviors"]["Quantity"], 3)
        self.assertIn("update submitted", output)
        self.assertEqual(json.loads(output[: output.index("CloudFront update submitted")])["shellCachePolicy"], "unchanged")
        # The edge-cached, compressible shell policy applies to the default
        # behavior only; managed behaviors keep their own policies.
        self.assertEqual(desired["DefaultCacheBehavior"]["CachePolicyId"], "shell-cache")
        self.assertTrue(desired["DefaultCacheBehavior"]["Compress"])
        behaviors = {item["PathPattern"]: item for item in desired["CacheBehaviors"]["Items"]}
        self.assertEqual(behaviors["assets/*"]["CachePolicyId"], "immutable-cache")
        self.assertEqual(behaviors["images/*"]["CachePolicyId"], "static-cache")
        self.assertNotIn("CachePolicyId", behaviors["preserve/*"])

    def test_main_retires_the_old_print_behavior_and_alias(self):
        self.config["Aliases"] = {"Quantity": 3, "Items": [
            "example.test", "www.example.test", "prints.example.test",
        ]}
        self.config["CacheBehaviors"]["Items"].append({
            "PathPattern": "print.html",
            "ResponseHeadersPolicyId": "old-print-policy",
        })
        _, _, update = self.run_main(
            "--apply", "--expected-etag", "etag", "--expected-account-id", "123", "--include-www"
        )
        desired = update.call_args.args[1]
        self.assertEqual(desired["Aliases"]["Items"], ["example.test", "www.example.test"])
        paths = {item["PathPattern"] for item in desired["CacheBehaviors"]["Items"]}
        self.assertEqual(paths, {"assets/*", "images/*", "preserve/*"})

    def test_main_dry_run_plans_missing_shell_cache_policy_without_creating_it(self):
        def no_custom_policies(arguments):
            if arguments[:2] == ["cloudfront", "list-cache-policies"]:
                return {"CachePolicyList": {"Items": []}}
            return None

        result, output, update = self.run_main(aws_extra=no_custom_policies)
        self.assertEqual(result, 0)
        update.assert_not_called()
        self.assertEqual(json.loads(output[: output.index("Dry run only")])["shellCachePolicy"], "create")

    def test_main_front_door_edge_caches_social_documents_with_public_policy(self):
        baseline = {
            **self.baseline,
            "api_origin_domain": "origin-api.example.test",
            "api_front_door": {
                "origin_id": "api-origin",
                "origin_domain": "origin-api.example.test",
                "verification_header": "X-Origin-Verify",
                "public_path_pattern": "/api/public/*",
                "stats_path_pattern": "/api/public/stats",
                "social_api_path_pattern": "/api/public/social/*",
                "private_path_pattern": "/api/*",
                "social_path_patterns": ["album/*", "video/*"],
                "public_query_strings": ["cursor"],
                "public_forward_headers": [],
                "private_forward_headers": ["Authorization", "CloudFront-Viewer-Address"],
                "private_forward_cookies": ["ian-photography-set-cookie-passthrough"],
                "public_cache_policy_name": "public",
                "stats_cache_policy_name": "stats",
                "public_origin_request_policy_name": "public-origin",
                "private_origin_request_policy_name": "private-origin",
                "response_policy_name": "api-response",
            },
        }
        stack_values = {
            "ImagesCloudFront": "MEDIA", "Api": "API", "ImagesBucket": "BUCKET", "OriginalPreviewBucket": "ORIGINAL",
        }
        arguments = [
            "--stack-name", "stack", "--apply", "--expected-etag", "etag", "--expected-account-id", "123",
            "--include-api-front-door", "--api-certificate-arn", "arn:cert", "--origin-parameter-name", "/origin",
            "--web-acl-arn", "arn:waf",
        ]
        with patch.object(sys, "argv", [cloudfront_frontend.__file__, *arguments]), patch.object(
            cloudfront_frontend, "discover_distribution_by_alias", return_value={"Id": "FRONT"}
        ), patch.object(
            cloudfront_frontend, "stack_resource", side_effect=lambda stack, logical_id, *unused: stack_values[logical_id]
        ), patch.object(
            cloudfront_frontend, "aws_json", side_effect=lambda args, profile=None: self.fake_aws(args, profile=profile)
        ), patch.object(cloudfront_frontend, "validate_cache_policy_ids"), patch.object(
            cloudfront_frontend, "validate_front_door_resources"
        ), patch.object(cloudfront_frontend, "validate_front_door_apply_guards"), patch.object(
            cloudfront_frontend,
            "ensure_cache_policy",
            side_effect=[("public-cache", "unchanged"), ("stats-cache", "unchanged"), ("shell-cache", "unchanged")],
        ), patch.object(
            cloudfront_frontend,
            "ensure_origin_request_policy",
            side_effect=[("public-origin", "unchanged"), ("private-origin", "updated")],
        ) as origin_policies, patch.object(
            cloudfront_frontend,
            "ensure_response_policy",
            side_effect=[
                ("api-response", "unchanged"), ("html-id", "unchanged"),
                ("static-id", "unchanged"), ("immutable-id", "unchanged"),
            ],
        ), patch.object(
            cloudfront_frontend, "ensure_www_redirect_function", return_value=("arn:function/redirect", "unchanged")
        ), patch.object(
            cloudfront_frontend, "ensure_edge_function", return_value=("arn:function/social", "unchanged")
        ), patch.object(
            cloudfront_frontend, "load_origin_verification_value", return_value="verify"
        ), patch.object(cloudfront_frontend, "aws_with_json_file") as update, patch.object(
            cloudfront_frontend.Path, "read_text", return_value=json.dumps(baseline)
        ), patch("sys.stdout", new_callable=io.StringIO):
            self.assertEqual(cloudfront_frontend.main(), 0)

        ordered_items = update.call_args.args[1]["CacheBehaviors"]["Items"]
        ordered_patterns = [item["PathPattern"] for item in ordered_items]
        behaviors = {item["PathPattern"]: item for item in ordered_items}
        self.assertLess(
            ordered_patterns.index("/api/public/social/*"),
            ordered_patterns.index("/api/public/*"),
        )
        social_api = behaviors["/api/public/social/*"]
        self.assertEqual(social_api["CachePolicyId"], "public-cache")
        self.assertEqual(social_api["OriginRequestPolicyId"], "public-origin")
        self.assertEqual(social_api["ResponseHeadersPolicyId"], "html-id")
        self.assertEqual(social_api["ViewerProtocolPolicy"], "https-only")
        self.assertEqual(social_api["AllowedMethods"]["Items"], ["GET", "HEAD", "OPTIONS"])
        self.assertEqual(
            social_api["FunctionAssociations"]["Items"],
            [{"EventType": "viewer-request", "FunctionARN": "arn:function/redirect"}],
        )
        for pattern in ("album/*", "video/*"):
            social = behaviors[pattern]
            # The HTML document is anonymous and keyed only by URL, so the origin's
            # s-maxage is honored instead of invoking the renderer on every visit.
            self.assertEqual(social["CachePolicyId"], "public-cache")
            self.assertEqual(social["OriginRequestPolicyId"], "public-origin")
            self.assertEqual(social["ResponseHeadersPolicyId"], "html-id")
            self.assertEqual(social["ViewerProtocolPolicy"], "redirect-to-https")
            self.assertEqual(
                social["FunctionAssociations"]["Items"],
                [{"EventType": "viewer-request", "FunctionARN": "arn:function/social"}],
            )
        self.assertEqual(behaviors["/api/*"]["CachePolicyId"], "html-cache")
        self.assertEqual(behaviors["/api/public/*"]["CachePolicyId"], "public-cache")
        self.assertEqual(behaviors["/api/public/stats"]["CachePolicyId"], "stats-cache")
        # Only the default behavior (the SPA shell) uses the shell cache policy.
        self.assertEqual(update.call_args.args[1]["DefaultCacheBehavior"]["CachePolicyId"], "shell-cache")
        self.assertNotIn("shell-cache", {item.get("CachePolicyId") for item in behaviors.values()})

        # The apply path hands the allowlisted-cookie config to the private
        # origin request policy only; the public one keeps forwarding none.
        (public_policy,), public_options = origin_policies.call_args_list[0]
        (private_policy,), private_options = origin_policies.call_args_list[1]
        self.assertEqual(public_policy["Name"], "public-origin")
        self.assertEqual(public_policy["CookiesConfig"], {"CookieBehavior": "none"})
        self.assertEqual(public_policy["HeadersConfig"], {"HeaderBehavior": "none"})
        self.assertEqual(private_policy["Name"], "private-origin")
        self.assertIn("CloudFront-Viewer-Address", private_policy["HeadersConfig"]["Headers"]["Items"])
        self.assertEqual(
            private_policy["CookiesConfig"],
            {"CookieBehavior": "whitelist", "Cookies": {"Quantity": 1, "Items": ["ian-photography-set-cookie-passthrough"]}},
        )
        self.assertTrue(public_options["apply"] and private_options["apply"])
        self.assertEqual(behaviors["/api/*"]["OriginRequestPolicyId"], "private-origin")

    PRIVATE_MEDIA_STACK = {
        "PrivateMediaKeyGroup": "KEY-GROUP",
        "PrivateMediaCachePolicy": "MEDIA-CACHE",
        "PrivateMediaResponseHeadersPolicy": "MEDIA-HEADERS",
        "PrivateMediaOriginAccessControl": "MEDIA-OAC",
    }
    REWRITE_ARN = "arn:aws:cloudfront::123:function/ian-website-private-media-rewrite"
    APPLY = ("--apply", "--expected-etag", "etag", "--expected-account-id", "123")

    def private_media_aws(self, *, oac_type="s3", rewrite_arn=REWRITE_ARN):
        def handle(arguments):
            if arguments[:2] == ["cloudformation", "describe-stacks"]:
                outputs = [{"OutputKey": "OtherOutput", "OutputValue": "ignored"}]
                if rewrite_arn:
                    outputs.append({"OutputKey": "PrivateMediaRewriteFunctionArn", "OutputValue": rewrite_arn})
                return {"Stacks": [{"Outputs": outputs}]}
            if arguments[:2] == ["s3api", "get-bucket-location"]:
                self.assertEqual(arguments[-1], "BUCKET")
                return {"LocationConstraint": "us-west-2"}
            if arguments[:2] == ["cloudfront", "get-origin-access-control"]:
                self.assertEqual(arguments[-1], "MEDIA-OAC")
                return {
                    "OriginAccessControl": {
                        "OriginAccessControlConfig": {"OriginAccessControlOriginType": oac_type}
                    }
                }
            return None

        return handle

    def test_main_private_media_binds_signed_cookie_behavior_with_rewrite_only(self):
        config = {
            **self.config,
            "Origins": {
                "Items": [
                    *self.config["Origins"]["Items"],
                    {
                        "Id": "ian-photography-private-media-v1",
                        "DomainName": "BUCKET.s3.us-west-2.amazonaws.com",
                        "S3OriginConfig": {"OriginAccessIdentity": ""},
                        "OriginAccessControlId": "MEDIA-OAC",
                    },
                ]
            },
            "CacheBehaviors": {
                "Items": [
                    *self.config["CacheBehaviors"]["Items"],
                    # A re-apply finds its own rewrite association already in
                    # place; the foreign-function guard must accept it.
                    {
                        "PathPattern": "private-media/*",
                        "FunctionAssociations": {
                            "Items": [{"EventType": "viewer-request", "FunctionARN": self.REWRITE_ARN}]
                        },
                    },
                ]
            },
        }
        result, output, update = self.run_main(
            *self.APPLY, "--include-www", "--include-private-media",
            config=config, stack_extra=self.PRIVATE_MEDIA_STACK, aws_extra=self.private_media_aws(),
        )
        self.assertEqual(result, 0)
        summary = json.loads(output[: output.index("CloudFront update submitted")])
        self.assertEqual(
            summary["privateMedia"],
            {
                "enabled": True,
                "originDomain": "BUCKET.s3.us-west-2.amazonaws.com",
                "keyGroupIdPresent": True,
                "missing": [],
            },
        )
        self.assertNotIn("KEY-GROUP", output)

        desired = update.call_args.args[1]
        media_origins = [
            origin for origin in desired["Origins"]["Items"]
            if origin["Id"] == "ian-photography-private-media-v1"
        ]
        self.assertEqual(
            media_origins,
            [{
                "Id": "ian-photography-private-media-v1",
                "DomainName": "BUCKET.s3.us-west-2.amazonaws.com",
                "OriginPath": "",
                "CustomHeaders": {"Quantity": 0},
                "S3OriginConfig": {"OriginAccessIdentity": ""},
                "OriginAccessControlId": "MEDIA-OAC",
                "ConnectionAttempts": 3,
                "ConnectionTimeout": 10,
                "OriginShield": {"Enabled": False},
            }],
        )
        self.assertEqual(desired["Origins"]["Quantity"], 2)

        items = desired["CacheBehaviors"]["Items"]
        patterns = [item["PathPattern"] for item in items]
        self.assertEqual(patterns, ["private-media/*", "assets/*", "images/*", "preserve/*"])
        media = items[0]
        self.assertEqual(media["TargetOriginId"], "ian-photography-private-media-v1")
        self.assertEqual(media["ViewerProtocolPolicy"], "https-only")
        self.assertEqual(media["AllowedMethods"]["Items"], ["GET", "HEAD", "OPTIONS"])
        self.assertEqual(media["AllowedMethods"]["CachedMethods"]["Items"], ["GET", "HEAD"])
        self.assertIs(media["Compress"], False)
        self.assertEqual(media["CachePolicyId"], "MEDIA-CACHE")
        self.assertEqual(media["ResponseHeadersPolicyId"], "MEDIA-HEADERS")
        self.assertNotIn("OriginRequestPolicyId", media)
        self.assertNotIn("ForwardedValues", media)
        self.assertEqual(media["TrustedKeyGroups"], {"Enabled": True, "Quantity": 1, "Items": ["KEY-GROUP"]})
        self.assertEqual(media["TrustedSigners"], {"Enabled": False, "Quantity": 0})
        # The default carries the www redirect; the media behavior must hold
        # only its rewrite function because CloudFront allows one per event.
        self.assertEqual(
            desired["DefaultCacheBehavior"]["FunctionAssociations"]["Items"],
            [{"EventType": "viewer-request", "FunctionARN": "arn:function/redirect"}],
        )
        self.assertEqual(
            media["FunctionAssociations"],
            {"Quantity": 1, "Items": [{"EventType": "viewer-request", "FunctionARN": self.REWRITE_ARN}]},
        )
        self.assertEqual(
            items[-1]["FunctionAssociations"]["Items"],
            [{"EventType": "viewer-request", "FunctionARN": "arn:function/redirect"}],
        )

    def test_main_private_media_follows_api_behaviors_and_precedes_static(self):
        baseline = {
            **self.baseline,
            "api_origin_domain": "origin-api.example.test",
            "api_front_door": {
                "origin_id": "api-origin", "origin_domain": "origin-api.example.test",
                "verification_header": "X-Origin-Verify", "public_path_pattern": "/api/public/*",
                "stats_path_pattern": "/api/public/stats", "private_path_pattern": "/api/*",
                "social_path_patterns": ["album/*"], "public_query_strings": ["cursor"],
                "public_forward_headers": ["Origin"], "private_forward_headers": ["Authorization"],
                "public_cache_policy_name": "public", "stats_cache_policy_name": "stats",
                "public_origin_request_policy_name": "public-origin",
                "private_origin_request_policy_name": "private-origin", "response_policy_name": "api-response",
            },
        }
        self.baseline = baseline
        with patch.object(cloudfront_frontend, "validate_front_door_resources"), patch.object(
            cloudfront_frontend, "validate_front_door_apply_guards"
        ), patch.object(
            cloudfront_frontend, "ensure_cache_policy",
            side_effect=[("public-cache", "unchanged"), ("stats-cache", "unchanged"), ("shell-cache", "unchanged")],
        ), patch.object(
            cloudfront_frontend, "ensure_origin_request_policy",
            side_effect=[("public-origin", "unchanged"), ("private-origin", "unchanged")],
        ), patch.object(
            cloudfront_frontend, "ensure_edge_function", return_value=("arn:function/social", "unchanged")
        ), patch.object(
            cloudfront_frontend, "load_origin_verification_value", return_value="verify"
        ):
            result, _, update = self.run_main(
                *self.APPLY, "--include-api-front-door", "--api-certificate-arn", "arn:cert",
                "--origin-parameter-name", "/origin", "--web-acl-arn", "arn:waf", "--include-private-media",
                stack_extra=self.PRIVATE_MEDIA_STACK,
                aws_extra=self.private_media_aws(),
                response_policies=[
                    ("api-response", "unchanged"), ("html-id", "unchanged"),
                    ("static-id", "unchanged"), ("immutable-id", "unchanged"),
                ],
            )
        self.assertEqual(result, 0)
        patterns = [item["PathPattern"] for item in update.call_args.args[1]["CacheBehaviors"]["Items"]]
        self.assertEqual(
            patterns,
            ["/api/public/stats", "/api/public/*", "/api/*", "album/*", "private-media/*", "assets/*", "images/*", "preserve/*"],
        )

    def test_main_without_private_media_flag_leaves_existing_behavior_untouched(self):
        existing_behavior = {
            "PathPattern": "private-media/*",
            "TargetOriginId": "ian-photography-private-media-v1",
            "TrustedKeyGroups": {"Enabled": True, "Quantity": 1, "Items": ["KEY-GROUP"]},
            "FunctionAssociations": {
                "Quantity": 1,
                "Items": [{"EventType": "viewer-request", "FunctionARN": self.REWRITE_ARN}],
            },
        }
        existing_origin = {
            "Id": "ian-photography-private-media-v1",
            "DomainName": "BUCKET.s3.us-west-2.amazonaws.com",
            "S3OriginConfig": {"OriginAccessIdentity": ""},
            "OriginAccessControlId": "MEDIA-OAC",
        }
        config = {
            **self.config,
            "Origins": {"Items": [*self.config["Origins"]["Items"], existing_origin]},
            "CacheBehaviors": {"Items": [*self.config["CacheBehaviors"]["Items"], existing_behavior]},
        }
        result, output, update = self.run_main(*self.APPLY, config=config)
        self.assertEqual(result, 0)
        self.assertEqual(
            json.loads(output[: output.index("CloudFront update submitted")])["privateMedia"],
            {"enabled": False, "originDomain": None, "keyGroupIdPresent": False, "missing": []},
        )
        desired = update.call_args.args[1]
        self.assertIn(existing_origin, desired["Origins"]["Items"])
        self.assertIn(existing_behavior, desired["CacheBehaviors"]["Items"])

        # With the www router on, the flagless run keeps today's refusal
        # instead of replacing the rewrite association with the redirect.
        with self.assertRaisesRegex(RuntimeError, "unmanaged viewer-request function"):
            self.run_main(*self.APPLY, "--include-www", config=config)

    def test_main_private_media_dry_run_reports_gaps_and_apply_refuses(self):
        partial = {
            key: value for key, value in self.PRIVATE_MEDIA_STACK.items() if key != "PrivateMediaKeyGroup"
        }
        result, output, update = self.run_main(
            "--include-private-media", stack_extra=partial, aws_extra=self.private_media_aws(rewrite_arn=None)
        )
        self.assertEqual(result, 0)
        update.assert_not_called()
        summary = json.loads(output[: output.index("Dry run only")])
        self.assertFalse(summary["privateMedia"]["keyGroupIdPresent"])
        self.assertEqual(summary["privateMedia"]["missing"], ["keyGroupId", "rewriteFunctionArn"])

        with self.assertRaisesRegex(SystemExit, "keyGroupId, rewriteFunctionArn"):
            self.run_main(
                *self.APPLY, "--include-private-media",
                stack_extra=partial, aws_extra=self.private_media_aws(rewrite_arn=None),
            )
        with self.assertRaisesRegex(SystemExit, "originAccessControlType=s3"):
            self.run_main(
                *self.APPLY, "--include-private-media",
                stack_extra=self.PRIVATE_MEDIA_STACK, aws_extra=self.private_media_aws(oac_type="mediastore"),
            )

    def test_private_media_discovery_resolves_function_names_and_tolerates_gaps(self):
        stack = {**self.PRIVATE_MEDIA_STACK, "PrivateMediaRewriteFunction": "private-media-rewrite"}

        def resource(stack_name, logical_id, *unused):
            if logical_id not in stack:
                raise subprocess.CalledProcessError(254, ["aws"])
            return stack[logical_id]

        def aws(arguments, *, profile=None):
            if arguments[:2] == ["cloudformation", "describe-stacks"]:
                self.assertIn("--region", arguments)
                return {"Stacks": [{}]}
            if arguments[:2] == ["cloudfront", "describe-function"]:
                self.assertEqual(arguments[3:], ["private-media-rewrite", "--stage", "LIVE"])
                return {"FunctionSummary": {"FunctionMetadata": {"FunctionARN": "arn:resolved"}}}
            if arguments[:2] == ["s3api", "get-bucket-location"]:
                return {"LocationConstraint": None}
            if arguments[:2] == ["cloudfront", "get-origin-access-control"]:
                return {"OriginAccessControl": {"OriginAccessControlConfig": {"OriginAccessControlOriginType": "s3"}}}
            raise AssertionError(arguments)

        with patch.object(cloudfront_frontend, "stack_resource", side_effect=resource), patch.object(
            cloudfront_frontend, "aws_json", side_effect=aws
        ):
            resolved = cloudfront_frontend.discover_private_media_resources(
                "stack", media_bucket="media", profile=None, region="us-west-2"
            )
            self.assertEqual(resolved["rewriteFunctionArn"], "arn:resolved")
            # get-bucket-location reports us-east-1 as a null constraint.
            self.assertEqual(resolved["originDomain"], "media.s3.us-east-1.amazonaws.com")
            self.assertEqual(cloudfront_frontend.missing_private_media_resources(resolved), [])

        def failing(arguments, *, profile=None):
            raise RuntimeError("AccessDenied")

        with patch.object(cloudfront_frontend, "stack_resource", side_effect=RuntimeError("missing")), patch.object(
            cloudfront_frontend, "aws_json", side_effect=failing
        ):
            empty = cloudfront_frontend.discover_private_media_resources(
                "stack", media_bucket="media", profile=None, region=None
            )
        self.assertEqual(
            cloudfront_frontend.missing_private_media_resources(empty),
            [
                "keyGroupId", "cachePolicyId", "responsePolicyId", "originAccessControlId",
                "rewriteFunctionArn", "originDomain",
            ],
        )

        stack_without_output = {**self.PRIVATE_MEDIA_STACK, "PrivateMediaRewriteFunction": self.REWRITE_ARN}

        def arn_resource(stack_name, logical_id, *unused):
            return stack_without_output[logical_id]

        def arn_aws(arguments, *, profile=None):
            if arguments[:2] == ["cloudformation", "describe-stacks"]:
                self.assertNotIn("--region", arguments)
                return {"Stacks": []}
            if arguments[:2] == ["cloudfront", "describe-function"]:
                raise RuntimeError("NoSuchFunctionExists")
            if arguments[:2] == ["s3api", "get-bucket-location"]:
                return {"LocationConstraint": "us-west-2"}
            if arguments[:2] == ["cloudfront", "get-origin-access-control"]:
                raise RuntimeError("NoSuchOriginAccessControl")
            raise AssertionError(arguments)

        with patch.object(cloudfront_frontend, "stack_resource", side_effect=arn_resource), patch.object(
            cloudfront_frontend, "aws_json", side_effect=arn_aws
        ):
            by_arn = cloudfront_frontend.discover_private_media_resources(
                "stack", media_bucket="media", profile=None, region=None
            )
        self.assertEqual(by_arn["rewriteFunctionArn"], self.REWRITE_ARN)
        self.assertEqual(cloudfront_frontend.missing_private_media_resources(by_arn), ["originAccessControlType=s3"])

        stack_without_output["PrivateMediaRewriteFunction"] = "unpublished-rewrite"
        with patch.object(cloudfront_frontend, "stack_resource", side_effect=arn_resource), patch.object(
            cloudfront_frontend, "aws_json", side_effect=arn_aws
        ):
            unpublished = cloudfront_frontend.discover_private_media_resources(
                "stack", media_bucket="media", profile=None, region=None
            )
        self.assertEqual(unpublished["rewriteFunctionArn"], "")

    def test_private_media_origin_refuses_a_rebound_managed_id(self):
        resources = {"originDomain": "media.s3.us-west-2.amazonaws.com", "originAccessControlId": "oac"}
        for origins, message in (
            (
                [{"Id": "ian-photography-private-media-v1", "DomainName": "other.s3.us-west-2.amazonaws.com"}],
                "another domain",
            ),
            (
                [{"Id": "ian-photography-private-media-v1", "DomainName": "media.s3.us-west-2.amazonaws.com"}] * 2,
                "Multiple origins",
            ),
        ):
            with self.subTest(message=message), self.assertRaisesRegex(RuntimeError, message):
                cloudfront_frontend.upsert_private_media_origin({"Origins": {"Items": origins}}, resources)

    def test_private_api_origin_policy_gains_the_cookie_allowlist_in_place(self):
        baseline = json.loads((OPS / "frontend_cloudfront_baseline.json").read_text(encoding="utf-8"))
        settings = baseline["api_front_door"]
        self.assertEqual(settings["private_forward_cookies"], ["ian-photography-set-cookie-passthrough"])
        # /api/* must stay on the managed CachingDisabled policy so nothing is
        # cached per cookie.
        self.assertEqual(baseline["cache_policies"]["html"], "4135ea2d-6df8-44a3-9df3-4b5a84be39ad")
        desired = cloudfront_frontend.api_origin_request_policy_config(settings, public=False)
        deployed = {
            **desired,
            "Comment": "Same-origin API forwarding; never forwards viewer cookies or host",
            "CookiesConfig": {"CookieBehavior": "none"},
        }
        listing = {
            "OriginRequestPolicyList": {
                "Items": [{
                    "OriginRequestPolicy": {
                        "Id": "private-origin-id",
                        "OriginRequestPolicyConfig": {"Name": "IanTruong-API-Private-Origin-v1"},
                    }
                }]
            }
        }

        def aws(arguments, *, profile=None):
            if arguments[:2] == ["cloudfront", "list-origin-request-policies"]:
                return listing
            if arguments[:2] == ["cloudfront", "get-origin-request-policy-config"]:
                self.assertEqual(arguments[-1], "private-origin-id")
                return {"ETag": "policy-etag", "OriginRequestPolicyConfig": deployed}
            raise AssertionError(arguments)

        with patch.object(cloudfront_frontend, "aws_json", side_effect=aws), patch.object(
            cloudfront_frontend, "aws_with_json_file"
        ) as write:
            self.assertEqual(
                cloudfront_frontend.ensure_origin_request_policy(desired, apply=False, profile=None),
                ("private-origin-id", "update"),
            )
            write.assert_not_called()
            self.assertEqual(
                cloudfront_frontend.ensure_origin_request_policy(desired, apply=True, profile=None),
                ("private-origin-id", "updated"),
            )
        # The existing policy is updated under its ETag; no new policy is made.
        write.assert_called_once()
        arguments, payload = write.call_args.args
        self.assertEqual(arguments[:6], [
            "cloudfront", "update-origin-request-policy", "--id", "private-origin-id", "--if-match", "policy-etag",
        ])
        self.assertEqual(payload, desired)

        deployed = desired
        with patch.object(cloudfront_frontend, "aws_json", side_effect=aws):
            self.assertEqual(
                cloudfront_frontend.ensure_origin_request_policy(desired, apply=True, profile=None),
                ("private-origin-id", "unchanged"),
            )

    def test_private_media_origin_cannot_satisfy_the_frontend_origin_check(self):
        config = {
            **self.config,
            "Origins": {
                "Items": [
                    {"Id": "origin", "DomainName": "custom.example"},
                    {
                        "Id": "ian-photography-private-media-v1",
                        "DomainName": "BUCKET.s3.us-west-2.amazonaws.com",
                        "S3OriginConfig": {"OriginAccessIdentity": ""},
                        "OriginAccessControlId": "MEDIA-OAC",
                    },
                ]
            },
        }
        with self.assertRaisesRegex(SystemExit, "frontend origin"):
            self.run_main(config=config)

    def test_public_media_response_policies_harden_hsts_in_place(self):
        legacy_policy = {
            "Name": "IanPublicMedia-IanTruongPhotography-Media-Headers-prod",
            "Comment": "Preserve media response headers and sandbox direct website-origin documents",
            "CorsConfig": {
                "AccessControlAllowCredentials": False,
                "AccessControlAllowOrigins": {"Quantity": 1, "Items": ["*"]},
                "OriginOverride": True,
            },
            "SecurityHeadersConfig": {
                "XSSProtection": {},
                "ContentTypeOptions": {"Override": True},
                "FrameOptions": {"FrameOption": "DENY", "Override": True},
                "ReferrerPolicy": {"ReferrerPolicy": "strict-origin-when-cross-origin", "Override": True},
                "ContentSecurityPolicy": {
                    "ContentSecurityPolicy": "sandbox; default-src 'none'",
                    "Override": True,
                },
                "StrictTransportSecurity": {
                    "AccessControlMaxAgeSec": 31536000,
                    "IncludeSubdomains": False,
                    "Preload": False,
                    "Override": True,
                },
            },
        }
        foreign_policy = {
            "Name": "Managed-SimpleCORS",
            "SecurityHeadersConfig": {},
        }
        config = {
            "CacheBehaviors": {
                "Items": [
                    {
                        "PathPattern": "media/*",
                        "TargetOriginId": cloudfront_frontend.PUBLIC_MEDIA_ORIGIN_ID,
                        "ResponseHeadersPolicyId": "pub-policy-1",
                    },
                    {
                        "PathPattern": "media/site/hero/*",
                        "TargetOriginId": cloudfront_frontend.PUBLIC_MEDIA_ORIGIN_ID,
                        "ResponseHeadersPolicyId": "pub-policy-1",
                    },
                    {
                        "PathPattern": "media/other/*",
                        "TargetOriginId": cloudfront_frontend.PUBLIC_MEDIA_ORIGIN_ID,
                        "ResponseHeadersPolicyId": "foreign-policy",
                    },
                ]
            }
        }
        policies = {
            "pub-policy-1": {"ETag": "etag-1", "ResponseHeadersPolicyConfig": legacy_policy},
            "foreign-policy": {"ETag": "etag-f", "ResponseHeadersPolicyConfig": foreign_policy},
        }

        def fake_aws(arguments, *, profile=None):
            self.assertEqual(arguments[:2], ["cloudfront", "get-response-headers-policy-config"])
            return policies[arguments[-1]]

        with patch.object(cloudfront_frontend, "aws_json", side_effect=fake_aws), patch.object(
            cloudfront_frontend, "aws_with_json_file"
        ) as update:
            dry = cloudfront_frontend.ensure_public_media_response_policies(
                config, apply=False, profile=None
            )
            self.assertEqual(
                dry, {"IanPublicMedia-IanTruongPhotography-Media-Headers-prod": "update"}
            )
            update.assert_not_called()

            applied = cloudfront_frontend.ensure_public_media_response_policies(
                config, apply=True, profile=None
            )
            self.assertEqual(
                applied, {"IanPublicMedia-IanTruongPhotography-Media-Headers-prod": "updated"}
            )
            update.assert_called_once()
            arguments, payload = update.call_args.args
            self.assertEqual(
                arguments[:6],
                [
                    "cloudfront",
                    "update-response-headers-policy",
                    "--id",
                    "pub-policy-1",
                    "--if-match",
                    "etag-1",
                ],
            )
            hsts = payload["SecurityHeadersConfig"]["StrictTransportSecurity"]
            self.assertEqual(hsts["AccessControlMaxAgeSec"], 31536000)
            self.assertTrue(hsts["IncludeSubdomains"])
            self.assertTrue(hsts["Preload"])
            self.assertNotIn("XSSProtection", payload["SecurityHeadersConfig"])
            self.assertEqual(payload["CorsConfig"], legacy_policy["CorsConfig"])
            self.assertEqual(
                payload["SecurityHeadersConfig"]["ContentSecurityPolicy"],
                {"ContentSecurityPolicy": "sandbox; default-src 'none'", "Override": True},
            )

            # CloudFront echoes empty XSSProtection dicts back on read; updates stay idempotent.
            policies["pub-policy-1"]["ResponseHeadersPolicyConfig"] = {
                **payload,
                "SecurityHeadersConfig": {**payload["SecurityHeadersConfig"], "XSSProtection": {}},
            }
            update.reset_mock()
            unchanged = cloudfront_frontend.ensure_public_media_response_policies(
                config, apply=True, profile=None
            )
            self.assertEqual(
                unchanged, {"IanPublicMedia-IanTruongPhotography-Media-Headers-prod": "unchanged"}
            )
            update.assert_not_called()

        # Also populates sandbox CSP if a public-media policy lacks one.
        without_csp = cloudfront_frontend.hardened_public_media_response_policy(
            {"Name": "IanPublicMedia-Test", "SecurityHeadersConfig": {}}
        )
        self.assertEqual(
            without_csp["SecurityHeadersConfig"]["ContentSecurityPolicy"],
            {"ContentSecurityPolicy": "sandbox; default-src 'none'", "Override": True},
        )
        self.assertEqual(
            without_csp["SecurityHeadersConfig"]["StrictTransportSecurity"],
            {"AccessControlMaxAgeSec": 31536000, "IncludeSubdomains": True, "Preload": True, "Override": True},
        )


if __name__ == "__main__":
    unittest.main()
