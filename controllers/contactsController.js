const { validateIdentification } = require('../validators/ecuadorIdentification');

function normalizeContactInput(body) {
  const contactType = body.contact_type === 'company' ? 'company' : 'person';

  return {
    contact_type: contactType,
    identification: (body.identification || '').replace(/\D/g, ''),
    first_name: (body.first_name || '').trim(),
    last_name: (body.last_name || '').trim(),
    business_name: (body.business_name || '').trim(),
    phone: (body.phone || '').trim(),
    email: (body.email || '').trim(),
  };
}

function validateContact(contact) {
  const errors = [];

  if (contact.contact_type === 'person') {
    if (!contact.first_name) errors.push('Ingresa los nombres de la persona.');
    if (!contact.last_name) errors.push('Ingresa los apellidos de la persona.');
  }

  if (contact.contact_type === 'company' && !contact.business_name) {
    errors.push('Ingresa la razon social de la empresa.');
  }

  if (!contact.identification) {
    errors.push('Ingresa el numero de identificacion.');
  } else if (!validateIdentification(contact.identification)) {
    errors.push('El numero de identificacion no es valido.');
  }

  return errors;
}

function withContactFlags(contact = {}) {
  return {
    ...contact,
    isPerson: contact.contact_type !== 'company',
    isCompany: contact.contact_type === 'company',
  };
}

function createContactsController({ contactsRepository }) {
  return {
    index(req, res) {
      const contacts = contactsRepository.listContacts();
      res.render('contacts/index', { title: 'Directorio', contacts });
    },

    search(req, res) {
      const q = (req.query.q || '').trim();
      const contacts = q
        ? contactsRepository.searchContacts(q)
        : contactsRepository.listContacts();
      res.render('contacts/search-results', { layout: false, contacts });
    },

    new(req, res) {
      res.render('contacts/new', {
        title: 'Anadir contacto',
        contact: withContactFlags({ contact_type: 'person' }),
      });
    },

    create(req, res) {
      const contact = normalizeContactInput(req.body);
      const errors = validateContact(contact);

      if (errors.length > 0) {
        return res.status(422).render('contacts/new', {
          title: 'Anadir contacto',
          contact: withContactFlags(contact),
          errors,
        });
      }

      contactsRepository.createContact(contact);
      return res.redirect('/');
    },

    show(req, res) {
      const contact = contactsRepository.findContactById(req.params.id);

      if (!contact) {
        return res.status(404).render('error', {
          title: 'Contacto no encontrado',
          message: 'Contacto no encontrado',
        });
      }

      return res.render('contacts/show', {
        title: contact.name,
        contact: withContactFlags(contact),
      });
    },

    edit(req, res) {
      const contact = contactsRepository.findContactById(req.params.id);

      if (!contact) {
        return res.status(404).render('error', {
          title: 'Contacto no encontrado',
          message: 'Contacto no encontrado',
        });
      }

      return res.render('contacts/edit', {
        title: 'Editar contacto',
        contact: withContactFlags(contact),
      });
    },

    update(req, res) {
      const existingContact = contactsRepository.findContactById(req.params.id);

      if (!existingContact) {
        return res.status(404).render('error', {
          title: 'Contacto no encontrado',
          message: 'Contacto no encontrado',
        });
      }

      const contact = normalizeContactInput(req.body);
      const errors = validateContact(contact);

      if (errors.length > 0) {
        return res.status(422).render('contacts/edit', {
          title: 'Editar contacto',
          contact: withContactFlags({ ...existingContact, ...contact }),
          errors,
        });
      }

      contactsRepository.updateContact(req.params.id, contact);
      return res.redirect(`/contacts/${req.params.id}`);
    },
  };
}

module.exports = createContactsController;
