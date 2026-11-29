ALTER TABLE pedidos ADD COLUMN origem TEXT;
CREATE INDEX IF NOT EXISTS pedidos_origem ON pedidos(origem, criado_em);
