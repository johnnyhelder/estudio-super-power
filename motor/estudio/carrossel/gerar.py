"""Gerador de carrossel.

Lê um roteiro em JSON e gera um PNG de 1080x1350 por slide (01.png, 02.png...).
A marca (arroba, nome, frase, cores, fontes) vem toda da seção [carrossel] do estudio.toml.
As fontes são buscadas no Google Fonts pelo nome, então o computador precisa de internet na hora de gerar.

Tipos de slide do roteiro
  capa    rotulo, titulo, destaque (parte do título em cor de destaque), sub
  texto   titulo, corpo
  lista   titulo, itens
  numero  numero, titulo, corpo
  fim     titulo, corpo
Veja carrossel/exemplo-roteiro.json.

Uso
  python3 -m estudio carrossel gerar roteiro.json PASTA_DE_SAIDA
"""
import argparse
import asyncio
import html
import json
import re
import sys
import urllib.parse
from pathlib import Path

from .. import config

MODELO = Path(__file__).with_name("modelo.html")

PADRAO = {
    "arroba": "@minhamarca",
    "nome": "Minha Marca",
    "frase": "",
    "cor_fundo": "#0A0A0C",
    "cor_texto": "#F5F1E8",
    "cor_destaque": "#F59E0B",
    "fonte_titulo": "Anton",
    "fonte_texto": "Inter",
    "chromium": "",
}
COR = re.compile(r"^#[0-9a-fA-F]{6}$")
FONTE = re.compile(r"^[A-Za-z0-9 ]{2,40}$")


def marca():
    """Marca vinda do estudio.toml. Valor inválido cai no padrão para não quebrar o modelo."""
    try:
        sec = config.secao("carrossel")
    except config.ErroConfig:
        sec = {}
    m = {k: sec.get(k, v) for k, v in PADRAO.items()}
    for k in ("cor_fundo", "cor_texto", "cor_destaque"):
        if not COR.match(str(m[k])):
            m[k] = PADRAO[k]
    for k in ("fonte_titulo", "fonte_texto"):
        if not FONTE.match(str(m[k])):
            m[k] = PADRAO[k]
    return m


def _rgb(cor):
    c = cor.lstrip("#")
    return int(c[0:2], 16), int(c[2:4], 16), int(c[4:6], 16)


def _mistura(cor_a, cor_b, parte):
    a, b = _rgb(cor_a), _rgb(cor_b)
    return "#%02X%02X%02X" % tuple(round(x * (1 - parte) + y * parte) for x, y in zip(a, b))


def link_fontes(m):
    nomes = []
    for n in (m["fonte_titulo"], m["fonte_texto"]):
        if n not in nomes:
            nomes.append(n)
    familias = "&".join("family=" + urllib.parse.quote_plus(n) for n in nomes)
    return f"https://fonts.googleapis.com/css2?{familias}&display=swap"


def e(texto):
    return html.escape(str(texto or ""))


def corpo_slide(s):
    t = s.get("tipo")
    if t == "capa":
        titulo = e(s["titulo"]) + (f" <span>{e(s['destaque'])}</span>" if s.get("destaque") else "")
        return (f'<div class="rot">{e(s.get("rotulo"))}</div><h1>{titulo}</h1>'
                + (f'<p class="sub">{e(s["sub"])}</p>' if s.get("sub") else "")
                + '<div class="arrasta">arraste para o lado →</div>')
    if t == "texto":
        return f'<h2>{e(s["titulo"])}</h2><p class="corpo">{e(s["corpo"])}</p>'
    if t == "lista":
        itens = "".join(f"<li>{e(i)}</li>" for i in s["itens"])
        return f'<h2>{e(s["titulo"])}</h2><ul>{itens}</ul>'
    if t == "numero":
        return (f'<div class="num">{e(s["numero"])}</div><h2>{e(s["titulo"])}</h2>'
                + (f'<p class="corpo">{e(s["corpo"])}</p>' if s.get("corpo") else ""))
    if t == "fim":
        return f'<h2>{e(s["titulo"])}</h2><p class="corpo">{e(s.get("corpo"))}</p>'
    raise ValueError(f"Tipo de slide desconhecido: '{t}'. Use capa, texto, lista, numero ou fim.")


