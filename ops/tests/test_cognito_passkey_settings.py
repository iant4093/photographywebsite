import importlib.util
import json
import pathlib
import sys
import unittest
from unittest.mock import patch


OPS = pathlib.Path(__file__).resolve().parents[1]
if str(OPS) not in sys.path:
    sys.path.insert(0, str(OPS))
SPEC = importlib.util.spec_from_file_location("cognito_passkey_settings", OPS / "cognito_passkey_settings.py")
module = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(module)


def live(**webauthn):
    return {
        "MfaConfiguration": "OPTIONAL",
        "SoftwareTokenMfaConfiguration": {"Enabled": True},
        "WebAuthnConfiguration": {"RelyingPartyId": "iantruongphotography.com", "UserVerification": "required", **webauthn},
    }


class PlannedUpdateTests(unittest.TestCase):
    def test_adds_only_the_factor_setting_and_keeps_everything_else(self):
        self.assertEqual(module.planned_update(live()), {
            "MfaConfiguration": "OPTIONAL",
            "SoftwareTokenMfaConfiguration": {"Enabled": True},
            "WebAuthnConfiguration": {
                "RelyingPartyId": "iantruongphotography.com",
                "UserVerification": "required",
                "FactorConfiguration": "MULTI_FACTOR_WITH_USER_VERIFICATION",
            },
        })

    def test_no_change_when_already_set(self):
        self.assertIsNone(module.planned_update(live(FactorConfiguration="MULTI_FACTOR_WITH_USER_VERIFICATION")))

    def test_refuses_an_undeployed_or_weaker_pool(self):
        for current in (
            {"MfaConfiguration": "OPTIONAL", "WebAuthnConfiguration": {}},
            live(UserVerification="preferred"),
            {**live(), "MfaConfiguration": "OFF"},
        ):
            with self.subTest(current=current), self.assertRaises(RuntimeError):
                module.planned_update(current)


class MainTests(unittest.TestCase):
    def run_main(self, responses, *arguments):
        calls = []

        def aws_json(arguments_list, profile=None, region=None):
            calls.append(arguments_list)
            return responses.pop(0)

        with patch.object(module, "stack_resource", return_value="us-west-2_pool"), patch.object(
            module, "aws_json", side_effect=aws_json
        ), patch.object(sys, "argv", ["cognito_passkey_settings.py", "--stack-name", "stack", *arguments]):
            self.assertEqual(module.main(), 0)
        return calls

    def test_dry_run_reads_only(self):
        calls = self.run_main([live()])
        self.assertEqual([call[1] for call in calls], ["get-user-pool-mfa-config"])

    def test_apply_sends_the_full_configuration_and_verifies_it(self):
        after = live(FactorConfiguration="MULTI_FACTOR_WITH_USER_VERIFICATION")
        calls = self.run_main([live(), {}, after], "--apply")
        self.assertEqual([call[1] for call in calls], [
            "get-user-pool-mfa-config", "set-user-pool-mfa-config", "get-user-pool-mfa-config",
        ])
        update = calls[1]
        self.assertEqual(update[update.index("--mfa-configuration") + 1], "OPTIONAL")
        self.assertEqual(
            json.loads(update[update.index("--web-authn-configuration") + 1])["FactorConfiguration"],
            "MULTI_FACTOR_WITH_USER_VERIFICATION",
        )
        self.assertEqual(json.loads(update[update.index("--software-token-mfa-configuration") + 1]), {"Enabled": True})

    def test_apply_fails_when_cognito_drops_the_setting(self):
        with self.assertRaises(RuntimeError):
            self.run_main([live(), {}, live()], "--apply")


if __name__ == "__main__":
    unittest.main()
