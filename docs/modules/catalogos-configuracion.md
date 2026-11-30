# Ficha Técnica: Catálogos y Configuración

## Responsabilidad del módulo
- **Qué gestiona:** El mantenimiento centralizado de los catálogos maestros operativos del sistema y la configuración técnica de esquemas de numeración secuencial para los documentos y registros de la plataforma.
- **Funcionalidades existentes:**
  - Administración completa (alta, modificación y activación/desactivación lógica) de tablas maestras operativas.
  - Mecanismos de creación rápida en contexto (`QuickCatalogCreate`) desde selectores de formularios operativos.
  - Configuración de numeraciones secuenciales independientes: prefijo, separador, longitud mínima de relleno con ceros (`padding`), siguiente número correlativo y vista previa inmediata.
  - Cuatro dominios con numeración propia: Tickets de Clientes, Tickets Internos, Activaciones y Control de Cambios.
- **Qué no le corresponde:** No permite crear estados operativos nuevos por interfaz (los estados son constantes fijas por código de aplicación) ni admite la eliminación destructiva de registros que cuenten con historial asociado.

## Reglas de negocio críticas
- **Preservación estricta por desactivación lógica:**
  - La eliminación física (`DELETE`) solo se admite para registros que nunca han sido vinculados a una operación.
  - Si un registro de catálogo posee referencias históricas en tickets, cambios u operaciones, debe desactivarse (`active=false`).
  - Un elemento desactivado no aparece en listas desplegables para nuevos registros, pero se conserva intacto en los formularios y reportes históricos.
- **Control de unicidad textual:**
  - Las validaciones aplican normalización estricta (`lower(trim(name))`) para evitar duplicados accidentales (ej. «NOC Central» vs «noc central»).
- **Bloqueo transaccional contra colisiones de numeración:**
  - Cada asignación de un nuevo código correlativo toma un bloqueo exclusivo de fila en PostgreSQL (`SELECT ... FOR UPDATE`).
  - Esto garantiza que dos operaciones concurrentes jamás reciban el mismo número secuencial ni se generen condiciones de carrera.
- **Inocuidad matemática de la vista previa:**
  - La vista previa de numeración en formularios o en la configuración es solo una proyección formateada en memoria; jamás consume, avanza ni reserva números en la secuencia real de base de datos.
- **Inmutabilidad retrospectiva de esquemas:**
  - Modificar el prefijo, separador o longitud de una numeración solo aplica a los registros futuros; los registros creados previamente conservan intacto su código histórico.

## Arquitectura y dependencias
- **Componentes backend:** Endpoints en `src/ticketyn/api/` (`crud.py`, `settings.py`, `ticket_numbers.py`, rutas especializadas por catálogo), esquemas en `src/ticketyn/schemas/`.
- **Distribución de modelos por catálogo:**
  - Sectores: `src/ticketyn/models/sector.py`
  - Nodos: `src/ticketyn/models/node.py`
  - Departamentos: `src/ticketyn/models/department.py`
  - Puestos: `src/ticketyn/models/position.py`
  - Responsables: `src/ticketyn/models/responsible.py`
  - Tipos de Incidencia de Clientes: `src/ticketyn/models/incident_type.py`
  - Tipos de Incidencia Interna y Proveedores: `src/ticketyn/models/internal_ticket.py`
  - Motivos de Escalamiento: `src/ticketyn/models/escalation.py`
  - Tipos de Servicio y Modelos CPE: `src/ticketyn/models/service_type.py` y `cpe_model.py`
  - Motivos de Baja: `src/ticketyn/models/fms.py`
  - Tipos de Cambio y Tipos de Finalización: `src/ticketyn/models/change.py`
  - Configuraciones de numeración: `ticket_number_config.py`, `internal_ticket.py`, `fms.py` y `change.py`
- **Navegación:** Catálogos y Configuración comparten `SideNavLayout`: navegación lateral agrupada (arriba en pantallas angostas) y una sola sección visible a la vez. Configuración incluye «Filtros de recepción» (`incoming_mail.manage`, `GET/PATCH /api/incoming-mail/filters`).
- **Componentes frontend:** Vistas en `frontend/src/pages/` (`Catalogs.tsx`, `Settings.tsx`), componentes en `frontend/src/components/` (`CatalogAdmin.tsx`, `QuickCatalogCreate.tsx`).
- **Dependencias:** Requerido transversalmente por todos los módulos operativos de la plataforma.
- **Referencias:** Consultar `docs/SYSTEM_MAP.md` para la lista completa de archivos.

