import json
import unittest
from unittest.mock import patch

from test_support import response_body

import cognito_gate
import complete_challenge
import login
import pre_authentication


def _login_event(**fields):
    body = {"email": "admin@example.com", "turnstileToken": "ok", **fields}
    return {"body": json.dumps(body)}


def _assertion():
    return {
        "id": "credential-id",
        "rawId": "credential-id",
        "type": "public-key",
        "clientExtensionResults": {},
        "response": {
            "clientDataJSON": "client-data",
            "authenticatorData": "authenticator-data",
            "signature": "signature",
            "userHandle": "user-handle",
        },
    }


class SiteGateTests(unittest.TestCase):
    def test_marker_round_trips_and_rejects_anything_else(self):
        metadata = cognito_gate.site_client_metadata()
        self.assertEqual(set(metadata), {"siteGate"})
        self.assertRegex(metadata["siteGate"], r"^[0-9a-f]{64}$")
        self.assertTrue(cognito_gate.is_site_request(metadata))
        for forged in (None, {}, "text", {"siteGate": ""}, {"siteGate": 7}, {"siteGate": "0" * 64}):
            self.assertFalse(cognito_gate.is_site_request(forged))

    def test_marker_follows_the_rate_limit_secret(self):
        before = cognito_gate.site_client_metadata()["siteGate"]
        with patch.object(cognito_gate, "resolve_secret", return_value="rotated-secret"):
            after = cognito_gate.site_client_metadata()["siteGate"]
            self.assertFalse(cognito_gate.is_site_request({"siteGate": before}))
        self.assertNotEqual(before, after)


class PreAuthenticationTriggerTests(unittest.TestCase):
    def test_allows_the_login_proxy(self):
        event = {
            "triggerSource": "PreAuthentication_Authentication",
            "request": {"validationData": cognito_gate.site_client_metadata(), "userAttributes": {}},
            "response": {},
        }
        self.assertIs(pre_authentication.handler(event, None), event)

    def test_rejects_direct_cognito_sign_in(self):
        for request in ({}, {"validationData": None}, {"validationData": {"siteGate": "guess"}}):
            with self.subTest(request=request), self.assertRaises(pre_authentication.SignInDenied) as caught:
                pre_authentication.handler({"request": request}, None)
            self.assertEqual(str(caught.exception), "Sign in through the website.")

    def test_fails_closed_without_the_secret(self):
        event = {"request": {"validationData": {"siteGate": "anything"}}}
        with patch.object(pre_authentication, "is_site_request", side_effect=RuntimeError("ssm down")):
            with self.assertRaises(pre_authentication.SignInDenied) as caught:
                pre_authentication.handler(event, None)
        self.assertEqual(str(caught.exception), "Sign in is temporarily unavailable.")


class PasskeyLoginTests(unittest.TestCase):
    def _call(self, event, cognito_result):
        with patch.object(login, "verify_turnstile", return_value=True), patch.object(
            login, "check_rate_limit", return_value=True
        ), patch.object(login.cognito, "admin_initiate_auth", return_value=cognito_result) as initiate:
            response = login.handler(event, None)
        return response, initiate

    def test_password_sign_in_carries_the_site_marker(self):
        response, initiate = self._call(
            _login_event(password="Password123!"),
            {"AuthenticationResult": {"IdToken": "id"}},
        )
        self.assertEqual(response["statusCode"], 200)
        arguments = initiate.call_args.kwargs
        self.assertEqual(arguments["AuthFlow"], "ADMIN_USER_PASSWORD_AUTH")
        self.assertTrue(cognito_gate.is_site_request(arguments["ClientMetadata"]))

    def test_passkey_start_returns_browser_options(self):
        options = {"challenge": "abc", "rpId": "iantruongphotography.com", "allowCredentials": []}
        response, initiate = self._call(
            _login_event(method="passkey"),
            {
                "ChallengeName": "WEB_AUTHN",
                "Session": "opaque-session",
                "ChallengeParameters": {"CREDENTIAL_REQUEST_OPTIONS": json.dumps(options)},
            },
        )
        self.assertEqual(response["statusCode"], 200)
        self.assertEqual(response_body(response), {
            "ChallengeName": "WEB_AUTHN",
            "Session": "opaque-session",
            "CredentialRequestOptions": options,
        })
        arguments = initiate.call_args.kwargs
        self.assertEqual(arguments["AuthFlow"], "USER_AUTH")
        self.assertEqual(arguments["AuthParameters"], {
            "USERNAME": "admin@example.com",
            "PREFERRED_CHALLENGE": "WEB_AUTHN",
        })
        self.assertTrue(cognito_gate.is_site_request(arguments["ClientMetadata"]))

    def test_account_without_a_passkey_gets_the_same_shape_as_an_unknown_email(self):
        with patch.object(login, "WEBAUTHN_RP_ID", "iantruongphotography.com"):
            response, _ = self._call(
                _login_event(method="passkey"),
                {"ChallengeName": "SELECT_CHALLENGE", "Session": "real", "AvailableChallenges": ["PASSWORD"]},
            )
        body = response_body(response)
        self.assertEqual(response["statusCode"], 200)
        self.assertEqual(body["ChallengeName"], "WEB_AUTHN")
        self.assertNotEqual(body["Session"], "real")
        self.assertGreater(len(body["Session"]), 900)
        options = body["CredentialRequestOptions"]
        self.assertEqual(options["rpId"], "iantruongphotography.com")
        self.assertEqual(options["userVerification"], "required")
        self.assertEqual(len(options["allowCredentials"]), 2)
        self.assertNotIn("AvailableChallenges", response["body"])
        self.assertNotIn("PASSWORD", response["body"])

    def test_passkey_start_needs_no_password_but_still_needs_turnstile(self):
        with patch.object(login, "check_rate_limit", return_value=True), patch.object(
            login, "verify_turnstile", return_value=False
        ), patch.object(login.cognito, "admin_initiate_auth") as initiate:
            response = login.handler(_login_event(method="passkey"), None)
        self.assertEqual(response["statusCode"], 403)
        initiate.assert_not_called()

    def test_unknown_method_is_rejected(self):
        with patch.object(login.cognito, "admin_initiate_auth") as initiate:
            response = login.handler(_login_event(method="magic-link"), None)
        self.assertEqual(response["statusCode"], 400)
        initiate.assert_not_called()

    def test_incomplete_cognito_passkey_challenge_is_an_internal_error(self):
        response, _ = self._call(
            _login_event(method="passkey"),
            {"ChallengeName": "WEB_AUTHN", "Session": "s", "ChallengeParameters": {}},
        )
        self.assertEqual(response["statusCode"], 500)


