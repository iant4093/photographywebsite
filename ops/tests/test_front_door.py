"""Regression tests for the guarded CloudFront/WAF/API front-door rollout."""

from __future__ import annotations

import base64
import contextlib
import io
import json
from pathlib import Path
import re
import secrets
import subprocess
import sys
import unittest
from unittest.mock import patch


ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "ops"))

import cloudfront_frontend  # noqa: E402
import cloudfront_public_media  # noqa: E402
import front_door_preflight  # noqa: E402


BASELINE = json.loads(
    (ROOT / "ops" / "frontend_cloudfront_baseline.json").read_text(encoding="utf-8")
)
SETTINGS = BASELINE["api_front_door"]
WAF_TEMPLATE = (ROOT / "ops" / "waf_front_door_template.yaml").read_text(encoding="utf-8")


class CloudFrontFrontDoorTests(unittest.TestCase):
    def test_production_csp_allows_api_calls_only_through_same_origin(self) -> None:
        csp = cloudfront_frontend.render_csp(
            BASELINE,
            media_domain="media.example.test",
            api_id="legacy-api-id",
            region="us-west-2",
            bucket="private-media",
        )
        self.assertIn("connect-src 'self'", csp)
        self.assertNotIn("execute-api", csp)
        self.assertNotIn("legacy-api-id", csp)

    def test_frontend_and_api_policies_apply_cross_origin_and_hsts_hardening(self) -> None:
        rendered_baseline = {
            **BASELINE,
            "content_security_policy": cloudfront_frontend.render_csp(
                BASELINE,
                media_domain="media.example.test",
                api_id="legacy-api-id",
                region="us-west-2",
                bucket="private-media",
            ),
        }
        frontend = cloudfront_frontend.policy_config(
            "frontend", rendered_baseline, BASELINE["html_cache_control"]
        )
        api = cloudfront_frontend.api_response_policy_config(SETTINGS)
        for policy in (frontend, api):
            hsts = policy["SecurityHeadersConfig"]["StrictTransportSecurity"]
            self.assertTrue(hsts["IncludeSubdomains"])
            self.assertTrue(hsts["Preload"])
            self.assertIn(
                {
                    "Header": "Cross-Origin-Opener-Policy",
                    "Value": "same-origin",
                    "Override": True,
                },
                policy["CustomHeadersConfig"]["Items"],
            )

    def test_public_cache_key_and_forwarding_are_narrow_and_anonymous(self) -> None:
        cache = cloudfront_frontend.public_api_cache_policy_config(SETTINGS)
        parameters = cache["ParametersInCacheKeyAndForwardedToOrigin"]
        self.assertEqual(parameters["CookiesConfig"], {"CookieBehavior": "none"})
        self.assertEqual(parameters["HeadersConfig"], {"HeaderBehavior": "none"})
        self.assertEqual(
            parameters["QueryStringsConfig"]["QueryStrings"]["Items"],
            ["cursor", "limit", "mode", "seed", "type", "value"],
        )
        self.assertEqual(cache["MinTTL"], 0)
        self.assertEqual(cache["DefaultTTL"], 60)
        # The origin's s-maxage=3600 must not be capped below one hour.
        self.assertEqual(cache["MaxTTL"], 3600)

        stats_cache = cloudfront_frontend.public_stats_cache_policy_config(SETTINGS)
        self.assertEqual(stats_cache["Name"], "IanTruong-API-Public-Stats-v1")
        self.assertEqual(stats_cache["DefaultTTL"], 86400)
        self.assertEqual(stats_cache["MaxTTL"], 86400)
        self.assertEqual(
            stats_cache["ParametersInCacheKeyAndForwardedToOrigin"],
            parameters,
        )

        shell = cloudfront_frontend.shell_cache_policy_config(BASELINE)
        self.assertEqual(shell["Name"], "IanTruong-Frontend-Shell-v1")
        # MinTTL is the floor that overrides the objects' no-cache metadata;
        # each release then purges the edge.
        self.assertEqual((shell["MinTTL"], shell["DefaultTTL"], shell["MaxTTL"]), (86400, 86400, 86400))
        shell_parameters = shell["ParametersInCacheKeyAndForwardedToOrigin"]
        self.assertTrue(shell_parameters["EnableAcceptEncodingGzip"])
        self.assertTrue(shell_parameters["EnableAcceptEncodingBrotli"])
        self.assertEqual(shell_parameters["CookiesConfig"], {"CookieBehavior": "none"})
        self.assertEqual(shell_parameters["HeadersConfig"], {"HeaderBehavior": "none"})
        self.assertEqual(shell_parameters["QueryStringsConfig"], {"QueryStringBehavior": "none"})
        self.assertNotIn(
            BASELINE["shell_cache_policy"]["name"], json.dumps(BASELINE["cache_policies"])
        )

        public = cloudfront_frontend.api_origin_request_policy_config(SETTINGS, public=True)
        private = cloudfront_frontend.api_origin_request_policy_config(SETTINGS, public=False)
        self.assertEqual(public["CookiesConfig"], {"CookieBehavior": "none"})
        # One path-scoped cookie is allowlisted only so CloudFront passes the
        # API's private-media Set-Cookie headers through to the browser.
        self.assertEqual(
            private["CookiesConfig"],
            {
                "CookieBehavior": "whitelist",
                "Cookies": {"Quantity": 1, "Items": ["ian-photography-set-cookie-passthrough"]},
            },
        )
        self.assertEqual(private["Name"], "IanTruong-API-Private-Origin-v1")
        self.assertNotIn("never forwards viewer cookies", private["Comment"])
        self.assertIn("never forwards viewer cookies", public["Comment"])
        public_headers = public["HeadersConfig"]["Headers"]["Items"]
        private_headers = private["HeadersConfig"]["Headers"]["Items"]
        for forbidden in ("Authorization", "Cookie", "Host", "X-Origin-Verify"):
            self.assertNotIn(forbidden, public_headers)
        self.assertIn("Authorization", private_headers)
        self.assertIn("CloudFront-Viewer-Country", private_headers)
        self.assertNotIn("CloudFront-Viewer-Country", public_headers)
        self.assertNotIn("Cookie", private_headers)
        self.assertNotIn("Host", private_headers)

    def test_api_origin_uses_tls_and_managed_nonviewer_header(self) -> None:
        runtime_value = secrets.token_urlsafe(48)
        origin = cloudfront_frontend.api_origin(SETTINGS, runtime_value)
        self.assertEqual(origin["DomainName"], "origin-api.iantruongphotography.com")
        self.assertEqual(origin["CustomOriginConfig"]["OriginProtocolPolicy"], "https-only")
        self.assertEqual(
            origin["CustomOriginConfig"]["OriginSslProtocols"]["Items"], ["TLSv1.2"]
        )
        header = origin["CustomHeaders"]["Items"][0]
        self.assertEqual(header["HeaderName"], "X-Origin-Verify")
        self.assertEqual(header["HeaderValue"], runtime_value)

    def test_api_behaviors_are_https_only_and_public_is_narrower(self) -> None:
        default = {
            "TargetOriginId": "frontend",
            "AllowedMethods": {
                "Quantity": 2,
                "Items": ["GET", "HEAD"],
                "CachedMethods": {"Quantity": 2, "Items": ["GET", "HEAD"]},
            },
            "ViewerProtocolPolicy": "redirect-to-https",
            "Compress": True,
            "CachePolicyId": "frontend-cache",
            "ResponseHeadersPolicyId": "frontend-response",
            "FunctionAssociations": {"Quantity": 0},
        }
        public = cloudfront_frontend.api_cache_behavior(
            default,
            settings=SETTINGS,
            path_pattern=SETTINGS["public_path_pattern"],
            cache_policy_id="public-cache",
            origin_request_policy_id="public-origin",
            response_policy_id="api-response",
            public=True,
        )
        private = cloudfront_frontend.api_cache_behavior(
            default,
            settings=SETTINGS,
            path_pattern=SETTINGS["private_path_pattern"],
            cache_policy_id=BASELINE["cache_policies"]["html"],
            origin_request_policy_id="private-origin",
            response_policy_id="api-response",
            public=False,
        )
        self.assertEqual(public["PathPattern"], "/api/public/*")
        self.assertEqual(private["PathPattern"], "/api/*")
        self.assertEqual(public["ViewerProtocolPolicy"], "https-only")
        self.assertEqual(private["ViewerProtocolPolicy"], "https-only")
        self.assertEqual(public["AllowedMethods"]["Items"], ["GET", "HEAD", "OPTIONS"])
        self.assertIn("POST", private["AllowedMethods"]["Items"])
        self.assertEqual(private["CachePolicyId"], "4135ea2d-6df8-44a3-9df3-4b5a84be39ad")

        stats = cloudfront_frontend.api_cache_behavior(
            default,
            settings=SETTINGS,
            path_pattern=SETTINGS["stats_path_pattern"],
            cache_policy_id="stats-cache",
            origin_request_policy_id="public-origin",
            response_policy_id="api-response",
            public=True,
        )
        self.assertEqual(stats["PathPattern"], "/api/public/stats")
        self.assertEqual(stats["CachePolicyId"], "stats-cache")

    def test_origin_upsert_is_exact_and_rejects_id_reuse(self) -> None:
        runtime_value = secrets.token_urlsafe(48)
        config = {
            "Origins": {
                "Quantity": 1,
                "Items": [{"Id": "frontend", "DomainName": "frontend.example.test"}],
            }
        }
        cloudfront_frontend.upsert_exact_api_origin(config, SETTINGS, runtime_value)
        self.assertEqual(config["Origins"]["Quantity"], 2)
        cloudfront_frontend.upsert_exact_api_origin(config, SETTINGS, runtime_value)
        self.assertEqual(config["Origins"]["Quantity"], 2)

        conflict = {
            "Origins": {
                "Quantity": 1,
                "Items": [{"Id": SETTINGS["origin_id"], "DomainName": "other.example.test"}],
            }
        }
        with self.assertRaises(RuntimeError):
            cloudfront_frontend.upsert_exact_api_origin(conflict, SETTINGS, runtime_value)

    def test_global_spa_errors_are_removed_before_api_routing(self) -> None:
        config = {
            "CustomErrorResponses": {
                "Quantity": 2,
                "Items": [
                    {
                        "ErrorCode": 404,
                        "ResponseCode": "200",
                        "ResponsePagePath": "/index.html",
                        "ErrorCachingMinTTL": 30,
                    },
                    {"ErrorCode": 500, "ErrorCachingMinTTL": 1},
                ],
            }
        }
        cloudfront_frontend.remove_legacy_spa_error_responses(config)
        self.assertEqual(
            config["CustomErrorResponses"],
            {"Quantity": 1, "Items": [{"ErrorCode": 500, "ErrorCachingMinTTL": 1}]},
        )

    def test_apply_requires_all_exact_guards_and_confirmation(self) -> None:
        common = {
            "apply": True,
            "confirmation": cloudfront_frontend.FRONT_DOOR_CONFIRMATION,
            "expected_frontend_origin_id": "frontend",
            "frontend_origin_id": "frontend",
            "expected_frontend_origin_domain": "frontend.example.test",
            "frontend_origin_domain": "frontend.example.test",
            "expected_api_domain": SETTINGS["origin_domain"],
            "api_domain": SETTINGS["origin_domain"],
            "expected_certificate_arn": "certificate",
            "certificate_arn": "certificate",
            "expected_parameter_name": "/ian-website/prod/front-door-config",
            "parameter_name": "/ian-website/prod/front-door-config",
            "expected_web_acl_arn": "waf",
            "web_acl_arn": "waf",
        }
        cloudfront_frontend.validate_front_door_apply_guards(**common)
        with self.assertRaises(SystemExit):
            cloudfront_frontend.validate_front_door_apply_guards(
                **{**common, "expected_api_domain": "wrong.example.test"}
            )
        with self.assertRaises(SystemExit):
            cloudfront_frontend.validate_front_door_apply_guards(
                **{**common, "confirmation": "wrong"}
            )
        cloudfront_frontend.validate_front_door_apply_guards(
            **{key: value for key, value in common.items() if key != "apply"}, apply=False
        )

    def test_resource_validation_reads_only_metadata_and_requires_exact_block_contract(self) -> None:
        calls = self._validate_front_door()
        serialized_calls = json.dumps(calls)
        self.assertIn("describe-parameters", serialized_calls)
        self.assertNotIn("get-parameter", serialized_calls)

    def test_resource_validation_requires_the_signed_download_rate_rules(self) -> None:
        def drop(rules):
            return [rule for rule in rules if rule["Name"] != "SignedDownloadPerIpRateLimit"]

        def scope_site(rules):
            # The site-wide limit must count every request; a scope-down would
            # silently leave paths uncovered.
            for rule in rules:
                if rule["Name"] == "SitePerIpRateLimit":
                    rule["Statement"]["RateBasedStatement"]["ScopeDownStatement"] = {"ByteMatchStatement": {
                        "SearchString": "/api/", "FieldToMatch": {"UriPath": {}}, "PositionalConstraint": "STARTS_WITH",
                    }}
            return rules

        def relimit_site(rules):
            for rule in rules:
                if rule["Name"] == "SitePerIpRateLimit":
                    rule["Statement"]["RateBasedStatement"]["Limit"] = 50000
            return rules

        def replace_signed(**overrides):
            def mutate(rules):
                signed = {rule["Name"]: rule for rule in signed_download_rules(**overrides)}
                return [signed.get(rule["Name"], rule) for rule in rules]
            return mutate

        def relimit(rules):
            for rule in rules:
                if rule["Name"] == "SignedDownloadPerIpRateLimit":
                    rule["Statement"]["RateBasedStatement"]["Limit"] = 600
            return rules

        def cookie_scope(rules):
            # Counting every /private-media/ request would throttle gallery browsing.
            for rule in rules:
                if rule["Name"] == "SignedDownloadPerIpRateLimit":
                    statement = rule["Statement"]["RateBasedStatement"]
                    statement["ScopeDownStatement"] = statement["ScopeDownStatement"]["AndStatement"]["Statements"][0]
            return rules

        for mutate, message in (
            (drop, "selective-block rule contract differs"),
            (replace_signed(query_search="Policy="), "signed-download rate-limit scope differs"),
            (replace_signed(query_transform="NONE"), "signed-download rate-limit scope differs"),
            (relimit, "rate-limit contract differs"),
            (cookie_scope, "signed-download rate-limit scope differs"),
            (scope_site, "site-wide rate limit must not be scoped"),
            (relimit_site, "rate-limit contract differs"),
        ):
            with self.subTest(message=message), self.assertRaisesRegex(SystemExit, message):
                self._validate_front_door(mutate_rules=mutate)

    def _validate_front_door(self, mutate_rules=lambda rules: rules):
        account = "000000000000"
        certificate_arn = f"arn:aws:acm:us-west-2:{account}:certificate/certificate-id"
        parameter_name = "/ian-website/prod/front-door-config"
        web_acl_arn = f"arn:aws:wafv2:us-east-1:{account}:global/webacl/front-door/web-acl-id"
        responses = [
            {
                "Certificate": {
                    "Status": "ISSUED",
                    "DomainName": SETTINGS["origin_domain"],
                    "SubjectAlternativeNames": [SETTINGS["origin_domain"]],
                }
            },
            {"Parameters": [{"Name": parameter_name, "Type": "SecureString"}]},
            {
                "WebACL": {
                    "ARN": web_acl_arn,
                    "DefaultAction": {"Allow": {}},
                    "Rules": [
                        {
                            "Name": "SitePerIpRateLimit",
                            "Action": {"Block": {}},
                            "Statement": {
                                "RateBasedStatement": {
                                    "Limit": 5000,
                                    "EvaluationWindowSec": 300,
                                    "AggregateKeyType": "IP",
                                }
                            },
                        },
                        *signed_download_rules(),
                        {"Name": "AWSManagedKnownBadInputs", "OverrideAction": {"None": {}}},
                        {"Name": "AWSManagedAmazonIpReputation", "OverrideAction": {"None": {}}},
                    ],
                }
            },
            {
                "DomainName": SETTINGS["origin_domain"],
                "DomainNameConfigurations": [
                    {
                        "CertificateArn": certificate_arn,
                        "EndpointType": "REGIONAL",
                        "SecurityPolicy": "TLS_1_2",
                    }
                ],
            },
        ]
        responses[2]["WebACL"]["Rules"] = mutate_rules(responses[2]["WebACL"]["Rules"])
        calls = []

        def fake_aws(arguments, *, profile=None):
            calls.append(arguments)
            return responses.pop(0)

        with patch.object(cloudfront_frontend, "aws_json", side_effect=fake_aws):
            cloudfront_frontend.validate_front_door_resources(
                domain=SETTINGS["origin_domain"],
                certificate_arn=certificate_arn,
                parameter_name=parameter_name,
                web_acl_arn=web_acl_arn,
                account=account,
                region="us-west-2",
                profile=None,
            )
        return calls

    def test_waf_search_string_guard_accepts_cli_blob_encoding_only_for_exact_path(self) -> None:
        self.assertTrue(cloudfront_frontend.waf_search_string_matches("L2FwaS8=", "/api/"))
        self.assertTrue(cloudfront_frontend.waf_search_string_matches("/api/", "/api/"))
        self.assertFalse(cloudfront_frontend.waf_search_string_matches("L2FwaS9vdGhlci8=", "/api/"))
        self.assertFalse(cloudfront_frontend.waf_search_string_matches("not base64!", "/api/"))
        self.assertFalse(cloudfront_frontend.waf_search_string_matches(None, "/api/"))
        self.assertFalse(cloudfront_frontend.waf_search_string_matches("/w==", "/api/"))

    def test_secret_value_loader_never_prints_the_value(self) -> None:
        runtime_value = secrets.token_urlsafe(48)
        output = io.StringIO()
        with patch.object(
            cloudfront_frontend,
            "aws_json",
            return_value={
                "Parameter": {"Value": json.dumps({"current": runtime_value, "previous": ""})}
            },
        ), contextlib.redirect_stdout(output), contextlib.redirect_stderr(output):
            loaded = cloudfront_frontend.load_origin_verification_value(
                "/ian-website/prod/front-door-config",
                region="us-west-2",
                profile=None,
            )
        self.assertEqual(loaded, runtime_value)
        self.assertNotIn(runtime_value, output.getvalue())


