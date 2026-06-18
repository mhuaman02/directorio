const fs = require('fs');
const path = require('path');
const { createConnection } = require('./connection');

const migrationsDir = path.join(__dirname, 'migrations');

function columnExists(db, table, column) {
  return db.prepare(`PRAGMA table_info(${table})`)
    .all()
    .some(row => row.name === column);
}

function addColumnIfMissing(db, table, column, definition) {
  if (columnExists(db, table, column)) return;
  db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
}

function ensureContactsSchema(db) {
  addColumnIfMissing(db, 'contacts', 'contact_type', "TEXT NOT NULL DEFAULT 'person' CHECK (contact_type IN ('person', 'company'))");
  addColumnIfMissing(db, 'contacts', 'first_name', 'TEXT');
  addColumnIfMissing(db, 'contacts', 'last_name', 'TEXT');
  addColumnIfMissing(db, 'contacts', 'business_name', 'TEXT');
  addColumnIfMissing(db, 'contacts', 'identification_number', 'TEXT');
  addColumnIfMissing(db, 'contacts', 'address', 'TEXT');
  addColumnIfMissing(db, 'contacts', 'avatar_data', 'BLOB');
  addColumnIfMissing(db, 'contacts', 'avatar_mime_type', 'TEXT');
  addColumnIfMissing(db, 'contacts', 'avatar_file_name', 'TEXT');

  if (columnExists(db, 'contacts', 'identification')) {
    db.exec(`
      UPDATE contacts
      SET identification_number = identification
      WHERE identification_number IS NULL
        AND identification IS NOT NULL
    `);
  }
}

function migrate(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name       TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `);

  const applied = new Set(
    db.prepare('SELECT name FROM schema_migrations').all().map(row => row.name)
  );

  const migrations = fs.readdirSync(migrationsDir)
    .filter(file => file.endsWith('.sql'))
    .sort();

  const applyMigration = db.transaction((name, sql) => {
    db.exec(sql);
    db.prepare('INSERT INTO schema_migrations (name) VALUES (?)').run(name);
  });

  for (const name of migrations) {
    if (applied.has(name)) continue;

    const sql = fs.readFileSync(path.join(migrationsDir, name), 'utf8');
    try {
      applyMigration(name, sql);
    } catch (error) {
      if (!String(error.message).includes('duplicate column name')) {
        throw error;
      }

      db.prepare('INSERT OR IGNORE INTO schema_migrations (name) VALUES (?)').run(name);
    }
  }

  ensureContactsSchema(db);
}

if (require.main === module) {
  const db = createConnection();
  migrate(db);
  db.close();
  console.log('Migraciones aplicadas.');
}

module.exports = { migrate };
