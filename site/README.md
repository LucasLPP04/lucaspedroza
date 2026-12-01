# amaisexcelente.com.br

Site oficial do AME 27, com venda de ingressos e camisas pelo Mercado Pago.

## Como funciona

1. A pessoa monta o pedido no site e preenche os dados de quem compra e de cada ingresso
   (nome completo, CPF, nascimento, WhatsApp e e-mail).
2. `POST /api/checkout` confere tudo de novo no servidor (CPF, idade mínima de 16 anos no dia,
   prazo das camisas), calcula o preço, guarda o pedido no banco e cria o pagamento no Mercado Pago.
3. A pessoa paga no Mercado Pago (Pix, cartão ou boleto) e volta para o site.
4. O Mercado Pago avisa em `POST /api/webhook`. O site consulta o pagamento na API com a nossa chave
   e, se estiver aprovado, gera o ingresso em PDF com QR code e manda por e-mail:
   - quem comprou recebe o resumo e todos os ingressos;
   - cada pessoa com ingresso recebe o seu.
5. Se o aviso atrasar, `GET /api/pedido?id=...` (chamado quando a pessoa volta) confere direto no
   Mercado Pago.

## Painel da organização: `/painel`

Senha: `ADMIN_KEY` (digitada numa tela; aceita qualquer caractere). Mostra valor líquido (já sem a
taxa do Mercado Pago), vendas, taxas, ingressos por combo, quem já entrou, camisas por cor e tamanho,
formas de pagamento, últimas vendas e a lista de todos os ingressos com busca. Baixa as planilhas
de pedidos (com taxa e líquido), ingressos e camisas. Também envia um ingresso de teste para um e-mail
e reenvia os e-mails de um pedido. Tem o funil de vendas (visitas → abriram o pedido → foram ao Mercado
Pago → pagaram, com visitas e aberturas contadas de forma anônima em `contagens`) e a lista de quem não
concluiu a compra, com o WhatsApp.

## Portaria: `/portaria`

Senha: `PORTARIA_KEY` (se não existir, usa a `ADMIN_KEY`). Abre a câmera do celular e lê o QR code:
verde (liberado), amarelo (já entrou, com a hora), vermelho (falso, cancelado ou não pago), azul
(ingresso de teste). Busca por nome para quem chegou sem o QR code, botão de desfazer e contador de
quantas pessoas já entraram. Cada ingresso só libera uma vez, mesmo com dois celulares lendo juntos.

## Peças

| Parte | Serviço | Custo |
| --- | --- | --- |
| Domínio | registro.br | cerca de R$ 40 por ano |
| Site, funções e banco (D1) | Cloudflare Pages | grátis |
| Pagamento | Mercado Pago Checkout Pro | taxa por venda |
| E-mail do ingresso | Resend | grátis até 100 por dia e 3.000 por mês |
| contato@ | Cloudflare Email Routing (encaminha para o Gmail) | grátis |

## Publicar

```bash
cd site
npm install
python3 build.py                      # gera public/index.html a partir de design/rodada-9
npx wrangler d1 create ame27          # copie o database_id para o wrangler.toml
npx wrangler d1 execute ame27 --remote --file schema.sql
npx wrangler pages project create amaisexcelente --production-branch main
npx wrangler pages deploy
```

Segredos, cadastrados no painel da Cloudflare (Pages → amaisexcelente → Settings → Variables and Secrets)
ou com `npx wrangler pages secret put NOME`:

- `MP_ACCESS_TOKEN`: credencial de produção do Mercado Pago (`APP_USR-...`)
- `RESEND_API_KEY`: chave do Resend (`re_...`)
- `TICKET_SECRET`: texto aleatório longo; assina os QR codes (não troque depois de vender)
- `ADMIN_KEY`: texto aleatório longo; abre os relatórios

As fotos das convidadas ficam fora do repositório público (`.gitignore`), então a publicação é feita
a partir de uma cópia que tem a pasta `public/img` completa.

## Testar sem dinheiro de verdade

```bash
cd site
node test/mock.mjs /tmp/ame-mock &     # Mercado Pago e Resend de mentira na porta 8799
npx wrangler d1 execute ame27 --local --file schema.sql
npx wrangler pages dev --port 8788     # usa o .dev.vars apontando para o mock
```

`.dev.vars` de exemplo (não vai para o git):

```
MP_ACCESS_TOKEN=teste
RESEND_API_KEY=teste
TICKET_SECRET=segredo-de-teste-local-1234567890
ADMIN_KEY=chave-admin-de-teste-123
MP_API=http://127.0.0.1:8799
RESEND_API=http://127.0.0.1:8799
SITE_URL=http://127.0.0.1:8788
```

## Proteções

- Preço sempre calculado no servidor; aviso de pagamento conferido de novo na API do Mercado Pago.
- QR code assinado (HMAC) com `TICKET_SECRET`.
- Sem `MP_ACCESS_TOKEN`, o checkout responde "As vendas abrem em breve" e não grava nada.
- Limite de 8 pedidos a cada 10 minutos por origem (a origem é guardada só como código embaralhado).
- Campo invisível no formulário: se vier preenchido, é robô e o pedido é recusado.
- Cabeçalhos: HSTS, proibido abrir o site dentro de outro site (X-Frame-Options e frame-ancestors).

