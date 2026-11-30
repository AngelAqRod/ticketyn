"""General technical visits list and report: same filters, same records, same checks as the per-ticket and per-circuit views."""
import pytest

from test_technical_visits import ctx, make  # noqa: F401
from test_ticket_exports import pdf_strings  # noqa: F401
from ticketyn.security.routes import allowed, resolve

LIST = '/api/technical-visits'
PDF = '/api/technical-visits/export/pdf'


@pytest.fixture
def data(ctx):
    """Visits: 3 on the first customer/circuit (2 on one ticket) and 1 on a second customer, different department and person."""
    c, tp = ctx['client'], ctx['tp']
    customer2 = c.post('/api/customers', json={'customer_code': 'CLI-2', 'name': 'Segundo Cliente'}).json()['id']
    circuit2 = c.post('/api/circuits', json={'node_id': tp['node_id'], 'sector_id': tp['sector_id'], 'customer_id': customer2,
                                             'circuit_code': 'CIR-2', 'description': 'Segundo enlace'}).json()['id']
    ticket2 = c.post('/api/tickets', json={**tp, 'customer_id': customer2, 'circuit_id': circuit2}).json()
    person2 = c.post('/api/responsibles', json={'name': 'Técnico Dos', 'department_id': ctx['other_dept']}).json()
    visits = {'a': make(ctx, visit_date='2026-11-01'), 'b': make(ctx, visit_date='2026-11-10'), 'c': make(ctx, visit_date='2026-11-20'),
              'd': make(ctx, ticket2, visit_date='2026-11-15', department_id=ctx['other_dept'], responsible_id=person2['id'])}
    return {**ctx, 'visits': visits, 'customer2': customer2, 'circuit2': circuit2, 'ticket2': ticket2, 'person2': person2}


def refs(response):
    assert response.status_code == 200, response.text
    return [v['reference'] for v in response.json()]


def listing(data, **params):
    return data['client'].get(LIST, params=params)


def test_general_list_shows_every_visit_newest_first_with_total(data):
    response = listing(data)
    v = data['visits']
    assert refs(response) == [v[k]['reference'] for k in 'cdba'] and response.headers['X-Total-Count'] == '4'
    first = response.json()[0]
    assert {'reference', 'visit_date', 'customer_name', 'circuit_code', 'ticket_reference', 'responsible'} <= first.keys()


def test_same_day_visits_are_ordered_by_id_descending(data):
    same = make(data, visit_date='2026-11-20')
    assert refs(listing(data))[:2] == [same['reference'], data['visits']['c']['reference']]


@pytest.mark.parametrize('params, expected', [
    (lambda d: {'from': '2026-11-10'}, 'cdb'), (lambda d: {'to': '2026-11-10'}, 'ba'),
    (lambda d: {'from': '2026-11-10', 'to': '2026-11-15'}, 'db'),
    (lambda d: {'customer_id': d['customer2']}, 'd'), (lambda d: {'customer_id': d['tp']['customer_id']}, 'cba'),
    (lambda d: {'circuit_id': d['circuit2']}, 'd'), (lambda d: {'department_id': d['other_dept']}, 'd'),
    (lambda d: {'department_id': d['dept']}, 'cba'), (lambda d: {'responsible_id': d['person2']['id']}, 'd'),
    (lambda d: {'responsible_id': d['person']['id']}, 'cba'),
])
def test_each_filter(data, params, expected):
    wanted = [data['visits'][k]['reference'] for k in expected]
    response = listing(data, **params(data))
    assert refs(response) == wanted and response.headers['X-Total-Count'] == str(len(wanted))


def test_ticket_and_number_filters(data):
    v = data['visits']
    assert refs(listing(data, ticket=data['ticket2']['reference'])) == [v['d']['reference']]
    assert refs(listing(data, reference=v['b']['reference'].lower())) == [v['b']['reference']]
    assert refs(listing(data, reference='NO-EXISTE')) == []


def test_filters_combine_with_and(data):
    v = data['visits']
    assert refs(listing(data, customer_id=data['tp']['customer_id'], department_id=data['dept'], **{'from': '2026-11-05'})) == [v['c']['reference'], v['b']['reference']]
    assert refs(listing(data, customer_id=data['customer2'], department_id=data['dept'])) == []
    assert listing(data, customer_id=data['customer2'], department_id=data['dept']).headers['X-Total-Count'] == '0'