## Contratos y seguridad
- **Endpoints clave:** `GET/POST/PUT/DELETE /api/{catalogo}`, `GET/PUT /api/settings/{tipo}-numbers`, `POST /api/settings/{tipo}-numbers/preview`.
- **Permisos requeridos:** `catalogs.{catalogo}.view`, `catalogs.{catalogo}.create`, `catalogs.{catalogo}.edit`, `catalogs.{catalogo}.lookup`, `settings.{tipo}_number.view`, `settings.{tipo}_number.edit`, `context.{recurso}.create`.
- **Restricción de acceso:** Los roles Operador y Auditor solo reciben permisos de lectura para selectores (`lookup`) y creación rápida contextual (`context.*.create`). La administración global de catálogos y ajustes de numeración está reservada para Administradores y Superadministradores.

## Validaciones
- **Pruebas backend:**
  ```bash
  .venv/bin/pytest tests/test_catalog_api.py tests/test_catalog_deletion.py tests/test_positions.py tests/test_nodes_responsibles.py -q
  ```
- **Pruebas frontend:**
  ```bash
  npm test -- frontend/src/pages/Catalogs.test.tsx frontend/src/pages/Settings.test.tsx
  ```
- **Consideraciones para evitar regresiones:**
  - Comprobar que el borrado de elementos en uso sea rechazado con HTTP 400/409.
  - Asegurar que la generación de números consecutivos concurrentes mantenga la secuencia estricta sin duplicados.

## Mantenimiento
Este documento debe actualizarse ante cualquier incorporación de nuevos catálogos maestros, cambios en las reglas de unicidad o ampliación de parámetros en la numeración.

## Nomenclaturas de puertos de distribución

- Administración → Catálogos → Nomenclaturas de puertos, mediante `PortNomenclatureAdmin.tsx` y `/api/port-nomenclatures`. Nombre, prefijo literal, formatos N, X/Y, X/Y/Z y W/X/Y/Z, además del estado.
- El prefijo es único sin distinguir mayúsculas. Un registro activo exige formatos; prefijos referenciados y registros referenciados no se cambian/eliminan físicamente. Desactivar conserva puertos y asociaciones.
- Excepción de lectura al catálogo general: Auditor tiene `catalogs.port_nomenclatures.view`. Admin/Superadmin administran; Operador solo lookup y creación de puertos con su permiso operativo existente. No se conceden mutaciones de catálogo por permisos operativos.
- Backend: `src/ticketyn/api/port_nomenclatures.py`, `src/ticketyn/models/distribution.py`, `src/ticketyn/schemas/port_nomenclature.py`. Ver [contratos y pruebas](../port-nomenclatures-v0.8.0.md).


## Plantillas de equipos de distribución

- Administración → Catálogos → Plantillas de equipos, `DeviceTemplateAdmin.tsx` y `/api/distribution-device-templates`; nombre/modelo, fabricante informativo opcional, descripción, estado y grupos que referencian exclusivamente nomenclaturas existentes.
- Máximo 16 grupos y 256 puertos por plantilla; formatos y generación compartidos con los puertos existentes. Vista previa en backend, colisiones entre grupos rechazadas y referencias inactivas preservadas pero bloqueadas para nuevos equipos.
- `DeviceTemplateChoice.tsx` integra creación manual o desde plantilla en el modal de equipos y el alta rápida desde Circuitos. POST `/api/distribution-devices` admite `template_id`/`template_token`: equipo, puertos y bitácora se confirman en una sola transacción. No sincroniza equipos anteriores ni altera FMS.
- Permisos `catalogs.distribution_device_templates.{view,lookup,create,edit}`; Admin/Superadmin administran, los creadores de equipos pueden aplicar definiciones mediante lectura contextual sin administrar catálogos.
- Migración aditiva `0039_device_templates` → `0038_port_classification`; ver [contratos, límites y pruebas](../distribution-device-templates.md). Backend en `api/device_templates.py`, modelos en `models/distribution.py`, esquemas en `schemas/device_template.py`.

## Catálogo de puestos: «Escala a»

