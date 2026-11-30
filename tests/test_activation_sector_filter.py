"""Circuit-based activation filters, using disposable PostgreSQL only."""
from io import BytesIO

import pytest
from openpyxl import load_workbook
from ticketyn.models import Circuit

from test_fms import operation_payload
from test_fms_exports import exported_operations
from test_ticket_exports import pdf_strings
from test_security_foundation import security_client, make_account, login, authorize


@pytest.mark.parametrize('exported_operations', ['activations'], indirect=True)
def test_sector_list_and_exports_share_current_circuit_filter(
    api_client, exported_operations, ticket_payload, pdf_strings, db_session,
):
    _, customer_id, circuit_id = exported_operations
    current = api_client.get(f"/api/circuits/{ticket_payload['circuit_id']}").json()
    current_sector = current['sector_id']
    historical_sector = ticket_payload['sector_id']
    all_rows = []
    for offset in (0, 200):
        response = api_client.get('/api/activations', params={'limit': 200, 'offset': offset})
        assert response.status_code == 200
        all_rows.extend(response.json())
    assert len(all_rows) == 350
    assert len({row['id'] for row in all_rows}) == 350

    cases = [
        ({'sector_id': current_sector}, 300),
        ({'sector_id': historical_sector}, 50),
        ({'sector_id': historical_sector, 'customer_id': customer_id,
          'from_at': '2020-01-01T00:00:00Z', 'to_at': '2020-01-02T00:00:00Z'}, 25),
        ({'sector_id': current_sector, 'customer_id': customer_id}, 0),
        ({'sector_id': 999999}, 0),
    ]
    for query, total in cases:
        expected = [row for row in all_rows
                    if row['circuit']['sector_id'] == query['sector_id']
                    and ('customer_id' not in query or row['circuit']['customer_id'] == customer_id)
                    and ('to_at' not in query or row['effective_at'] < query['to_at'])]
        listed = []
        for offset in range(0, total + 1, 50):
            response = api_client.get('/api/activations', params={**query, 'limit': 50, 'offset': offset})
            assert response.status_code == 200
            listed.extend(response.json())
        assert len(listed) == total
        assert [row['id'] for row in listed] == [row['id'] for row in expected]

        pdf_strings.clear()
        response = api_client.get('/api/activations/export/pdf', params={**query, 'limit': 1, 'offset': 50})
        assert response.status_code == 200, response.text
        assert response.content.startswith(b'%PDF-') and b'%%EOF' in response.content
        content = ' '.join(pdf_strings)
        assert f'Total encontrado: {total}' in content
        assert 'Sector:' in content
        for row in all_rows:
            assert (row['reference'] in content) == (row['id'] in {item['id'] for item in expected})
        if total == 300:
            assert 'SECTOR ACTUAL NO HISTÓRICO' in content
            # Filtering must not replace historical sector cells with current values.
            assert 'Sector de prueba' in content

        response = api_client.get('/api/activations/export/xlsx', params=query)
        assert response.status_code == 200
        book = load_workbook(BytesIO(response.content))
        assert [row[0] for row in list(book.worksheets[0].values)[1:]] == [row['reference'] for row in expected]
        assert dict(book['Resumen'].values)['Total exportado'] == total
        book.close()

    # A circuit without a sector remains visible only in the unfiltered selection.
    # Legacy circuits can be sectorless; current editing rules do not clear sectors.
    db_session.get(Circuit, circuit_id).sector_id = None
    db_session.commit()
    assert len(api_client.get('/api/activations', params={'customer_id': customer_id}).json()) == 50
    assert api_client.get('/api/activations', params={'sector_id': historical_sector}).json() == []
    pdf_strings.clear()
    assert api_client.get('/api/activations/export/pdf').status_code == 200
    assert 'Total encontrado: 350' in ' '.join(pdf_strings)


@pytest.mark.parametrize('path', ['/api/activations', '/api/activations/export/pdf', '/api/activations/export/xlsx'])
@pytest.mark.parametrize('sector', ['0', '-1', 'abc', '1.5'])
def test_invalid_sector_is_rejected(api_client, path, sector):
    assert api_client.get(path, params={'sector_id': sector}).status_code == 422


@pytest.mark.parametrize('kind,extra', [
    ('capacity-changes', {'operation_type': 'INCREASE', 'new_capacity': '1', 'new_unit': 'Mbps'}),
    ('circuit-lifecycle', {'operation_type': 'REACTIVATE'}),
])
def test_sector_does_not_change_other_fms_modules(api_client, operation_payload, kind, extra):
    response = api_client.post(f'/api/{kind}', json={**operation_payload, **extra})
    assert response.status_code == 201
    plain = api_client.get(f'/api/{kind}')
    filtered = api_client.get(f'/api/{kind}', params={'sector_id': 999999})
    assert filtered.status_code == plain.status_code == 200
    assert filtered.json() == plain.json()
    for format in ('pdf', 'xlsx'):
        assert api_client.get(f'/api/{kind}/export/{format}', params={'sector_id': 'invalid'}).status_code == 200


@pytest.mark.parametrize('path', ['/api/activations', '/api/activations/export/pdf'])
def test_sector_filter_requires_existing_authentication(api_client, path):
    api_client.headers.pop('Authorization')
    assert api_client.get(path, params={'sector_id': 1}).status_code == 401


@pytest.mark.parametrize('role,status', [('OPERATOR', 200), ('AUDITOR', 200), ('CUSTOM', 403)])
def test_sector_filter_preserves_role_permissions(security_client, role, status):
    client, _, factory = security_client
    make_account(factory, role=role)
    authorize(client, login(client))
    for path in ('/api/activations', '/api/activations/export/pdf', '/api/sectors'):
        assert client.get(path, params={'sector_id': 999999}).status_code == status