def test_pagination_keeps_total_and_order(data):
    v = data['visits']
    first, second, beyond = listing(data, limit=3), listing(data, limit=3, offset=3), listing(data, limit=3, offset=9)
    assert refs(first) + refs(second) == [v[k]['reference'] for k in 'cdba']
    assert {r.headers['X-Total-Count'] for r in (first, second, beyond)} == {'4'} and refs(beyond) == []


def test_invalid_filters_are_rejected(data):
    for params in ({'from': '2026-11-10', 'to': '2026-11-09'}, {'from': 'ayer'}, {'customer_id': 0}, {'limit': 0}, {'limit': 201}, {'offset': -1}, {'estado': 'x'}):
        assert listing(data, **params).status_code == 422, params


def test_ticket_and_circuit_views_read_the_same_records(data):
    c, v = data['client'], data['visits']
    general = {x['id']: x for x in listing(data).json()}
    by_ticket = c.get(f"/api/tickets/{data['ticket']['id']}/technical-visits").json()
    by_circuit = c.get(f"/api/circuits/{data['circuit2']}/technical-visits").json()
    assert [x['reference'] for x in by_ticket] == [v[k]['reference'] for k in 'cba'] and [x['reference'] for x in by_circuit] == [v['d']['reference']]
    assert all(general[x['id']] == x for x in by_ticket + by_circuit)


def pdf(data, pdf_strings, **params):
    data['client'].app.state.ticket_pdf_limiter.next_allowed.clear()
    pdf_strings.clear()
    response = data['client'].get(PDF, params=params)
    assert response.status_code == 200, response.text
    return response, ' | '.join(pdf_strings)


def test_report_pdf_lists_all_matches_with_summary_and_filters(data, pdf_strings):
    response, text = pdf(data, pdf_strings)
    assert response.headers['content-type'] == 'application/pdf' and response.content.startswith(b'%PDF')
    assert response.headers['content-disposition'] == 'attachment; filename="ticketyn-visitas-tecnicas.pdf"'
    for expected in ('Reporte de visitas técnicas', 'Sin restricción de fechas', 'Todas las visitas', 'Cliente de prueba', 'Segundo Cliente',
                     'CIR-2', 'MANUAL-CIRCUIT', 'Técnico Dos', 'Técnico Uno', 'Ticketyn'):
        assert expected in text, expected
    assert all(v['reference'] in text for v in data['visits'].values()) and 'ACTA DE VISITA' not in text.upper()


def test_report_uses_the_same_filters_as_the_screen(data, pdf_strings):
    params = {'customer_id': data['tp']['customer_id'], 'from': '2026-11-05', 'department_id': data['dept']}
    shown = refs(listing(data, **params))
    _, text = pdf(data, pdf_strings, **params)
    v = data['visits']
    assert shown == [v['c']['reference'], v['b']['reference']]
    assert all(r in text for r in shown) and v['a']['reference'] not in text and v['d']['reference'] not in text
    assert 'Desde 05/11/2026' in text and 'Cliente: TEST-CUSTOMER — Cliente de prueba' in text and 'Departamento: Soporte técnico' in text


def test_report_ignores_pagination_and_rejects_bad_filters(data, pdf_strings):
    _, text = pdf(data, pdf_strings, limit=1, offset=3)
    assert all(v['reference'] in text for v in data['visits'].values())
    data['client'].app.state.ticket_pdf_limiter.next_allowed.clear()
    assert data['client'].get(PDF, params={'from': '2026-11-10', 'to': '2026-11-01'}).status_code == 422


def test_report_is_rate_limited_like_other_bulk_pdfs(data):
    data['client'].app.state.ticket_pdf_limiter.next_allowed.clear()
    assert data['client'].get(PDF).status_code == 200
    assert data['client'].get(PDF).status_code == 429


def test_empty_result_still_produces_a_report(data, pdf_strings):
    _, text = pdf(data, pdf_strings, reference='NO-EXISTE')
    assert 'Reporte de visitas técnicas' in text and 'Número de visita: NO-EXISTE' in text


def test_permissions_for_list_and_report():
    def granted(path, *codes):
        template, rule, params = resolve('GET', path)
        return allowed(rule, set(codes), params, template)
    assert granted(LIST, 'technical_visits.view') and not granted(LIST, 'technical_visits.export')
    assert granted(PDF, 'technical_visits.export') and not granted(PDF, 'technical_visits.view')
    assert resolve('GET', PDF)[0] == PDF  # never mistaken for `/{id}/pdf`
