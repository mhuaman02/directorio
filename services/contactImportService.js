const { validarIdentificacion } = require('../validators/ecuadorIdentification');

function normalizeHeader(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/\p{Mn}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function parseCsv(text) {
  const input = String(text || '').replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < input.length; i += 1) {
    const char = input[i];
    const next = input[i + 1];

    if (inQuotes) {
      if (char === '"' && next === '"') {
        field += '"';
        i += 1;
      } else if (char === '"') {
        inQuotes = false;
      } else {
        field += char;
      }
      continue;
    }

    if (char === '"') {
      inQuotes = true;
    } else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (char !== '\r') {
      field += char;
    }
  }

  if (field || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  const [headers = [], ...dataRows] = rows.filter(currentRow =>
    currentRow.some(value => String(value || '').trim())
  );

  const normalizedHeaders = headers.map(normalizeHeader);

  return dataRows.map((values, index) => {
    const record = { rowNumber: index + 2 };

    normalizedHeaders.forEach((header, headerIndex) => {
      if (!header) return;
      record[header] = (values[headerIndex] || '').trim();
    });

    return record;
  });
}

function first(record, names) {
  for (const name of names) {
    const value = record[normalizeHeader(name)];
    if (value) return value.trim();
  }

  return '';
}

function normalizeContactType(value) {
  const normalized = normalizeHeader(value);
  return ['empresa', 'company', 'organizacion', 'organization'].includes(normalized)
    ? 'company'
    : 'person';
}

function splitName(fullName) {
  const parts = fullName.trim().split(/\s+/);

  if (parts.length <= 1) {
    return { first_name: fullName.trim(), last_name: '' };
  }

  return {
    first_name: parts.slice(0, -1).join(' '),
    last_name: parts[parts.length - 1],
  };
}

function buildContactFromRow(record, source) {
  const isGoogle = source === 'google'
    || Boolean(record.name || record.givenname || record.familyname || record.organization1name);
  const contact_type = isGoogle
    ? googleContactType(record)
    : normalizeContactType(first(record, ['tipo', 'type', 'contact_type']));

  const googleFullName = first(record, ['Name', 'Full Name', 'Nombre']);
  const firstName = first(record, ['nombres', 'first_name', 'Given Name', 'First Name']);
  const lastName = first(record, ['apellidos', 'last_name', 'Family Name', 'Last Name']);
  const businessName = first(record, [
    'razon_social',
    'business_name',
    'Organization 1 - Name',
    'Company',
    'Empresa',
  ]);
  const splitGoogleName = googleFullName && (!firstName || !lastName)
    ? splitName(googleFullName)
    : null;

  const contact = {
    contact_type,
    first_name: contact_type === 'person' ? (firstName || splitGoogleName?.first_name || '') : '',
    last_name: contact_type === 'person' ? (lastName || splitGoogleName?.last_name || '') : '',
    business_name: contact_type === 'company' ? (businessName || googleFullName) : '',
    identification_number: first(record, [
      'identificacion',
      'identification_number',
      'cedula',
      'ruc',
      'documento',
    ]),
    phone: first(record, ['telefono', 'phone', 'Phone 1 - Value', 'Mobile Phone']),
    email: first(record, ['email', 'correo', 'E-mail 1 - Value', 'E-mail Address']),
    address: first(record, ['direccion', 'address', 'Address 1 - Formatted', 'Home Address']),
  };

  contact.name = contact.contact_type === 'company'
    ? contact.business_name
    : [contact.first_name, contact.last_name].filter(Boolean).join(' ');

  return contact;
}

function googleContactType(record) {
  const fullName = first(record, ['Name', 'Full Name', 'Nombre']);
  const givenName = first(record, ['Given Name', 'First Name']);
  const familyName = first(record, ['Family Name', 'Last Name']);
  const organization = first(record, ['Organization 1 - Name', 'Company', 'Empresa']);

  if (!fullName && !givenName && !familyName && organization) {
    return 'company';
  }

  return 'person';
}

function parseImportContacts(text, source) {
  const rows = parseCsv(text);
  const contacts = [];
  const skippedRows = [];
  const importRows = [];

  rows.forEach((record) => {
    const contact = buildContactFromRow(record, source);
    const importRow = {
      rowNumber: record.rowNumber,
      contact,
    };

    if (!contact.name) {
      importRow.canImport = false;
      importRow.status = 'invalid';
      importRow.statusLabel = 'No se importara';
      importRow.reason = 'Falta el nombre del contacto.';
      importRows.push(importRow);
      skippedRows.push({ rowNumber: record.rowNumber, reason: 'sin nombre' });
      return;
    }

    if (
      contact.identification_number
      && !validarIdentificacion(contact.contact_type, contact.identification_number)
    ) {
      importRow.canImport = false;
      importRow.status = 'invalid';
      importRow.statusLabel = 'No se importara';
      importRow.reason = 'La identificacion no es valida.';
      importRows.push(importRow);
      skippedRows.push({ rowNumber: record.rowNumber, reason: 'identificacion invalida' });
      return;
    }

    importRow.canImport = true;

    if (!contact.identification_number) {
      importRow.status = 'warning';
      importRow.statusLabel = 'Advertencia';
      importRow.reason = 'No hay identificacion en el archivo. Se importara sin ese dato.';
    } else {
      importRow.status = 'valid';
      importRow.statusLabel = 'Listo';
      importRow.reason = 'Se importara al confirmar.';
    }

    importRows.push(importRow);
    contacts.push(contact);
  });

  return {
    totalRows: rows.length,
    contacts,
    skippedRows,
    importRows,
  };
}

module.exports = {
  parseCsv,
  parseImportContacts,
};
