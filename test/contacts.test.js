const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const request = require('supertest');

const { createApp } = require('../app');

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

function personPayload(overrides = {}) {
  return {
    contact_type: 'person',
    first_name: 'Ada',
    last_name: 'Lovelace',
    identification_number: '1712345675',
    phone: '123',
    email: 'ada@example.com',
    ...overrides,
  };
}

function companyPayload(overrides = {}) {
  return {
    contact_type: 'company',
    business_name: 'Acme Ecuador',
    identification_number: '1790085783001',
    phone: '456',
    email: 'contacto@acme.example',
    ...overrides,
  };
}

function tinyPng() {
  return Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=',
    'base64',
  );
}

function multipartContact(app, route, payload) {
  return Object.entries(payload).reduce(
    (requestBuilder, [key, value]) => requestBuilder.field(key, value || ''),
    request(app).post(route),
  );
}

test('GET / renders the contacts index with contact type and identification columns', async () => {
  const { app, close } = createTestApp();

  try {
    const response = await request(app).get('/');

    assert.equal(response.status, 200);
    assert.match(response.text, /Directorio/);
    assert.match(response.text, /Tipo/);
    assert.match(response.text, /Identificación/);
  } finally {
    close();
  }
});

test('POST /contacts creates a person and shows the type in the index', async () => {
  const { app, close } = createTestApp();

  try {
    const createResponse = await request(app)
      .post('/contacts')
      .type('form')
      .send(personPayload());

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

test('POST /contacts creates a company and shows the type in the index', async () => {
  const { app, close } = createTestApp();

  try {
    const createResponse = await request(app)
      .post('/contacts')
      .type('form')
      .send(companyPayload());

    assert.equal(createResponse.status, 302);
    assert.equal(createResponse.headers.location, '/');

    const indexResponse = await request(app).get('/');

    assert.equal(indexResponse.status, 200);
    assert.match(indexResponse.text, /Empresa/);
    assert.match(indexResponse.text, /Acme Ecuador/);
    assert.match(indexResponse.text, /1790085783001/);
  } finally {
    close();
  }
});

test('POST /contacts rejects an invalid identification number', async () => {
  const { app, close } = createTestApp();

  try {
    const createResponse = await request(app)
      .post('/contacts')
      .type('form')
      .send(personPayload({ identification_number: '1712345670' }));

    assert.equal(createResponse.status, 400);
    assert.match(createResponse.text, /El número de identificación no es válido/);

    const indexResponse = await request(app).get('/');

    assert.doesNotMatch(indexResponse.text, /Ada Lovelace/);
  } finally {
    close();
  }
});

test('GET /contacts/:id renders an existing contact with identification data', async () => {
  const { app, close } = createTestApp();

  try {
    await request(app)
      .post('/contacts')
      .type('form')
      .send(personPayload({ first_name: 'Grace', last_name: 'Hopper', identification_number: '1700102039' }));

    const response = await request(app).get('/contacts/1');

    assert.equal(response.status, 200);
    assert.match(response.text, /Grace Hopper/);
    assert.match(response.text, /Persona/);
    assert.match(response.text, /1700102039/);
    assert.match(response.text, /Grace/);
    assert.match(response.text, /Hopper/);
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
      .send(personPayload({ first_name: 'Katherine', last_name: 'Johnson', identification_number: '1804455663' }));

    const response = await request(app).get('/contacts/1/edit');

    assert.equal(response.status, 200);
    assert.match(response.text, /Editar contacto/);
    assert.match(response.text, /Katherine/);
    assert.match(response.text, /Johnson/);
    assert.match(response.text, /value="Katherine"/);
    assert.match(response.text, /value="Johnson"/);
    assert.match(response.text, /contact-form-shell/);
  } finally {
    close();
  }
});

test('GET /contacts/:id/edit shows the current uploaded avatar preview', async () => {
  const { app, close } = createTestApp();

  try {
    await multipartContact(app, '/contacts', personPayload())
      .attach('avatar', tinyPng(), { filename: 'avatar.png', contentType: 'image/png' });

    const response = await request(app).get('/contacts/1/edit');

    assert.equal(response.status, 200);
    assert.match(response.text, /data:image\/png;base64,/);
    assert.match(response.text, /data-avatar-image/);
    assert.match(response.text, /avatar\.png/);
    assert.match(response.text, /value="Ada"/);
    assert.match(response.text, /value="Lovelace"/);
  } finally {
    close();
  }
});

test('POST /contacts/:id/edit keeps the existing avatar when no replacement is uploaded', async () => {
  const { app, close } = createTestApp();

  try {
    await multipartContact(app, '/contacts', personPayload())
      .attach('avatar', tinyPng(), { filename: 'avatar.png', contentType: 'image/png' });

    const updateResponse = await request(app)
      .post('/contacts/1/edit')
      .type('form')
      .send(personPayload({ first_name: 'Ada', last_name: 'Byron' }));

    assert.equal(updateResponse.status, 302);

    const detailResponse = await request(app).get('/contacts/1');

    assert.equal(detailResponse.status, 200);
    assert.match(detailResponse.text, /Ada Byron/);
    assert.match(detailResponse.text, /data:image\/png;base64,/);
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
      .send(personPayload({ first_name: 'Old', last_name: 'Name' }));

    const updateResponse = await request(app)
      .post('/contacts/1/edit')
      .type('form')
      .send(companyPayload({ business_name: 'Nueva Empresa', identification_number: '1760001040001' }));

    assert.equal(updateResponse.status, 302);
    assert.equal(updateResponse.headers.location, '/contacts/1');

    const detailResponse = await request(app).get('/contacts/1');

    assert.equal(detailResponse.status, 200);
    assert.match(detailResponse.text, /Empresa/);
    assert.match(detailResponse.text, /Nueva Empresa/);
    assert.match(detailResponse.text, /1760001040001/);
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

test('GET /contacts/search?q= returns matching contacts', async () => {
  const { app, close } = createTestApp();

  try {
    await request(app).post('/contacts').type('form').send(personPayload());
    await request(app).post('/contacts').type('form').send(companyPayload());

    const response = await request(app).get('/contacts/search?q=ada');

    assert.equal(response.status, 200);
    assert.match(response.text, /Ada Lovelace/);
    assert.doesNotMatch(response.text, /Acme Ecuador/);
  } finally {
    close();
  }
});

test('GET /contacts/search?q= finds contacts by identification number', async () => {
  const { app, close } = createTestApp();

  try {
    await request(app).post('/contacts').type('form').send(personPayload());
    await request(app).post('/contacts').type('form').send(companyPayload());

    const response = await request(app).get('/contacts/search?q=1790085783001');

    assert.equal(response.status, 200);
    assert.match(response.text, /Acme Ecuador/);
    assert.doesNotMatch(response.text, /Ada Lovelace/);
  } finally {
    close();
  }
});

test('GET /contacts/search with an empty query returns all contacts', async () => {
  const { app, close } = createTestApp();

  try {
    await request(app).post('/contacts').type('form').send(personPayload());
    await request(app).post('/contacts').type('form').send(companyPayload());

    const response = await request(app).get('/contacts/search?q=');

    assert.equal(response.status, 200);
    assert.match(response.text, /Ada Lovelace/);
    assert.match(response.text, /Acme Ecuador/);
  } finally {
    close();
  }
});

test('GET / renders deterministic initials avatars', async () => {
  const { app, close } = createTestApp();

  try {
    await request(app)
      .post('/contacts')
      .type('form')
      .send(personPayload());

    const firstResponse = await request(app).get('/');
    const secondResponse = await request(app).get('/');
    const colorPattern = /background-color: (#[0-9a-f]{6});" aria-label="Avatar de Ada Lovelace"/i;
    const firstColor = firstResponse.text.match(colorPattern)?.[1];
    const secondColor = secondResponse.text.match(colorPattern)?.[1];

    assert.equal(firstResponse.status, 200);
    assert.match(firstResponse.text, />\s*AL\s*<\/span>/);
    assert.ok(firstColor);
    assert.equal(firstColor, secondColor);
  } finally {
    close();
  }
});

test('POST /contacts accepts an uploaded avatar image', async () => {
  const { app, close } = createTestApp();

  try {
    const createResponse = await multipartContact(app, '/contacts', personPayload())
      .attach('avatar', tinyPng(), { filename: 'avatar.png', contentType: 'image/png' });

    assert.equal(createResponse.status, 302);

    const detailResponse = await request(app).get('/contacts/1');

    assert.equal(detailResponse.status, 200);
    assert.match(detailResponse.text, /data:image\/png;base64,/);
    assert.match(detailResponse.text, /Avatar de Ada Lovelace/);
  } finally {
    close();
  }
});

test('POST /contacts rejects a non-image avatar upload', async () => {
  const { app, close } = createTestApp();

  try {
    const createResponse = await multipartContact(app, '/contacts', personPayload())
      .attach('avatar', Buffer.from('not an image'), { filename: 'avatar.txt', contentType: 'text/plain' });

    assert.equal(createResponse.status, 400);
    assert.match(createResponse.text, /La foto debe ser una imagen/);
  } finally {
    close();
  }
});

test('GET /contacts/import renders the import form', async () => {
  const { app, close } = createTestApp();

  try {
    const response = await request(app).get('/contacts/import');

    assert.equal(response.status, 200);
    assert.match(response.text, /Importar contactos/);
    assert.match(response.text, /Revisar archivo/);
    assert.doesNotMatch(response.text, /Google Contacts/);
  } finally {
    close();
  }
});

test('POST /contacts/import/csv previews an uploaded CSV without inserting contacts', async () => {
  const { app, close } = createTestApp();
  const csvPath = path.join(__dirname, '..', 'exercises', 'contactos.csv');

  try {
    const response = await request(app)
      .post('/contacts/import/csv')
      .attach('csv_file', csvPath);

    const count = app.locals.db
      .prepare('SELECT COUNT(*) AS count FROM contacts')
      .get()
      .count;

    assert.equal(response.status, 200);
    assert.match(response.text, /Novedades encontradas/);
    assert.match(response.text, /Juan Carlos Pérez Moncayo/);
    assert.match(response.text, /No hay identificacion en el archivo/);
    assert.match(response.text, /Advertencia/);
    assert.match(response.text, /Importar contactos válidos/);
    assert.equal(count, 0);
  } finally {
    close();
  }
});

test('POST /contacts/import/confirm inserts only valid reviewed contacts', async () => {
  const { app, close } = createTestApp();
  const csv = [
    'tipo,nombres,apellidos,razon_social,telefono,email,direccion',
    'persona,Ana,Correcta,,0995550000,ana.correcta@example.com,Av. Siempre Viva',
    'persona,Ana,Correcta,,0995550000,ana.correcta@example.com,Av. Siempre Viva',
    'empresa,,,,0990000000,sin-nombre@example.com,Sin nombre',
  ].join('\n');

  try {
    const response = await request(app)
      .post('/contacts/import/confirm')
      .type('form')
      .send({ csv_data: csv });

    assert.equal(response.status, 200);
    assert.match(response.text, /Importación finalizada/);
    assert.match(response.text, /Importado/);
    assert.match(response.text, /Duplicado/);
    assert.match(response.text, /Falta el nombre del contacto/);

    const contact = app.locals.db
      .prepare('SELECT * FROM contacts WHERE email = ?')
      .get('ana.correcta@example.com');
    const count = app.locals.db
      .prepare('SELECT COUNT(*) AS count FROM contacts')
      .get()
      .count;

    assert.equal(contact.name, 'Ana Correcta');
    assert.equal(contact.first_name, 'Ana');
    assert.equal(contact.last_name, 'Correcta');
    assert.equal(contact.address, 'Av. Siempre Viva');
    assert.equal(count, 1);
  } finally {
    close();
  }
});
