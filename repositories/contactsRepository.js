const Fuse = require('fuse.js');

function normalize(s) {
  if (!s) return '';
  return s.normalize('NFD').replace(/\p{Mn}/gu, '').toLowerCase();
}

function createContactsRepository(db) {
  let fuseIndex = null;

  function buildIndex() {
    const contacts = db.prepare('SELECT * FROM contacts ORDER BY name').all();
    fuseIndex = new Fuse(contacts, {
      keys: [
        { name: 'name',  getFn: c => normalize(c.name) },
        { name: 'identification', getFn: c => normalize(c.identification) },
        { name: 'phone', getFn: c => normalize(c.phone) },
        { name: 'email', getFn: c => normalize(c.email) },
      ],
      threshold: 0.4,
    });
    return fuseIndex;
  }

  function buildDisplayName(contact) {
    if (contact.contact_type === 'company') {
      return contact.business_name.trim();
    }

    if (contact.first_name && contact.last_name) {
      return `${contact.first_name.trim()} ${contact.last_name.trim()}`.trim();
    }

    return contact.name.trim();
  }

  return {
    listContacts() {
      return db.prepare('SELECT * FROM contacts ORDER BY name').all();
    },

    findContactById(id) {
      return db.prepare('SELECT * FROM contacts WHERE id = ?').get(id);
    },

    createContact({
      contact_type,
      identification,
      first_name,
      last_name,
      business_name,
      phone,
      email,
      name: legacyName,
    }) {
      const normalizedContactType = contact_type || 'person';
      const name = buildDisplayName({
        contact_type: normalizedContactType,
        first_name,
        last_name,
        business_name,
        name: legacyName,
      });
      const result = db.prepare(`
        INSERT INTO contacts (
          name,
          contact_type,
          identification,
          first_name,
          last_name,
          business_name,
          phone,
          email
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        name,
        normalizedContactType,
        identification || null,
        first_name || null,
        last_name || null,
        business_name || null,
        phone || null,
        email || null
      );

      fuseIndex = null;
      return result.lastInsertRowid;
    },

    searchContacts(q) {
      const normalizedQ = normalize(q);
      if (!normalizedQ) return this.listContacts();

      const fuse = fuseIndex ?? buildIndex();
      return fuse.search(normalizedQ).map(r => r.item);
    },

    updateContact(id, {
      contact_type,
      identification,
      first_name,
      last_name,
      business_name,
      phone,
      email,
      name: legacyName,
    }) {
      const normalizedContactType = contact_type || 'person';
      const name = buildDisplayName({
        contact_type: normalizedContactType,
        first_name,
        last_name,
        business_name,
        name: legacyName,
      });
      const result = db.prepare(`
        UPDATE contacts
        SET
          name = ?,
          contact_type = ?,
          identification = ?,
          first_name = ?,
          last_name = ?,
          business_name = ?,
          phone = ?,
          email = ?
        WHERE id = ?
      `).run(
        name,
        normalizedContactType,
        identification || null,
        first_name || null,
        last_name || null,
        business_name || null,
        phone || null,
        email || null,
        id
      );

      fuseIndex = null;
      return result;
    },
  };
}

module.exports = createContactsRepository;
