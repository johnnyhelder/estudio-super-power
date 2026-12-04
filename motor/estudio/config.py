"""Configuração do projeto.

Tudo o que muda de uma instalação para outra vem de dois arquivos:
  estudio.toml  nomes, pastas, horários, marca (sem segredos)
  .env          chaves e tokens (permissão 600, fora do repositório)

O caminho do estudio.toml vem da variável ESTUDIO_CONFIG ou, sem ela,
de ./estudio.toml na pasta de onde o comando foi chamado.
"""
import os
import tomllib
from pathlib import Path

_cache = None


class ErroConfig(Exception):
    pass


def caminho_config() -> Path:
    return Path(os.environ.get("ESTUDIO_CONFIG", "estudio.toml")).expanduser().resolve()


def carregar(recarregar: bool = False) -> dict:
    """Devolve o estudio.toml como dicionário."""
    global _cache
    if _cache is None or recarregar:
        arq = caminho_config()
        if not arq.is_file():
            raise ErroConfig(f"Não achei {arq}. Rode 'estudio instalar' ou defina ESTUDIO_CONFIG.")
        with arq.open("rb") as f:
            _cache = tomllib.load(f)
    return _cache


def secao(nome: str) -> dict:
    """Uma seção do arquivo, por exemplo secao('instagram'). Vazia se não existir."""
    return carregar().get(nome, {})


def pasta_dados() -> Path:
    return Path(secao("pastas").get("dados", "~/estudio-dados")).expanduser()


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