def montar_pagina(slide, indice, total, m, modelo):
    cores = {
        "{{COR_FRACA}}": _mistura(m["cor_texto"], m["cor_fundo"], 0.45),
        "{{COR_REGRA}}": _mistura(m["cor_texto"], m["cor_fundo"], 0.82),
    }
    trocas = {
        "{{LINK_FONTES}}": link_fontes(m),
        "{{COR_FUNDO}}": m["cor_fundo"], "{{COR_TEXTO}}": m["cor_texto"], "{{COR_DESTAQUE}}": m["cor_destaque"],
        "{{FONTE_TITULO}}": m["fonte_titulo"], "{{FONTE_TEXTO}}": m["fonte_texto"],
        "{{ARROBA}}": e(m["arroba"]), "{{NOME}}": e(m["nome"]), "{{FRASE}}": e(m["frase"]),
        "{{CONTA}}": f"{indice}/{total}" if total > 1 else "",
        "{{TIPO}}": slide["tipo"],
    }
    pagina = modelo.replace("{{CORPO}}", corpo_slide(slide))
    for k, v in {**cores, **trocas}.items():
        pagina = pagina.replace(k, v)
    return pagina


async def gerar(roteiro, saida):
    from playwright.async_api import async_playwright

    dados = json.loads(Path(roteiro).read_text(encoding="utf-8"))
    slides = dados.get("slides") or []
    if not slides:
        raise ValueError("O roteiro não tem slides. Veja carrossel/exemplo-roteiro.json.")
    m = marca()
    modelo = MODELO.read_text(encoding="utf-8")
    saida = Path(saida)
    saida.mkdir(parents=True, exist_ok=True)
    avisos = 0
    async with async_playwright() as p:
        opcoes = {"executable_path": str(Path(m["chromium"]).expanduser())} if m["chromium"] else {}
        nav = await p.chromium.launch(**opcoes)
        pg = await nav.new_page(viewport={"width": 1080, "height": 1350})
        for i, s in enumerate(slides, 1):
            arq = saida / f"_{i:02d}.html"
            arq.write_text(montar_pagina(s, i, len(slides), m, modelo), encoding="utf-8")
            try:
                await pg.goto(arq.resolve().as_uri(), wait_until="load", timeout=30000)
                await pg.evaluate("document.fonts.ready")
                if await pg.evaluate("(() => { const m = document.querySelector('.miolo'); return m.scrollHeight > m.clientHeight; })()"):
                    print(f"AVISO: o texto do slide {i} não cabe. Encurte o texto.")
                    avisos += 1
                await pg.screenshot(path=str(saida / f"{i:02d}.png"))
            finally:
                arq.unlink(missing_ok=True)
        await nav.close()
    print(f"{len(slides)} slides gerados em {saida}" + (f" ({avisos} com aviso)" if avisos else ""))
    return 0


def executar(args):
    try:
        return asyncio.run(gerar(args.roteiro, args.pasta))
    except (OSError, ValueError, KeyError) as erro:
        print(f"Não consegui gerar o carrossel. {erro}")
        return 1
    except ImportError:
        print("Falta o Playwright. Rode 'pip install playwright' e depois 'python3 -m playwright install chromium'.")
        return 1
    except Exception as erro:
        print(f"Não consegui gerar o carrossel ({type(erro).__name__}). Rode 'estudio conferir' para ver o Chromium. {str(erro)[:200]}")
        return 1


def _argumentos(p):
    p.add_argument("roteiro", help="Arquivo JSON com os slides.")
    p.add_argument("pasta", help="Pasta onde os PNG serão gravados.")


def registrar(sub):
    p = sub.add_parser("carrossel", help="Gera os slides de um carrossel")
    s = p.add_subparsers(dest="carrossel_comando", required=True)
    g = s.add_parser("gerar", help="Gera os PNG a partir de um roteiro JSON")
    _argumentos(g)
    g.set_defaults(func=executar)
    return p


def main(argv=None):
    p = argparse.ArgumentParser(prog="estudio carrossel gerar")
    _argumentos(p)
    return executar(p.parse_args(argv))


if __name__ == "__main__":
    sys.exit(main())
