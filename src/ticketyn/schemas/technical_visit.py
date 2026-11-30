from datetime import date, datetime

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from ticketyn.schemas.common import InputSchema, NonEmptyString, PositiveId


class TechnicalVisitCreate(InputSchema):
    """`circuit_id` is not accepted: the circuit always is the one of the ticket."""
    nullable_fields = {'client_representative'}
    visit_date: date
    department_id: PositiveId  # only narrows the responsible; it is neither stored nor printed
    responsible_id: PositiveId
    client_representative: str | None = Field(default=None, max_length=200)
    description: NonEmptyString = Field(max_length=50000)


class TechnicalVisitPatch(InputSchema):
    nullable_fields = {'client_representative'}
    visit_date: date | None = None
    department_id: PositiveId | None = None
    responsible_id: PositiveId | None = None
    client_representative: str | None = Field(default=None, max_length=200)
    description: NonEmptyString | None = Field(default=None, max_length=50000)

    @model_validator(mode='after')
    def department_goes_with_responsible(self):
        if (self.responsible_id is None) != (self.department_id is None):
            raise ValueError('department_id y responsible_id deben enviarse juntos')
        return self


class TechnicalVisitNumberResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    prefix: str
    separator: str
    padding: int
    start_number: int
    next_number: int
    counter_year: int | None
    year: int
    preview: str


class TechnicalVisitNumberUpdate(BaseModel):
    """Prefix and separator may be empty, like every other numbering configuration."""
    model_config = ConfigDict(extra='forbid')
    prefix: str | None = Field(default=None, max_length=20)
    separator: str | None = Field(default=None, max_length=5)
    padding: int | None = Field(default=None, ge=0, le=20, strict=True)
    start_number: int | None = Field(default=None, gt=0, le=2147483647, strict=True)

    @field_validator('*', mode='before')
    @classmethod
    def reject_null(cls, value):
        if value is None:
            raise ValueError('El campo no admite null')
        return value


class TechnicalVisitFilters(BaseModel):
    """One filter set for the on-screen list and the PDF report, so both always select the same visits."""
    model_config = ConfigDict(extra='forbid')
    from_date: date | None = Field(default=None, alias='from', description='First visit date, inclusive')
    to_date: date | None = Field(default=None, alias='to', description='Last visit date, inclusive')
    customer_id: PositiveId | None = None
    circuit_id: PositiveId | None = None
    department_id: PositiveId | None = None
    responsible_id: PositiveId | None = None
    ticket: str | None = Field(default=None, max_length=200, description='Text contained in the ticket reference')
    reference: str | None = Field(default=None, max_length=200, description='Text contained in the visit number')
    limit: int = Field(default=50, ge=1, le=200)
    offset: int = Field(default=0, ge=0)

    @model_validator(mode='after')
    def valid_range(self):
        if self.from_date and self.to_date and self.to_date < self.from_date:
            raise ValueError('to no puede ser anterior a from')
        return self