- **Configuración opcional:** Cada puesto puede definir cero, uno o varios puestos destino a los que se recomienda escalar.
- **Modalidades de tiempo:**
  - `GENERAL` (predeterminado): Un único umbral en minutos aplicable simultáneamente a todos los destinos configurados (`general_escalation_time_minutes`).
  - `INDIVIDUAL`: Cada puesto destino define su propio umbral en minutos (`PositionEscalationDestination.time_minutes`).
- **Validaciones e invariantes:**
  - Tiempos en minutos enteros positivos (>= 1).
  - Prohibido auto-escalamiento (`target_position_id != position_id`).
  - Detección de ciclos mediante análisis de alcanzabilidad (BFS): no se permiten configuraciones que generen dependencias circulares entre puestos.
  - Destinos inactivos rechazados para nuevas configuraciones; referencias existentes preservadas.
  - La desactivación lógica de un puesto o la modificación de destinos no altera asignaciones históricas ni tickets anteriores.
- **Persistencia:** Tabla `position_escalation_destinations` con clave foránea a `positions` (cascada de eliminación en relación de configuración) y campos `escalation_mode`, `general_escalation_time_minutes` en `positions`. Migración `0040_escalation_recommend_ack`.

## Branding de documentos

- Administración → Configuración → Identidad → «Branding de documentos» (`BrandingSettings.tsx`). Nombre de la empresa (opcional, hasta 80 caracteres) y logotipo (subir, reemplazar, eliminar). Configuración global por instalación, sin multiempresa.
- API: `GET`/`PATCH /api/settings/branding`, `PUT`/`DELETE`/`GET /api/settings/branding/logo` (`src/ticketyn/api/branding.py`). El logo viaja en base64 dentro de JSON (sin `multipart`) y la vista previa lo baja con `fetch` autenticado, porque la sesión usa cabecera `Authorization` y no cookie.
- Validación solo en backend: PNG o JPG reales (se comprueba con Pillow, no el `content-type`), máximo 512 KB, entre 16 y 2000 px por lado (las dimensiones se leen de la cabecera antes de decodificar, contra bombas de descompresión). Se normaliza a PNG; esto descarta metadatos y bytes añadidos. SVG y GIF se rechazan.
- Persistencia: tabla `branding_config` (fila única `id = 1`, migración `0048_branding`) con el logo en `bytea`. Va en el `pg_dump` de `backup.sh` y no depende del release (`/opt/ticketyn/releases`), por lo que sobrevive a actualizaciones y restauraciones.
- Permisos `settings.branding.{view,edit}`: solo Superadministrador y Administrador por defecto; el resto de roles, incluidos Operador y Auditor, no los reciben.
- Aplicación: `ticketyn.branding.load(session)` devuelve `None` si no hay nombre ni logo, y entonces PDF y correos conservan exactamente el diseño anterior. Con branding, el nombre y el logo se añaden al encabezado, Ticketyn sigue visible y el pie dice «Generado con Ticketyn».
  - PDF: `documents.build_branded_pdf(session, …)` pasa `branding` a `NumberedCanvas`/`ModularCanvas` (`company_mark`). Los generadores que antes llamaban `build_pdf` ahora llaman `build_branded_pdf`.
  - Correo: `render_html(..., branding=)` pone el logo como `cid:ticketyn-company-logo` y el nombre como texto (`alt` y texto visible si el cliente bloquea imágenes). `build_message(..., logo=)` lo adjunta como parte `multipart/related` inline, no como imagen externa.
- Pruebas: `tests/test_branding.py`, `frontend/src/components/BrandingSettings.test.tsx`.

## Numeración de visitas técnicas

Sección «Visitas técnicas» en Configuración (`frontend/src/components/TechnicalVisitNumbering.tsx`, `GET|PATCH /api/settings/technical-visit-number`, permisos `settings.technical_visit_number.view|edit`). A diferencia de las demás numeraciones, la referencia lleva el año (`{prefijo}{separador}{año}{separador}{correlativo}`, p. ej. `VT-2026-001`) y el correlativo se reinicia solo al número inicial cada año; no se edita el «próximo número» directamente: un número inicial mayor adelanta el correlativo del año en curso y nunca retrocede. Cambiar prefijo, separador o dígitos no reescribe referencias existentes.
