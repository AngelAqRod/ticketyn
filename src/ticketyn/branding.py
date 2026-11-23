"""Company branding shared by PDFs and emails. Ticketyn's own brand is never replaced by it."""
from dataclasses import dataclass
from sqlalchemy import select
from ticketyn.models.branding import BrandingConfig

LOGO_CID = 'ticketyn-company-logo'


@dataclass(frozen=True)
class Branding:
    name: str | None
    logo: bytes | None
    width: int | None
    height: int | None


def load(session) -> Branding | None:
    """None means "no company configured": callers keep the original Ticketyn-only design."""
    if session is None:  # offline renderers (no database) keep the original design
        return None
    row = session.scalar(select(BrandingConfig).where(BrandingConfig.id == 1))
    if row is None or not (row.company_name or row.logo):
        return None
    return Branding(row.company_name, row.logo, row.logo_width, row.logo_height)
