"""Small private JPEG previews for Best Practices videos.

A preview is made on first request and kept in private storage, so videos saved
before previews existed get one too. Serving a preview never touches progress.
"""
import hashlib
import io
import json
import logging
import shutil
import subprocess
import tempfile
import threading
import time
from urllib.parse import parse_qs, quote, urlparse
from urllib.request import HTTPRedirectHandler, Request, build_opener

from app.db.episode_models import (
    BestPracticeAttachment as Attachment,
    BestPracticeItem as Item,
    BestPracticeRevision as Revision,
)
from app.services import best_practices as service
from app.services.storage import get_storage

logger = logging.getLogger(__name__)

MAX_THUMBNAIL_BYTES = 2 * 1024 * 1024
RETRY_AFTER_SECONDS = 600
_SLOTS = threading.BoundedSemaphore(2)
_FAILED: dict[str, float] = {}


class _NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def _is_jpeg(data):
    return 4 < len(data) <= MAX_THUMBNAIL_BYTES and data.startswith(b"\xff\xd8\xff")


def _fetch(url, accept, limit):
    request = Request(url, headers={"Accept": accept, "User-Agent": "EVEXIA-Portal"})
    with build_opener(_NoRedirect).open(request, timeout=8) as response:
        data = response.read(limit + 1)
    if len(data) > limit:
        raise ValueError("Provider response is too large.")
    return data


def _provider_thumbnail(video_url):
    """Only the fixed YouTube and Vimeo hosts are ever contacted."""
    _url, embed = service._url_values(video_url)
    host = urlparse(video_url).hostname.lower().rstrip(".")
    if embed and embed.startswith("https://www.youtube-nocookie.com/embed/"):
        return _fetch(f"https://i.ytimg.com/vi/{embed.rsplit('/', 1)[1]}/hqdefault.jpg",
                      "image/jpeg", MAX_THUMBNAIL_BYTES)
    if host in {"vimeo.com", "www.vimeo.com", "player.vimeo.com"}:
        # The saved URL keeps the privacy hash that unlisted videos require.
        source = video_url
        if host == "player.vimeo.com" and embed:
            video_id = embed.rsplit("/", 1)[1]
            privacy = parse_qs(urlparse(video_url).query).get("h", [""])[0]
            source = f"https://vimeo.com/{video_id}" + (f"/{quote(privacy, safe='')}" if privacy else "")
        details = json.loads(_fetch(
            f"https://vimeo.com/api/oembed.json?width=640&url={quote(source, safe='')}",
            "application/json", 64 * 1024))
        image = urlparse(str(details.get("thumbnail_url", "")))
        if image.scheme != "https" or image.netloc != "i.vimeocdn.com":
            return None
        return _fetch(image.geturl(), "image/jpeg", MAX_THUMBNAIL_BYTES)
    return None


def _video_frame(storage, source):
    key, size, checksum, content_type = source
    binary = shutil.which("ffmpeg")
    if not binary:
        raise RuntimeError("ffmpeg is not installed.")
    with tempfile.NamedTemporaryFile(suffix=".video") as video:
        digest, total = hashlib.sha256(), 0
        with storage.get(key) as stored:
            while chunk := stored.read(1024 * 1024):
                total += len(chunk)
                if total > service.MAX_BYTES:
                    raise ValueError("Video is too large.")
                digest.update(chunk)
                video.write(chunk)
        video.flush()
        if total != size or digest.hexdigest() != checksum:
            raise ValueError("Video integrity could not be confirmed.")
        demuxer = "mov" if content_type == "video/mp4" else "matroska"
        # Skip a possibly black opening second; very short clips start at zero.
        for offset in ("1", "0"):
            frame = subprocess.run(
                [binary, "-nostdin", "-v", "error", "-threads", "1", "-protocol_whitelist", "file,pipe",
                 "-f", demuxer, "-ss", offset, "-i", video.name, "-an", "-sn", "-frames:v", "1",
                 "-vf", "thumbnail=50,scale=w='min(640,iw)':h=-2", "-c:v", "mjpeg", "-f", "image2pipe", "pipe:1"],
                stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=20, check=False,
            ).stdout
            if _is_jpeg(frame):
                return frame
    return None


def _cached(storage, key):
    try:
        with storage.get(key) as stored:
            data = stored.read(MAX_THUMBNAIL_BYTES + 1)
    except Exception:
        return None
    return data if _is_jpeg(data) else None


def _load(settings, kind, identity, source):
    storage = get_storage(settings)
    key = f"best-practices/thumbnails/{identity}.jpg"
    if data := _cached(storage, key):
        return data
    if time.monotonic() - _FAILED.get(key, -RETRY_AFTER_SECONDS) < RETRY_AFTER_SECONDS:
        return None
    if not _SLOTS.acquire(timeout=20):
        return None
    try:
        if data := _cached(storage, key):
            return data
        try:
            data = _video_frame(storage, source) if kind == "video_upload" else _provider_thumbnail(source)
        except Exception as exc:
            logger.warning("Best Practices thumbnail unavailable (%s)", type(exc).__name__)
            data = None
        if not data or not _is_jpeg(data):
            _FAILED[key] = time.monotonic()
            return None
        try:
            storage.put(key, io.BytesIO(data), "image/jpeg")
        except Exception as exc:
            # Another request may have saved it first; the preview is still valid.
            logger.info("Best Practices thumbnail was not saved (%s)", type(exc).__name__)
        return data
    finally:
        _SLOTS.release()


def _serve(db, authorized_revision, settings):
    revision = authorized_revision()
    kind, identity, source = revision.kind, revision.id, revision.video_url
    if kind == "video_upload":
        asset = db.get(Attachment, revision.attachment_id) if revision.attachment_id else None
        if not asset or asset.state != "verified" or asset.scanner_status != "clean":
            service.fail()
        identity = asset.id
        source = (asset.object_key, asset.size, asset.checksum, asset.content_type)
    elif kind != "video_link" or not source:
        service.fail()
    # Release identity row locks before slow storage, decoding or network work.
    db.commit()
    data = _load(settings, kind, identity, source)
    # Recheck access after that work and before returning bytes.
    authorized_revision()
    db.commit()
    if data is None:
        service.fail("No thumbnail is available.")
    return data


def read_doctor_thumbnail(db, actor, revision_id, settings):
    return _serve(db, lambda: service._authorized_revision(db, actor, revision_id)[2], settings)


def read_admin_thumbnail(db, actor, item_id, settings):
    def current_revision():
        service.admin_scope(db, actor)
        item = db.get(Item, item_id)
        revision = db.get(Revision, item.current_revision_id) if item else None
        if not revision:
            service.fail()
        return revision

    return _serve(db, current_revision, settings)
