"""Technical visits: acts linked to a ticket and its circuit, with a frozen snapshot, yearly numbering and an audit trail."""
from datetime import date, datetime, timezone
from typing import Annotated
from zoneinfo import ZoneInfo

from fastapi import APIRouter, HTTPException, Path, Query, Request, Response
from sqlalchemy import func, select

from ticketyn.api.crud import DBSession, get_or_404, save_item
from ticketyn.api.responsible_selection import selectable
from ticketyn.api.technical_visit_pdf import pdf_response
from ticketyn.api.ticket_numbers import locked_number_config
from ticketyn.models import (Circuit, Customer, Department, Responsible, TechnicalVisit, TechnicalVisitEvent,
                             TechnicalVisitNumberConfig, Ticket)
from ticketyn.schemas.technical_visit import (TechnicalVisitCreate, TechnicalVisitFilters, TechnicalVisitNumberResponse,
                                              TechnicalVisitNumberUpdate, TechnicalVisitPatch)

router = APIRouter(tags=['technical-visits'])
RootId = Annotated[int, Path(gt=0)]
ZONE = ZoneInfo('America/Guatemala')  # same fixed installation zone the rest of Ticketyn uses
MAX_NUMBER = 2147483647
EDITABLE = ('visit_date', 'client_representative', 'description')


def current_year(moment=None):
    return (moment or datetime.now(timezone.utc)).astimezone(ZONE).year


def format_reference(config, year, number):
    return f'{config.prefix}{config.separator}{year}{config.separator}{str(number).zfill(config.padding)}'


def allocate_number(session, moment=None):
    """Take the next number under the config row lock; the counter restarts lazily on the first visit of a new year."""
    config = locked_number_config(session, TechnicalVisitNumberConfig)
    year = current_year(moment)
    if config.counter_year != year:
        config.counter_year, config.next_number = year, config.start_number
    number = config.next_number
    if number >= MAX_NUMBER:
        raise HTTPException(409, 'Numeración agotada')
    config.next_number += 1
    return year, number, format_reference(config, year, number)


def number_response(session, config):
    year = current_year()
    # Before the first visit of the year the next number is the configured start.
    following = config.next_number if config.counter_year == year else config.start_number
    return TechnicalVisitNumberResponse(prefix=config.prefix, separator=config.separator, padding=config.padding,
        start_number=config.start_number, next_number=following, counter_year=config.counter_year, year=year,
        preview=format_reference(config, year, following))


@router.get('/api/settings/technical-visit-number', response_model=TechnicalVisitNumberResponse)
def number_config(session: DBSession):
    config = save_item(session, locked_number_config(session, TechnicalVisitNumberConfig))
    return number_response(session, config)


@router.patch('/api/settings/technical-visit-number', response_model=TechnicalVisitNumberResponse)
def patch_number(payload: TechnicalVisitNumberUpdate, session: DBSession):
    try:
        config = locked_number_config(session, TechnicalVisitNumberConfig)
        values = payload.model_dump(exclude_unset=True)
        for field, value in values.items():
            setattr(config, field, value)
        year = current_year()
        if 'start_number' in values:
            # Never move the counter back inside a year; raising it is how a number gap is requested.
            config.next_number = max(config.next_number, config.start_number) if config.counter_year == year else config.start_number
        highest = session.scalar(select(func.max(TechnicalVisit.number_seq)).where(TechnicalVisit.number_year == year))
        if highest is not None and config.counter_year == year and config.next_number <= highest:
            raise HTTPException(409, 'El próximo número debe ser mayor que todos los números ya asignados este año')
        session.commit()
        return number_response(session, config)
    except Exception:
        session.rollback()
        raise


def validate_responsible(session, department_id, responsible_id):
    department = session.get(Department, department_id)
    if department is None or not department.active:
        raise HTTPException(422, 'El departamento no existe o está inactivo')
    person = session.scalar(select(Responsible).where(Responsible.id == responsible_id).with_for_update(read=True, of=Responsible))
    if person is None:
        raise HTTPException(422, 'El responsable no existe')
    selectable(person)
    if not person.active:
        raise HTTPException(422, 'El Responsable no está disponible para nuevas asignaciones operativas')
    if person.department_id != department_id:
        raise HTTPException(422, 'El responsable no pertenece al departamento seleccionado')
    return person


def names(session, ids):
    return dict(session.execute(select(Responsible.id, Responsible.name).where(Responsible.id.in_({i for i in ids if i}))).all())


