"""Technical visits: acts linked to a ticket and circuit, yearly numbering and audit trail."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import insert

revision = '0049_technical_visits'
down_revision = '0048_branding'
branch_labels = None
depends_on = None


def now(name):
    return sa.Column(name, sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now())


def upgrade():
    op.create_table('technical_visit_number_config',
        sa.Column('id', sa.Integer(), primary_key=True, autoincrement=False),
        sa.Column('prefix', sa.String(), nullable=False, server_default='VT'),
        sa.Column('separator', sa.String(), nullable=False, server_default='-'),
        sa.Column('padding', sa.Integer(), nullable=False, server_default='3'),
        sa.Column('start_number', sa.Integer(), nullable=False, server_default='1'),
        sa.Column('next_number', sa.Integer(), nullable=False, server_default='1'),
        sa.Column('counter_year', sa.Integer()),
        sa.CheckConstraint('id = 1', name='ck_technical_visit_number_config_singleton'),
        sa.CheckConstraint('next_number > 0', name='ck_technical_visit_number_config_positive_next_number'),
        sa.CheckConstraint('start_number > 0', name='ck_technical_visit_number_config_positive_start_number'),
        sa.CheckConstraint('padding >= 0', name='ck_technical_visit_number_config_nonnegative_padding'))
    op.create_table('technical_visits',
        sa.Column('id', sa.Integer(), sa.Identity(), primary_key=True),
        sa.Column('number_year', sa.Integer(), nullable=False), sa.Column('number_seq', sa.Integer(), nullable=False),
        sa.Column('reference', sa.String(), nullable=False),
        sa.Column('ticket_id', sa.Integer(), sa.ForeignKey('tickets.id'), nullable=False),
        sa.Column('circuit_id', sa.Integer(), sa.ForeignKey('circuits.id'), nullable=False),
        sa.Column('responsible_id', sa.Integer(), sa.ForeignKey('responsibles.id'), nullable=False),
        sa.Column('visit_date', sa.Date(), nullable=False),
        sa.Column('client_representative', sa.String(200)),
        sa.Column('description', sa.Text(), nullable=False),
        sa.Column('snapshot', sa.JSON(), nullable=False),
        sa.Column('revision', sa.Integer(), nullable=False, server_default='0'),
        sa.Column('created_by', sa.Integer(), sa.ForeignKey('responsibles.id'), nullable=False), now('created_at'),
        sa.Column('updated_by', sa.Integer(), sa.ForeignKey('responsibles.id')),
        sa.Column('updated_at', sa.DateTime(timezone=True)),
        sa.UniqueConstraint('reference', name='uq_technical_visits_reference'),
        sa.UniqueConstraint('number_year', 'number_seq', name='uq_technical_visits_number'),
        sa.CheckConstraint('number_seq > 0', name='ck_technical_visits_positive_number_seq'),
        sa.CheckConstraint('revision >= 0', name='ck_technical_visits_nonnegative_revision'),
        sa.CheckConstraint('length(btrim(description)) > 0 AND length(description) <= 50000', name='ck_technical_visits_description_content'))
    for column in ('ticket_id', 'circuit_id', 'responsible_id', 'visit_date'):
        op.create_index(f'ix_technical_visits_{column}', 'technical_visits', [column])
    op.create_table('technical_visit_events',
        sa.Column('id', sa.Integer(), sa.Identity(), primary_key=True),
        sa.Column('visit_id', sa.Integer(), sa.ForeignKey('technical_visits.id'), nullable=False),
        sa.Column('actor_id', sa.Integer(), sa.ForeignKey('responsibles.id'), nullable=False),
        sa.Column('action', sa.String(50), nullable=False), sa.Column('detail', sa.JSON(), nullable=False), now('created_at'))
    op.create_index('ix_technical_visit_events_visit_id', 'technical_visit_events', ['visit_id'])
    permissions = sa.table('security_permissions', sa.column('code', sa.String), sa.column('description', sa.String))
    vocabulary = (
        ('technical_visits.view', 'technical_visits: Consultar'),
        ('technical_visits.create', 'technical_visits: Crear'),
        ('technical_visits.edit', 'technical_visits: Editar'),
        ('technical_visits.export', 'technical_visits: Exportar'),
        ('settings.technical_visit_number.view', 'settings.technical_visit_number: Consultar'),
        ('settings.technical_visit_number.edit', 'settings.technical_visit_number: Editar'),
    )
    op.get_bind().execute(insert(permissions).values([{'code': c, 'description': d} for c, d in vocabulary]).on_conflict_do_nothing(index_elements=['code']))


def downgrade():
    # Keep permission rows and custom-role history, following revision 0031.
    for table in ('technical_visit_events', 'technical_visits', 'technical_visit_number_config'):
        op.drop_table(table)
