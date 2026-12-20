"""Keep recovery paths deployable under their actual, scoped IAM contracts."""
from pathlib import Path
import unittest

from cfnlint.decode import decode


ROOT = Path(__file__).resolve().parents[2]


def sequence(value):
    return value if isinstance(value, list) else [value]


class PublicationRecoveryInfrastructureTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        template, errors = decode(str(ROOT / "backend/template.yaml"))
        if errors:
            raise AssertionError(errors)
        cls.resources = template["Resources"]

    def allowed(self, function, resource):
        actions = set()
        for policy in self.resources[function]["Properties"]["Policies"]:
            for statement in policy.get("Statement", []) if isinstance(policy, dict) else []:
                if statement.get("Effect") == "Allow" and resource in sequence(statement.get("Resource")):
                    actions.update(sequence(statement["Action"]))
        return actions

    def test_every_media_lease_writer_can_read_and_conditionally_update_existing_albums(self):
        for function in ("TagMediaObjectFunction", "PreviewWorkerFunction", "HoverPreviewManifestBuilderFunction",
                         "CreateAlbumFunction", "UpdateAlbumFunction", "AddImagesFunction",
                         "UpdateImageFunction", "DeleteImagesFunction", "EditUserFunction"):
            with self.subTest(function=function):
                self.assertTrue({"dynamodb:GetItem", "dynamodb:UpdateItem"} <= self.allowed(
                    function, {"Fn::GetAtt": ["AlbumsTable", "Arn"]}))

    def test_manifest_repair_has_bounded_query_and_batch_write_access(self):
        # Repair enumerates obsolete rows before replacing them. BatchWrite alone
        # can handle fresh appends but strands an interrupted upload in fallback.
        self.assertEqual(self.allowed("AddImagesFunction", {"Fn::GetAtt": ["AlbumMediaTable", "Arn"]}),
                         {"dynamodb:Query", "dynamodb:BatchWriteItem"})

    def test_existing_continuation_queue_can_call_each_recovery_handler(self):
        worker = self.resources["AlbumWorkWorkerFunction"]["Properties"]
        for function in ("UpdateAlbumFunction", "AddImagesFunction", "UpdateImageFunction"):
            with self.subTest(function=function):
                self.assertEqual(self.allowed("AlbumWorkWorkerFunction", {"Fn::GetAtt": [function, "Arn"]}),
                                 {"lambda:InvokeFunction"})
                self.assertIn("sqs:SendMessage", self.allowed(function, {"Fn::GetAtt": ["AlbumWorkQueue", "Arn"]}))
        self.assertEqual(worker["Events"]["AlbumWorkRequests"]["Properties"]["FunctionResponseTypes"],
                         ["ReportBatchItemFailures"])

    def test_thumbnail_cleanup_can_revoke_existing_distribution_cache(self):
        for function in ("UpdateImageFunction", "DeleteAlbumFunction", "DeleteImagesFunction", "DeleteUserFunction"):
            self.assertEqual(self.allowed(function, {"Fn::Sub": "arn:${AWS::Partition}:cloudfront::${AWS::AccountId}:distribution/${ImagesCloudFront}"}),
                             {"cloudfront:CreateInvalidation", "cloudfront:GetInvalidation"})

    def test_new_continuations_reuse_existing_handlers_with_exact_queue_wiring(self):
        for variable, function in (("TAGGING_WORKER_FUNCTION_NAME", "TagMediaObjectFunction"),
                                   ("MEDIA_DELETION_WORKER_FUNCTION_NAME", "DeleteImagesFunction"),
                                   ("DELETION_WORKER_FUNCTION_NAME", "DeleteAlbumFunction"),
                                   ("USER_DELETION_WORKER_FUNCTION_NAME", "DeleteUserFunction")):
            self.assertEqual(self.resources["AlbumWorkWorkerFunction"]["Properties"]["Environment"]["Variables"][variable], {"Ref": function})
            self.assertEqual(self.allowed("AlbumWorkWorkerFunction", {"Fn::GetAtt": [function, "Arn"]}), {"lambda:InvokeFunction"})
            self.assertEqual(self.resources[function]["Properties"]["Environment"]["Variables"]["ALBUM_WORK_QUEUE_URL"], {"Ref": "AlbumWorkQueue"})
            self.assertEqual(self.resources[function]["Properties"]["Environment"]["Variables"]["CACHE_INVALIDATION_QUEUE_URL"], {"Ref": "CacheInvalidationQueue"})
            self.assertEqual(self.allowed(function, {"Fn::GetAtt": ["CacheInvalidationQueue", "Arn"]}), {"sqs:SendMessage"})

    def test_owner_assignment_condition_permission_is_limited_to_existing_account_fences(self):
        for function in ("CreateAlbumFunction", "UpdateAlbumFunction"):
            statements = [statement for policy in self.resources[function]["Properties"]["Policies"]
                          if isinstance(policy, dict) for statement in policy.get("Statement", [])
                          if "dynamodb:ConditionCheckItem" in sequence(statement.get("Action"))]
            self.assertEqual(len(statements), 1)
            self.assertEqual(statements[0]["Resource"], {"Fn::GetAtt":["AlbumsTable", "Arn"]})
            self.assertEqual(statements[0]["Condition"], {"ForAllValues:StringLike":{"dynamodb:LeadingKeys":["__USER_DELETION__*"]}})

    def test_backup_attempt_claim_checks_only_its_existing_state_table(self):
        self.assertIn("dynamodb:ConditionCheckItem", self.allowed("GoogleDriveBackupFunction", {"Fn::GetAtt":["DriveBackupStateTable", "Arn"]}))
        self.assertNotIn("dynamodb:ConditionCheckItem", self.allowed("GoogleDriveBackupFunction", "*"))

    def test_video_deletion_can_only_inspect_and_cancel_existing_account_jobs(self):
        for function in ("DeleteAlbumFunction", "DeleteImagesFunction", "DeleteUserFunction"):
            self.assertEqual(self.allowed(function, {"Fn::Sub": "arn:${AWS::Partition}:mediaconvert:${AWS::Region}:${AWS::AccountId}:jobs/*"}),
                             {"mediaconvert:GetJob", "mediaconvert:CancelJob"})
            self.assertEqual(self.allowed(function, {"Fn::Sub": "arn:${AWS::Partition}:mediaconvert:${AWS::Region}:${AWS::AccountId}:queues/Default"}),
                             {"mediaconvert:SearchJobs"})
            self.assertFalse(any(action.startswith("mediaconvert:") for action in self.allowed(function, "*")))

    def test_visibility_completion_can_only_read_its_existing_distribution_purge(self):
        self.assertEqual(self.allowed("UpdateAlbumFunction", {"Fn::Sub": "arn:${AWS::Partition}:cloudfront::${AWS::AccountId}:distribution/${ImagesCloudFront}"}),
                         {"cloudfront:CreateInvalidation", "cloudfront:GetInvalidation"})

    def test_video_reconciliation_only_searches_the_existing_default_queue(self):
        resource = {"Fn::Sub": "arn:${AWS::Partition}:mediaconvert:${AWS::Region}:${AWS::AccountId}:queues/Default"}
        for function in ("CreateAlbumFunction", "AddImagesFunction"):
            self.assertEqual(self.allowed(function, resource), {"mediaconvert:SearchJobs"})
            self.assertNotIn("mediaconvert:SearchJobs", self.allowed(function, "*"))

    def test_backup_deferral_reuses_existing_queue_and_worker_with_exact_wiring(self):
        self.assertEqual(self.allowed("AlbumWorkWorkerFunction", {"Fn::GetAtt": ["GoogleDriveBackupFunction", "Arn"]}), {"lambda:InvokeFunction"})
        self.assertEqual(self.resources["AlbumWorkWorkerFunction"]["Properties"]["Environment"]["Variables"]["DRIVE_WORKER_FUNCTION_NAME"], {"Ref": "GoogleDriveBackupFunction"})
        self.assertEqual(self.allowed("GoogleDriveBackupFunction", {"Fn::GetAtt": ["CacheInvalidationQueue", "Arn"]}), {"sqs:SendMessage"})
        self.assertEqual(self.resources["GoogleDriveBackupFunction"]["Properties"]["Environment"]["Variables"]["CACHE_INVALIDATION_QUEUE_URL"], {"Ref": "CacheInvalidationQueue"})
