/**************************************************
 * CONFIGURACIÓN
 **************************************************/
const ODOO_WEBHOOK_URL = 'https://proxy-facebook.valinorclubresort.com/webhook.php';
const ODOO_TOKEN = 'nX76kxP3prKYThvxyNLV';
const MAX_ROWS_PER_RUN = 10;

const SHEETS_CONFIG = [
 { name: 'FRU-001' },
 { name: 'VAL-001' },
 { name: 'VAL-002' },
 { name: 'TXO-001' },
 { name: 'ALM-Sorteo12dic'},
 { name: 'ALM-001 Liquid'},
 { name: 'CE-001'},
 { name: 'FRU-002'},
 { name: 'Leads ORG'},
 { name: 'FRU-003'},
 { name: 'FRU-004'},
 { name: 'Sorteo12dic v2.0'},
 { name: 'Sorteo 14Feb'}
];

/**************************************************
 * FUNCIÓN PRINCIPAL
 **************************************************/
function syncLeadsToOdoo() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  SHEETS_CONFIG.forEach(cfg => {
    const sheet = ss.getSheetByName(cfg.name);
    if (!sheet) return;
    processSheet(sheet);
  });
}

/**************************************************
 * PROCESAR UNA PESTAÑA
 **************************************************/
function processSheet(sheet) {
  const dataRange = sheet.getDataRange();
  const values = dataRange.getValues();
  if (values.length < 2) return;

  let headers = values[0];

  const trackingIdx = ensureTrackingColumns(sheet, headers);
  headers = sheet.getDataRange().getValues()[0];

  const idxTrack = {
    odoo_synced: trackingIdx.odoo_synced,
    odoo_contact_id: trackingIdx.odoo_contact_id,
    odoo_lead_id: trackingIdx.odoo_lead_id,
    odoo_action: trackingIdx.odoo_action,
    odoo_sync_date: trackingIdx.odoo_sync_date,
  };

  const leadsPayload = [];
  const rowMap = {};

  const createdIdx = headers.indexOf('created_time');

  for (let r = 1; r < values.length && leadsPayload.length < MAX_ROWS_PER_RUN; r++) {
    const row = values[r];

    const syncedValue = row[idxTrack.odoo_synced];
    if (syncedValue && String(syncedValue).trim() !== '') {
      continue;
    }

    const rowObj = {};
    headers.forEach((h, i) => {
      rowObj[h] = row[i];
    });

    const normalized = buildNormalizedLeadFromRow(rowObj);

    const hasIdentifier =
      (normalized.reference && normalized.reference !== '') ||
      (normalized.email && normalized.email !== '') ||
      (normalized.phone && normalized.phone !== '');

    if (!hasIdentifier) {
      continue;
    }

    let created_time = '';
    if (createdIdx !== -1) {
      const raw = row[createdIdx];
      created_time = raw instanceof Date ? raw.toISOString() : String(raw || '');
    }

    normalized.row_id = r + 1;
    normalized.sheet_name = sheet.getName();
    normalized.created_time = created_time;
    normalized.facebook_lead_id = normalized.reference || '';

    leadsPayload.push(normalized);
    rowMap[normalized.row_id] = r;
  }

  if (!leadsPayload.length) return;

  let response;
  try {
    response = UrlFetchApp.fetch(ODOO_WEBHOOK_URL, {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify({
        token: ODOO_TOKEN,
        leads: leadsPayload,
      }),
      muteHttpExceptions: true,
    });
  } catch (e) {
    Logger.log('Error llamando al webhook: ' + e);
    return;
  }

  const statusCode = response.getResponseCode();
  
  if (statusCode < 200 || statusCode >= 300) {
    Logger.log('ERROR HTTP: ' + statusCode + ' - ' + response.getContentText());
    return;
  }

  let result;
  try {
    result = JSON.parse(response.getContentText());
  } catch (e) {
    Logger.log('ERROR parseando JSON: ' + e);
    return;
  }

  if (!result || !result.results) {
    Logger.log('ERROR - Respuesta inesperada: ' + response.getContentText());
    return;
  }

  const rowsToWrite = sheet
    .getRange(2, 1, values.length - 1, headers.length)
    .getValues();

  result.results.forEach(res => {
    const rowId = res.row_id;
    const rowIndex = rowMap[rowId];
    if (rowIndex == null) return;

    const localRow = rowsToWrite[rowIndex - 1];

    if (res.status === 'ok') {
      Logger.log('✓ Fila ' + rowId + ' sincronizada: Lead ID=' + (res.lead_id || 'N/A') + ', Contact ID=' + (res.contact_id || 'N/A') + ', Action=' + (res.action || 'N/A'));
      localRow[idxTrack.odoo_synced] = 'OK';
      if (idxTrack.odoo_contact_id !== null) {
        localRow[idxTrack.odoo_contact_id] = res.contact_id || '';
      }
      if (idxTrack.odoo_lead_id !== null) {
        localRow[idxTrack.odoo_lead_id] = res.lead_id || '';
      }
      if (idxTrack.odoo_action !== null) {
        const action = res.action || '';
        if (action === 'created') {
          localRow[idxTrack.odoo_action] = 'CREATED';
        } else if (action === 'updated_by_lead_id' || action === 'matched_triplet') {
          localRow[idxTrack.odoo_action] = 'UPDATED';
        } else {
          localRow[idxTrack.odoo_action] = action.toUpperCase();
        }
      }
      if (idxTrack.odoo_sync_date !== null) {
        localRow[idxTrack.odoo_sync_date] = new Date();
      }
    } else {
      Logger.log('ERROR fila ' + rowId + ': ' + (res.message || 'Error desconocido'));
      localRow[idxTrack.odoo_synced] = 'ERROR: ' + (res.message || 'Error desconocido');
      if (idxTrack.odoo_action !== null) {
        localRow[idxTrack.odoo_action] = '';
      }
    }

    rowsToWrite[rowIndex - 1] = localRow;
  });

  sheet.getRange(2, 1, rowsToWrite.length, headers.length).setValues(rowsToWrite);
}

