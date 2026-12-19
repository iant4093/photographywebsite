import importlib.util
import pathlib
import sys
import unittest
from unittest.mock import Mock, patch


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
    def run_main(self, reads, *arguments):
        client = Mock()
        client.get_user_pool_mfa_config.side_effect = [{**read, "ResponseMetadata": {}} for read in reads]
        with patch.object(module, "stack_resource", return_value="us-west-2_pool"), patch.object(
            module, "cognito_client", return_value=client
        ), patch.object(sys, "argv", ["cognito_passkey_settings.py", "--stack-name", "stack", *arguments]):
            self.assertEqual(module.main(), 0)
        return client

    def test_dry_run_reads_only(self):
        client = self.run_main([live()])
        client.get_user_pool_mfa_config.assert_called_once_with(UserPoolId="us-west-2_pool")
        client.set_user_pool_mfa_config.assert_not_called()

    def test_apply_sends_the_full_configuration_and_verifies_it(self):
        after = live(FactorConfiguration="MULTI_FACTOR_WITH_USER_VERIFICATION")
        client = self.run_main([live(), after], "--apply")
        client.set_user_pool_mfa_config.assert_called_once_with(
            UserPoolId="us-west-2_pool",
            MfaConfiguration="OPTIONAL",
            SoftwareTokenMfaConfiguration={"Enabled": True},
            WebAuthnConfiguration={
                "RelyingPartyId": "iantruongphotography.com",
                "UserVerification": "required",
                "FactorConfiguration": "MULTI_FACTOR_WITH_USER_VERIFICATION",
            },
        )
        self.assertEqual(client.get_user_pool_mfa_config.call_count, 2)

    def test_apply_fails_when_cognito_drops_the_setting(self):
        with self.assertRaises(RuntimeError):
            self.run_main([live(), live()], "--apply")

    def test_the_sdk_knows_the_factor_setting(self):
        import botocore.session

        model = botocore.session.get_session().get_service_model("cognito-idp")
        self.assertIn("FactorConfiguration", model.shape_for("WebAuthnConfigurationType").members)


if __name__ == "__main__":
    unittest.main()
