"""Installation-wide company branding (single row, no multi-tenancy)."""
from datetime import datetime
from sqlalchemy import CheckConstraint, DateTime, LargeBinary, String, func
from sqlalchemy.orm import Mapped, mapped_column
from ticketyn.db.base import Base


class BrandingConfig(Base):
    __tablename__ = 'branding_config'
    __table_args__ = (CheckConstraint('id = 1', name='singleton'),
                      CheckConstraint('(logo IS NULL) = (logo_width IS NULL) AND (logo IS NULL) = (logo_height IS NULL)', name='logo_complete'))
    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    company_name: Mapped[str | None] = mapped_column(String(80))
    # Normalized PNG stored in PostgreSQL so it travels with pg_dump backups and survives release updates.
    logo: Mapped[bytes | None] = mapped_column(LargeBinary)
    logo_width: Mapped[int | None]
    logo_height: Mapped[int | None]
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