/**************************************************
 * ASEGURAR COLUMNAS DE TRACKING
 **************************************************/
function ensureTrackingColumns(sheet, headers) {
  const needed = ['odoo_synced', 'odoo_contact_id', 'odoo_lead_id', 'odoo_action', 'odoo_sync_date'];
  const trackingIdx = {
    odoo_synced: null,
    odoo_contact_id: null,
    odoo_lead_id: null,
    odoo_action: null,
    odoo_sync_date: null,
  };

  let currentHeaders = headers;

  needed.forEach(name => {
    let idx = currentHeaders.indexOf(name);
    if (idx === -1) {
      idx = currentHeaders.length;
      sheet.getRange(1, idx + 1).setValue(name);
      currentHeaders = sheet.getDataRange().getValues()[0];
    }
    trackingIdx[name] = idx;
  });

  return trackingIdx;
}

/**************************************************
 * HELPERS DE NORMALIZACIÓN
 **************************************************/
const peruvianPrefix = false;

function normalizeKey_(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[_-]/g, ' ')
    .replace(/[^a-z0-9 ]/g, '')
    .replace(/\s+/g, '');
}

function buildRowIndex_(obj) {
  const idx = {};
  for (var k in obj) {
    if (!Object.prototype.hasOwnProperty.call(obj, k)) continue;
    idx[normalizeKey_(k)] = obj[k];
  }
  return idx;
}

function findValueIdx_(rowIdx, synonyms) {
  for (var i = 0; i < synonyms.length; i++) {
    var syn = synonyms[i];
    var nk = normalizeKey_(syn);
    if (Object.prototype.hasOwnProperty.call(rowIdx, nk)) {
      var val = rowIdx[nk];
      if (val != null && String(val).trim() !== '') return String(val).trim();
    }
  }
  return null;
}

