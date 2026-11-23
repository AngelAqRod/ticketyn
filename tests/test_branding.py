import base64
from email import message_from_bytes
from io import BytesIO
import pytest
from PIL import Image
from ticketyn import branding as branding_module
from ticketyn.api import documents
from ticketyn.notifications.html import BodyBlock, render_html
from ticketyn.notifications.smtp import build_message
from ticketyn.security.permissions import DEFAULT_GRANTS, expanded_context
from ticketyn.security.routes import allowed, resolve
from test_ticket_exports import pdf_strings  # noqa: F401

URL = '/api/settings/branding'


@pytest.fixture(autouse=True)
def registered_fonts():
    documents.fonts()


def image(size=(120, 40), fmt='PNG', color=(10, 90, 200)):
    out = BytesIO()
    Image.new('RGB', size, color).save(out, format=fmt)
    return out.getvalue()


def encode(raw):
    return base64.b64encode(raw).decode()


def upload(client, raw):
    return client.put(URL + '/logo', json={'data': encode(raw)})


def test_empty_by_default(api_client):
    assert api_client.get(URL).json() == {'company_name': None, 'has_logo': False, 'logo_width': None, 'logo_height': None, 'updated_at': api_client.get(URL).json()['updated_at']}
    assert api_client.get(URL + '/logo').status_code == 404


def test_name_is_trimmed_cleared_and_bounded(api_client):
    assert api_client.patch(URL, json={'company_name': '  Acme S.A.  '}).json()['company_name'] == 'Acme S.A.'
    assert api_client.get(URL).json()['company_name'] == 'Acme S.A.'
    assert api_client.patch(URL, json={'company_name': '   '}).json()['company_name'] is None
    assert api_client.patch(URL, json={'company_name': 'x' * 81}).status_code == 422
    assert api_client.patch(URL, json={'company_name': 'A', 'extra': 1}).status_code == 422


def test_logo_upload_replace_serve_and_delete(api_client):
    response = upload(api_client, image((120, 40)))
    assert response.status_code == 200 and response.json()['has_logo'] and (response.json()['logo_width'], response.json()['logo_height']) == (120, 40)
    served = api_client.get(URL + '/logo')
    assert served.headers['content-type'] == 'image/png' and served.headers['x-content-type-options'] == 'nosniff'
    assert served.content.startswith(b'\x89PNG') and Image.open(BytesIO(served.content)).size == (120, 40)
    # A JPEG is accepted and normalized to PNG; replacing keeps a single logo.
    assert upload(api_client, image((200, 100), 'JPEG')).json()['logo_width'] == 200
    assert api_client.get(URL + '/logo').content.startswith(b'\x89PNG')
    api_client.patch(URL, json={'company_name': 'Acme'})
    assert api_client.delete(URL + '/logo').json()['has_logo'] is False
    assert api_client.get(URL).json()['company_name'] == 'Acme' and api_client.get(URL + '/logo').status_code == 404


def test_logo_validation_rejects_unsafe_input(api_client):
    gif, svg = BytesIO(), b'<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><script>alert(1)</script></svg>'
    Image.new('RGB', (64, 64)).save(gif, format='GIF')
    for raw in (gif.getvalue(), svg, b'not an image', image((8, 40)), image((2001, 20)), image((20, 2001)), b'\x89PNG\r\n\x1a\n' + b'\0' * 50):
        assert upload(api_client, raw).status_code == 422, raw[:12]
    assert api_client.put(URL + '/logo', json={'data': '***not-base64***'}).status_code == 422
    assert api_client.put(URL + '/logo', json={'data': encode(b'0' * (512 * 1024 + 1))}).status_code == 422
    assert api_client.put(URL + '/logo', json={'data': ''}).status_code == 422
    assert api_client.get(URL).json()['has_logo'] is False


def test_oversized_encoded_logo_is_rejected(api_client):
    noisy = Image.frombytes('RGB', (600, 600), __import__('os').urandom(600 * 600 * 3))
    out = BytesIO(); noisy.save(out, format='PNG')
    assert len(out.getvalue()) > 512 * 1024
    assert upload(api_client, out.getvalue()).status_code == 422


def test_appended_payload_and_metadata_are_stripped(api_client):
    marker = b'SECRET_PAYLOAD_MARKER'
    assert upload(api_client, image() + marker).status_code == 200
    assert marker not in api_client.get(URL + '/logo').content


def test_permissions_are_admin_only_and_enforced_by_route_inventory():
    for role in ('OPERATOR', 'AUDITOR'):
        effective = expanded_context(DEFAULT_GRANTS[role])
        assert not {c for c in effective if c.startswith('settings.branding')}
        for method, path in (('GET', URL), ('PATCH', URL), ('PUT', URL + '/logo'), ('DELETE', URL + '/logo'), ('GET', URL + '/logo')):
            template, rule, params = resolve(method, path)
            assert not allowed(rule, effective, params, template), (role, method, path)
    for role in ('SUPERADMIN', 'ADMIN'):
        grants = DEFAULT_GRANTS[role]
        assert {'settings.branding.view', 'settings.branding.edit'} <= grants
    view_only = frozenset({'settings.branding.view'})
    template, rule, params = resolve('PATCH', URL)
    assert not allowed(rule, view_only, params, template)
    template, rule, params = resolve('GET', URL)
    assert allowed(rule, view_only, params, template)


