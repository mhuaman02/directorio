const express = require('express');
const { avatarUpload } = require('../middleware/avatarUpload');
const { csvUpload } = require('../middleware/csvUpload');

function createContactsRoutes(contactsController) {
  const router = express.Router();

  router.get('/', contactsController.index);
  router.get('/contacts/new', contactsController.new);
  router.get('/contacts/import', contactsController.importForm);
  router.get('/contacts/import/csv', contactsController.importForm);
  router.get('/contacts/search', contactsController.search);
  router.post('/contacts', avatarUpload, contactsController.create);
  router.post('/contacts/import/csv', csvUpload, contactsController.importCsvFile);
  router.post('/contacts/import/confirm', contactsController.confirmImport);
  router.get('/contacts/:id', contactsController.show);
  router.get('/contacts/:id/edit', contactsController.edit);
  router.post('/contacts/:id/edit', avatarUpload, contactsController.update);

  return router;
}

module.exports = createContactsRoutes;