def serialize(visit, people):
    data = visit.snapshot
    return {'id': visit.id, 'reference': visit.reference, 'ticket_id': visit.ticket_id, 'ticket_reference': data['ticket_reference'],
            'circuit_id': visit.circuit_id, 'circuit_code': data['circuit_code'], 'customer_name': data['customer_name'],
            'branch': data['branch'], 'address': data['address'], 'equipment': data['equipment'],
            'visit_date': visit.visit_date, 'responsible': {'id': visit.responsible_id, 'name': data['responsible_name']},
            'client_representative': visit.client_representative, 'description': visit.description, 'revision': visit.revision,
            'created_at': visit.created_at, 'created_by': {'id': visit.created_by, 'name': people.get(visit.created_by)},
            'updated_at': visit.updated_at, 'updated_by': {'id': visit.updated_by, 'name': people.get(visit.updated_by)} if visit.updated_by else None}


def one(session, visit, *, events=False):
    ids = {visit.created_by, visit.updated_by}
    log = list(session.scalars(select(TechnicalVisitEvent).where(TechnicalVisitEvent.visit_id == visit.id).order_by(TechnicalVisitEvent.id))) if events else []
    people = names(session, ids | {event.actor_id for event in log})
    result = serialize(visit, people)
    if events:
        result['events'] = [{'id': e.id, 'action': e.action, 'detail': e.detail, 'created_at': e.created_at,
                             'actor': {'id': e.actor_id, 'name': people.get(e.actor_id)}} for e in log]
    return result


def serialize_all(session, visits):
    people = names(session, {v.created_by for v in visits} | {v.updated_by for v in visits})
    return [serialize(v, people) for v in visits]


def listing(session, column, id, limit, offset):
    query = select(TechnicalVisit).where(column == id).order_by(TechnicalVisit.visit_date.desc(), TechnicalVisit.id.desc()).limit(limit).offset(offset)
    return serialize_all(session, list(session.scalars(query)))


def visit_statement(filters, *columns):
    """Filtered visits, newest first; shared by the list, its total and the PDF report. Customer comes from the circuit, department from the responsible."""
    statement = (select(*columns or (TechnicalVisit,)).select_from(TechnicalVisit)
                 .join(Circuit, Circuit.id == TechnicalVisit.circuit_id).join(Responsible, Responsible.id == TechnicalVisit.responsible_id))
    for column, value in ((Circuit.customer_id, filters.customer_id), (TechnicalVisit.circuit_id, filters.circuit_id),
                          (Responsible.department_id, filters.department_id), (TechnicalVisit.responsible_id, filters.responsible_id)):
        if value is not None:
            statement = statement.where(column == value)
    if filters.from_date:
        statement = statement.where(TechnicalVisit.visit_date >= filters.from_date)
    if filters.to_date:
        statement = statement.where(TechnicalVisit.visit_date <= filters.to_date)
    if filters.reference:
        statement = statement.where(TechnicalVisit.reference.icontains(filters.reference, autoescape=True))
    if filters.ticket:
        statement = statement.where(TechnicalVisit.ticket_id.in_(select(Ticket.id).where(Ticket.reference.icontains(filters.ticket, autoescape=True))))
    return statement


def ordered(statement):
    return statement.order_by(TechnicalVisit.visit_date.desc(), TechnicalVisit.id.desc())


@router.get('/api/technical-visits')
def list_visits(filters: Annotated[TechnicalVisitFilters, Query()], session: DBSession, response: Response):
    response.headers['X-Total-Count'] = str(session.scalar(visit_statement(filters, func.count()).order_by(None)))
    return serialize_all(session, list(session.scalars(ordered(visit_statement(filters)).limit(filters.limit).offset(filters.offset))))


# Declared before `/api/technical-visits/{id}/pdf` so "export" is never read as an id.
@router.get('/api/technical-visits/export/pdf')
def export_pdf(filters: Annotated[TechnicalVisitFilters, Query()], session: DBSession, request: Request):
    from ticketyn.api.technical_visit_reports import report_response
    from ticketyn.api.ticket_pdf_limits import ticket_pdf_export
    with ticket_pdf_export(request, 'pdf'):  # same one-at-a-time rate limit as the other bulk PDFs
        return report_response(session, filters)


