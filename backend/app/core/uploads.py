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
