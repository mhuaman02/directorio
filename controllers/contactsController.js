const { validarIdentificacion } = require('../validators/ecuadorIdentification');
const { parseImportContacts } = require('../services/contactImportService');

const contactTypes = new Set(['person', 'company']);
const avatarColors = [
  '#1f7a8c',
  '#bf4342',
  '#6a994e',
  '#7b2cbf',
  '#ca6702',
  '#005f73',
  '#9b2226',
  '#386641',
  '#3a5a40',
  '#5f0f40',
];
const compressedAvatarMimeTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);

function buildContactForm(values = {}) {
  const contactType = values.contact_type || (values.business_name ? 'company' : 'person');
  const nameParts = String(values.name || '').trim().split(/\s+/).filter(Boolean);
  const fallbackFirstName = contactType === 'person' ? (nameParts[0] || '') : '';
  const fallbackLastName = contactType === 'person' ? nameParts.slice(1).join(' ') : '';

  return {
    contact_type: contactType,
    first_name: (values.first_name || fallbackFirstName).trim(),
    last_name: (values.last_name || fallbackLastName).trim(),
    business_name: (values.business_name || (contactType === 'company' ? values.name : '') || '').trim(),
    identification_number: (values.identification_number || values.identification || '').trim(),
    phone: (values.phone || '').trim(),
    email: (values.email || '').trim(),
    address: (values.address || '').trim(),
  };
}

function withFormState(form) {
  return {
    ...form,
    isPerson: form.contact_type !== 'company',
    isCompany: form.contact_type === 'company',
  };
}

function validateContactForm(form) {
  if (!contactTypes.has(form.contact_type)) {
    return 'Selecciona un tipo de contacto válido.';
  }

  if (form.contact_type === 'person' && (!form.first_name || !form.last_name)) {
    return 'Ingresa nombres y apellidos.';
  }

  if (form.contact_type === 'company' && !form.business_name) {
    return 'Ingresa la razón social.';
  }

  if (!form.identification_number) {
    return 'Ingresa el número de identificación.';
  }

  if (!validarIdentificacion(form.contact_type, form.identification_number)) {
    return 'El número de identificación no es válido.';
  }

  return null;
}

function toContactRecord(form) {
  if (form.contact_type === 'company') {
    return {
      ...form,
      first_name: '',
      last_name: '',
      name: form.business_name,
    };
  }

  return {
    ...form,
    business_name: '',
    name: `${form.first_name} ${form.last_name}`,
  };
}

function cleanFilename(filename) {
  return String(filename || '')
    .split(/[\\/]/)
    .pop()
    .replace(/[^\w.\- ]/g, '')
    .trim()
    .slice(0, 120);
}

function avatarFromCompressedData(body = {}) {
  const dataUrl = String(body.avatar_editor_data || '');
  const match = dataUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,([a-z0-9+/=]+)$/i);

  if (!match) return null;

  const mimeType = match[1].toLowerCase();
  if (!compressedAvatarMimeTypes.has(mimeType)) return null;

  return {
    data: Buffer.from(match[2], 'base64'),
    filename: cleanFilename(body.avatar_file_name) || 'avatar.jpg',
    mimeType,
  };
}

function avatarFromRequest(req) {
  return avatarFromCompressedData(req.body) || req.avatar;
}

function withUploadedAvatar(record, avatar) {
  if (!avatar) return record;

  return {
    ...record,
    avatar_data: avatar.data,
    avatar_file_name: cleanFilename(avatar.filename),
    avatar_mime_type: avatar.mimeType,
  };
}

function hashName(name) {
  let hash = 0;

  for (const character of name || '') {
    hash = ((hash << 5) - hash) + character.codePointAt(0);
    hash |= 0;
  }

  return Math.abs(hash);
}

