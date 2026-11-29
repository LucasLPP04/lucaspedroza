"""Gera site/public/index.html a partir do protótipo aprovado (design/rodada-9/index.html).

O protótipo mostra o site dentro de uma moldura de celular, com seletores de versões.
Aqui a moldura vira a tela inteira e tudo o que é só do protótipo fica escondido.
Rode: python3 site/build.py
"""
import io
import os

RAIZ = os.path.dirname(os.path.abspath(__file__))
ORIGEM = os.path.join(RAIZ, "..", "design", "rodada-9", "index.html")
DESTINO = os.path.join(RAIZ, "public", "index.html")
SITE = "https://amaisexcelente.com.br"

t = io.open(ORIGEM, encoding="utf-8").read()


def rep(velho, novo, n=1):
    global t
    achou = t.count(velho)
    if achou != n:
        raise SystemExit("esperava %d, achou %d: %s" % (n, achou, velho[:80]))
    t = t.replace(velho, novo)


DESC = "AME 27, A Mais Excelente: uma tarde para mulheres, com palavra, louvor e conversas reais. 20 de março de 2027, Teatro Tupinambá, Vila de Abrantes, Camaçari."
HEAD = """<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>AME 27 · A Mais Excelente</title>
<meta name="description" content="%(d)s">
<meta name="theme-color" content="#F5F1E6">
<link rel="canonical" href="%(s)s/">
<link rel="icon" href="/favicon.ico" sizes="32x32">
<link rel="icon" href="/icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<meta property="og:type" content="website">
<meta property="og:locale" content="pt_BR">
<meta property="og:site_name" content="AME · A Mais Excelente">
<meta property="og:title" content="AME 27 · A Mais Excelente">
<meta property="og:description" content="20 de março de 2027 · Teatro Tupinambá, Vila de Abrantes. Ingressos e camisas no site.">
<meta property="og:url" content="%(s)s/">
<meta property="og:image" content="%(s)s/og.jpg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="Logo do AME sobre fundo marrom, com a data 20 de março de 2027">
<meta name="twitter:card" content="summary_large_image">
<link rel="preload" href="/img/logo-creme.png" as="image">
<link rel="preload" href="/img/hero-poster.jpg" as="image">
""" % {"d": DESC, "s": SITE}

rep('<title>AME 27 Rodada 9</title>\n<meta name="claude:viewport-fit-sides" content="cover">\n', HEAD)
rep("</style>", "</style>\n</head>\n<body>", 1)
t = t.rstrip() + "\n</body>\n</html>\n"

CSS = """
/* ===== site no ar: a moldura vira a tela inteira */
html, body { margin: 0; padding: 0 !important; background: var(--beach); }
.wrap { display: block; max-width: none; gap: 0; }
.intro, .sec > h2, .sec > p, .pick, .now, .jump, .next, .bar, .fq-note { display: none !important; }
.sec { display: block; }
.mock { border: 0; max-width: 520px; background: var(--beach); }
.screen { height: 100vh; height: 100dvh; }
@media (min-width: 560px) { body { background: linear-gradient(90deg, #EFE8D9, var(--beach) 30%, var(--beach) 70%, #EFE8D9); } .mock { box-shadow: 0 0 60px rgba(72, 40, 28, .08); } }
</style>"""
rep("</style>\n</head>", CSS + "\n</head>")

io.open(DESTINO, "w", encoding="utf-8").write(t)
print("ok:", DESTINO, len(t), "bytes")
