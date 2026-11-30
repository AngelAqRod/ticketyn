from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from threading import Barrier

import pytest
from sqlalchemy import select, text
from sqlalchemy.orm import Session

from test_ticket_concurrency import concurrent_database  # noqa: F401
from test_ticket_exports import pdf_strings  # noqa: F401
from ticketyn.api.technical_visits import allocate_number, current_year
from ticketyn.models import Circuit, Customer, TechnicalVisit, TechnicalVisitEvent, TechnicalVisitNumberConfig, Ticket
from ticketyn.security.permissions import DEFAULT_GRANTS, expanded_context
from ticketyn.security.routes import allowed, resolve

YEAR = current_year()


@pytest.fixture
def ctx(api_client, ticket_payload):
    c = api_client
    dept = c.post('/api/departments', json={'name': 'Soporte técnico'}).json()['id']
    other_dept = c.post('/api/departments', json={'name': 'Facturación'}).json()['id']
    person = c.post('/api/responsibles', json={'name': 'Técnico Uno', 'department_id': dept}).json()
    stranger = c.post('/api/responsibles', json={'name': 'Contador', 'department_id': other_dept}).json()
    cpe = c.post('/api/cpe-models', json={'name': 'CPE-X200'}).json()['id']
    assert c.patch(f"/api/circuits/{ticket_payload['circuit_id']}", json={'address': 'Zona 1, Guatemala', 'cpe_model_id': cpe}).status_code == 200
    ticket = c.post('/api/tickets', json=ticket_payload)
    assert ticket.status_code == 201, ticket.text
    body = {'visit_date': '2026-11-10', 'department_id': dept, 'responsible_id': person['id'], 'description': 'Cambio de CPE'}
    return {'client': c, 'tp': ticket_payload, 'ticket': ticket.json(), 'dept': dept, 'other_dept': other_dept,
            'person': person, 'stranger': stranger, 'body': body}


def url(ctx, ticket=None):
    return f"/api/tickets/{(ticket or ctx['ticket'])['id']}/technical-visits"


def make(ctx, ticket=None, **extra):
    r = ctx['client'].post(url(ctx, ticket), json={**ctx['body'], **extra})
    assert r.status_code == 201, r.text
    return r.json()


def test_visit_gets_number_and_frozen_data_from_ticket_and_circuit(ctx, db_session):
    visit = make(ctx, client_representative='María Pérez')
    assert visit['reference'] == f'VT-{YEAR}-001' and visit['revision'] == 0
    assert (visit['branch'], visit['address'], visit['equipment']) == ('Enlace de prueba', 'Zona 1, Guatemala', 'CPE-X200')
    assert visit['customer_name'] == 'Cliente de prueba' and visit['circuit_code'] == 'MANUAL-CIRCUIT'
    assert visit['ticket_reference'] == ctx['ticket']['reference'] and visit['circuit_id'] == ctx['tp']['circuit_id']
    assert visit['responsible']['name'] == 'Técnico Uno' and visit['client_representative'] == 'María Pérez'
    assert visit['visit_date'] == '2026-11-10' and visit['created_by']['id'] and 'department_id' not in visit
    # later catalog changes never alter the stored act
    cpe = ctx['client'].post('/api/cpe-models', json={'name': 'CPE-NUEVO'}).json()['id']
    assert ctx['client'].patch(f"/api/circuits/{ctx['tp']['circuit_id']}", json={'description': 'Otro enlace', 'address': 'Zona 9', 'cpe_model_id': cpe}).status_code == 200
    again = ctx['client'].get(f"/api/technical-visits/{visit['id']}").json()
    assert (again['branch'], again['address'], again['equipment']) == ('Enlace de prueba', 'Zona 1, Guatemala', 'CPE-X200')


def test_visit_without_address_or_cpe_stores_nulls(ctx):
    ctx['client'].patch(f"/api/circuits/{ctx['tp']['circuit_id']}", json={'address': None, 'cpe_model_id': None})
    visit = make(ctx)
    assert visit['address'] is None and visit['equipment'] is None and visit['branch'] == 'Enlace de prueba'