function normalizePhone_(value) {
  if (!value) return '';
  var phone = String(value).replace(/[^\d+]/g, '').trim();
  if (phone.startsWith('00')) phone = '+' + phone.slice(2);
  if (peruvianPrefix && !phone.startsWith('+') && /^\d{9}$/.test(phone)) phone = '+51' + phone;
  return phone || '';
}

function sanitizeCSV_(v) {
  if (v == null) return '';
  return String(v)
    .replace(/[\r\n\t]/g, ' ')
    .replace(/,/g, ' ')
    .replace(/"/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalize_(v) {
  if (v == null) return '';
  return String(v)
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function mapPlatform_(p) {
  var s = String(p || '').toLowerCase();
  if (['fb', 'facebook', 'meta'].indexOf(s) !== -1) return 'facebook';
  if (['ig', 'instagram'].indexOf(s) !== -1) return 'instagram';
  if (s === 'tiktok') return 'tiktok';
  return s || '';
}

function parseBool_(v) {
  if (typeof v === 'boolean') return v;
  var s = String(v || '').trim().toLowerCase();
  return ['true', '1', 'yes', 'si', 'sí'].indexOf(s) !== -1;
}

const STATE_NAME_BY_KEY = {
  'AMAZONAS':'Amazonas',
  'ANCASH':'Áncash',
  'APURIMAC':'Apurímac',
  'AREQUIPA':'Arequipa',
  'AYACUCHO':'Ayacucho',
  'CAJAMARCA':'Cajamarca',
  'CALLAO':'Callao',
  'CUSCO':'Cusco',
  'HUANCAVELICA':'Huancavelica',
  'HUANUCO':'Huánuco',
  'ICA':'Ica',
  'JUNIN':'Junín',
  'LA LIBERTAD':'La Libertad',
  'LAMBAYEQUE':'Lambayeque',
  'LIMA':'Lima',
  'LORETO':'Loreto',
  'MADRE DE DIOS':'Madre de Dios',
  'MOQUEGUA':'Moquegua',
  'PASCO':'Pasco',
  'PIURA':'Piura',
  'PUNO':'Puno',
  'SAN MARTIN':'San Martín',
  'TACNA':'Tacna',
  'TUMBES':'Tumbes',
  'UCAYALI':'Ucayali'
};

const STATE_ALIASES = {
  'CUZCO':'CUSCO',
  'LIMA METROPOLITANA':'LIMA',
  'SAN MARTIN':'SAN MARTIN'
};

function normDept_(s) {
  return (s || '')
    .toString()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9 ]/g,' ')
    .replace(/\s+/g,' ')
    .trim();
}

function stateNameFromCity_(cityRaw) {
  var key = normDept_(cityRaw);
  key = key.replace(/\bPERU\b/g,'').trim();
  if (STATE_ALIASES[key]) key = STATE_ALIASES[key];
  return STATE_NAME_BY_KEY[key] || 'Arequipa';
}

