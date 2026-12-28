"""Exercise the deployed daily auditor against live-policy response shapes."""
import json
from pathlib import Path
import textwrap
import types
import unittest
from unittest.mock import Mock, patch

from cfnlint.decode import decode


ROOT = Path(__file__).resolve().parents[2]
ACCOUNT_ID = '123456789012'
OTHER_ACCOUNT_ID = '999999999999'


def load_audit():
    template = (ROOT / 'ops' / 'security_managed_services_template.yaml').read_text()
    block = template.split('  LambdaPermissionsAuditFunction:\n', 1)[1].split('  LambdaPermissionsAuditPermission:\n', 1)[0]
    code = textwrap.dedent(block.split('        ZipFile: |\n', 1)[1])
    module = types.ModuleType('daily_lambda_audit')
    exec(compile(code, '<daily-lambda-audit>', 'exec'), module.__dict__)
    return module


def resolve_cfn_value(value, account_id=ACCOUNT_ID, region='us-west-2'):
    if isinstance(value, str):
        return (
            value.replace('${AWS::Partition}', 'aws')
            .replace('${AWS::Region}', region)
            .replace('${AWS::AccountId}', account_id)
        )
    if isinstance(value, dict):
        if 'Ref' in value:
            return account_id if value['Ref'] == 'AWS::AccountId' else value['Ref']
        if 'Fn::Sub' in value:
            sub = value['Fn::Sub']
            if isinstance(sub, str):
                return resolve_cfn_value(sub, account_id, region)
            template_str, mapping = sub
            resolved = resolve_cfn_value(template_str, account_id, region)
            for key, item in mapping.items():
                resolved = resolved.replace(f'${{{key}}}', resolve_cfn_value(item, account_id, region))
            return resolved
        if 'Fn::GetAtt' in value:
            target, attr = value['Fn::GetAtt']
            if attr == 'Arn':
                return f'arn:aws:events:{region}:{account_id}:rule/{target}'
    raise AssertionError(f'Unsupported CFN value in test: {value!r}')