def test_closed_ticket_accepts_visits_and_stays_unchanged(ctx, db_session):
    ticket = db_session.get(Ticket, ctx['ticket']['id'])
    ticket.status, ticket.end_at = 'CLOSED', ticket.start_at
    db_session.commit()
    updated = db_session.get(Ticket, ticket.id).updated_at
    make(ctx)
    db_session.expire_all()
    ticket = db_session.get(Ticket, ticket.id)
    assert ticket.status == 'CLOSED' and ticket.updated_at == updated


def test_validation_of_manual_fields_and_relations(ctx):
    c, base = ctx['client'], ctx['body']
    for bad in ({'description': ' '}, {'description': None}, {'visit_date': 'x'}, {'visit_date': None}, {'department_id': None},
                {'responsible_id': None}, {'circuit_id': ctx['tp']['circuit_id']}, {'reference': 'VT-1'}, {'client_representative': 'x' * 201}):
        assert c.post(url(ctx), json={**base, **bad}).status_code == 422, bad
    assert c.post(url(ctx), json={k: v for k, v in base.items() if k != 'visit_date'}).status_code == 422
    assert c.post(url(ctx), json={**base, 'responsible_id': ctx['stranger']['id']}).status_code == 422  # not in the chosen department
    assert c.post(url(ctx), json={**base, 'department_id': ctx['other_dept']}).status_code == 422
    assert c.post(url(ctx), json={**base, 'department_id': 999999}).status_code == 422
    assert c.post(url(ctx), json={**base, 'responsible_id': 999999}).status_code == 422
    assert c.post('/api/tickets/999999/technical-visits', json=base).status_code == 404
    assert c.patch(f"/api/responsibles/{ctx['person']['id']}", json={'operational_selectable': False}).status_code == 200
    assert c.post(url(ctx), json=base).status_code == 422
    assert c.patch(f"/api/responsibles/{ctx['person']['id']}", json={'operational_selectable': True, 'active': False}).status_code == 200
    assert c.post(url(ctx), json=base).status_code == 422
    assert c.get(f"{url(ctx)}").json() == []  # nothing was stored by the rejected attempts


def test_responsible_listing_can_be_filtered_by_department(ctx):
    people = ctx['client'].get('/api/responsibles', params={'department_id': ctx['dept'], 'operational_only': 'true'}).json()
    assert [p['name'] for p in people] == ['Técnico Uno']
    assert ctx['client'].get('/api/responsibles', params={'department_id': 0}).status_code == 422


def test_ticket_circuit_customer_inconsistency_is_rejected(ctx, db_session):
    other = Customer(customer_code='OTRO', name='Otro cliente')
    db_session.add(other)
    db_session.commit()
    ticket = db_session.get(Ticket, ctx['ticket']['id'])
    ticket.customer_id = other.id
    db_session.commit()
    r = ctx['client'].post(url(ctx), json=ctx['body'])
    assert r.status_code == 409 and 'no pertenece al cliente' in r.json()['detail']
    assert db_session.scalar(select(TechnicalVisit.id)) is None


def test_numbering_is_global_per_year_and_independent_of_tickets(ctx, db_session):
    second = ctx['client'].post('/api/tickets', json=ctx['tp']).json()
    assert [make(ctx)['reference'], make(ctx, second)['reference'], make(ctx)['reference']] == [f'VT-{YEAR}-00{n}' for n in (1, 2, 3)]
    assert ctx['client'].get('/api/settings/ticket-number').json()['next_number'] == 3  # ticket counter untouched


def test_counter_restarts_each_year_in_the_installation_zone(db_session):
    # 2026-12-31 23:30 in Guatemala is already 2027-01-01 UTC: the zone decides the year.
    moments = [datetime(2027, 1, 1, 5, 30, tzinfo=timezone.utc), datetime(2027, 1, 1, 5, 40, tzinfo=timezone.utc),
               datetime(2027, 1, 1, 6, 30, tzinfo=timezone.utc), datetime(2027, 1, 1, 6, 31, tzinfo=timezone.utc)]
    refs = []
    for moment in moments:
        refs.append(allocate_number(db_session, moment)[2])
        db_session.commit()
    assert refs == ['VT-2026-001', 'VT-2026-002', 'VT-2027-001', 'VT-2027-002']
    config = db_session.scalar(select(TechnicalVisitNumberConfig))
    assert (config.counter_year, config.next_number) == (2027, 3)


