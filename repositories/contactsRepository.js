const Fuse = require('fuse.js');

function normalize(s) {
  if (!s) return '';
  return s.normalize('NFD').replace(/\p{Mn}/gu, '').toLowerCase();
}

function normalizePhone(s) {
  return String(s || '').replace(/\D/g, '');
}

function duplicateKeys(contact) {
  const keys = [];

  if (contact.identification_number) {
    keys.push(`id:${contact.identification_number.trim()}`);
  }

  if (contact.email) {
    keys.push(`email:${contact.email.trim().toLowerCase()}`);
  }

  const phone = normalizePhone(contact.phone);
  if (phone.length >= 7) {
    keys.push(`phone:${phone}`);
  }

  if (keys.length === 0 && contact.name) {
    const name = normalize(contact.name).trim();
    const address = normalize(contact.address).trim();
    keys.push(`name:${name}:address:${address}`);
  }

  return keys;
}

function createContactsRepository(db) {
  let fuseIndex = null;

  function buildIndex() {
    const contacts = db.prepare('SELECT * FROM contacts ORDER BY name').all();
    fuseIndex = new Fuse(contacts, {
      keys: [
        { name: 'name',  getFn: c => normalize(c.name) },
        { name: 'identification_number', getFn: c => normalize(c.identification_number) },
        { name: 'first_name', getFn: c => normalize(c.first_name) },
        { name: 'last_name', getFn: c => normalize(c.last_name) },
        { name: 'business_name', getFn: c => normalize(c.business_name) },
        { name: 'phone', getFn: c => normalize(c.phone) },
        { name: 'email', getFn: c => normalize(c.email) },
        { name: 'address', getFn: c => normalize(c.address) },
      ],
      threshold: 0.4,
    });
    return fuseIndex;
  }

  const insertContact = db.prepare(`
    INSERT INTO contacts (
      contact_type,
      name,
      first_name,
      last_name,
      business_name,
      identification_number,
      phone,
      email,
      address,
      avatar_data,
      avatar_mime_type,
      avatar_file_name
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  return {
    listContacts() {
      return db.prepare('SELECT * FROM contacts ORDER BY name').all();
    },

    findContactById(id) {
      return db.prepare('SELECT * FROM contacts WHERE id = ?').get(id);
    },

    createContact({
      contact_type,
      name,
      first_name,
      last_name,
      business_name,
      identification_number,
      phone,
      email,
      address,
      avatar_data,
      avatar_mime_type,
      avatar_file_name,
    }) {
      const result = insertContact.run(
        contact_type,
        name,
        first_name || null,
        last_name || null,
        business_name || null,
        identification_number || null,
        phone || null,
        email || null,
        address || null,
        avatar_data || null,
        avatar_mime_type || null,
        avatar_file_name || null,
      );

      fuseIndex = null;
      return result.lastInsertRowid;
    },

    importContacts(contacts) {
      const existingKeys = new Set();

      this.listContacts().forEach((contact) => {
        duplicateKeys(contact).forEach(key => existingKeys.add(key));
      });

      const importBatch = db.transaction((records) => {
        const summary = {
          inserted: 0,
          skippedDuplicates: 0,
        };

        records.forEach((contact) => {
          const keys = duplicateKeys(contact);

          if (keys.some(key => existingKeys.has(key))) {
            summary.skippedDuplicates += 1;
            return;
          }

          insertContact.run(
            contact.contact_type,
            contact.name,
            contact.first_name || null,
            contact.last_name || null,
            contact.business_name || null,
            contact.identification_number || null,
            contact.phone || null,
            contact.email || null,
            contact.address || null,
            null,
            null,
            null,
          );

          summary.inserted += 1;
          keys.forEach(key => existingKeys.add(key));
        });

        return summary;
      });

      const summary = importBatch(contacts);
      fuseIndex = null;
      return summary;
    },

    previewImportRows(rows) {
      const existingKeys = new Set();
      const fileKeys = new Set();
      let importableCount = 0;
      let duplicateCount = 0;
      let invalidCount = 0;
      let warningCount = 0;

      this.listContacts().forEach((contact) => {
        duplicateKeys(contact).forEach(key => existingKeys.add(key));
      });

      const previewRows = rows.map((row) => {
        if (!row.canImport) {
          invalidCount += 1;
          return row;
        }

        const keys = duplicateKeys(row.contact);
        const isDuplicate = keys.some(key => existingKeys.has(key) || fileKeys.has(key));

        if (isDuplicate) {
          duplicateCount += 1;
          return {
            ...row,
            canImport: false,
            status: 'duplicate',
            statusLabel: 'Duplicado',
            reason: 'Ya existe en el directorio o esta repetido en el archivo.',
          };
        }

        keys.forEach(key => fileKeys.add(key));
        importableCount += 1;
        if (row.status === 'warning') {
          warningCount += 1;
        }
        return row;
      });

      return {
        rows: previewRows,
        summary: {
          totalRows: rows.length,
          importableCount,
          duplicateCount,
          invalidCount,
          warningCount,
        },
      };
    },

    searchContacts(q) {
      const normalizedQ = normalize(q);
      if (!normalizedQ) return this.listContacts();

      const fuse = fuseIndex ?? buildIndex();
      return fuse.search(normalizedQ).map(r => r.item);
    },

    updateContact(id, {
      contact_type,
      name,
      first_name,
      last_name,
      business_name,
      identification_number,
      phone,
      email,
      address,
      avatar_data,
      avatar_mime_type,
      avatar_file_name,
    }) {
      const values = [
        contact_type,
        name,
        first_name || null,
        last_name || null,
        business_name || null,
        identification_number,
        phone || null,
        email || null,
        address || null,
      ];
      const avatarSql = avatar_data
        ? `,
            avatar_data = ?,
            avatar_mime_type = ?,
            avatar_file_name = ?`
        : '';

      if (avatar_data) {
        values.push(avatar_data, avatar_mime_type, avatar_file_name || null);
      }

      values.push(id);

      const result = db.prepare(`
        UPDATE contacts
        SET contact_type = ?,
            name = ?,
            first_name = ?,
            last_name = ?,
            business_name = ?,
            identification_number = ?,
            phone = ?,
            email = ?,
            address = ?${avatarSql}
        WHERE id = ?
      `).run(...values);

      fuseIndex = null;
      return result;
    },
  };
}

module.exports = createContactsRepository;