class PublicMediaCanaryTests(unittest.TestCase):
    def event_result(self, filename, path, *, headers=None, method="GET"):
        source = (ROOT / "ops" / filename).read_text().replace("__APEX_HOST__", "site.test")
        event = {"request": {"uri": path, "headers": headers or {}, "querystring": {}, "method": method}}
        command = source + "\nconsole.log(JSON.stringify(handler(JSON.parse(process.argv[1]))));"
        return json.loads(subprocess.check_output(["node", "-e", command, json.dumps(event)], text=True))

    def test_public_cache_keys_and_origins_are_isolated(self):
        result = self.event_result("cloudfront_public_media.js", "/media/albums/example/photo.jpg",
                                   headers={"x-public-media-cache": {"value": "viewer"}})
        self.assertEqual(result["uri"], "/albums/example/photo.jpg")
        self.assertEqual(result["headers"]["x-public-media-cache"], {"value": "public"})
        preflight = self.event_result("cloudfront_public_media.js", "/media/site/hero/current/hero.jpg",
                                      headers={"origin": {"value": "null"}}, method="OPTIONS")
        self.assertEqual(preflight["headers"]["origin"], {"value": "https://site.test"})
        denied = (
            "/media/temp-zips/example.zip",
            "/media/album-zips/example.zip",
            "/media/albums/%2e%2e/example.jpg",
            "/media/albums/example%2Fphoto.jpg",
            "/media/site/other/file",
            "/media/public-previews/example/v3/file",
        )
        for path in denied:
            self.assertEqual(self.event_result("cloudfront_public_media.js", path)["statusCode"], 404)

    def test_legacy_redirect_and_preflight_preserve_public_links(self):
        source = "cloudfront_legacy_media_redirect.js"
        headers = {"origin": {"value": "https://site.test"}}
        result = self.event_result(source, "/albums/example/photo.jpg", headers=headers)
        self.assertEqual(result["statusCode"], 307)
        self.assertEqual(result["headers"]["location"]["value"], "https://site.test/media/albums/example/photo.jpg")
        self.assertEqual(result["headers"]["access-control-allow-origin"]["value"], "https://site.test")
        result = self.event_result(source, "/site/hero/index.m3u8", method="OPTIONS", headers={
            **headers,
            "access-control-request-method": {"value": "GET"},
            "access-control-request-headers": {"value": "Range"},
        })
        self.assertEqual(result["statusCode"], 204)
        self.assertEqual(self.event_result(source, "/album-zips/file.zip")["statusCode"], 403)

    def test_public_cache_policies_keep_the_existing_ttl_and_partition(self):
        original = {"Name": "Existing", "DefaultTTL": 60, "MinTTL": 0, "MaxTTL": 86400,
                    "ParametersInCacheKeyAndForwardedToOrigin": {}}
        canary = cloudfront_public_media.cache_policy(original, enable_cache=False)
        ready = cloudfront_public_media.cache_policy(original, enable_cache=True)
        self.assertEqual(canary["MaxTTL"], 1)
        self.assertEqual(ready["MaxTTL"], 86400)
        revalidate = cloudfront_public_media.cache_policy({**original, "DefaultTTL": 0, "MaxTTL": 0}, enable_cache=True)
        self.assertEqual((revalidate["DefaultTTL"], revalidate["MaxTTL"]), (0, 1))
        self.assertEqual(
            ready["ParametersInCacheKeyAndForwardedToOrigin"]["HeadersConfig"]["Headers"]["Items"],
            ["x-public-media-cache"],
        )