def test_configuration_changes_never_rewrite_existing_references(ctx):
    c = ctx['client']
    first = make(ctx)
    assert c.patch('/api/settings/technical-visit-number', json={'prefix': 'ACTA', 'separator': '/', 'padding': 5}).json()['preview'] == f'ACTA/{YEAR}/00002'
    second = make(ctx)
    assert second['reference'] == f'ACTA/{YEAR}/00002' and c.get(f"/api/technical-visits/{first['id']}").json()['reference'] == first['reference']
    jump = c.patch('/api/settings/technical-visit-number', json={'start_number': 50}).json()
    assert jump['next_number'] == 50 and make(ctx)['reference'] == f'ACTA/{YEAR}/00050'
    assert c.patch('/api/settings/technical-visit-number', json={'start_number': 10}).json()['next_number'] == 51  # never goes back
    for bad in ({'padding': 21}, {'start_number': 0}, {'prefix': None}, {'next_number': 5}, {'padding': '3'}):
        assert c.patch('/api/settings/technical-visit-number', json=bad).status_code == 422, bad


def test_default_configuration_and_blank_prefix(ctx):
    config = ctx['client'].get('/api/settings/technical-visit-number').json()
    assert (config['prefix'], config['separator'], config['padding'], config['start_number']) == ('VT', '-', 3, 1)
    assert config['preview'] == f'VT-{YEAR}-001' and config['year'] == YEAR
    assert ctx['client'].patch('/api/settings/technical-visit-number', json={'prefix': '', 'separator': ''}).json()['preview'] == f'{YEAR}001'


def test_edit_keeps_number_and_records_who_when_and_previous_values(ctx, db_session):
    c = ctx['client']
    visit = make(ctx)
    other = c.post('/api/responsibles', json={'name': 'Técnico Dos', 'department_id': ctx['dept']}).json()
    assert c.patch(f"/api/technical-visits/{visit['id']}", json={}).json()['revision'] == 0  # nothing changed, nothing recorded
    r = c.patch(f"/api/technical-visits/{visit['id']}", json={'description': 'Cambio de CPE y router', 'visit_date': '2026-11-11', 'client_representative': 'Juan',
                                                              'department_id': ctx['dept'], 'responsible_id': other['id']})
    assert r.status_code == 200, r.text
    edited = r.json()
    assert edited['reference'] == visit['reference'] and edited['revision'] == 1 and edited['responsible']['name'] == 'Técnico Dos'
    assert edited['updated_by']['id'] == c.app.state.test_security_account_id and edited['updated_at']
    event = db_session.scalars(select(TechnicalVisitEvent).where(TechnicalVisitEvent.action == 'EDIT')).one()
    assert event.detail['before'] == {'description': 'Cambio de CPE', 'visit_date': '2026-11-10', 'client_representative': None, 'responsible': 'Técnico Uno'}
    assert event.detail['after']['responsible'] == 'Técnico Dos' and event.detail['revision'] == 1
    assert [e['action'] for e in c.get(f"/api/technical-visits/{visit['id']}").json()['events']] == ['CREATE', 'EDIT']
    for bad in ({'reference': 'X'}, {'description': ' '}, {'responsible_id': other['id']}, {'department_id': ctx['dept']},
                {'department_id': ctx['other_dept'], 'responsible_id': ctx['person']['id']}, {'number_seq': 9}, {'ticket_id': 1}, {'visit_date': None}):
        assert c.patch(f"/api/technical-visits/{visit['id']}", json=bad).status_code == 422, bad
    assert c.patch(f"/api/technical-visits/{visit['id']}", json={'client_representative': None}).json()['client_representative'] is None
    assert c.patch('/api/technical-visits/999999', json={'description': 'x'}).status_code == 404


