"""Installation-wide company branding administration (name and logo)."""
import base64
import binascii
from io import BytesIO
from typing import Annotated
from fastapi import APIRouter, HTTPException, Response
from pydantic import BaseModel, ConfigDict, Field, StringConstraints
from PIL import Image, UnidentifiedImageError
from sqlalchemy import select
from ticketyn.api.crud import DBSession
from ticketyn.models.branding import BrandingConfig

router = APIRouter(tags=['branding'])
MAX_UPLOAD_BYTES = 512 * 1024
MAX_SIDE, MIN_SIDE = 2000, 16
ALLOWED_FORMATS = {'PNG', 'JPEG'}
Name = Annotated[str, StringConstraints(strip_whitespace=True, max_length=80)]


class BrandingResponse(BaseModel):
    company_name: str | None
    has_logo: bool
    logo_width: int | None
    logo_height: int | None
    updated_at: str | None


class BrandingUpdate(BaseModel):
    model_config = ConfigDict(extra='forbid')
    company_name: Name | None


class LogoUpload(BaseModel):
    model_config = ConfigDict(extra='forbid')
    data: str = Field(min_length=1, max_length=MAX_UPLOAD_BYTES * 4 // 3 + 8)


def normalize_logo(data: str):
    """Accept only a real PNG/JPEG within limits and re-encode it, dropping metadata and any appended payload."""
    try:
        raw = base64.b64decode(data, validate=True)
    except (binascii.Error, ValueError):
        raise HTTPException(422, 'El logotipo no tiene un formato de transferencia válido.') from None
    if len(raw) > MAX_UPLOAD_BYTES:
        raise HTTPException(422, 'El logotipo supera el tamaño máximo de 512 KB.')
    try:
        with Image.open(BytesIO(raw)) as image:
            if image.format not in ALLOWED_FORMATS:
                raise HTTPException(422, 'Formato no permitido: use PNG o JPG.')
            width, height = image.size
            # Dimensions come from the header, so this rejects decompression bombs before decoding any pixel.
            if not (MIN_SIDE <= width <= MAX_SIDE and MIN_SIDE <= height <= MAX_SIDE):
                raise HTTPException(422, f'Las dimensiones deben estar entre {MIN_SIDE} y {MAX_SIDE} píxeles por lado.')
            image.load()
            output = BytesIO()
            image.convert('RGBA').save(output, format='PNG', optimize=True)
    except HTTPException:
        raise
    except (UnidentifiedImageError, OSError, SyntaxError, ValueError, Image.DecompressionBombError):
        raise HTTPException(422, 'El archivo no es una imagen PNG o JPG válida.') from None
    png = output.getvalue()
    if len(png) > MAX_UPLOAD_BYTES:
        raise HTTPException(422, 'El logotipo supera el tamaño máximo de 512 KB.')
    return png, width, height


def row(session):
    config = session.scalar(select(BrandingConfig).where(BrandingConfig.id == 1).with_for_update())
    if config is None:
        config = BrandingConfig(id=1)
        session.add(config)
    return config


def output(config):
    return BrandingResponse(company_name=config.company_name, has_logo=config.logo is not None, logo_width=config.logo_width,
                            logo_height=config.logo_height, updated_at=config.updated_at.isoformat() if config.updated_at else None)


@router.get('/api/settings/branding', response_model=BrandingResponse)
def get_branding(session: DBSession):
    return output(session.scalar(select(BrandingConfig).where(BrandingConfig.id == 1)) or BrandingConfig(id=1))


@router.patch('/api/settings/branding', response_model=BrandingResponse)
def patch_branding(payload: BrandingUpdate, session: DBSession):
    config = row(session)
    config.company_name = payload.company_name or None
    session.commit()
    session.refresh(config)
    return output(config)


@router.put('/api/settings/branding/logo', response_model=BrandingResponse)
def put_logo(payload: LogoUpload, session: DBSession):
    png, width, height = normalize_logo(payload.data)
    config = row(session)
    config.logo, config.logo_width, config.logo_height = png, width, height
    session.commit()
    session.refresh(config)
    return output(config)


@router.delete('/api/settings/branding/logo', response_model=BrandingResponse)
def delete_logo(session: DBSession):
    config = row(session)
    config.logo = config.logo_width = config.logo_height = None
    session.commit()
    session.refresh(config)
    return output(config)


@router.get('/api/settings/branding/logo')
def get_logo(session: DBSession):
    config = session.scalar(select(BrandingConfig).where(BrandingConfig.id == 1))
    if config is None or config.logo is None:
        raise HTTPException(404, 'No hay logotipo configurado.')
    return Response(config.logo, media_type='image/png', headers={'Cache-Control': 'private, no-cache', 'X-Content-Type-Options': 'nosniff'})
