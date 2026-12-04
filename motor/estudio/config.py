"""Configuração do projeto.

Tudo o que muda de uma instalação para outra vem de dois arquivos:
  estudio.toml  nomes, pastas, horários, marca (sem segredos)
  .env          chaves e tokens (permissão 600, fora do repositório)

O caminho do estudio.toml vem da variável ESTUDIO_CONFIG ou, sem ela,
de ./estudio.toml na pasta de onde o comando foi chamado.

A tela Conexões do painel grava conexoes.json na pasta de dados com preferências
(instagram.ativo, youtube.ativo, avisos.modo, gpu e, em painel, login, emails e remetente). Se o arquivo existe e o valor é válido, ele vale
mais que o estudio.toml. Isso acontece em carregar(), por isso todo o motor enxerga o mesmo valor.
O painel faz o mesmo em painel/src/lib/config.ts.
"""
import copy
import json
import os
import re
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


# Endereço ssh da máquina com GPU: um apelido do arquivo de configuração do ssh ou usuario@host. Sem espaço, sem hífen no começo
# e sem caractere de shell. É o espelho de HOST_SSH em painel/src/lib/gpu.ts.
_HOST_SSH = re.compile(r"(?:[A-Za-z0-9_][A-Za-z0-9_.-]{0,31}@)?[A-Za-z0-9_](?:[A-Za-z0-9_.-]{0,100}[A-Za-z0-9_])?")
_PASTA_GPU = re.compile(r"[A-Za-z0-9_.:/\\~-](?:[A-Za-z0-9_.:/\\~ -]{0,198}[A-Za-z0-9_.:/\\~-])?")


def host_ssh_valido(valor) -> bool:
    return isinstance(valor, str) and len(valor) <= 140 and _HOST_SSH.fullmatch(valor) is not None


def pasta_gpu_valida(valor) -> bool:
    return isinstance(valor, str) and _PASTA_GPU.fullmatch(valor) is not None


# Serviços com chave de API que o painel conecta: nome na tela e variável padrão no arquivo de segredos.
# A seção do estudio.toml com o mesmo id aceita var_chave para trocar o nome da variável.
SERVICOS_CHAVE = {
    "pexels": ("Pexels", "PEXELS_API_KEY"),
    "pixabay": ("Pixabay", "PIXABAY_API_KEY"),
    "unsplash": ("Unsplash", "UNSPLASH_ACCESS_KEY"),
    "firecrawl": ("Firecrawl", "FIRECRAWL_API_KEY"),
    "elevenlabs": ("ElevenLabs", "ELEVENLABS_API_KEY"),
    "heygen": ("HeyGen", "HEYGEN_API_KEY"),
}


def var_servico(servico: str) -> str:
    """O nome da variável com a chave do serviço: [seção].var_chave do estudio.toml, ou o padrão."""
    v = secao(servico).get("var_chave")
    return v if isinstance(v, str) and re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", v) else SERVICOS_CHAVE[servico][1]


_EMAIL = re.compile(r'^[^\s@<>",;]+@[^\s@<>",;]+\.[^\s@<>",;]{2,}$')
MAX_EMAILS = 10


def normalizar_email(texto) -> str:
    """E-mail em minúsculas e sem espaços, ou "" se não parece um e-mail. Espelho de normalizarEmail no painel."""
    e = texto.strip().lower() if isinstance(texto, str) else ""
    return e if len(e) <= 254 and _EMAIL.match(e) else ""


def lista_de_emails(valor):
    """A lista de e-mails autorizados (de 1 a 10, sem repetidos), ou None se não vale."""
    if not isinstance(valor, list):
        return None
    lista: list = []
    for x in valor:
        e = normalizar_email(x)
        if not e:
            return None
        if e not in lista:
            lista.append(e)
    return lista if 1 <= len(lista) <= MAX_EMAILS else None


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
    v = dados.get("gpu")
    if isinstance(v, dict):
        g: dict = {}
        if isinstance(v.get("ativo"), bool):
            g["ativo"] = v["ativo"]
        # texto vazio vale: é como o painel apaga o host salvo, e ele vence o do estudio.toml
        if v.get("host_ssh") == "" or host_ssh_valido(v.get("host_ssh")):
            g["host_ssh"] = v["host_ssh"]
        if v.get("sistema") in ("windows", "linux"):
            g["sistema"] = v["sistema"]
        if v.get("pasta") == "" or pasta_gpu_valida(v.get("pasta")):
            g["pasta"] = v["pasta"]
        if g:
            out["gpu"] = g
    v = dados.get("painel")
    if isinstance(v, dict):
        p: dict = {}
        emails = lista_de_emails(v.get("emails"))
        remetente = v.get("remetente")
        if emails:
            p["emails"] = emails
        if isinstance(remetente, str) and remetente.strip() and len(remetente) <= 200 and not re.search(r"[\r\n\0]", remetente):
            p["remetente"] = remetente.strip()
        if v.get("login") == "senha" or (v.get("login") == "email" and emails):
            p["login"] = v["login"]
        if p:
            out["painel"] = p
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


def caminho_env() -> Path:
    """Onde fica o arquivo de segredos."""
    return Path(secao("pastas").get("env", pasta_dados() / ".env")).expanduser()


def _ler_env() -> dict:
    arq = caminho_env()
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


def modo_login() -> str:
    """"senha" (padrão) ou "email". O modo e-mail só vale com pelo menos um e-mail autorizado."""
    p = secao("painel")
    return "email" if p.get("login") == "email" and lista_de_emails(p.get("emails")) else "senha"
