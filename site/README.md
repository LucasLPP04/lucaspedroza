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

## Relatórios para a organização

- Painel (abre no celular): `https://amaisexcelente.com.br/api/relatorio?chave=ADMIN_KEY`
  valor líquido (já sem a taxa do Mercado Pago), valor das vendas, taxas, ingressos por combo,
  camisas por cor e tamanho, formas de pagamento e últimas vendas.
- Planilhas: `&tipo=pedidos` (um pedido por linha, com taxa e líquido), `&tipo=ingressos`, `&tipo=camisas`.
- Reenviar os e-mails de um pedido: `POST /api/relatorio?chave=ADMIN_KEY&reenviar=ID_DO_PEDIDO`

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

## Mudanças no banco

- `migracao-1.sql`: coluna `origem` (já aplicada no banco de produção em 29/11).
- `migracao-2.sql`: colunas `valor_taxa` e `valor_liquido` (já aplicada no banco de produção em 29/11).

## Ainda falta

- Portaria: página para ler o QR code na entrada e marcar o ingresso como usado (até março).
- Datas da retirada das camisas (aparecem marcadas em rosa) e o lembrete automático por e-mail antes da retirada.
- Publicação: o painel da Cloudflare recebe o `entrega/site-ame.zip` gerado por `site/empacotar.sh`.
