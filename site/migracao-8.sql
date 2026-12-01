-- pagamento das cotas de patrocínio pelo site (Mercado Pago, à vista)
ALTER TABLE patrocinios ADD COLUMN cota TEXT;
ALTER TABLE patrocinios ADD COLUMN valor REAL;
ALTER TABLE patrocinios ADD COLUMN aceite TEXT;
ALTER TABLE patrocinios ADD COLUMN mp_preferencia TEXT;
ALTER TABLE patrocinios ADD COLUMN mp_pagamento TEXT;
ALTER TABLE patrocinios ADD COLUMN forma_pagamento TEXT;
ALTER TABLE patrocinios ADD COLUMN pago_em TEXT;
ALTER TABLE patrocinios ADD COLUMN valor_liquido REAL;
ALTER TABLE patrocinios ADD COLUMN libera_em TEXT;
ALTER TABLE patrocinios ADD COLUMN conta TEXT;
ALTER TABLE patrocinios ADD COLUMN logo BLOB;
ALTER TABLE patrocinios ADD COLUMN logo_tipo TEXT;
