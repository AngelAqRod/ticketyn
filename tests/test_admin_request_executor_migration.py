"""Revision 0050 on a disposable PostgreSQL cluster: existing requests survive upgrade and downgrade."""
from sqlalchemy import text

from test_e2e_update_migration import cli
from test_technical_visit_migration import engine, seed  # noqa: F401  (fixture)

ROWS = text('SELECT id, status, description FROM admin_requests ORDER BY id')


def test_0050_keeps_existing_requests_and_downgrades_assigned(engine):  # noqa: F811
    cli(engine.url, 'upgrade', '0049_technical_visits')
    with engine.begin() as connection:
        seed(connection)
        connection.execute(text("INSERT INTO admin_request_types(id, name) VALUES (1, 'Tipo')"))
        for number, status in enumerate(('IN_PROGRESS', 'COMPLETED'), start=1):
            connection.execute(text("INSERT INTO admin_requests(ticket_number, reference, request_date, requester_id, type_id, description, status, created_by) "
                                    "VALUES (:n, 'SOL-' || :n, '2026-11-10', 1, 1, 'd', :status, 1)"), {'n': number, 'status': status})
        before = connection.execute(ROWS).all()
    cli(engine.url, 'upgrade', '0050_admin_request_executor')
    with engine.begin() as connection:
        assert connection.execute(ROWS).all() == before
        assert connection.execute(text('SELECT count(executor_id) FROM admin_requests')).scalar() == 0
        connection.execute(text("UPDATE admin_requests SET status = 'ASSIGNED', executor_id = 1 WHERE id = :id"), {'id': before[0].id})
    cli(engine.url, 'downgrade', '0049_technical_visits')
    with engine.connect() as connection:
        assert [row.status for row in connection.execute(ROWS)] == ['REGISTERED', 'COMPLETED']
