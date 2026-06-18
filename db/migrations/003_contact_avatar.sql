-- Guardamos la foto como BLOB en SQLite para mantener datos y respaldo en un solo archivo, sin rutas huerfanas.
ALTER TABLE contacts ADD COLUMN avatar_data BLOB;
ALTER TABLE contacts ADD COLUMN avatar_mime_type TEXT;
