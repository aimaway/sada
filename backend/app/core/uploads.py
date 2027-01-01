"""Images recues : contenu verifie, puis reencode (supprime la position GPS et tout code cache)."""
import io
import re
import secrets
from pathlib import Path

from fastapi import HTTPException, UploadFile
from PIL import Image, ImageOps, UnidentifiedImageError

from app.config import settings

MAX_FILES, MAX_BYTES, MAX_PIXELS, MAX_SIDE = 5, 5 * 1024 * 1024, 40_000_000, 2000
NAME = re.compile(r"[0-9a-f]{32}\.jpg")


def save_images(files: list[UploadFile]) -> list[str]:
    if not files or len(files) > MAX_FILES:
        raise HTTPException(status_code=422, detail=f"Entre 1 et {MAX_FILES} images.")
    encoded = []
    for f in files:
        raw = f.file.read(MAX_BYTES + 1)
        if len(raw) > MAX_BYTES:
            raise HTTPException(status_code=413, detail="Image trop lourde (5 Mo maximum).")
        try:
            # Le format vient du contenu, jamais du nom ni du type annonces par le client.
            img = Image.open(io.BytesIO(raw), formats=("JPEG", "PNG", "WEBP"))
            if img.width * img.height > MAX_PIXELS:
                raise HTTPException(status_code=422, detail="Image trop grande.")
            img = ImageOps.exif_transpose(img).convert("RGB")
        except (UnidentifiedImageError, OSError, ValueError, SyntaxError, Image.DecompressionBombError):
            raise HTTPException(status_code=422, detail="Fichier refusé : JPEG, PNG ou WebP uniquement.")
        img.thumbnail((MAX_SIDE, MAX_SIDE))
        out = io.BytesIO()
        img.save(out, "JPEG", quality=85)
        encoded.append(out.getvalue())
    folder = Path(settings.UPLOAD_DIR)
    folder.mkdir(parents=True, exist_ok=True)
    names = []
    for data in encoded:  # rien n'est ecrit si une seule image est refusee
        name = f"{secrets.token_hex(16)}.jpg"
        (folder / name).write_bytes(data)
        names.append(name)
    return names


def image_path(name: str) -> Path:
    path = Path(settings.UPLOAD_DIR) / name
    if not NAME.fullmatch(name) or not path.is_file():
        raise HTTPException(status_code=404, detail="Image introuvable")
    return path


# ---- Notes vocales : jamais publiques, servies seulement aux deux participants ----

MAX_AUDIO = 3 * 1024 * 1024
AUDIO_NAME = re.compile(r"[0-9a-f]{32}\.(webm|ogg|m4a)")
AUDIO_TYPES = {"webm": "audio/webm", "ogg": "audio/ogg", "m4a": "audio/mp4"}


def read_audio(file: UploadFile) -> tuple[bytes, str]:
    raw = file.file.read(MAX_AUDIO + 1)
    if len(raw) > MAX_AUDIO:
        raise HTTPException(status_code=413, detail="Note vocale trop longue (3 Mo maximum).")
    # Le format vient du contenu, jamais du nom annonce.
    if raw[:4] == b"\x1a\x45\xdf\xa3" and b"webm" in raw[:64]:
        ext = "webm"
    elif raw[:4] == b"OggS":
        ext = "ogg"
    elif raw[4:8] == b"ftyp":
        ext = "m4a"
    else:
        raise HTTPException(status_code=422, detail="Fichier refusé : enregistrement audio uniquement.")
    return raw, ext


def save_audio(file: UploadFile) -> str:
    from app.core.encryption import encrypt_bytes
    raw, ext = read_audio(file)
    folder = Path(settings.UPLOAD_DIR) / "voice"
    folder.mkdir(parents=True, exist_ok=True)
    name = f"{secrets.token_hex(16)}.{ext}"
    (folder / name).write_bytes(encrypt_bytes(raw))
    return name


def load_audio(name: str) -> tuple[bytes, str]:
    from app.core.encryption import decrypt_bytes
    path = Path(settings.UPLOAD_DIR) / "voice" / name
    if not AUDIO_NAME.fullmatch(name) or not path.is_file():
        raise HTTPException(status_code=404, detail="Note vocale introuvable")
    return decrypt_bytes(path.read_bytes()), AUDIO_TYPES[name.rsplit(".", 1)[1]]


# ---- Pieces d'identite et documents : chiffres, jamais servis par une adresse publique ----

def _private(name: str) -> Path:
    if not NAME.fullmatch(name):
        raise HTTPException(status_code=404, detail="Fichier introuvable")
    return Path(settings.UPLOAD_DIR) / "private" / name


def save_private_image(file: UploadFile) -> str:
    from app.core.encryption import encrypt_bytes
    name = save_images([file])[0]  # controle et reencodage communs
    public = Path(settings.UPLOAD_DIR) / name
    target = _private(name)
    target.parent.mkdir(parents=True, exist_ok=True)
    try:
        target.write_bytes(encrypt_bytes(public.read_bytes()))
    finally:
        public.unlink(missing_ok=True)
    return name


def load_private_image(name: str) -> bytes:
    from app.core.encryption import decrypt_bytes
    path = _private(name)
    if not path.is_file():
        raise HTTPException(status_code=404, detail="Fichier introuvable")
    return decrypt_bytes(path.read_bytes())


def delete_private_image(name: str) -> None:
    _private(name).unlink(missing_ok=True)
