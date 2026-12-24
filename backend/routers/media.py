# backend/routers/media.py
import uuid
from typing import Optional

from deps import db_exec
import deps
from deps import APP_NAME, new_id, now_iso
from fastapi import APIRouter, Cookie, File, Header, HTTPException, Request, Response, UploadFile
from services.campaign_metrics import _campaigns_facade, _current_user, _db

router = APIRouter(tags=["campaigns"])

_UPLOAD_ALLOWED_TYPES = {
    "png": "image/png",
    "jpg": "image/jpeg",
    "jpeg": "image/jpeg",
    "webp": "image/webp",
    "gif": "image/gif",
}
_UPLOAD_MAX_BYTES = 8 * 1024 * 1024


async def _put_object(path: str, data: bytes, content_type: str) -> dict:
    mod = _campaigns_facade()
    if mod is not None:
        fn = getattr(mod, "put_object", None)
        default_fn = getattr(mod, "_DEFAULT_PUT_OBJECT", None)
        if fn is not None and fn is not default_fn:
            return await fn(path, data, content_type)
    return await deps.put_object(path, data, content_type)


async def _get_object(path: str):
    mod = _campaigns_facade()
    if mod is not None:
        fn = getattr(mod, "get_object", None)
        default_fn = getattr(mod, "_DEFAULT_GET_OBJECT", None)
        if fn is not None and fn is not default_fn:
            return await fn(path)
    return await deps.get_object(path)


@router.get("/resources")
async def resources():
    return [
        {"title": "Viral Hook Formulas", "type": "GUIDE", "url": "https://example.com/hooks", "description": "10 hook frameworks that reliably hit 100K+ views."},
        {"title": "CapCut Pro Template Pack", "type": "ASSETS", "url": "https://example.com/capcut", "description": "Transitions, lower thirds, and caption presets."},
        {"title": "Retention Editing Masterclass", "type": "VIDEO", "url": "https://example.com/masterclass", "description": "Pacing, sound design, and visual resets."},
    ]


@router.post("/upload")
async def upload_file(
    request: Request,
    file: UploadFile = File(...),
    session_token: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
):
    user = await _current_user(request, session_token, authorization)
    ext = (file.filename or "").rsplit(".", 1)[-1].lower() if "." in (file.filename or "") else ""
    safe_type = _UPLOAD_ALLOWED_TYPES.get(ext)
    if not safe_type:
        raise HTTPException(400, "Only PNG, JPG, WEBP or GIF images can be uploaded.")
    data = await file.read(_UPLOAD_MAX_BYTES + 1)
    if len(data) > _UPLOAD_MAX_BYTES:
        raise HTTPException(400, "File too large (max 8MB)")
    path = f"{APP_NAME}/uploads/{user['user_id']}/{uuid.uuid4().hex}.{ext}"
    result = await _put_object(path, data, safe_type)
    # done by freebuff: the file is already stored, so a missing `files` table must not fail the upload.
    # Apply backend/migrations/fix_media_upload.sql to restore the metadata row.
    try:
        (await db_exec(_db().table("files").insert(
            {
                "file_id": new_id("file"),
                "owner_id": user["user_id"],
                "storage_path": result["path"],
                "original_filename": file.filename,
                "content_type": safe_type,
                "size": result["size"],
                "is_deleted": False,
                "created_at": now_iso(),
            }
        )))
    except Exception as row_err:
        logger.warning(f"Upload metadata row not saved (files table): {type(row_err).__name__}: {str(row_err)[:200]}")
    return {"path": result["path"], "size": result["size"]}


@router.get("/files/{path:path}")
async def serve_file(path: str):
    if ".." in path.split("/") or path.startswith("/") or "\\" in path:
        raise HTTPException(400, "Invalid file path")
    data, ct = await _get_object(path)
    media_type = ct.split(";")[0].strip().lower() if ct else ""
    if media_type not in set(_UPLOAD_ALLOWED_TYPES.values()):
        media_type = "application/octet-stream"
    headers = {
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
    }
    if media_type == "application/octet-stream":
        headers["Content-Disposition"] = "attachment"
    return Response(content=data, media_type=media_type, headers=headers)