const fieldMap_ = {
  first:       ['first name','nombre','nombres','first_name','firstname'],
  last:        ['last_name','apellidos','apellido','last name','lastname'],
  full_name:   ['full_name','fullname','name','nombre completo','nombre_completo'],

  company:     ['related company','company','empresa','compañia','compania','organization','organización'],
  email:       ['email','correo','mail','correo_electrónico','correo electronico'],
  phone:       ['phone','telefono','tel','móvil','mobile','celular','número_de_teléfono','numero_de_telefono','phone_number', 'número_de_celular:', 'whatsapp_number', 'número_de_teléfono','numero_de_celular:'],
  whatsapp:    ['whatsapp','wa','número_de_whatsapp','numero_de_whatsapp'],

  street:  ['street','direccion','dirección','address','line1'],
  street2: ['street2','direccion2','dirección2','address2','line2'],
  city:    ['city','ciudad'],
  state:   ['state','estado','region','región'],
  zip:     ['zip','postal_code','codigo postal','código postal','postal code'],
  country: ['country','pais','país'],

  opp_title: ['subject','asunto','title','título','titulo','opportunity','oportunidad','lead','lead name','nombre de oportunidad'],
  notes:     ['notes','nota','observaciones','comment','comments','mensaje','consulta','message','descripcion','descripción'],
  tags:      ['tags','etiquetas'],

  utm_campaign: ['utm_campaign','utm campaign','campaign','campaña','campaign name','utm name','campana','campaign_name'],
  utm_source:   ['utm_source','utm source','source','origen','fuente','canal'],
  utm_medium:   ['utm_medium','utm medium','medium','medio'],

  ads_campaign: ['ad campaign','ads campaign','campaign (ads)','nombre campaña ads','nombre de campaña ads','campaign_name','campaign name (ads)'],
  adset_name:   ['ad set','adset','ad set name','conjunto de anuncios','conjunto','conjunto anuncios','adset_name'],
  ad_name:      ['ad name','adname','nombre del ads','nombre del anuncio','nombre_del_ads','ad_name'],
  ad_type:      ['ad type','tipo del ads','tipo de anuncio','tipo_del_ads','formato'],

  formulario:     ['formulario','form','form name','form_name','nombre del formulario','formname'],
  pases_full_day: ['pases full day','full day','pases','pase full day','entradas full day'],
  platform:     ['platform','plataforma'],
  is_organic:   ['is_organic','organic','es_organico'],

  reference: ['reference','ref','id','lead_id','external_id']
};

