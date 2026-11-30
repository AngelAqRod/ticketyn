"""Printable technical visit act. Rendered only from the stored snapshot, so later catalog edits never alter it."""
import re
from tempfile import SpooledTemporaryFile
from zoneinfo import ZoneInfo

from fastapi.responses import StreamingResponse
from reportlab.platypus import KeepTogether, Spacer, Table, TableStyle
from starlette.background import BackgroundTask

from ticketyn.api.documents import (
    MODULAR_WIDTH,
    MUTED,
    NAVY,
    ModularHeading,
    build_branded_pdf,
    fonts,
    metadata_modules,
    paragraph,
)

ZONE = ZoneInfo('America/Guatemala')
TITLE = 'ACTA DE VISITA TÉCNICA'
ACCEPTANCE = ('Con la firma de la presente, se deja constancia de los trabajos descritos, '
              'así como de la recepción del equipo en condiciones operativas.')


def signatures(responsible, representative):
    gap = 30
    width = (MODULAR_WIDTH - gap) / 2
    heads = [paragraph('RESPONSABLE TÉCNICO', size=8, bold=True, color=MUTED, space_after=0), '',
             paragraph('REPRESENTANTE DEL CLIENTE', size=8, bold=True, color=MUTED, space_after=0)]
    names = [paragraph(f'Nombre: {responsible}', size=9, space_after=0), '',
             paragraph(f'Nombre: {representative}' if representative else 'Nombre:', size=9, space_after=0)]
    blanks = [[paragraph(label, size=9, space_after=0), '', paragraph(label, size=9, space_after=0)] for label in ('Firma:', 'Fecha:')]
    table = Table([heads, names, *blanks], colWidths=[width, gap, width], rowHeights=[None, 22, 44, 30], hAlign='LEFT')
    table.setStyle(TableStyle([('VALIGN', (0, 0), (-1, -1), 'BOTTOM'), ('LEFTPADDING', (0, 0), (-1, -1), 0), ('RIGHTPADDING', (0, 0), (-1, -1), 0),
                               *[('LINEBELOW', (column, row), (column, row), .6, NAVY) for row in (2, 3) for column in (0, 2)]]))
    return table


def render(visit, output):
    fonts()
    data = visit.snapshot
    rows = [('Número de visita', visit.reference), ('Ticket', data['ticket_reference']), ('Cliente', data['customer_name']),
            ('Sucursal', data['branch']), ('Dirección', data['address']), ('Circuito', data['circuit_code']),
            ('Equipo', data['equipment']), ('Fecha de visita', visit.visit_date.strftime('%d/%m/%Y'))]
    if visit.revision:  # a corrected act says so, so an older printed copy cannot pass as the current one
        rows.append(('Revisión', f'{visit.revision} · corregida el {visit.updated_at.astimezone(ZONE).strftime("%d/%m/%Y %H:%M")}'))
    story = [ModularHeading('Datos de la visita'), metadata_modules(rows),
             ModularHeading('DESCRIPCIÓN DEL TRABAJO REALIZADO'), paragraph(visit.description, size=10),
             KeepTogether([ModularHeading('Aceptación del servicio'), paragraph(ACCEPTANCE, size=9.5), Spacer(1, 10),
                           signatures(data['responsible_name'], visit.client_representative)])]
    return story


def pdf_response(session, visit):
    output = SpooledTemporaryFile(max_size=2 * 1024 * 1024)
    try:
        build_branded_pdf(session, output, TITLE, str(ZONE), render(visit, output), modular=True, reference=visit.reference, subtitle='VISITAS TÉCNICAS')
        output.seek(0)
    except Exception:
        output.close()
        raise

    def chunks():
        try:
            while chunk := output.read(65536):
                yield chunk
        finally:
            output.close()
    name = re.sub(r'[^A-Za-z0-9._-]', '_', visit.reference)  # the prefix is configurable text: keep it out of the header as-is
    return StreamingResponse(chunks(), media_type='application/pdf', background=BackgroundTask(output.close),
                             headers={'Content-Disposition': f'attachment; filename="{name}.pdf"', 'Cache-Control': 'no-store'})
