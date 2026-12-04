"""Renovação do token de longa duração do Instagram.

O token vale 60 dias e só pode ser renovado depois de 24 horas de vida. Agende uma vez por semana
(por exemplo, segunda de manhã) e ele nunca expira. O valor novo substitui o antigo no arquivo de
segredos (o .env do projeto) de forma segura: arquivo temporário, rename atômico e permissão 600.
"""
import os
import re
import tempfile
from pathlib import Path

from . import avisos, config, instagram


def caminho_env() -> Path:
    return Path(config.secao("pastas").get("env", config.pasta_dados() / ".env")).expanduser()


def gravar_env(arquivo, nome: str, valor: str) -> None:
    """Troca (ou acrescenta) NOME=valor no arquivo sem mexer no resto e sem deixá-lo pela metade."""
    arquivo = Path(arquivo)
    linhas = arquivo.read_text(encoding="utf-8").splitlines() if arquivo.is_file() else []
    padrao = re.compile(rf"^\s*{re.escape(nome)}\s*=")
    novas, trocou = [], False
    for linha in linhas:
        if padrao.match(linha):
            if not trocou:
                novas.append(f"{nome}={valor}")
            trocou = True
        else:
            novas.append(linha)
    if not trocou:
        novas.append(f"{nome}={valor}")
    arquivo.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=arquivo.parent, prefix=".tmp-")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write("\n".join(novas) + "\n")
            f.flush()
            os.fsync(f.fileno())
        os.chmod(tmp, 0o600)
        os.replace(tmp, arquivo)
    except BaseException:
        Path(tmp).unlink(missing_ok=True)
        raise


def renovar(simular: bool = False) -> bool:
    """Confere o token atual, pede um novo e grava. Avisa você se algo falhar."""
    var = config.secao("instagram").get("var_token", "INSTAGRAM_TOKEN")
    try:
        token = config.segredo(var)
    except config.ErroConfig:
        avisos.avisar(f"Instagram: falta {var} no arquivo de segredos. As publicações vão parar.")
        return False
    try:
        conta = instagram.chamar("GET", f"{instagram.base()}/me", {"fields": "username", "access_token": token})
    except instagram.ErroInstagram as e:
        avisos.avisar(f"Instagram: o token atual não vale mais. Gere um novo no painel da Meta. Detalhe: {e}")
        return False
    print(f"Token válido para @{conta.get('username', '?')}.")
    if simular:
        print("Simulação: nada foi renovado.")
        return True
    try:
        r = instagram.chamar("GET", "https://graph.instagram.com/refresh_access_token",
                             {"grant_type": "ig_refresh_token", "access_token": token})
        novo = r["access_token"]
        dias = int(r.get("expires_in", 0)) // 86400
    except (instagram.ErroInstagram, KeyError, ValueError) as e:
        avisos.avisar(f"Instagram: não consegui renovar o token (o atual ainda funciona por um tempo). Detalhe: {e}")
        return False
    gravar_env(caminho_env(), var, novo)
    print(f"Token renovado, vale por {dias} dias.")
    return True


def _cmd_renovar(args) -> int:
    return 0 if renovar(args.simular) else 1


def registrar(sub) -> None:
    p = sub.add_parser("token-instagram", help="Renova o token do Instagram antes de ele vencer.")
    s = p.add_subparsers(dest="token_cmd", required=True)
    r = s.add_parser("renovar", help="Renova e grava o token novo no arquivo de segredos. Rode uma vez por semana.")
    r.add_argument("--simular", action="store_true", help="Só confere se o token atual vale, sem renovar.")
    r.set_defaults(func=_cmd_renovar)
