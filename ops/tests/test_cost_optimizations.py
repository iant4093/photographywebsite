"""Cost reductions preserve late-photo discovery, publication, and alerts."""
import copy
from fnmatch import fnmatchcase
import hashlib
import json
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

from cfnlint.decode import decode
from ops.ci import frontend_changes as frontend
from ops.ci.release_guard import frontend_upload_plan, load_release_intent

ROOT = Path(__file__).resolve().parents[2]
SHELL = list(frontend.SHELL_PURGE_PATHS)


class FrontendChangesTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.root = Path(self.directory.name)
        for name in ['index.html', 'print.html', 'theme-init.js', 'service-worker.js',
                     'assets/hashed.js', 'images/heroes/one.webp']:
            path = self.root / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text('original')
        self.first = frontend.plan_changes(self.root, {})
        self.live = {x['path']: {
            'ETag': hashlib.md5((self.root / x['path']).read_bytes()).hexdigest(),
            'CacheControl': x['cache_control'], 'ContentType': 'text/html; charset=utf-8',
        } for x in frontend_upload_plan(self.root)}

    def test_unchanged_redeploy_uploads_and_invalidates_nothing(self):
        plan = frontend.plan_changes(self.root, self.first['manifest'], self.live)
        self.assertEqual(plan['uploads'], [])
        self.assertEqual(plan['invalidation']['Paths']['Quantity'], 0)

    def test_new_release_uploads_only_changed_files_and_purges_the_edge(self):
        (self.root / 'index.html').write_text('new release')
        (self.root / 'assets/hashed-new.js').write_text('new asset')
        plan = frontend.plan_changes(self.root, self.first['manifest'], self.live)
        self.assertEqual([x['path'] for x in plan['uploads']], ['assets/hashed-new.js', 'index.html'])
        self.assertEqual(plan['invalidation']['Paths'], {'Quantity': len(SHELL), 'Items': SHELL})

    def test_changed_files_purge_the_shell_and_their_own_folder_but_never_photos(self):
        for name, extra in [('print.html', '/print.html'), ('service-worker.js', '/service-worker.js'),
                            ('images/heroes/one.webp', '/images/*'), ('assets/hashed.js', None)]:
            with self.subTest(name=name):
                original = (self.root / name).read_text()
                (self.root / name).write_text('new')
                plan = frontend.plan_changes(self.root, self.first['manifest'], self.live)
                self.assertEqual([x['path'] for x in plan['uploads']], [name])
                items = [*SHELL, *([extra] if extra else [])]
                self.assertEqual(plan['invalidation']['Paths'], {'Quantity': len(items), 'Items': items})
                self.assertTrue(plan['invalidation']['CallerReference'].startswith('frontend-'))
                (self.root / name).write_text(original)

    def test_every_public_file_is_covered_and_unknown_folders_clear_everything(self):
        public = ROOT / 'public'
        names = [str(path.relative_to(public)) for path in public.rglob('*') if path.is_file()]
        self.assertGreater(len(names), 100)
        for name in names:
            paths = frontend.purge_paths([name])
            self.assertNotEqual(paths, ['/*'], name)
            self.assertTrue(any(fnmatchcase(f'/{name}', path) for path in paths), name)
            self.assertFalse(any(fnmatchcase('/media/albums/photo.webp', path) for path in paths), name)
        self.assertEqual(frontend.purge_paths(['images/a.webp', 'new-folder/file.txt']), ['/*'])
        self.assertEqual(frontend.purge_paths(['assets/new-folder/file.glb']), ['/*'])

    def test_removed_file_is_purged(self):
        (self.root / 'images/heroes/one.webp').unlink()
        plan = frontend.plan_changes(self.root, self.first['manifest'], self.live)
        self.assertEqual(plan['uploads'], [])
        self.assertEqual(plan['invalidation']['Paths']['Items'], [*SHELL, '/images/*'])

    def test_interrupted_publication_repeats_invalidations_even_if_bytes_uploaded(self):
        plan = frontend.plan_changes(self.root, {}, self.live)
        self.assertEqual(plan['uploads'], [])
        self.assertEqual(plan['invalidation']['Paths']['Items'],
                         [*SHELL, '/images/*', '/print.html', '/service-worker.js', '/theme-init.js'])

    def test_rollback_repairs_partial_failed_upload_even_when_marker_matches_target(self):
        live = copy.deepcopy(self.live)
        live['index.html']['ETag'] = 'partially-uploaded-new-release'
        plan = frontend.plan_changes(self.root, self.first['manifest'], live)
        self.assertEqual([x['path'] for x in plan['uploads']], ['index.html'])
        self.assertEqual(plan['invalidation']['Paths']['Items'], SHELL)

    def test_cache_metadata_and_unverifiable_etags_are_repaired(self):
        for change in [{'CacheControl': 'wrong'}, {'ContentType': 'wrong'}, {'ServerSideEncryption': 'aws:kms'}]:
            live = copy.deepcopy(self.live)
            live['index.html'].update(change)
            self.assertEqual([x['path'] for x in frontend.plan_changes(self.root, self.first['manifest'], live)['uploads']], ['index.html'])

    def test_prepare_and_publish_commit_marker_separately_and_keep_html_last(self):
        from unittest.mock import Mock
        from botocore.exceptions import ClientError
        storage = Mock()
        storage.get_object.side_effect = ClientError({'Error': {'Code': 'NoSuchKey'}}, 'GetObject')
        storage.head_object.side_effect = ClientError({'Error': {'Code': '404'}}, 'HeadObject')
        output = self.root / 'plan.json'
        with patch.object(frontend, 'client', return_value=storage):
            frontend.prepare(self.root, 'test-bucket', 'us-west-2', output)
            keys = [c.kwargs['Key'] for c in storage.put_object.call_args_list]
            self.assertNotIn(frontend.PUBLISHED_KEY, keys)
            self.assertEqual(keys[-2:], ['print.html', 'index.html'])
            frontend.publish(output, 'test-bucket', 'us-west-2')
        self.assertEqual(storage.put_object.call_args.kwargs['Key'], frontend.PUBLISHED_KEY)

    def test_provider_errors_fail_closed_except_missing_marker_or_object(self):
        from unittest.mock import Mock
        from botocore.exceptions import ClientError
        storage = Mock()
        for code in ['NoSuchKey', '403']:
            storage.get_object.side_effect = ClientError({'Error': {'Code': code}}, 'GetObject')
            self.assertEqual(frontend.previous_manifest(storage, 'bucket'), {})
        storage.get_object.side_effect = ClientError({'Error': {'Code': 'SlowDown'}}, 'GetObject')
        with self.assertRaises(ClientError):
            frontend.previous_manifest(storage, 'bucket')

    def test_manifest_type_is_checked_and_cli_routes_to_exact_phase(self):
        with self.assertRaises(ValueError):
            frontend.plan_changes(self.root, {'version': 1, 'files': []})
        for phase in ['prepare', 'publish']:
            with patch.object(frontend, phase) as run:
                frontend.main([phase, '--bucket', 'bucket', '--region', 'us-west-2', '--plan', '/tmp/plan'])
                run.assert_called_once()