def test_old_visit_stays_editable_after_its_responsible_is_deactivated(ctx):
    c = ctx['client']
    visit = make(ctx)
    assert c.patch(f"/api/responsibles/{ctx['person']['id']}", json={'active': False}).status_code == 200
    r = c.patch(f"/api/technical-visits/{visit['id']}", json={'description': 'Corrección de redacción'})
    assert r.status_code == 200 and r.json()['responsible']['name'] == 'Técnico Uno'


def test_visits_are_never_deleted(ctx):
    visit = make(ctx)
    assert ctx['client'].delete(f"/api/technical-visits/{visit['id']}").status_code in (403, 404, 405)
    assert ctx['client'].get(f"/api/technical-visits/{visit['id']}").status_code == 200


def test_ticket_and_circuit_lists_are_two_views_of_the_same_visits(ctx):
    c = ctx['client']
    second_ticket = c.post('/api/tickets', json=ctx['tp']).json()
    a, b = make(ctx), make(ctx, second_ticket, visit_date='2026-12-01')
    assert [v['id'] for v in c.get(url(ctx)).json()] == [a['id']]
    assert [v['id'] for v in c.get(url(ctx, second_ticket)).json()] == [b['id']]
    history = c.get(f"/api/circuits/{ctx['tp']['circuit_id']}/technical-visits").json()
    assert [v['id'] for v in history] == [b['id'], a['id']] and {v['ticket_reference'] for v in history} == {ctx['ticket']['reference'], second_ticket['reference']}
    assert c.get('/api/circuits/999999/technical-visits').status_code == 404 and c.get('/api/tickets/999999/technical-visits').status_code == 404


def test_pdf_has_required_sections_and_prints_only_the_snapshot(ctx, pdf_strings):
    c = ctx['client']
    visit = make(ctx, client_representative='María Pérez')
    c.patch(f"/api/circuits/{ctx['tp']['circuit_id']}", json={'description': 'Descripción posterior', 'address': 'Dirección posterior'})
    pdf_strings.clear()
    r = c.get(f"/api/technical-visits/{visit['id']}/pdf")
    assert r.status_code == 200 and r.headers['content-type'] == 'application/pdf' and r.content.startswith(b'%PDF')
    assert r.headers['content-disposition'] == f'attachment; filename="{visit["reference"]}.pdf"' and r.headers['cache-control'] == 'no-store'
    printed = ' | '.join(pdf_strings)
    for expected in ('ACTA DE VISITA TÉCNICA', visit['reference'], 'DESCRIPCIÓN DEL TRABAJO REALIZADO', 'Cambio de CPE', 'Enlace de prueba',
                     'Zona 1, Guatemala', 'CPE-X200', 'Cliente de prueba', ctx['ticket']['reference'], 'MANUAL-CIRCUIT', '10/11/2026',
                     'Con la firma de la presente, se deja constancia de los trabajos descritos', 'RESPONSABLE TÉCNICO', 'REPRESENTANTE DEL CLIENTE',
                     'Nombre: Técnico Uno', 'Nombre: María Pérez', 'Firma:', 'Fecha:', 'Ticketyn'):
        assert expected in printed, expected
    assert 'Descripción posterior' not in printed and 'Dirección posterior' not in printed and 'Soporte técnico' not in printed
    assert 'Revisión' not in printed
    assert c.get('/api/technical-visits/999999/pdf').status_code == 404


def test_pdf_shows_company_branding_and_keeps_ticketyn_visible(ctx, pdf_strings):
    c = ctx['client']
    assert c.patch('/api/settings/branding', json={'company_name': 'Acme Telecom'}).status_code == 200
    visit = make(ctx)
    pdf_strings.clear()
    assert c.get(f"/api/technical-visits/{visit['id']}/pdf").status_code == 200
    printed = ' | '.join(pdf_strings)
    assert 'Acme Telecom' in printed and 'Generado con Ticketyn' in printed


def test_service_acceptance_text_exists_only_in_the_pdf(ctx):
    c = ctx['client']
    visit = make(ctx)
    for payload in (visit, c.get(f"/api/technical-visits/{visit['id']}").json(), c.get(url(ctx)).json()):
        assert 'se deja constancia' not in str(payload)


