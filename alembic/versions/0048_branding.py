"""Installation-wide company branding for PDFs and emails."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import insert

revision = '0048_branding'
down_revision = '0047_admin_request_status'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table('branding_config',
        sa.Column('id', sa.Integer(), primary_key=True, autoincrement=False),
        sa.Column('company_name', sa.String(80)),
        sa.Column('logo', sa.LargeBinary()),
        sa.Column('logo_width', sa.Integer()),
        sa.Column('logo_height', sa.Integer()),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint('id = 1', name='ck_branding_config_singleton'),
        sa.CheckConstraint('(logo IS NULL) = (logo_width IS NULL) AND (logo IS NULL) = (logo_height IS NULL)', name='ck_branding_config_logo_complete'))
    op.execute("INSERT INTO branding_config (id) VALUES (1)")
    permissions = sa.table('security_permissions', sa.column('code', sa.String), sa.column('description', sa.String))
    vocabulary = (('settings.branding.view', 'settings.branding: Consultar'), ('settings.branding.edit', 'settings.branding: Editar'))
    op.get_bind().execute(insert(permissions).values([{'code': c, 'description': d} for c, d in vocabulary]).on_conflict_do_nothing(index_elements=['code']))


def downgrade():
    # Keep permission rows and custom-role history, following revision 0031.
    op.drop_table('branding_config')
