"""Asynchronous, idempotent S3-to-Google-Drive backup worker."""

import json
import os
import re

import boto3
from google.oauth2 import service_account
from google.oauth2.credentials import Credentials
from googleapiclient.discovery import build

from validation_helpers import validate_uuid


s3 = boto3.client("s3")
table = boto3.resource("dynamodb").Table(os.environ["ALBUMS_TABLE"])
ssm_client = boto3.client("ssm")
DRIVE_SCOPE = ["https://www.googleapis.com/auth/drive.file"]
FOLDER_MIME_TYPE = "application/vnd.google-apps.folder"
APP_KIND_KEY = "ianPhotographyKind"
APP_ALBUM_ID_KEY = "ianPhotographyAlbumId"
_credentials_cache = None


def _credential_payload():
    global _credentials_cache
    if _credentials_cache is not None:
        return _credentials_cache
    parameter_name = os.environ.get("GOOGLE_OAUTH_PARAMETER", "").strip()
    if parameter_name:
        response = ssm_client.get_parameter(Name=parameter_name, WithDecryption=True)
        raw = response.get("Parameter", {}).get("Value")
        payload = json.loads(raw)
        if not isinstance(payload, dict):
            raise RuntimeError("Google credential parameter must be a JSON object")
        _credentials_cache = payload
        return payload

    # Explicit opt-in is only for local migration/testing. Production fails
    # closed rather than silently loading a credential from the code package.
    if os.environ.get("ALLOW_LEGACY_GOOGLE_CREDENTIAL_FILE") == "true":
        with open("google_oauth_token.json", "r", encoding="utf-8") as handle:
            return json.load(handle)
    raise RuntimeError("Google credential parameter is not configured")


def get_drive_service():
    payload = _credential_payload()
    oauth_info = payload.get("oauth") if isinstance(payload.get("oauth"), dict) else None
    service_info = payload.get("service_account") if isinstance(payload.get("service_account"), dict) else None
    if oauth_info:
        credentials = Credentials.from_authorized_user_info(oauth_info, scopes=DRIVE_SCOPE)
    elif service_info:
        credentials = service_account.Credentials.from_service_account_info(service_info, scopes=DRIVE_SCOPE)
    elif payload.get("type") == "service_account":
        credentials = service_account.Credentials.from_service_account_info(payload, scopes=DRIVE_SCOPE)
    elif payload.get("refresh_token"):
        credentials = Credentials.from_authorized_user_info(payload, scopes=DRIVE_SCOPE)
    else:
        raise RuntimeError("Google credential parameter has no supported credential payload")
    return build("drive", "v3", credentials=credentials, cache_discovery=False)


def _drive_literal(value):
    return str(value).replace("\\", "\\\\").replace("'", "\\'")


def find_or_create_folder(service, folder_name, parent_id=None, app_properties=None):
    query = f"mimeType='{FOLDER_MIME_TYPE}' and name='{_drive_literal(folder_name)}' and trashed=false"
    if parent_id:
        query += f" and '{_drive_literal(parent_id)}' in parents"
    for key, value in sorted((app_properties or {}).items()):
        query += (
            " and appProperties has "
            f"{{ key='{_drive_literal(key)}' and value='{_drive_literal(value)}' }}"
        )
    results = service.files().list(
        q=query,
        spaces="drive",
        fields="files(id,name,parents,appProperties)",
        pageSize=2,
    ).execute()
    items = results.get("files", [])
    if items:
        return items[0]["id"]
    metadata = {"name": folder_name, "mimeType": FOLDER_MIME_TYPE}
    if parent_id:
        metadata["parents"] = [parent_id]
    if app_properties:
        metadata["appProperties"] = dict(app_properties)
    return service.files().create(body=metadata, fields="id").execute()["id"]


def _folder_query(service, query, *, page_size=10):
    response = service.files().list(
        q=f"mimeType='{FOLDER_MIME_TYPE}' and trashed=false and {query}",
        spaces="drive",
        fields="files(id,name,parents,appProperties)",
        pageSize=page_size,
    ).execute()
    files = response.get("files", [])
    return files if isinstance(files, list) else []


def _album_folder_by_id(service, album_id):
    matches = _folder_query(
        service,
        "appProperties has "
        f"{{ key='{APP_ALBUM_ID_KEY}' and value='{_drive_literal(album_id)}' }}",
        page_size=2,
    )
    if len(matches) > 1:
        raise RuntimeError("Google Drive contains duplicate album folder identities")
    return matches[0] if matches else None


def handler(event, context):
    if not os.environ.get('DRIVE_BACKUP_STATE_TABLE'):
        raise RuntimeError("Google Drive backup state is not configured")
    try:
        import drive_backup_reconcile
        if isinstance(event, dict) and set(event) == {'source', 'albumId', 'jobEntry'} and event.get('source') == 'album-drive-backup':
            if not isinstance(event['jobEntry'], str) or not re.fullmatch(r'job#[a-f0-9]{32}', event['jobEntry']):
                raise ValueError('Invalid backup job')
            drive_backup_reconcile.process(validate_uuid(event['albumId']), event['jobEntry'], context)
            return {'status': 'processed'}
        if 'Records' in (event or {}):
            return drive_backup_reconcile.handler(event, context)
        # Old async invocations drain into the durable path during rollout.
        import drive_backup_jobs
        album_id = validate_uuid((event or {}).get('albumId'))
        album = table.get_item(Key={'albumId': album_id}, ConsistentRead=True).get('Item')
        if album and album.get('status', 'active') == 'active':
            drive_backup_jobs.enqueue_retry(album)
        return {'status': 'queued'}
    except Exception as error:
        # SDK exceptions can contain private Drive IDs and original filenames.
        # Fail the invocation for retry without writing those values to logs.
        raise RuntimeError("Drive backup failed: " + type(error).__name__) from None