## Lembretes das camisas e agendador

`/api/lembretes` manda os lembretes (05/03: quem tem ingresso e não pediu camisa; 12/03 e 13/03: quem comprou
camisa), uma vez por pessoa. Quem chama é o Worker `ame-lembretes` (pasta `agendador/`), às 9h, 12h e 15h no
horário da Bahia. Os dois usam o segredo `LEMBRETE_KEY`. Publicar o agendador: `cd site/agendador && npx wrangler deploy`.

## Avisos para a organização

`NOTIFICAR` (segredo na Cloudflare) guarda os e-mails que recebem o aviso de cada venda aprovada e de cada
ficha de patrocínio, separados por vírgula.

## Mudanças no banco

- `migracao-1.sql`: coluna `origem` (já aplicada no banco de produção em 29/11).
- `migracao-2.sql`: colunas `valor_taxa` e `valor_liquido` (já aplicada no banco de produção em 29/11).
- `migracao-3.sql`: tabela `contagens` (já aplicada no banco de produção em 29/11).
- `migracao-4.sql`: tabela `falhas` (já aplicada).
- `migracao-5.sql`: tabelas `patrocinios` e `lembretes` (já aplicada em 30/11).

## Ainda falta

- Datas da retirada das camisas (aparecem marcadas em rosa) e o lembrete automático por e-mail antes da retirada.
- Publicação: o painel da Cloudflare recebe o `entrega/site-ame.zip` gerado por `site/empacotar.sh`.

## Dinheiro (painel, parte "Dinheiro")

- Mostra quanto pode ser retirado do Mercado Pago: valor líquido das vendas, menos a reserva
  (`RESERVA_PCT`, padrão 10%, fica sempre no Mercado Pago para devoluções), menos o que ainda não
  liberou (cartão) e menos o que já foi retirado.
- Registra retiradas, gastos (com foto ou PDF da nota fiscal) e outras entradas. Cada registro manda
  um e-mail para `NOTIFICAR`, com a nota em anexo. Planilha em `/painel?tipo=dinheiro`.
- Tabela `movimentos` (migracao-6.sql).

## Trocar a conta do Mercado Pago (ex.: para a conta da Sara)

1. Na conta nova: chave Pix cadastrada e credenciais de produção da aplicação (Checkout Pro).
2. Secrets no Cloudflare Pages:
   - `MP_ACCESS_TOKEN_ANTIGO` = a chave da conta atual (para conferir devoluções das vendas antigas)
   - `MP_CONTA_ANTIGA_NOME` = `Lucas`
   - `MP_ACCESS_TOKEN` = a chave da conta nova
   - `MP_CONTA_NOME` = `Sara`
3. Subir o zip de novo para valer. As vendas novas caem na conta nova; cada pedido guarda a conta
   (coluna `conta`) e o painel separa o dinheiro por conta.

## Tela de saldo e planilha do Google

- `/saldo`: o dinheiro numa tela de banco (mesma senha do painel). Saldo disponível = entradas
  (vendas líquidas + outras entradas) − devoluções − gastos − reserva − o que ainda não liberou.
- Planilha "Controle financeiro AME 27" (Drive, pasta restrita): o código em `planilha/Codigo.gs`
  vai em Extensões → Apps Script da planilha, com a chave no lugar de `__CHAVE__`, implantado como
  App da Web (executar como eu, acesso: qualquer pessoa). Secrets do site: `PLANILHA_URL` (URL do app
  da web), `PLANILHA_CHAVE` (a mesma chave) e `PLANILHA_LINK` (link da planilha, para os botões).
- Cada venda, devolução, gasto, entrada e retirada é mandada na hora; o painel tem o botão
  "Atualizar a planilha do Google agora" para mandar tudo de novo (não duplica: cada linha tem código).
- As notas fiscais vão para a pasta "Notas fiscais AME 27", ao lado da planilha.

## Patrocínio pago pelo site

- Cotas Bronze (R$ 199), Prata (R$ 399) e A Mais Excelente (R$ 799) podem ser pagas na página
  /patrocinio, à vista pelo Mercado Pago (Pix, cartão à vista ou boleto). Personalizada e
  "Ainda não sei" continuam só como ficha.
- A empresa aceita o termo (/patrocinio/termo/) antes de pagar; o aceite fica guardado (nome, empresa,
  documento, data e hora) e vai no e-mail de recibo.
- A Mais Excelente: recomendação e botão de WhatsApp com mensagem pronta antes e depois do pagamento.
  Exclusividade de ramo automática (a primeira que paga garante o ramo). Limite de vagas opcional:
  variável `EXCELENTE_VAGAS` (sem ela, não há limite).
- Pagamento aprovado: recibo para a empresa, aviso para a organização (com a logo em anexo), entrada
  verde na planilha e no saldo (sem reserva de 10%, porque patrocínio não tem devolução).
- Colunas novas em `patrocinios` (migracao-8.sql).

