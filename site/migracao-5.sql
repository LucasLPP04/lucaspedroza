CREATE TABLE IF NOT EXISTS patrocinios (id TEXT PRIMARY KEY, criado_em TEXT NOT NULL, dados TEXT NOT NULL, origem TEXT, situacao TEXT);
CREATE TABLE IF NOT EXISTS lembretes (tipo TEXT NOT NULL, email TEXT NOT NULL, enviado_em TEXT NOT NULL, PRIMARY KEY (tipo, email));
