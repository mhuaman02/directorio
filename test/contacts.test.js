const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const request = require('supertest');

const { createApp } = require('../app');
const {
  validateCedula,
  validateRuc,
  validateIdentification,
} = require('../validators/ecuadorIdentification');

function createTestApp() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'directorio-test-'));
  const dbPath = path.join(dir, 'contacts.db');
  const app = createApp({ dbPath });

  return {
    app,
    close() {
      app.locals.db.close();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

function person(overrides = {}) {
  return {
    contact_type: 'person',
    first_name: 'Ada',
    last_name: 'Lovelace',
    identification: '1712345675',
    phone: '123',
    email: 'ada@example.com',
    ...overrides,
  };
}

function company(overrides = {}) {
  return {
    contact_type: 'company',
    business_name: 'Acme Ecuador S.A.',
    identification: '1790085783001',
    phone: '456',
    email: 'contacto@acme.example',
    ...overrides,
  };
}

test('GET / renders the contacts index', async () => {
  const { app, close } = createTestApp();

  try {
    const response = await request(app).get('/');

    assert.equal(response.status, 200);
    assert.match(response.text, /Directorio/);
    assert.match(response.text, /Anadir contacto/);
    assert.match(response.text, /Tipo/);
    assert.match(response.text, /Identificacion/);
  } finally {
    close();
  }
});

test('POST /contacts creates a person and redirects to the index', async () => {
  const { app, close } = createTestApp();

  try {
    const createResponse = await request(app)
      .post('/contacts')
      .type('form')
      .send(person());

    assert.equal(createResponse.status, 302);
    assert.equal(createResponse.headers.location, '/');

    const indexResponse = await request(app).get('/');

    assert.equal(indexResponse.status, 200);
    assert.match(indexResponse.text, /Persona/);
    assert.match(indexResponse.text, /Ada Lovelace/);
    assert.match(indexResponse.text, /1712345675/);
  } finally {
    close();
  }
});

test('POST /contacts creates a company and shows it as company in the index', async () => {
  const { app, close } = createTestApp();

  try {
    const createResponse = await request(app)
      .post('/contacts')
      .type('form')
      .send(company());

    assert.equal(createResponse.status, 302);

    const indexResponse = await request(app).get('/');

    assert.equal(indexResponse.status, 200);
    assert.match(indexResponse.text, /Empresa/);
    assert.match(indexResponse.text, /Acme Ecuador S\.A\./);
    assert.match(indexResponse.text, /1790085783001/);
  } finally {
    close();
  }
});

test('POST /contacts rejects an invalid identification number', async () => {
  const { app, close } = createTestApp();

  try {
    const response = await request(app)
      .post('/contacts')
      .type('form')
      .send(person({ identification: '1712345670' }));

    assert.equal(response.status, 422);
    assert.match(response.text, /identificacion no es valido/);
  } finally {
    close();
  }
});

test('GET /contacts/:id renders an existing contact', async () => {
  const { app, close } = createTestApp();

  try {
    await request(app)
      .post('/contacts')
      .type('form')
      .send(person({ first_name: 'Grace', last_name: 'Hopper', identification: '1700102039' }));

    const response = await request(app).get('/contacts/1');

    assert.equal(response.status, 200);
    assert.match(response.text, /Grace Hopper/);
    assert.match(response.text, /1700102039/);
    assert.match(response.text, /Persona/);
  } finally {
    close();
  }
});

test('GET /contacts/:id/edit renders the edit form', async () => {
  const { app, close } = createTestApp();

  try {
    await request(app)
      .post('/contacts')
      .type('form')
      .send(person({ first_name: 'Katherine', last_name: 'Johnson', identification: '1804455663' }));

    const response = await request(app).get('/contacts/1/edit');

    assert.equal(response.status, 200);
    assert.match(response.text, /Editar contacto/);
    assert.match(response.text, /Katherine/);
    assert.match(response.text, /1804455663/);
  } finally {
    close();
  }
});

test('POST /contacts/:id/edit updates a contact and redirects to detail', async () => {
  const { app, close } = createTestApp();

  try {
    await request(app)
      .post('/contacts')
      .type('form')
      .send(person({ first_name: 'Old', last_name: 'Name', identification: '0109988774' }));

    const updateResponse = await request(app)
      .post('/contacts/1/edit')
      .type('form')
      .send(company());

    assert.equal(updateResponse.status, 302);
    assert.equal(updateResponse.headers.location, '/contacts/1');

    const detailResponse = await request(app).get('/contacts/1');

    assert.equal(detailResponse.status, 200);
    assert.match(detailResponse.text, /Empresa/);
    assert.match(detailResponse.text, /Acme Ecuador S\.A\./);
  } finally {
    close();
  }
});

test('POST /contacts/:id/edit rejects invalid updates', async () => {
  const { app, close } = createTestApp();

  try {
    await request(app)
      .post('/contacts')
      .type('form')
      .send(person());

    const response = await request(app)
      .post('/contacts/1/edit')
      .type('form')
      .send(person({ identification: '0012345675' }));

    assert.equal(response.status, 422);
    assert.match(response.text, /identificacion no es valido/);
  } finally {
    close();
  }
});

test('GET /contacts/:id returns 404 for a missing contact', async () => {
  const { app, close } = createTestApp();

  try {
    const response = await request(app).get('/contacts/999');

    assert.equal(response.status, 404);
    assert.match(response.text, /Contacto no encontrado/);
  } finally {
    close();
  }
});

test('GET /contacts/search?q= returns matching contacts by name or identification', async () => {
  const { app, close } = createTestApp();

  try {
    await request(app).post('/contacts').type('form').send(person());
    await request(app).post('/contacts').type('form').send(company());

    const byName = await request(app).get('/contacts/search?q=ada');
    assert.equal(byName.status, 200);
    assert.match(byName.text, /Ada Lovelace/);
    assert.doesNotMatch(byName.text, /Acme Ecuador/);

    const byIdentification = await request(app).get('/contacts/search?q=1790085783001');
    assert.equal(byIdentification.status, 200);
    assert.match(byIdentification.text, /Acme Ecuador/);
    assert.doesNotMatch(byIdentification.text, /Ada Lovelace/);
  } finally {
    close();
  }
});

test('GET /contacts/search with empty q returns all contacts', async () => {
  const { app, close } = createTestApp();

  try {
    await request(app).post('/contacts').type('form').send(person());
    await request(app).post('/contacts').type('form').send(company());

    const response = await request(app).get('/contacts/search?q=');

    assert.equal(response.status, 200);
    assert.match(response.text, /Ada Lovelace/);
    assert.match(response.text, /Acme Ecuador/);
  } finally {
    close();
  }
});

test('validates Ecuadorian cedulas', () => {
  assert.equal(validateCedula('1712345675'), true);
  assert.equal(validateCedula('1700102039'), true);
  assert.equal(validateCedula('1712345670'), false);
  assert.equal(validateCedula('2512345675'), false);
  assert.equal(validateCedula('1762345675'), false);
});

test('validates Ecuadorian RUC numbers', () => {
  assert.equal(validateRuc('1790085783001'), true);
  assert.equal(validateRuc('1760001040001'), true);
  assert.equal(validateRuc('1712345675001'), true);
  assert.equal(validateRuc('5790185783001'), false);
  assert.equal(validateRuc('1790001239001'), false);
  assert.equal(validateRuc('1770085783001'), false);
});

test('validates any supported Ecuadorian identification', () => {
  assert.equal(validateIdentification('1712345675'), true);
  assert.equal(validateIdentification('1790085783001'), true);
  assert.equal(validateIdentification('AR1234567'), false);
});
