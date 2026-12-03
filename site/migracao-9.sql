-- cupons de desconto (os códigos são cadastrados direto no banco, nunca no repositório)
CREATE TABLE IF NOT EXISTS cupons (codigo TEXT PRIMARY KEY, nome TEXT, percentual REAL NOT NULL, ingressos INTEGER NOT NULL, ativo INTEGER NOT NULL DEFAULT 1, criado_em TEXT);
ALTER TABLE pedidos ADD COLUMN cupom TEXT;
ALTER TABLE pedidos ADD COLUMN desconto REAL;