class SparseMonitoringTests(unittest.TestCase):
    def test_sparse_filters_keep_every_matching_event_and_compatible_alarms(self):
        count = 0
        for name in ['backend/template.yaml', 'ops/security_notifications_template.yaml']:
            template, errors = decode(str(ROOT / name))
            self.assertFalse(errors)
            resources = template['Resources']
            for item in resources.values():
                if item['Type'] != 'AWS::Logs::MetricFilter':
                    continue
                count += 1
                props = item['Properties']
                self.assertTrue(props['FilterPattern'])
                for metric in props['MetricTransformations']:
                    self.assertEqual(metric['MetricValue'], '1')
                    self.assertNotIn('DefaultValue', metric)
                    for alarm in resources.values():
                        ap = alarm.get('Properties', {})
                        if alarm['Type'] == 'AWS::CloudWatch::Alarm' and ap.get('MetricName') == metric['MetricName']:
                            self.assertEqual(ap['TreatMissingData'], 'notBreaching')
                            self.assertEqual(ap['Statistic'], 'Sum')
                            self.assertEqual(ap['EvaluationPeriods'], 1)
        self.assertEqual(count, 20)
        self.assertIn('TreatMissingData: breaching', (ROOT / 'ops/security_backup_template.yaml').read_text())
        intent = load_release_intent(json.loads((ROOT / 'ops/ci/release_intent.json').read_text()))
        for resource in ['PreviewJobCompletedMetricFilter', 'AuditFailureMetricFilter']:
            self.assertEqual(intent[(resource, 'AWS::Logs::MetricFilter', 'Modify')][0], frozenset({'MetricTransformations'}))

    def test_manifest_advances_after_invalidation_waiter(self):
        script = (ROOT / 'ops/ci/frontend_deploy.sh').read_text()
        self.assertLess(script.index('invalidation-completed'), script.index('frontend_changes.py publish'))
        self.assertIn('if [[ "$path_count" !=', script)
