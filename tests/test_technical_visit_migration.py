"""Revision 0049 on a disposable PostgreSQL cluster: schema, constraints, permissions and untouched data of other modules."""
from uuid import uuid4

import pytest
from sqlalchemy import create_engine, inspect, text
from sqlalchemy.exc import IntegrityError

from test_e2e_update_migration import cli
from ticketyn.db.base import Base

TABLES = ('technical_visit_number_config', 'technical_visits', 'technical_visit_events')
PERMISSIONS = {'technical_visits.view': 'technical_visits: Consultar', 'technical_visits.create': 'technical_visits: Crear',
               'technical_visits.edit': 'technical_visits: Editar', 'technical_visits.export': 'technical_visits: Exportar',
               'settings.technical_visit_number.view': 'settings.technical_visit_number: Consultar',
               'settings.technical_visit_number.edit': 'settings.technical_visit_number: Editar'}


@pytest.fixture
def engine(postgres_engine):
    name = 'tech_visit_mig_' + uuid4().hex
    with postgres_engine.connect().execution_options(isolation_level='AUTOCOMMIT') as connection:
        connection.execute(text('CREATE DATABASE ' + name))
    engine = create_engine(postgres_engine.url.set(database=name))
    try:
        yield engine
    finally:
        engine.dispose()
        with postgres_engine.connect().execution_options(isolation_level='AUTOCOMMIT') as connection:
            connection.execute(text('DROP DATABASE ' + name + ' WITH (FORCE)'))


def digests(connection, skip=()):
    """Row count and content hash of every table that exists, to prove other modules are not touched."""
    result = {}
    for table in sorted(inspect(connection).get_table_names()):
        if table in skip or table == 'alembic_version':
            continue
        result[table] = tuple(connection.execute(text(f'SELECT count(*), coalesce(md5(string_agg(t::text, \',\' ORDER BY t::text)), \'\') FROM "{table}" t')).one())
    return result


def seed(connection):
    connection.execute(text("INSERT INTO customers(id, name, customer_code) VALUES (1, 'Cliente', 'CLI')"))
    connection.execute(text("INSERT INTO responsibles(id, name) VALUES (1, 'Responsable')"))
    connection.execute(text("INSERT INTO circuits(id, customer_id, circuit_code, description) VALUES (1, 1, 'C-1', 'Sucursal')"))


def test_0049_chains_on_0048():
    from alembic.config import Config
    from alembic.script import ScriptDirectory
    from pathlib import Path
    scripts = ScriptDirectory.from_config(Config(str(Path(__file__).parents[1] / 'alembic.ini')))
    assert scripts.get_revision('0049_technical_visits').down_revision == '0048_branding'
    assert len(scripts.get_heads()) == 1


def test_upgrade_leaves_other_modules_untouched_and_creates_the_expected_schema(engine):
    cli(engine.url, 'upgrade', '0048_branding')
    with engine.begin() as connection:
        seed(connection)
        before = digests(connection, skip=('security_permissions',))
        permissions_before = connection.scalar(text('SELECT count(*) FROM security_permissions'))
    cli(engine.url, 'upgrade', '0049_technical_visits')
    with engine.connect() as connection:
        assert digests(connection, skip=(*TABLES, 'security_permissions')) == before  # nothing else changed
        assert connection.scalar(text('SELECT count(*) FROM security_permissions')) == permissions_before + len(PERMISSIONS)
        assert dict(connection.execute(text("SELECT code, description FROM security_permissions WHERE code LIKE 'technical_visits.%' OR code LIKE 'settings.technical_visit_number.%'")).all()) == PERMISSIONS
        inspector = inspect(connection)
        assert set(TABLES) <= set(inspector.get_table_names())
        indexes = {index['name'] for index in inspector.get_indexes('technical_visits')}
        assert {f'ix_technical_visits_{column}' for column in ('ticket_id', 'circuit_id', 'responsible_id', 'visit_date')} <= indexes
        assert 'ix_technical_visit_events_visit_id' in {index['name'] for index in inspector.get_indexes('technical_visit_events')}
        foreign = {(tuple(fk['constrained_columns']), fk['referred_table']) for fk in inspector.get_foreign_keys('technical_visits')}
        assert foreign == {(('ticket_id',), 'tickets'), (('circuit_id',), 'circuits'), (('responsible_id',), 'responsibles'),
                           (('created_by',), 'responsibles'), (('updated_by',), 'responsibles')}
        assert {(tuple(fk['constrained_columns']), fk['referred_table']) for fk in inspector.get_foreign_keys('technical_visit_events')} == {(('visit_id',), 'technical_visits'), (('actor_id',), 'responsibles')}
        uniques = {tuple(item['column_names']) for item in inspector.get_unique_constraints('technical_visits')}
        assert uniques == {('reference',), ('number_year', 'number_seq')}
        for table in TABLES:  # the models describe exactly the migrated columns
            migrated = {column['name']: column['nullable'] for column in inspector.get_columns(table)}
            modelled = {column.name: column.nullable for column in Base.metadata.tables[table].columns}
            assert migrated == modelled, table
        assert connection.scalar(text('SELECT count(*) FROM technical_visit_number_config')) == 0  # created lazily by the first use


