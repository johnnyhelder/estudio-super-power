"""Configuração do projeto.

Tudo o que muda de uma instalação para outra vem de dois arquivos:
  estudio.toml  nomes, pastas, horários, marca (sem segredos)
  .env          chaves e tokens (permissão 600, fora do repositório)

O caminho do estudio.toml vem da variável ESTUDIO_CONFIG ou, sem ela,
de ./estudio.toml na pasta de onde o comando foi chamado.

A tela Conexões do painel grava conexoes.json na pasta de dados com três preferências
(instagram.ativo, youtube.ativo e avisos.modo). Se o arquivo existe e o valor é válido, ele vale
mais que o estudio.toml. Isso acontece em carregar(), por isso todo o motor enxerga o mesmo valor.
O painel faz o mesmo em painel/src/lib/config.ts.
"""
import copy
import json
import os
import tomllib
from pathlib import Path

_cache = None


class ErroConfig(Exception):
    pass


def caminho_config() -> Path:
    return Path(os.environ.get("ESTUDIO_CONFIG", "estudio.toml")).expanduser().resolve()


def _toml(recarregar: bool = False) -> dict:
    """O estudio.toml puro, sem as preferências do painel."""
    global _cache
    if _cache is None or recarregar:
        arq = caminho_config()
        if not arq.is_file():
            raise ErroConfig(f"Não achei {arq}. Rode 'estudio instalar' ou defina ESTUDIO_CONFIG.")
        with arq.open("rb") as f:
            _cache = tomllib.load(f)
    return _cache


def preferencias(bruto: dict) -> dict:
    """O que o painel gravou em conexoes.json, só com valores válidos. Arquivo ausente ou ilegível devolve {}."""
    pasta = Path(bruto.get("pastas", {}).get("dados", "~/estudio-dados")).expanduser()
    try:
        dados = json.loads((pasta / "conexoes.json").read_text(encoding="utf-8"))
    except Exception:  # arquivo ausente, ilegível, JSON quebrado ou aninhado demais (RecursionError): vale o toml
        return {}
    if not isinstance(dados, dict):
        return {}
    out: dict = {}
    for rede in ("instagram", "youtube"):
        v = dados.get(rede)
        if isinstance(v, dict) and isinstance(v.get("ativo"), bool):
            out[rede] = {"ativo": v["ativo"]}
    v = dados.get("avisos")
    if isinstance(v, dict) and v.get("modo") in ("telegram", "nenhum"):
        out["avisos"] = {"modo": v["modo"]}
    return out


def carregar(recarregar: bool = False) -> dict:
    """Devolve o estudio.toml como dicionário, com conexoes.json por cima (veja o alto do arquivo)."""
    bruto = _toml(recarregar)
    prefs = preferencias(bruto)
    if not prefs:
        return bruto
    efetivo = copy.copy(bruto)
    for nome, valores in prefs.items():
        efetivo[nome] = {**bruto.get(nome, {}), **valores}
    return efetivo


def secao(nome: str) -> dict:
    """Uma seção do arquivo, por exemplo secao('instagram'). Vazia se não existir."""
    return carregar().get(nome, {})


def pasta_dados() -> Path:
    return Path(_toml().get("pastas", {}).get("dados", "~/estudio-dados")).expanduser()


def pasta(nome: str) -> Path:
    """Subpasta de dados (fila, lixeira, carrosseis, registros), criada se faltar."""
    p = pasta_dados() / nome
    p.mkdir(parents=True, exist_ok=True)
    return p


def _ler_env() -> dict:
    arq = Path(secao("pastas").get("env", pasta_dados() / ".env")).expanduser()
    valores = {}
    if arq.is_file():
        for linha in arq.read_text(encoding="utf-8").splitlines():
            if not linha.strip() or linha.lstrip().startswith("#") or "=" not in linha:
                continue
            chave, valor = linha.split("=", 1)
            valores[chave.strip()] = valor  # valor cru: tudo depois do primeiro "=", sem aspas e sem escape
    return valores


def segredo(nome_var: str, obrigatorio: bool = True) -> str:
    """Lê um segredo pelo NOME da variável: primeiro o ambiente, depois o .env."""
    valor = os.environ.get(nome_var) or _ler_env().get(nome_var, "")
    if not valor and obrigatorio:
        raise ErroConfig(f"Falta a variável {nome_var} no arquivo .env.")
    return valor
