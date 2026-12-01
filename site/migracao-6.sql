-- conta do Mercado Pago em que cada venda caiu (para a troca para a conta da Sara)
ALTER TABLE pedidos ADD COLUMN conta TEXT;
-- quando o dinheiro da venda fica disponível para retirar no Mercado Pago
ALTER TABLE pedidos ADD COLUMN libera_em TEXT;
UPDATE pedidos SET conta = 'Lucas' WHERE conta IS NULL;
-- dinheiro: retiradas do Mercado Pago, gastos (com a nota fiscal) e outras entradas
CREATE TABLE IF NOT EXISTS movimentos (
  id TEXT PRIMARY KEY, criado_em TEXT NOT NULL, data TEXT NOT NULL, tipo TEXT NOT NULL, valor REAL NOT NULL,
  descricao TEXT NOT NULL, categoria TEXT, fornecedor TEXT, forma TEXT, conta TEXT, quem TEXT,
  nota_nome TEXT, nota_tipo TEXT, nota BLOB, apagado_em TEXT);