def test_constraints_are_enforced_by_the_database(engine):
    cli(engine.url, 'upgrade', '0049_technical_visits')
    def visit(**values):
        row = {'year': 2026, 'seq': 1, 'ref': 'VT-2026-001', 'description': 'Trabajo', 'revision': 0, **values}
        return text("INSERT INTO technical_visits(number_year, number_seq, reference, ticket_id, circuit_id, responsible_id, visit_date, description, snapshot, revision, created_by) "
                    "VALUES (:year, :seq, :ref, :ticket, 1, 1, '2026-11-10', :description, '{}', :revision, 1)"), row

    with engine.begin() as connection:  # a ticket is needed for the foreign key
        seed(connection)
        for table, columns in (('sectors', "id, name"), ('departments', "id, name"), ('incident_types', "id, name")):
            connection.execute(text(f"INSERT INTO {table}({columns}) VALUES (1, 'x')"))
        connection.execute(text("INSERT INTO tickets(id, ticket_number, reference, title, description, customer_id, circuit_id, sector_id, department_id, incident_type_id, start_at, status) "
                                "VALUES (1, 1, 'T-1', 't', 'd', 1, 1, 1, 1, 1, now(), 'OPEN')"))
    ok, row = visit(ticket=1)
    with engine.begin() as connection:
        connection.execute(ok, row)
    for bad in ({'seq': 0, 'ref': 'VT-X'}, {'description': '   ', 'seq': 2, 'ref': 'VT-2'}, {'revision': -1, 'seq': 3, 'ref': 'VT-3'},
                {'description': 'x' * 50001, 'seq': 4, 'ref': 'VT-4'}, {'ref': 'VT-OTHER'}, {'seq': 5}):
        statement, values = visit(ticket=1, **bad)
        with pytest.raises(IntegrityError), engine.begin() as connection:
            connection.execute(statement, values)
    statement, values = visit(ticket=999, seq=6, ref='VT-6')
    with pytest.raises(IntegrityError), engine.begin() as connection:  # the ticket must exist
        connection.execute(statement, values)
    for statement in ("INSERT INTO technical_visit_number_config(id) VALUES (2)", "INSERT INTO technical_visit_number_config(id, padding) VALUES (1, -1)",
                      "INSERT INTO technical_visit_number_config(id, start_number) VALUES (1, 0)", "INSERT INTO technical_visit_number_config(id, next_number) VALUES (1, 0)"):
        with pytest.raises(IntegrityError), engine.begin() as connection:
            connection.execute(text(statement))
    with engine.begin() as connection:  # defaults match the documented VT-AAAA-NNN format
        connection.execute(text('INSERT INTO technical_visit_number_config(id) VALUES (1)'))
        assert tuple(connection.execute(text('SELECT prefix, separator, padding, start_number, next_number, counter_year FROM technical_visit_number_config')).one()) == ('VT', '-', 3, 1, 1, None)


def test_downgrade_drops_only_the_module_and_upgrade_can_be_repeated(engine):
    cli(engine.url, 'upgrade', '0048_branding')
    with engine.begin() as connection:
        seed(connection)
        before = digests(connection, skip=('security_permissions',))
    cli(engine.url, 'upgrade', '0049_technical_visits')
    cli(engine.url, 'downgrade', '0048_branding')
    with engine.connect() as connection:
        assert not set(TABLES) & set(inspect(connection).get_table_names())
        assert digests(connection, skip=('security_permissions',)) == before
        # Permission rows are kept on downgrade (as in revision 0031) so custom-role history survives.
        assert connection.scalar(text("SELECT count(*) FROM security_permissions WHERE code LIKE 'technical_visits.%'")) == 4
    cli(engine.url, 'upgrade', '0049_technical_visits')
    with engine.connect() as connection:
        assert set(TABLES) <= set(inspect(connection).get_table_names())
        assert connection.scalar(text("SELECT count(*) FROM security_permissions WHERE code LIKE 'technical_visits.%' OR code LIKE 'settings.technical_visit_number.%'")) == len(PERMISSIONS)