def brand(name='Acme S.A.', size=(120, 40)):
    return branding_module.Branding(name, image(size), *size)


def test_load_returns_none_without_configuration(api_client, db_session):
    assert branding_module.load(db_session) is None
    api_client.patch(URL, json={'company_name': 'Acme'})
    loaded = branding_module.load(db_session)
    assert loaded.name == 'Acme' and loaded.logo is None


def pdf_text(pdf_strings_list, **kwargs):
    pdf_strings_list.clear()
    for modular in (False, True):
        documents.build_pdf(BytesIO(), 'Documento', 'UTC', [documents.paragraph('Contenido')], modular=modular, reference='DEMO-1', issued_at='01/01/2026', **kwargs)
    return ' | '.join(pdf_strings_list)


def test_pdf_without_branding_keeps_the_original_footer(pdf_strings):
    text = pdf_text(pdf_strings)
    assert 'Generado con Ticketyn' not in text and 'Ticketyn · DEMO-1' in text and 'Acme' not in text


@pytest.mark.parametrize('landscape', [False, True])
def test_pdf_with_branding_shows_company_and_keeps_ticketyn(pdf_strings, landscape):
    pdf_strings.clear()
    output = BytesIO()
    documents.build_pdf(output, 'Documento', 'UTC', [documents.paragraph('Contenido')], modular=True, landscape_mode=landscape,
                        reference='DEMO-1', issued_at='01/01/2026', branding=brand())
    text = ' | '.join(pdf_strings)
    assert 'Acme S.A.' in text and 'Generado con Ticketyn · DEMO-1' in text
    assert output.getvalue().count(b'/Subtype /Image') >= 2  # Ticketyn logo plus company logo


def test_pdf_legacy_layout_with_branding(pdf_strings):
    text = pdf_text(pdf_strings, branding=brand(name='Acme S.A.'))
    assert 'Acme S.A.' in text and 'Generado con Ticketyn' in text and 'Ticketyn' in text


def test_pdf_name_only_and_very_long_name_do_not_fail(pdf_strings):
    pdf_text(pdf_strings, branding=branding_module.Branding('Acme', None, None, None))
    pdf_text(pdf_strings, branding=branding_module.Branding('N' * 80, image((16, 16)), 16, 16))


BLOCKS = [BodyBlock('field', 'valor', 'Campo', 'x')]


def test_email_without_branding_is_unchanged():
    html = render_html('Registro de activación', BLOCKS)
    assert 'cid:' not in html and 'img-src' not in html and 'Ticketyn · Gestión operativa' in html and 'Generado con' not in html


def test_email_with_branding_shows_name_alt_logo_and_ticketyn():
    html = render_html('Registro de activación', BLOCKS, branding=brand('Acme <b>&</b>'))
    assert f'src="cid:{branding_module.LOGO_CID}"' in html and 'alt="Acme &lt;b&gt;&amp;&lt;/b&gt;"' in html
    assert 'Acme &lt;b&gt;' in html and '<b>&</b>' not in html
    assert "img-src cid:;" in html and 'Generado con Ticketyn' in html and '>Ticketyn</div>' in html


def test_email_name_only_has_no_image():
    html = render_html('Registro de activación', BLOCKS, branding=branding_module.Branding('Acme', None, None, None))
    assert 'Acme' in html and '<img' not in html and 'img-src' not in html and 'Generado con Ticketyn' in html


def mime(**kwargs):
    message, _, _ = build_message(sender_email='noc@example.com', sender_name='NOC', to=['a@example.com'], subject='S', body='texto', **kwargs)
    return message_from_bytes(message.as_bytes())


def test_logo_is_embedded_as_inline_cid_part():
    html = render_html('Registro de activación', BLOCKS, branding=brand())
    parsed = mime(html_body=html, logo=image())
    images = [part for part in parsed.walk() if part.get_content_type() == 'image/png']
    assert len(images) == 1 and images[0]['Content-ID'] == f'<{branding_module.LOGO_CID}>' and images[0].get_content_disposition() == 'inline'
    assert any(part.get_content_type() == 'multipart/related' for part in parsed.walk())
    assert images[0].get_payload(decode=True).startswith(b'\x89PNG')


def test_logo_is_not_attached_without_cid_reference():
    parsed = mime(html_body=render_html('Registro de activación', BLOCKS), logo=image())
    assert not [part for part in parsed.walk() if part.get_content_type().startswith('image/')]
    assert not [part for part in mime(html_body=None, logo=image()).walk() if part.get_content_type().startswith('image/')]