function normForProject_(s) {
  return (s || '')
    .toString()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[\[\]\(\)\-_/]+/g, ' ')
    .replace(/[^A-Z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function alias_(aliasText) {
  const core = aliasText.replace(/[\[\]\(\)\-_/]/g, '');
  return new RegExp('(^|[\\s\\[\\(\\-_/])' + core + '([\\s\\)\\-_/]|$)');
}

const PROJECT_PATTERNS_ = [
  {
    name: 'TEXAO',
    aliases: ['TEXAO','TXO','TXAO','TEXO','PROYECTO TEXAO']
  },
  {
    name: 'COSTA ENCANTO',
    aliases: ['COSTA ENCANTO','COSTAENCANTO','CCE','COSTA']
  },
  {
    name: 'FRUTALES',
    aliases: ['FRUTALES','FRUTAL','FRU']
  },
  {
    name: 'VALINOR',
    aliases: ['VALINOR','VALI']
  }
].map(function(p) {
  return { name: p.name, patterns: p.aliases.map(alias_) };
});

function detectProject_(campaignName, fallbackCampaign) {
  const base = normForProject_(campaignName || fallbackCampaign || '');
  if (!base) return '';
  let best = { name: '', score: 0 };
  PROJECT_PATTERNS_.forEach(function(proj) {
    let score = 0;
    proj.patterns.forEach(function(rx) {
      if (rx.test(' ' + base + ' ')) score += 1;
    });
    if (score > best.score) best = { name: proj.name, score: score };
  });
  return best.score > 0 ? best.name : '';
}

/**************************************************
 * NORMALIZACIÓN DE UNA FILA
 **************************************************/
function buildNormalizedLeadFromRow(rowObj) {
  const rowIdx = buildRowIndex_(rowObj || {});

  const firstName = findValueIdx_(rowIdx, fieldMap_.first) || '';
  const lastName  = findValueIdx_(rowIdx, fieldMap_.last) || '';
  const fullName  = findValueIdx_(rowIdx, fieldMap_.full_name) || '';

  let contactName = 'Sin nombre';
  if (firstName || lastName) {
    contactName = [firstName, lastName].filter(Boolean).join(' ');
  } else if (fullName) {
    contactName = fullName;
  }

  const emailRaw = findValueIdx_(rowIdx, fieldMap_.email);
  const email    = emailRaw ? emailRaw.toLowerCase() : '';

  const phone    = normalizePhone_(findValueIdx_(rowIdx, fieldMap_.phone));
  const whatsapp = normalizePhone_(findValueIdx_(rowIdx, fieldMap_.whatsapp));
  const phoneOut = phone || whatsapp || '';

  const cityRaw   = findValueIdx_(rowIdx, fieldMap_.city) || '';
  const stateName = stateNameFromCity_(cityRaw);
  const city      = cityRaw;
  const zip       = findValueIdx_(rowIdx, fieldMap_.zip) || '';
  const countryIn = findValueIdx_(rowIdx, fieldMap_.country) || '';
  const country   = countryIn ? countryIn : 'Perú';

  const oppTitleRaw = findValueIdx_(rowIdx, fieldMap_.opp_title);
  const campaignNameExact = findValueIdx_(rowIdx, ['campaign_name','campaign name','campaing_name']);
  const oppTitle = campaignNameExact || oppTitleRaw || (
    contactName && contactName !== 'Sin nombre'
      ? 'Oportunidad - ' + contactName
      : 'Oportunidad sin título'
  );

  let utm_campaign = findValueIdx_(rowIdx, fieldMap_.utm_campaign) || '';
  let utm_source   = findValueIdx_(rowIdx, fieldMap_.utm_source)   || '';
  let utm_medium   = findValueIdx_(rowIdx, fieldMap_.utm_medium)   || '';

  const platform     = mapPlatform_(findValueIdx_(rowIdx, fieldMap_.platform));
  const isOrganic    = parseBool_(findValueIdx_(rowIdx, fieldMap_.is_organic));
  const ads_campaign = findValueIdx_(rowIdx, fieldMap_.ads_campaign) || utm_campaign || '';
  const adset_name   = findValueIdx_(rowIdx, fieldMap_.adset_name)   || '';
  const ad_name      = findValueIdx_(rowIdx, fieldMap_.ad_name)      || '';
  const ad_type      = findValueIdx_(rowIdx, fieldMap_.ad_type)      || '';

  if (!utm_source && platform) utm_source = platform;
  if (!utm_medium) utm_medium = platform ? (isOrganic ? 'social' : 'paid_social') : utm_medium;
  if (!utm_campaign && ads_campaign) utm_campaign = ads_campaign;

  const formulario     = findValueIdx_(rowIdx, fieldMap_.formulario) || '';
  const pases_full_day = findValueIdx_(rowIdx, fieldMap_.pases_full_day) || '';
  const reference      = findValueIdx_(rowIdx, fieldMap_.reference) || '';

  const projectName = detectProject_(campaignNameExact || ads_campaign || utm_campaign, oppTitle);

  // Construir meta_info solo con campos que comienzan con "¿"
  const metaFields = [];
  
  // Función para limpiar valores sin romper emojis ni caracteres especiales
  function cleanValue_(v) {
    if (v == null) return '';
    return String(v)
      .replace(/[\r\n\t]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }
  
  // Agregar solo campos que comiencen con "¿" (preguntas de formularios)
  for (var key in rowObj) {
    if (!Object.prototype.hasOwnProperty.call(rowObj, key)) continue;
    const val = rowObj[key];
    if (!val || String(val).trim() === '') continue;
    
    // Buscar el carácter inicial del key
    const keyStr = String(key);
    
    // Verificar si comienza con "¿" (puede estar como ¿ o Â¿ por encoding)
    if (keyStr.startsWith('¿') || keyStr.startsWith('Â¿')) {
      const cleanKey = cleanValue_(key);
      const cleanVal = cleanValue_(val);
      metaFields.push(cleanKey + ':' + cleanVal);
    }
  }
  
  const meta_info = metaFields.join('|');

  return {
    contacto: normalize_(contactName),
    email: normalize_(email),
    phone: sanitizeCSV_(phoneOut),
    
    utm_campaign: normalize_(utm_campaign),
    source: normalize_(utm_source),
    medium: normalize_(utm_medium),
    
    ads_campaign: normalize_(ads_campaign),
    
    formulario: normalize_(formulario),
    pases_full_day: sanitizeCSV_(pases_full_day),
    proyecto: sanitizeCSV_(projectName),
    
    reference: sanitizeCSV_(reference),
    meta_info: meta_info
  };
}
