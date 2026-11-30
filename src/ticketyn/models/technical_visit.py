"""Technical visits: printable acts linked to a ticket and its circuit, with a frozen snapshot of the data they print."""
from datetime import date, datetime

from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    Identity,
    JSON,
    String,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from ticketyn.db.base import Base


class TechnicalVisitNumberConfig(Base):
    """Singleton. `next_number` belongs to `counter_year` and restarts at `start_number` when the year changes."""
    __tablename__ = 'technical_visit_number_config'
    __table_args__ = (CheckConstraint('id = 1', name='singleton'), CheckConstraint('next_number > 0', name='positive_next_number'),
                      CheckConstraint('start_number > 0', name='positive_start_number'),
                      CheckConstraint('padding >= 0', name='nonnegative_padding'))
    id: Mapped[int] = mapped_column(primary_key=True, autoincrement=False)
    prefix: Mapped[str] = mapped_column(String, server_default=text("'VT'"))
    separator: Mapped[str] = mapped_column(String, server_default=text("'-'"))
    padding: Mapped[int] = mapped_column(server_default=text('3'))
    start_number: Mapped[int] = mapped_column(server_default=text('1'))
    next_number: Mapped[int] = mapped_column(server_default=text('1'))
    counter_year: Mapped[int | None]


class TechnicalVisit(Base):
    __tablename__ = 'technical_visits'
    __table_args__ = (
        UniqueConstraint('number_year', 'number_seq', name='uq_technical_visits_number'),
        CheckConstraint('number_seq > 0', name='positive_number_seq'),
        CheckConstraint('revision >= 0', name='nonnegative_revision'),
        CheckConstraint('length(btrim(description)) > 0 AND length(description) <= 50000', name='description_content'),
    )
    id: Mapped[int] = mapped_column(Identity(), primary_key=True)
    number_year: Mapped[int]
    number_seq: Mapped[int]
    reference: Mapped[str] = mapped_column(String, unique=True)  # immutable; stored so later numbering changes never rewrite it
    ticket_id: Mapped[int] = mapped_column(ForeignKey('tickets.id'), index=True)
    circuit_id: Mapped[int] = mapped_column(ForeignKey('circuits.id'), index=True)
    responsible_id: Mapped[int] = mapped_column(ForeignKey('responsibles.id'), index=True)
    visit_date: Mapped[date] = mapped_column(index=True)
    client_representative: Mapped[str | None] = mapped_column(String(200))
    description: Mapped[str] = mapped_column(Text)
    # Ticket, customer, circuit, branch, address, equipment and responsible name as they were when the visit was registered.
    snapshot: Mapped[dict] = mapped_column(JSON)
    revision: Mapped[int] = mapped_column(server_default='0')
    created_by: Mapped[int] = mapped_column(ForeignKey('responsibles.id'))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_by: Mapped[int | None] = mapped_column(ForeignKey('responsibles.id'))
    updated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class TechnicalVisitEvent(Base):
    """Append-only audit trail: CREATE, and EDIT with the previous and new values."""
    __tablename__ = 'technical_visit_events'
    id: Mapped[int] = mapped_column(Identity(), primary_key=True)
    visit_id: Mapped[int] = mapped_column(ForeignKey('technical_visits.id'), index=True)
    actor_id: Mapped[int] = mapped_column(ForeignKey('responsibles.id'))
    action: Mapped[str] = mapped_column(String(50))
    detail: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
