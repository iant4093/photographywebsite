#!/usr/bin/env python3
"""Make sure verified passkeys count as multi-factor in the user pool; dry-run by default.

An administrator with an authenticator app enrolled can sign in with a passkey
alone only while the pool's WebAuthn FactorConfiguration is
MULTI_FACTOR_WITH_USER_VERIFICATION; adding a passkey on /admin/security turns
on passkey MFA for that account, which Cognito refuses without it.
backend/template.yaml leaves it out: CloudFormation does not reliably apply
WebAuthnFactorConfiguration (a stack update was seen to clear it), SAM's linter
rejects it, and drift detection does not report it. Run this after the first
passkey release and after any release that changes the UserPool.

Everything else in the pool's MFA settings is read back and sent unchanged.
Prints no user data. Uses the Python AWS SDK (boto3) rather than the AWS CLI,
because CLI 2.33 and older do not know FactorConfiguration.
"""

from __future__ import annotations

import argparse
import sys
from typing import Any

from aws_stack import stack_resource

REQUIRED_FACTOR = "MULTI_FACTOR_WITH_USER_VERIFICATION"
# Optional MFA settings that set-user-pool-mfa-config would reset if omitted.
CARRIED_SETTINGS = (
    "SmsMfaConfiguration",
    "SoftwareTokenMfaConfiguration",
    "EmailMfaConfiguration",
)


def planned_update(current: dict[str, Any]) -> dict[str, Any] | None:
    """The set-user-pool-mfa-config input that adds the factor setting, or None."""
    webauthn = dict(current.get("WebAuthnConfiguration") or {})
    if not webauthn.get("RelyingPartyId"):
        raise RuntimeError("The user pool has no passkey relying party; deploy the stack first")
    if webauthn.get("UserVerification") != "required":
        raise RuntimeError("Passkeys must require user verification before they can count as MFA")
    if webauthn.get("FactorConfiguration") == REQUIRED_FACTOR:
        return None
    mfa_mode = current.get("MfaConfiguration")
    if mfa_mode not in {"OPTIONAL", "ON"}:
        raise RuntimeError("Unexpected user-pool MFA mode")
    webauthn["FactorConfiguration"] = REQUIRED_FACTOR
    update: dict[str, Any] = {"MfaConfiguration": mfa_mode, "WebAuthnConfiguration": webauthn}
    for name in CARRIED_SETTINGS:
        if current.get(name):
            update[name] = current[name]
    return update


def cognito_client(profile: str | None, region: str):
    import boto3

    return boto3.session.Session(profile_name=profile, region_name=region).client("cognito-idp")


def read_settings(client: Any, pool_id: str) -> dict[str, Any]:
    response = client.get_user_pool_mfa_config(UserPoolId=pool_id)
    return {key: value for key, value in response.items() if key != "ResponseMetadata"}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--stack-name", required=True)
    parser.add_argument("--region", default="us-west-2")
    parser.add_argument("--profile")
    parser.add_argument("--apply", action="store_true")
    args = parser.parse_args()

    pool_id = stack_resource(args.stack_name, "UserPool", args.profile, args.region)
    client = cognito_client(args.profile, args.region)
    current = read_settings(client, pool_id)
    update = planned_update(current)
    if update is None:
        print("Passkeys already count as multi-factor. Nothing to change.")
        return 0
    print(f"Will set WebAuthn FactorConfiguration to {REQUIRED_FACTOR} (MFA mode {update['MfaConfiguration']}).")
    if not args.apply:
        print("Dry run. Re-run with --apply to make the change.")
        return 0

    client.set_user_pool_mfa_config(UserPoolId=pool_id, **update)

    after = read_settings(client, pool_id)
    if planned_update(after) is not None or after.get("MfaConfiguration") != update["MfaConfiguration"]:
        raise RuntimeError("The user pool did not keep the passkey factor setting")
    print("Done. Verified passkeys now count as multi-factor.")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except RuntimeError as error:
        print(f"Stopped: {error}", file=sys.stderr)
        raise SystemExit(1) from None
