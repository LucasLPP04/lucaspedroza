CREATE TABLE IF NOT EXISTS pedidos (
  id TEXT PRIMARY KEY,
  criado_em TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pendente',   -- pendente, pago, recusado, cancelado, reembolsado
  total REAL NOT NULL,
  n_ingressos INTEGER NOT NULL,
  camisas TEXT NOT NULL,                      -- JSON [{cor, tam}]
  entrega TEXT,                               -- barbearia | uber
  comprador TEXT NOT NULL,                    -- JSON {nome, cpf, nasc, tel, email}
  novidades INTEGER NOT NULL DEFAULT 0,
  mp_preferencia TEXT,
  mp_pagamento TEXT,
  mp_status TEXT,
  forma_pagamento TEXT,
  pago_em TEXT,
  emails_em TEXT,
  erro_email TEXT,
  origem TEXT,                               -- código embaralhado da origem do pedido (limite contra abuso)
  valor_taxa REAL,                           -- taxa cobrada pelo Mercado Pago
  valor_liquido REAL,                        -- o que fica para a organização
  conta TEXT,                                -- conta do Mercado Pago em que a venda caiu (Lucas, Sara)
  libera_em TEXT,                            -- quando o dinheiro fica disponível no Mercado Pago
  devolvido_em TEXT,                         -- quando a venda foi devolvida
  cupom TEXT,                                -- cupom de desconto usado
  desconto REAL                              -- valor do desconto do cupom
);

-- cupons de desconto (códigos cadastrados direto no banco, nunca no repositório)
CREATE TABLE IF NOT EXISTS cupons (codigo TEXT PRIMARY KEY, nome TEXT, percentual REAL NOT NULL, ingressos INTEGER NOT NULL, ativo INTEGER NOT NULL DEFAULT 1, criado_em TEXT);
CREATE INDEX IF NOT EXISTS pedidos_origem ON pedidos(origem, criado_em);

CREATE TABLE IF NOT EXISTS ingressos (
  codigo TEXT PRIMARY KEY,
  pedido_id TEXT NOT NULL REFERENCES pedidos(id),
  nome TEXT NOT NULL,
  cpf TEXT NOT NULL,
  nasc TEXT NOT NULL,
  tel TEXT NOT NULL,
  email TEXT NOT NULL,
  usado_em TEXT
);

CREATE INDEX IF NOT EXISTS ingressos_pedido ON ingressos(pedido_id);
CREATE INDEX IF NOT EXISTS pedidos_status ON pedidos(status);

-- contagem anônima do funil (visitas e aberturas do pedido), sem dados pessoais
CREATE TABLE IF NOT EXISTS contagens (dia TEXT NOT NULL, tipo TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (dia, tipo));

-- erros guardados para diagnóstico
CREATE TABLE IF NOT EXISTS falhas (quando TEXT NOT NULL, onde TEXT NOT NULL, msg TEXT);

-- fichas de interesse de patrocínio (página /patrocinio)
CREATE TABLE IF NOT EXISTS patrocinios (id TEXT PRIMARY KEY, criado_em TEXT NOT NULL, dados TEXT NOT NULL, origem TEXT, situacao TEXT,
  -- pagamento da cota pelo site (Mercado Pago, à vista)
  cota TEXT, valor REAL, aceite TEXT, mp_preferencia TEXT, mp_pagamento TEXT, forma_pagamento TEXT, pago_em TEXT, valor_liquido REAL,
  libera_em TEXT, conta TEXT, logo BLOB, logo_tipo TEXT);

-- lembretes das camisas já enviados (um por pessoa e por tipo)
CREATE TABLE IF NOT EXISTS lembretes (tipo TEXT NOT NULL, email TEXT NOT NULL, enviado_em TEXT NOT NULL, PRIMARY KEY (tipo, email));

-- dinheiro: retiradas do Mercado Pago, gastos (com a nota fiscal) e outras entradas (painel, parte Dinheiro)
CREATE TABLE IF NOT EXISTS movimentos (
  id TEXT PRIMARY KEY, criado_em TEXT NOT NULL, data TEXT NOT NULL, tipo TEXT NOT NULL, valor REAL NOT NULL,
  descricao TEXT NOT NULL, categoria TEXT, fornecedor TEXT, forma TEXT, conta TEXT, quem TEXT,
  nota_nome TEXT, nota_tipo TEXT, nota BLOB, apagado_em TEXT);
