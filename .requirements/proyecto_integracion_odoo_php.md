# **Documentación del Proyecto — Integración Google Sheets → PHP → Odoo (CRM I/O)**

Este documento constituye la **descripción completa, precisa y sin sobre‑ingeniería** del proyecto que se construirá. Sirve como **prompt base** para usar en Visual Studio Code, Cursor o cualquier editor con IA asistida. Aquí se detalla estrictamente:
- Qué se debe construir
- Cómo debe funcionar
- Qué reglas debe cumplir
- Qué archivos existirán
- Qué no debe hacerse (no sobre‑ingeniería, no complejidad innecesaria)

Todo el código será **simple, claro, estructurado y mantenible**, con **manejo de errores explícito**, sin inventar capas innecesarias.

---

# ✨ **Objetivo General del Proyecto**

Construir un **microservicio en PHP** que reciba datos desde Google Sheets (vía Apps Script) y sincronice contactos, campañas y oportunidades en **Odoo Online**, cumpliendo reglas estrictas de deduplicación.

El microservicio:
- Recibe un POST JSON
- Valida un token
- Procesa cada lead
- Se conecta a Odoo Online mediante JSON-RPC
- Deduplica y crea/actualiza contactos y leads
- Retorna un `results[]` detallado al Google Sheet
- Maneja errores de forma explícita
- NO usa sobre‑ingeniería (no frameworks, no capas adicionales)

---

# ✨ **Arquitectura del Proyecto**

```
Google Sheets → Apps Script → PHP Webhook → Odoo (JSON-RPC)
```

### Componentes:
1. **Apps Script**: extrae filas nuevas y envía JSON al webhook.
2. **Webhook en PHP**: valida token + procesa leads.
3. **Cliente JSON-RPC**: único archivo que maneja llamadas a Odoo.
4. **Servicio LeadSyncService**: implementa reglas de negocio.

No se utilizarán frameworks, ORM externos, routers complejos ni capas adicionales.

---

# ✨ **Reglas de Negocio (Obligatorias y Exactas)**
Estas reglas deben ejecutarse **en ese orden** y sin modificaciones.

## 1️⃣ Validación del token
Si el token no coincide, responder:
```json
{ "status": "error", "message": "invalid token" }
```
Y terminar ejecución.

## 2️⃣ Obtener datos del payload
Cada lead incluye campos como:
- contacto / email / phone
- formulario
- utm_campaign / source / medium
- ads_campaign
- proyecto
- facebook_lead_id (o reference)

## 3️⃣ Deduplicación de **Contactos (res.partner)**
Buscar contacto por este orden:
- email + phone
- email
- phone

Si encuentra → usarlo.
Si no existe → crear con:
- name
- email
- phone
- company_type = "person"

## 4️⃣ Crear/Buscar Campañas, Orígenes y Medios (UTM)
Buscar `utm.campaign`, `utm.source`, `utm.medium` por `name`.
Si no existen → crearlos.

## 5️⃣ Dedupe de Leads (crm.lead)
Orden estricto:

### ✔ Primera dedupe por `x_studio_lead_id` (ID de FB)
Si existe en Odoo un lead con el mismo ID → actualizar.

### ✔ Segunda dedupe por **TRIPLETE**:

**Buscar un lead con:**
1. `x_studio_formulario == formulario`
2. `name == campaign_name`
3. `partner_id == contacto`

Si existe → actualizar su `x_studio_lead_id`.

### ✔ Si no coincide → crear oportunidad nueva
Campos obligatorios:
- type = "opportunity"
- partner_id
- name = campaña
- email_from / phone
- campaign_id / source_id / medium_id
- Campos personalizados:
  - x_studio_campaing
  - x_studio_origen
  - x_studio_medium
  - x_studio_formulario
  - x_studio_nombre_del_ads
  - x_studio_selection_field_5n9_1j70a113o (proyecto)
  - x_studio_pases_full_day
  - x_studio_lead_id (FB)

## 6️⃣ Respuesta al Google Sheet
Siempre devolver:
```json
{
  "status": "ok",
  "results": [
    {
      "row_id": 12,
      "status": "ok",
      "action": "created | updated | matched_triplet | updated_by_lead_id",
      "lead_id": 123,
      "contact_id": 45
    }
  ]
}
```

Si hay errores:
```json
{
  "status": "error",
  "results": [...]
}
```

---

# ✨ **Restricciones del Proyecto (muy importante)**

Estas reglas aseguran que no haya sobre‑ingeniería y que todo sea estable.

### ❌ NO PERMITIDO
- No usar frameworks PHP (Laravel, Symfony)
- No usar patrones complejos (Clean Architecture, DDD)
- No generar clases innecesarias
- No generar archivos duplicados
- No separar más capas de lo que se definió
- No usar dependencias externas
- No crear endpoints adicionales
- No agregar funciones que no fueron solicitadas
- No hacer automatizaciones dentro de Odoo

### ✔ PERMITIDO
- Estructura simple
- Manejo explícito de errores
- Logging simple opcional
- JSON-RPC puro
- Respuestas claras al Google Sheet

---

# ✨ **Manejo de Errores (Reglas estrictas)**

Cada error en un lead debe resultar en:
```json
{
  "row_id": X,
  "status": "error",
  "message": "Descripción"
}
```

Errores globales del webhook:
```json
{ "status": "error", "message": "Descripción" }
```

No se debe ocultar información importante del error.

---

# ✨ **Flujo completo resumido (obligatorio)**

1. Apps Script detecta filas nuevas
2. Envía JSON al webhook
3. Webhook valida token
4. Pasa payload al LeadSyncService
5. Servicio:
   - Deduplica contacto
   - Deduplica campaña / origen / medio
   - Deduplica lead por ID FB
   - Deduplica lead por TRIPLETE
   - Crea o actualiza oportunidad
6. Devuelve `results[]` por cada fila
7. El Sheet marca la fila como "OK" o "ERROR"

---

# ✨ **Estado final del proyecto**

Una API limpia, simple y robusta que **sincroniza todo el histórico del Sheet sin duplicar información**.

Con reglas claras, sin sobre‑ingeniería, y perfectamente integrable con Odoo Online.