def test_corrected_pdf_shows_its_revision(ctx, pdf_strings):
    c = ctx['client']
    visit = make(ctx)
    c.patch(f"/api/technical-visits/{visit['id']}", json={'description': 'Texto corregido'})
    pdf_strings.clear()
    assert c.get(f"/api/technical-visits/{visit['id']}/pdf").status_code == 200
    printed = ' | '.join(pdf_strings)
    assert 'Texto corregido' in printed and '1 · corregida el' in printed


def test_blank_representative_leaves_the_name_line_empty(ctx, pdf_strings):
    visit = make(ctx)
    pdf_strings.clear()
    ctx['client'].get(f"/api/technical-visits/{visit['id']}/pdf")
    printed = pdf_strings
    assert 'Nombre:' in printed and not any(s.startswith('Nombre: ') and 'Técnico' not in s for s in printed)


def test_pdf_filename_is_sanitized_when_the_prefix_has_unsafe_characters(ctx):
    ctx['client'].patch('/api/settings/technical-visit-number', json={'prefix': 'A"B C', 'separator': '/'})
    visit = make(ctx)
    header = ctx['client'].get(f"/api/technical-visits/{visit['id']}/pdf").headers['content-disposition']
    assert header == f'attachment; filename="A_B_C_{YEAR}_001.pdf"'


def test_permissions_per_route():
    def granted(method, path, *codes):
        template, rule, params = resolve(method, path)
        return allowed(rule, set(codes), params, template)
    assert not granted('POST', '/api/tickets/1/technical-visits', 'technical_visits.view')
    assert granted('POST', '/api/tickets/1/technical-visits', 'technical_visits.create')
    assert not granted('PATCH', '/api/technical-visits/1', 'technical_visits.create', 'technical_visits.view')
    assert granted('PATCH', '/api/technical-visits/1', 'technical_visits.edit')
    assert not granted('GET', '/api/technical-visits/1/pdf', 'technical_visits.view') and granted('GET', '/api/technical-visits/1/pdf', 'technical_visits.export')
    assert not granted('GET', '/api/circuits/1/technical-visits', 'technical_visits.view') and granted('GET', '/api/circuits/1/technical-visits', 'technical_visits.view', 'circuits.view')
    assert not granted('PATCH', '/api/settings/technical-visit-number', 'settings.technical_visit_number.view')
    assert granted('PATCH', '/api/settings/technical-visit-number', 'settings.technical_visit_number.edit')


def test_default_roles():
    operator, auditor, admin = (DEFAULT_GRANTS[r] for r in ('OPERATOR', 'AUDITOR', 'ADMIN'))
    assert {f'technical_visits.{a}' for a in ('view', 'create', 'export')} <= operator and 'technical_visits.edit' not in operator
    assert {f'technical_visits.{a}' for a in ('view', 'export')} == {c for c in auditor if c.startswith('technical_visits.')}
    assert {f'technical_visits.{a}' for a in ('view', 'create', 'edit', 'export')} <= admin and 'settings.technical_visit_number.edit' in admin
    assert not {c for c in operator | auditor if c.startswith('settings.technical_visit_number')}
    effective = expanded_context(operator)
    assert {'catalogs.departments.lookup', 'catalogs.responsibles.lookup'} <= effective
    assert {'catalogs.departments.lookup', 'catalogs.responsibles.lookup'} <= expanded_context({'technical_visits.view'})


def test_concurrent_visits_get_distinct_numbers(concurrent_database):
    engine, _ = concurrent_database
    workers = 8
    barrier = Barrier(workers)

    def take(_):
        with Session(engine) as session:
            session.execute(text("SET LOCAL lock_timeout = '10s'"))
            barrier.wait(timeout=10)
            _, number, reference = allocate_number(session, datetime(2026, 6, 1, 12, tzinfo=timezone.utc))
            session.commit()
            return number, reference

    with ThreadPoolExecutor(max_workers=workers) as pool:
        results = list(pool.map(take, range(workers)))
    assert sorted(number for number, _ in results) == list(range(1, workers + 1))
    assert len({reference for _, reference in results}) == workers
    with Session(engine) as session:
        config = session.scalars(select(TechnicalVisitNumberConfig)).one()
        assert (config.counter_year, config.next_number) == (2026, workers + 1)