class DailyLambdaAuditTests(unittest.TestCase):
    def setUp(self):
        self.audit = load_audit()
        env_patch = patch.dict(self.audit.os.environ, {'ACCOUNT_ID': ACCOUNT_ID})
        env_patch.start()
        self.addCleanup(env_patch.stop)

    def policy(self, principal, condition=None, **extra):
        return {'Statement': [{'Effect': 'Allow', 'Principal': principal, 'Condition': condition or {}, **extra}]}

    def test_rejects_public_variable_external_and_unbounded_grants(self):
        for principal in (
            '*',
            {'AWS': '*'},
            {'AWS': [ACCOUNT_ID, '*']},
            {'AWS': OTHER_ACCOUNT_ID},
            {'AWS': [ACCOUNT_ID, OTHER_ACCOUNT_ID]},
            {'AWS': f'arn:aws:iam::{OTHER_ACCOUNT_ID}:root'},
            {'AWS': f'arn:aws:iam::{OTHER_ACCOUNT_ID}:role/CrossAccount'},
            {'AWS': '${aws:PrincipalArn}'},
            {'Federated': 'cognito-identity.amazonaws.com'},
            {'CanonicalUser': 'a' * 64},
            {},
            {'Service': []},
        ):
            with self.subTest(principal=principal):
                self.assertFalse(self.audit.policy_safe(self.policy(principal)))
        self.assertFalse(self.audit.policy_safe(self.policy({'AWS': ACCOUNT_ID}, NotPrincipal='*')))
        self.assertFalse(self.audit.policy_safe({}))

    def test_rejects_confused_deputy_service_grants(self):
        unsafe_cases = [
            # Unbounded non-S3 and S3 service principals
            self.policy({'Service': 'apigateway.amazonaws.com'}),
            self.policy({'Service': 'events.amazonaws.com'}),
            self.policy({'Service': 'sns.amazonaws.com'}),
            self.policy({'Service': 'cognito-idp.amazonaws.com'}),
            self.policy({'Service': 'config.amazonaws.com'}),
            self.policy({'Service': 's3.amazonaws.com'}),
            # S3 ARN carries no account ID, so SourceAccount is mandatory
            self.policy({'Service': 's3.amazonaws.com'}, {'ArnLike': {'AWS:SourceArn': 'arn:aws:s3:::private-bucket'}}),
            self.policy({'Service': 's3.amazonaws.com'}, {'ArnLike': {'AWS:SourceArn': 'arn:aws:s3:::*'}}),
            # External-account SourceAccount or mixed list
            self.policy({'Service': 's3.amazonaws.com'}, {'StringEquals': {'AWS:SourceAccount': OTHER_ACCOUNT_ID}}),
            self.policy({'Service': 'events.amazonaws.com'}, {'StringEquals': {'AWS:SourceAccount': OTHER_ACCOUNT_ID}}),
            self.policy({'Service': 'events.amazonaws.com'}, {'StringEquals': {'AWS:SourceAccount': [ACCOUNT_ID, OTHER_ACCOUNT_ID]}}),
            # External-account or wildcard SourceArn
            self.policy({'Service': 'apigateway.amazonaws.com'}, {'ArnLike': {'AWS:SourceArn': f'arn:aws:execute-api:us-west-2:{OTHER_ACCOUNT_ID}:api123/*/GET/albums'}}),
            self.policy({'Service': 'apigateway.amazonaws.com'}, {'ArnLike': {'AWS:SourceArn': 'arn:aws:execute-api:us-west-2:*:api123/*/GET/albums'}}),
            self.policy({'Service': 'events.amazonaws.com'}, {'ArnLike': {'AWS:SourceArn': f'arn:aws:events:us-west-2:{ACCOUNT_ID}:*'}}),
            self.policy({'Service': 'events.amazonaws.com'}, {'ArnLike': {'AWS:SourceArn': [
                f'arn:aws:events:us-west-2:{ACCOUNT_ID}:rule/good',
                f'arn:aws:events:us-west-2:{OTHER_ACCOUNT_ID}:rule/bad',
            ]}}),
            self.policy({'Service': 'cognito-idp.amazonaws.com'}, {'ArnLike': {'AWS:SourceArn': f'arn:aws:cognito-idp:us-west-2:{OTHER_ACCOUNT_ID}:userpool/us-west-2_*'}}),
            # IfExists condition bypass must not count as bounded
            self.policy({'Service': 'events.amazonaws.com'}, {'StringEqualsIfExists': {'AWS:SourceAccount': ACCOUNT_ID}}),
            # Non-string / malformed condition shapes fail closed
            self.policy({'Service': 'events.amazonaws.com'}, {'StringEquals': {'AWS:SourceAccount': int(ACCOUNT_ID)}}),
            self.policy({'Service': 'events.amazonaws.com'}, 'malformed'),
        ]
        for case in unsafe_cases:
            with self.subTest(case=case):
                self.assertFalse(self.audit.policy_safe(case))

    def test_fails_closed_when_account_id_is_missing_or_malformed(self):
        valid = self.policy({'AWS': ACCOUNT_ID})
        self.assertFalse(self.audit.policy_safe(valid, account_id=''))
        self.assertFalse(self.audit.policy_safe(valid, account_id='not-an-account'))
        with patch.dict(self.audit.os.environ, {'ACCOUNT_ID': ''}):
            self.assertFalse(self.audit.policy_safe(valid))

    def test_accepts_same_account_principals_and_bounded_service_grants(self):
        cases = [
            self.policy({'AWS': ACCOUNT_ID}),
            self.policy({'AWS': f'arn:aws:iam::{ACCOUNT_ID}:root'}),
            self.policy({'AWS': f'arn:aws:iam::{ACCOUNT_ID}:role/ApplicationRole'}),
            self.policy({'AWS': f'arn:aws:sts::{ACCOUNT_ID}:assumed-role/ApplicationRole/session'}),
            self.policy(
                {'Service': 'apigateway.amazonaws.com'},
                {'ArnLike': {'AWS:SourceArn': f'arn:aws:execute-api:us-west-2:{ACCOUNT_ID}:dzxjnymqj0/*/GET/albums/*'}},
            ),
            self.policy(
                {'Service': 'events.amazonaws.com'},
                {'ArnLike': {'AWS:SourceArn': f'arn:aws:events:us-west-2:{ACCOUNT_ID}:rule/ian-photography-public-availability-prod'}},
            ),
            self.policy(
                {'Service': 'config.amazonaws.com'},
                {'StringEquals': {'AWS:SourceAccount': ACCOUNT_ID}},
            ),
            self.policy(
                {'Service': 's3.amazonaws.com'},
                {'StringEquals': {'AWS:SourceAccount': ACCOUNT_ID}, 'ArnLike': {'AWS:SourceArn': 'arn:aws:s3:::private-bucket'}},
            ),
            {'Statement': [{'Effect': 'Deny', 'Principal': '*'}]},
        ]
        for policy in cases:
            with self.subTest(policy=policy):
                self.assertTrue(self.audit.policy_safe(policy))
        self.assertTrue(self.audit.policy_safe({'Statement': self.policy(ACCOUNT_ID)['Statement'][0]}))

    def test_accepts_cognito_trigger_permission_with_region_scoped_pool_pattern(self):
        # Shape AWS::Lambda::Permission produces for PreTokenGenerationInvokePermission:
        # a fixed service principal bounded by an account/Region pool pattern.
        policy = self.policy(
            {'Service': 'cognito-idp.amazonaws.com'},
            {'ArnLike': {'AWS:SourceArn': f'arn:aws:cognito-idp:us-west-2:{ACCOUNT_ID}:userpool/us-west-2_*'}},
            Action='lambda:InvokeFunction',
        )
        self.assertTrue(self.audit.policy_safe(policy))
        # The wildcard is tolerated only in the condition, never as the principal.
        self.assertFalse(self.audit.policy_safe(self.policy({'Service': 'cognito-idp.*'})))

    def test_every_repo_lambda_permission_passes_without_false_positives(self):
        templates = [ROOT / 'backend' / 'template.yaml', *sorted((ROOT / 'ops').glob('*.yaml'))]
        checked = 0
        for path in templates:
            template, errors = decode(str(path))
            self.assertFalse(errors, f'Failed to decode {path}')
            for logical_id, resource in (template or {}).get('Resources', {}).items():
                if resource.get('Type') != 'AWS::Lambda::Permission':
                    continue
                props = resource['Properties']
                condition = {}
                if 'SourceAccount' in props:
                    condition['StringEquals'] = {
                        'AWS:SourceAccount': resolve_cfn_value(props['SourceAccount'])
                    }
                if 'SourceArn' in props:
                    condition['ArnLike'] = {
                        'AWS:SourceArn': resolve_cfn_value(props['SourceArn'])
                    }
                policy = self.policy({'Service': props['Principal']}, condition, Action=props['Action'])
                with self.subTest(template=path.name, permission=logical_id):
                    self.assertTrue(self.audit.policy_safe(policy))
                checked += 1
        self.assertGreaterEqual(checked, 6)

    def client(self):
        client = Mock()
        client.exceptions.ResourceNotFoundException = type('NoPolicy', (Exception,), {})
        pages = {
            'list_functions': [{'Functions': [{'FunctionName': 'example'}]}],
            'list_aliases': [{'Aliases': [{'Name': 'live'}]}],
            'list_versions_by_function': [{'Versions': [{'Version': '$LATEST'}, {'Version': '2'}]}],
        }
        client.get_paginator.side_effect = lambda operation: Mock(paginate=Mock(return_value=pages[operation]))
        return client

    def test_alias_and_version_policies_are_checked_and_absence_is_safe(self):
        client = self.client()
        def get_policy(**args):
            if not args.get('Qualifier'):
                raise client.exceptions.ResourceNotFoundException()
            return {'Policy': json.dumps(self.policy('*' if args['Qualifier'] == 'live' else ACCOUNT_ID))}
        client.get_policy.side_effect = get_policy
        result = self.audit.inventory(client)
        self.assertEqual(result, {'functions': 1, 'policies': 2, 'unsafe': 1, 'errors': 0})
        self.assertEqual({c.kwargs.get('Qualifier') for c in client.get_policy.call_args_list}, {None, '2', 'live'})

    def test_access_denial_and_malformed_policies_never_look_compliant(self):
        for failure in (PermissionError('sensitive provider message'), {'Policy': 'broken-json'}):
            client = self.client()
            if isinstance(failure, Exception):
                client.get_policy.side_effect = failure
            else:
                client.get_policy.return_value = failure
            self.assertEqual(self.audit.inventory(client)['errors'], 1)

    def test_daily_result_is_account_scoped_and_dry_run_does_not_write(self):
        client = self.client()
        config = Mock()
        config.put_evaluations.return_value = {}
        client.get_policy.return_value = {'Policy': json.dumps(self.policy(ACCOUNT_ID))}
        with patch.object(self.audit.boto3, 'client', side_effect=lambda service: client if service == 'lambda' else config), patch('builtins.print'):
            self.assertEqual(self.audit.handler({'dryRun': True}, None)['compliance'], 'COMPLIANT')
            config.put_evaluations.assert_not_called()
            self.audit.handler({'resultToken': 'opaque'}, None)
        args = config.put_evaluations.call_args.kwargs
        self.assertEqual(args['ResultToken'], 'opaque')
        self.assertEqual(len(args['Evaluations']), 1)
        self.assertEqual(args['Evaluations'][0]['ComplianceResourceType'], 'AWS::::Account')
        self.assertNotIn('example', args['Evaluations'][0]['Annotation'])

    def test_failed_inventory_reports_noncompliance_and_put_failure_raises(self):
        config = Mock()
        config.put_evaluations.return_value = {'FailedEvaluations': [{}]}
        with patch.object(self.audit, 'inventory', return_value={'functions': 0, 'policies': 0, 'unsafe': 0, 'errors': 1}), patch.object(self.audit.boto3, 'client', return_value=config):
            with self.assertRaises(RuntimeError):
                self.audit.handler({'resultToken': 'opaque'}, None)
        self.assertEqual(config.put_evaluations.call_args.kwargs['Evaluations'][0]['ComplianceType'], 'NON_COMPLIANT')
