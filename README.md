# Odoo Connector API PHP

Microservicio PHP para sincronizar leads desde Google Sheets a Odoo Online mediante JSON-RPC.

## Estructura

```
├── config/
│   └── config.php          # Configuración de Odoo y token
├── src/
│   ├── OdooClient.php      # Cliente JSON-RPC para Odoo
│   └── LeadSyncService.php # Lógica de sincronización y deduplicación
└── public/
    └── webhook.php         # Endpoint que recibe el POST
```

## Configuración

Editar `config/config.php` con tus credenciales:

```php
return [
    'odoo' => [
        'url' => 'https://tu-instancia.odoo.com',
        'db' => 'nombre-base-datos',
        'username' => 'tu-usuario',
        'password' => 'tu-password'
    ],
    'webhook_token' => 'tu-token-secreto'
];
```

## Uso

El webhook recibe un POST JSON en `public/webhook.php`:

```json
{
  "token": "tu-token-secreto",
  "leads": [
    {
      "row_id": 1,
      "contacto": "Nombre",
      "email": "email@ejemplo.com",
      "phone": "123456789",
      "utm_campaign": "Campaña",
      "source": "Facebook",
      "medium": "Social",
      "formulario": "Formulario1",
      "ads_campaign": "Anuncio1",
      "proyecto": "Proyecto1",
      "facebook_lead_id": "12345"
    }
  ]
}
```

Respuesta:

```json
{
  "status": "ok",
  "results": [
    {
      "row_id": 1,
      "status": "ok",
      "action": "created",
      "lead_id": 123,
      "contact_id": 45
    }
  ]
}
```

## Requisitos

- PHP 7.4+
- Extensión xmlrpc
- Acceso a Odoo Online