def signed_download_rules(*, query_search="Signature=", query_transform="URL_DECODE"):
    """Live-ACL shape of the signed-download rate rule (CLI blob form for the path)."""
    return [
        {
            "Name": name,
            "Action": {"Block": {}},
            "Statement": {"RateBasedStatement": {
                "Limit": limit,
                "EvaluationWindowSec": 300,
                "AggregateKeyType": "IP",
                "ScopeDownStatement": {"AndStatement": {"Statements": [
                    {"ByteMatchStatement": {
                        "SearchString": prefix,
                        "FieldToMatch": {"UriPath": {}},
                        "PositionalConstraint": "STARTS_WITH",
                        "TextTransformations": [{"Priority": 0, "Type": "NONE"}],
                    }},
                    {"ByteMatchStatement": {
                        "SearchString": query_search,
                        "FieldToMatch": {"QueryString": {}},
                        "PositionalConstraint": "CONTAINS",
                        "TextTransformations": [{"Priority": 0, "Type": query_transform}],
                    }},
                ]}},
            }},
        }
        for name, limit, prefix in (
            ("SignedDownloadPerIpRateLimit", 30, base64.b64encode(b"/private-media/").decode()),
        )
    ]


class WafAndPreflightTests(unittest.TestCase):
    def test_waf_is_retained_selectively_blocking_and_privacy_safe(self) -> None:
        self.assertIn("Scope: CLOUDFRONT", WAF_TEMPLATE)
        self.assertIn("DefaultAction:\n        Allow: {}", WAF_TEMPLATE)
        # Front door: ACL + 4 rules; legacy media: ACL + 1 rule.
        self.assertEqual(WAF_TEMPLATE.count("SampledRequestsEnabled: false"), 7)
        # The observe-only Core Rule Set was retired: it never blocked and recorded no matches.
        self.assertNotIn("AWSManagedRulesCommonRuleSet", WAF_TEMPLATE)
        self.assertNotIn("Count: {}", WAF_TEMPLATE)
        self.assertEqual(WAF_TEMPLATE.count("None: {}"), 2)
        for rate_rule, aggregate_key, limit_parameter in (
            ("SitePerIpRateLimit", "IP", "SitePerIpRequestLimit"),
            ("SignedDownloadPerIpRateLimit", "IP", "SignedDownloadPerIpRequestLimit"),
        ):
            self.assertIn(rate_rule, WAF_TEMPLATE)
            self.assertIn(f"AggregateKeyType: {aggregate_key}", WAF_TEMPLATE)
            self.assertIn(f"Limit: !Ref {limit_parameter}", WAF_TEMPLATE)
        # Aggregate floods are capped by API Gateway stage/route throttles, so the
        # ACL carries no constant-key circuit breakers.
        self.assertNotIn("AggregateKeyType: CONSTANT", WAF_TEMPLATE)
        front_door = WAF_TEMPLATE.split("  FrontDoorWebAcl:", 1)[1].split("\n  WafLogGroup:", 1)[0]
        self.assertEqual(front_door.count("EvaluationWindowSec: 300"), 2)
        self.assertEqual(front_door.count("RateBasedStatement:"), 2)
        # The redirect-only legacy CDN has its own single-rule ACL (a flat-rate
        # plan ACL may serve only one distribution) and an opt-in Free plan.
        legacy = WAF_TEMPLATE.split("  LegacyMediaWebAcl:", 1)[1].split("\n  LegacyMediaFreePlanSubscription:", 1)[0]
        self.assertIn("Condition: HasLegacyMediaAcl", legacy)
        self.assertEqual(legacy.count("- Name:"), 1)
        self.assertNotIn("ManagedRuleGroupStatement", legacy)
        subscription = WAF_TEMPLATE.split("  LegacyMediaFreePlanSubscription:", 1)[1].split("\nOutputs:", 1)[0]
        self.assertIn("Condition: SubscribeLegacyMediaFreePlan", subscription)
        self.assertIn("PlanTier: FREE", subscription)
        self.assertIn("!GetAtt LegacyMediaWebAcl.Arn", subscription)
        self.assertIn("distribution/${LegacyMediaDistributionId}", subscription)
        # The site-wide rule counts every request: no scope-down statement.
        site = front_door.split("        - Name: SitePerIpRateLimit", 1)[1].split("        - Name:", 1)[0]
        self.assertNotIn("ScopeDownStatement", site)
        for retired in ("ExplorePerIpRateLimit", "ApiPerIpRateLimit", "MediaPerIpRateLimit",
                        "AlbumZipDownloadPerIpRateLimit", "MediaHostName"):
            self.assertNotIn(retired, WAF_TEMPLATE)
        # Signed download URLs are counted; signed-cookie gallery requests are not.
        self.assertEqual(len(re.findall(r"(?m)^\s+SearchString: /private-media/$", WAF_TEMPLATE)), 1)

    def test_media_distribution_uses_the_dedicated_free_plan_web_acl(self) -> None:
        sam = (ROOT / "backend" / "template.yaml").read_text(encoding="utf-8")
        media = sam.split("\n  ImagesCloudFront:\n", 1)[1].split("\n  MediaConvertRole:\n", 1)[0]
        # A flat-rate plan ACL may serve only its own distribution, so the
        # redirect-only legacy CDN keeps its dedicated LegacyMedia ACL.
        self.assertIn(
            "WebACLId: !Sub 'arn:${AWS::Partition}:wafv2:us-east-1:${AWS::AccountId}:global/webacl/"
            "IanPhotography-LegacyMedia-${Stage}/",
            media,
        )
        self.assertNotIn("IanPhotography-FrontDoor-${Stage}", media)
        self.assertIn("Name: !Sub 'IanPhotography-FrontDoor-${Stage}'", WAF_TEMPLATE)
        self.assertNotIn("AlarmTopicArn", WAF_TEMPLATE)
        self.assertNotIn("AlarmActions:", WAF_TEMPLATE)
        # WAF blocks mean the WAF is working; they are never alarmed or forwarded.
        self.assertNotIn("WafBlockedRequestAlarm", WAF_TEMPLATE)
        self.assertNotIn("MetricName: BlockedRequests", WAF_TEMPLATE)
        self.assertNotIn("ian-photography-waf-blocked-", WAF_TEMPLATE)
        forward_rule = WAF_TEMPLATE.split("  WafAlarmCrossRegionRule:", 1)[1]
        self.assertNotIn("ian-photography-waf-rate-${Stage}", forward_rule)
        self.assertNotIn("MediaFiveXxAlarm", WAF_TEMPLATE)
        self.assertNotIn("media-5xx", WAF_TEMPLATE)
        for edge, next_resource in (
            ("Frontend", "  WafAlarmForwardRole:"),
        ):
            alarm = WAF_TEMPLATE.split(f"  {edge}FiveXxAlarm:", 1)[1].split(
                next_resource, 1
            )[0]
            self.assertIn("Period: 300", alarm)
            self.assertIn("EvaluationPeriods: 3", alarm)
            self.assertIn("DatapointsToAlarm: 3", alarm)
            self.assertIn("Threshold: 5", alarm)
            name = f"ian-photography-{edge.lower()}-5xx-${{Stage}}"
            self.assertEqual(forward_rule.count(name), 2)

    def test_preflight_never_reads_or_returns_secret_value(self) -> None:
        account = "000000000000"
        certificate_arn = f"arn:aws:acm:us-west-2:{account}:certificate/certificate-id"
        parameter_name = "/ian-website/prod/front-door-config"
        web_acl_arn = f"arn:aws:wafv2:us-east-1:{account}:global/webacl/front-door/web-acl-id"
        runtime_value = secrets.token_urlsafe(48)
        calls = []

        def fake_aws(arguments, profile=None, region=None):
            calls.append(arguments)
            service, operation = arguments[:2]
            if (service, operation) == ("sts", "get-caller-identity"):
                return {"Account": account}
            if (service, operation) == ("cloudfront", "get-distribution"):
                return {
                    "Distribution": {
                        "Status": "Deployed",
                        "DistributionConfig": {
                            "WebACLId": web_acl_arn,
                            "Origins": {
                                "Items": [
                                    {
                                        "DomainName": SETTINGS["origin_domain"],
                                        "CustomHeaders": {
                                            "Items": [
                                                {
                                                    "HeaderName": "X-Origin-Verify",
                                                    "HeaderValue": runtime_value,
                                                }
                                            ]
                                        },
                                    }
                                ]
                            },
                            "CacheBehaviors": {
                                "Items": [
                                    {"PathPattern": "/api/public/stats"},
                                    {"PathPattern": "/api/public/*"},
                                    {"PathPattern": "/api/*"},
                                ]
                            },
                        },
                    }
                }
            if (service, operation) == ("apigatewayv2", "get-api"):
                return {"DisableExecuteApiEndpoint": True}
            if (service, operation) == ("apigatewayv2", "get-api-mappings"):
                return {"Items": [{"ApiId": "api-id", "ApiMappingKey": "api"}]}
            if (service, operation) == ("ssm", "describe-parameters"):
                return {"Parameters": [{"Name": parameter_name, "Type": "SecureString"}]}
            if (service, operation) == ("cloudformation", "describe-stacks"):
                return {
                    "Stacks": [
                        {
                            "Outputs": [
                                {
                                    "OutputKey": "FrontDoorConfigParameterName",
                                    "OutputValue": parameter_name,
                                },
                                {
                                    "OutputKey": "FrontDoorEnforcementEnabled",
                                    "OutputValue": "true",
                                },
                            ],
                        }
                    ]
                }
            raise AssertionError(arguments)

        resources = {
            "Api": "api-id",
            "ApiFrontDoorCertificate": certificate_arn,
        }
        arguments = type(
            "Args",
            (),
            {
                "expected_account_id": account,
                "profile": None,
                "region": "us-west-2",
                "canonical_domain": "iantruongphotography.com",
                "api_origin_domain": SETTINGS["origin_domain"],
                "expected_web_acl_arn": web_acl_arn,
                "stack_name": "stack",
                "expected_certificate_arn": certificate_arn,
                "expected_parameter_name": parameter_name,
            },
        )()
        with patch.object(front_door_preflight, "aws_json", side_effect=fake_aws), patch.object(
            front_door_preflight,
            "discover_distribution_by_alias",
            return_value={"Id": "distribution-id"},
        ), patch.object(
            front_door_preflight,
            "stack_resource",
            side_effect=lambda stack, logical, profile, region: resources[logical],
        ):
            report = front_door_preflight.inspect(arguments)
        self.assertTrue(report["originHeaderPresent"])
        self.assertFalse(report["originParameterValueRead"])
        self.assertNotIn(runtime_value, json.dumps(report))
        self.assertNotIn("get-parameter", json.dumps(calls))

    def test_validation_entrypoints_include_waf_template(self) -> None:
        for path in (
            ROOT / "ops" / "validate_infrastructure.sh",
            ROOT / ".github" / "workflows" / "_quality.yml",
        ):
            with self.subTest(path=path.name):
                self.assertIn("ops/waf_front_door_template.yaml", path.read_text(encoding="utf-8"))


if __name__ == "__main__":
    unittest.main()


class WafRateLimitContractTests(unittest.TestCase):
    def test_script_contract_matches_waf_template_defaults(self):
        template = (ROOT / "ops" / "waf_front_door_template.yaml").read_text(encoding="utf-8")
        defaults = {
            match.group(1): int(match.group(2))
            for match in re.finditer(r"(?m)^  (\w+RequestLimit):\n    Type: Number\n    Default: (\d+)$", template)
        }
        expected = {
            "SitePerIpRateLimit": defaults["SitePerIpRequestLimit"],
            "SignedDownloadPerIpRateLimit": defaults["SignedDownloadPerIpRequestLimit"],
        }
        self.assertEqual(
            {name: limit for name, _key, limit, _field, _search, _constraint in cloudfront_frontend.WAF_RATE_LIMIT_CONTRACT},
            expected,
        )