class PasskeyChallengeTests(unittest.TestCase):
    def _event(self, **fields):
        body = {
            "email": "admin@example.com",
            "challengeName": "WEB_AUTHN",
            "session": "opaque-session-value",
            "credential": _assertion(),
            **fields,
        }
        return {"body": json.dumps(body)}

    def test_passkey_assertion_completes_without_a_second_captcha(self):
        result = {"AuthenticationResult": {"IdToken": "id", "RefreshToken": "refresh"}}
        with patch.object(complete_challenge, "verify_turnstile") as turnstile, patch.object(
            complete_challenge, "check_rate_limit", return_value=True
        ) as limits, patch.object(
            complete_challenge.cognito, "admin_respond_to_auth_challenge", return_value=result
        ) as respond:
            response = complete_challenge.handler(self._event(), None)
        self.assertEqual(response["statusCode"], 200)
        turnstile.assert_not_called()
        # A passkey try must not use up the code tries of the email it names.
        self.assertEqual([call.args[:2] for call in limits.call_args_list], [
            ("unknown", "login_challenge_ip"), ("opaque-session-value", "login_challenge_session"),
        ])
        arguments = respond.call_args.kwargs
        self.assertEqual(arguments["ChallengeName"], "WEB_AUTHN")
        self.assertEqual(arguments["ChallengeResponses"]["USERNAME"], "admin@example.com")
        self.assertEqual(json.loads(arguments["ChallengeResponses"]["CREDENTIAL"]), _assertion())
        self.assertTrue(cognito_gate.is_site_request(arguments["ClientMetadata"]))

    def test_malformed_assertions_never_reach_cognito(self):
        oversized = _assertion()
        oversized["response"]["signature"] = "x" * 17000
        missing_signature = _assertion()
        del missing_signature["response"]["signature"]
        for credential in ("not-an-object", {"type": "password"}, missing_signature, oversized):
            with self.subTest(credential=str(credential)[:40]), patch.object(
                complete_challenge, "check_rate_limit", return_value=True
            ), patch.object(complete_challenge.cognito, "admin_respond_to_auth_challenge") as respond:
                response = complete_challenge.handler(self._event(credential=credential), None)
            self.assertEqual(response["statusCode"], 400)
            respond.assert_not_called()

    def test_rejected_passkey_is_a_generic_401(self):
        error = complete_challenge.cognito.exceptions.NotAuthorizedException(
            {"Error": {"Code": "NotAuthorizedException", "Message": "Invalid credential"}},
            "AdminRespondToAuthChallenge",
        )
        with patch.object(complete_challenge, "check_rate_limit", return_value=True), patch.object(
            complete_challenge.cognito, "admin_respond_to_auth_challenge", side_effect=error
        ):
            response = complete_challenge.handler(self._event(), None)
        self.assertEqual(response["statusCode"], 401)
        self.assertNotIn("Invalid credential", response["body"])

    def test_other_challenges_still_require_turnstile_and_carry_the_marker(self):
        event = self._event(challengeName="SOFTWARE_TOKEN_MFA", code="123456", turnstileToken="ok")
        result = {"AuthenticationResult": {"IdToken": "id"}}
        with patch.object(complete_challenge, "verify_turnstile", return_value=True) as turnstile, patch.object(
            complete_challenge, "check_rate_limit", return_value=True
        ), patch.object(
            complete_challenge.cognito, "admin_respond_to_auth_challenge", return_value=result
        ) as respond:
            response = complete_challenge.handler(event, None)
        self.assertEqual(response["statusCode"], 200)
        turnstile.assert_called_once()
        self.assertTrue(cognito_gate.is_site_request(respond.call_args.kwargs["ClientMetadata"]))


if __name__ == "__main__":
    unittest.main()