function initialsFromText(text) {
  const words = String(text || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  if (words.length >= 2) {
    return `${Array.from(words[0])[0]}${Array.from(words[1])[0]}`.toUpperCase();
  }

  return Array.from(words[0] || '?').slice(0, 2).join('').toUpperCase();
}

function initialsForContact(contact) {
  if (contact.contact_type === 'company') {
    return initialsFromText(contact.business_name || contact.name);
  }

  return initialsFromText(`${contact.first_name || ''} ${contact.last_name || ''}`.trim() || contact.name);
}

function withAvatar(contact) {
  if (!contact) return contact;

  return {
    ...contact,
    avatarInitials: initialsForContact(contact),
    avatarColor: avatarColors[hashName(contact.name) % avatarColors.length],
    avatarImage: contact.avatar_data && contact.avatar_mime_type
      ? `data:${contact.avatar_mime_type};base64,${Buffer.from(contact.avatar_data).toString('base64')}`
      : null,
    avatarFileName: contact.avatar_file_name || (contact.avatar_data ? 'foto-actual.jpg' : ''),
  };
}

function renderNotFound(res) {
  return res.status(404).render('error', {
    title: 'Contacto no encontrado',
    message: 'Contacto no encontrado',
  });
}

function renderImportReview(res, csvData, parsed, preview, sourceFilename) {
  return res.render('contacts/import', {
    title: 'Importar contactos',
    csvData,
    sourceFilename,
    review: {
      ...preview,
      hasImportable: preview.summary.importableCount > 0,
      rows: preview.rows.map(row => ({
        ...row,
        statusClass: `import-status-${row.status}`,
      })),
    },
  });
}

function renderImportDone(res, rows, summary) {
  return res.render('contacts/import', {
    title: 'Importar contactos',
    imported: true,
    review: {
      summary,
      hasImportable: false,
      rows: rows.map(row => ({
        ...row,
        statusClass: `import-status-${row.status}`,
      })),
    },
  });
}

function createContactsController({ contactsRepository }) {
  return {
    index(req, res) {
      const contacts = contactsRepository.listContacts().map(withAvatar);
      res.render('contacts/index', { title: 'Directorio', contacts });
    },

    search(req, res) {
      const q = (req.query.q || '').trim();
      const contacts = q
        ? contactsRepository.searchContacts(q)
        : contactsRepository.listContacts();
      res.render('contacts/search-results', { layout: false, contacts: contacts.map(withAvatar) });
    },

    new(req, res) {
      res.render('contacts/new', {
        title: 'Añadir contacto',
        form: withFormState(buildContactForm()),
      });
    },

    importForm(req, res) {
      res.render('contacts/import', { title: 'Importar contactos' });
    },

    importCsvFile(req, res) {
      if (!req.csvFile) {
        return res.status(400).render('contacts/import', {
          title: 'Importar contactos',
          error: 'Selecciona un archivo CSV para importar.',
        });
      }

      const parsed = parseImportContacts(req.csvFile.text, 'auto');
      const preview = contactsRepository.previewImportRows(parsed.importRows);

      return renderImportReview(res, req.csvFile.text, parsed, preview, req.csvFile.filename);
    },

    confirmImport(req, res) {
      const csvData = (req.body.csv_data || '').trim();

      if (!csvData) {
        return res.status(400).render('contacts/import', {
          title: 'Importar contactos',
          error: 'Primero selecciona un archivo CSV para revisar.',
        });
      }

      const parsed = parseImportContacts(csvData, 'auto');
      const preview = contactsRepository.previewImportRows(parsed.importRows);
      const contactsToImport = preview.rows
        .filter(row => row.canImport)
        .map(row => row.contact);
      const imported = contactsRepository.importContacts(contactsToImport);
      const rows = preview.rows.map((row) => {
        if (!row.canImport) return row;

        return {
          ...row,
          canImport: false,
          status: 'imported',
          statusLabel: 'Importado',
          reason: 'Contacto insertado en el directorio.',
        };
      });

      return renderImportDone(res, rows, {
        totalRows: parsed.totalRows,
        importableCount: 0,
        importedCount: imported.inserted,
        duplicateCount: preview.summary.duplicateCount + imported.skippedDuplicates,
        invalidCount: preview.summary.invalidCount,
        warningCount: preview.summary.warningCount,
      });
    },

    create(req, res) {
      const form = buildContactForm(req.body || {});
      const error = req.avatarError || validateContactForm(form);

      if (error) {
        return res.status(400).render('contacts/new', {
          title: 'Añadir contacto',
          error,
          form: withFormState(form),
        });
      }

      contactsRepository.createContact(withUploadedAvatar(toContactRecord(form), avatarFromRequest(req)));
      return res.redirect('/');
    },

    show(req, res) {
      const contact = contactsRepository.findContactById(req.params.id);

      if (!contact) {
        return renderNotFound(res);
      }

      return res.render('contacts/show', { title: contact.name, contact: withAvatar(contact) });
    },

    edit(req, res) {
      const contact = contactsRepository.findContactById(req.params.id);

      if (!contact) {
        return renderNotFound(res);
      }

      return res.render('contacts/edit', {
        title: 'Editar contacto',
        contact: withAvatar(contact),
        form: withFormState(buildContactForm(contact)),
      });
    },

    update(req, res) {
      const contact = contactsRepository.findContactById(req.params.id);

      if (!contact) {
        return renderNotFound(res);
      }

      const form = buildContactForm(req.body || {});
      const error = req.avatarError || validateContactForm(form);

      if (error) {
        return res.status(400).render('contacts/edit', {
          title: 'Editar contacto',
          contact: withAvatar(contact),
          error,
          form: withFormState(form),
        });
      }

      contactsRepository.updateContact(req.params.id, withUploadedAvatar(toContactRecord(form), avatarFromRequest(req)));
      return res.redirect(`/contacts/${req.params.id}`);
    },
  };
}

module.exports = createContactsController;