@router.get('/api/tickets/{id}/technical-visits')
def ticket_visits(id: RootId, session: DBSession, limit: Annotated[int, Query(ge=1, le=200)] = 50, offset: Annotated[int, Query(ge=0)] = 0):
    get_or_404(session, Ticket, id)
    return listing(session, TechnicalVisit.ticket_id, id, limit, offset)


@router.get('/api/circuits/{id}/technical-visits')
def circuit_visits(id: RootId, session: DBSession, limit: Annotated[int, Query(ge=1, le=200)] = 50, offset: Annotated[int, Query(ge=0)] = 0):
    get_or_404(session, Circuit, id)
    return listing(session, TechnicalVisit.circuit_id, id, limit, offset)


@router.post('/api/tickets/{id}/technical-visits', status_code=201)
def create(id: RootId, payload: TechnicalVisitCreate, session: DBSession, request: Request):
    actor = request.state.principal
    try:
        ticket = get_or_404(session, Ticket, id)  # open or closed: a visit never changes the ticket
        circuit = session.get(Circuit, ticket.circuit_id)
        customer = session.get(Customer, ticket.customer_id)
        if circuit.customer_id != ticket.customer_id:
            raise HTTPException(409, 'El circuito del ticket no pertenece al cliente del ticket')
        person = validate_responsible(session, payload.department_id, payload.responsible_id)
        year, number, reference = allocate_number(session)
        snapshot = {'ticket_reference': ticket.reference, 'customer_code': customer.customer_code, 'customer_name': customer.name,
                    'circuit_code': circuit.circuit_code, 'branch': circuit.description, 'address': circuit.address,
                    'equipment': circuit.cpe_model.name if circuit.cpe_model else None, 'responsible_name': person.name}
        visit = TechnicalVisit(number_year=year, number_seq=number, reference=reference, ticket_id=ticket.id, circuit_id=circuit.id,
            responsible_id=person.id, visit_date=payload.visit_date, client_representative=payload.client_representative,
            description=payload.description, snapshot=snapshot, created_by=actor.id)
        session.add(visit)
        session.flush()
        session.add(TechnicalVisitEvent(visit_id=visit.id, actor_id=actor.id, action='CREATE', detail={'reference': reference}))
        session.commit()
        return one(session, visit)
    except Exception:
        session.rollback()
        raise


def plain(value):
    return value.isoformat() if isinstance(value, date) else value


@router.get('/api/technical-visits/{id}')
def detail(id: RootId, session: DBSession):
    return one(session, get_or_404(session, TechnicalVisit, id), events=True)


@router.patch('/api/technical-visits/{id}')
def edit(id: RootId, payload: TechnicalVisitPatch, session: DBSession, request: Request):
    actor = request.state.principal
    try:
        visit = session.scalar(select(TechnicalVisit).where(TechnicalVisit.id == id).with_for_update(of=TechnicalVisit))
        if visit is None:
            raise HTTPException(404, f'TechnicalVisit con id {id} no encontrado')
        values = payload.model_dump(exclude_unset=True)
        department_id = values.pop('department_id', None)
        before, after, snapshot = {}, {}, dict(visit.snapshot)
        # Only a changed responsible is revalidated, so an old visit stays editable after its person is deactivated.
        if values.get('responsible_id', visit.responsible_id) != visit.responsible_id:
            person = validate_responsible(session, department_id, values['responsible_id'])
            before['responsible'], after['responsible'] = snapshot['responsible_name'], person.name
            snapshot['responsible_name'] = person.name
        else:
            values.pop('responsible_id', None)
        for field in EDITABLE:
            if field in values and values[field] != getattr(visit, field):
                before[field], after[field] = plain(getattr(visit, field)), plain(values[field])
        if not after:
            return one(session, visit)
        for field in EDITABLE:
            if field in after:
                setattr(visit, field, values[field])
        if 'responsible_id' in values:
            visit.responsible_id = values['responsible_id']
        visit.snapshot = snapshot
        visit.revision += 1
        visit.updated_by, visit.updated_at = actor.id, datetime.now(timezone.utc)
        session.add(TechnicalVisitEvent(visit_id=visit.id, actor_id=actor.id, action='EDIT',
                                        detail={'revision': visit.revision, 'before': before, 'after': after}))
        session.commit()
        return one(session, visit)
    except Exception:
        session.rollback()
        raise


@router.get('/api/technical-visits/{id}/pdf')
def pdf(id: RootId, session: DBSession):
    return pdf_response(session, get_or_404(session, TechnicalVisit, id))
