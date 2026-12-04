"""Avisos para você. Modo "telegram" manda mensagem pelo bot; modo "nenhum" só registra em arquivo.

Todo aviso, nos dois modos, também fica em registros/avisos.log dentro da pasta de dados.
Falha de rede nunca derruba quem avisou: as funções devolvem False.
"""
import urllib.parse
import urllib.request
import uuid
from datetime import datetime
from pathlib import Path

from . import config

LIMITE_TELEGRAM = 4000
IMAGENS = (".png", ".jpg", ".jpeg", ".webp")


def _registrar(texto: str) -> None:
    try:
        arq = config.pasta("registros") / "avisos.log"
        with arq.open("a", encoding="utf-8") as f:
            f.write(f"[{datetime.now():%Y-%m-%d %H:%M:%S}] {texto}\n")
    except OSError:
        pass


def _credenciais() -> tuple[str, str]:
    cfg = config.secao("avisos")
    return (config.segredo(cfg.get("var_token", "TELEGRAM_BOT_TOKEN")),
            config.segredo(cfg.get("var_chat", "TELEGRAM_CHAT_ID")))


def _enviar(metodo: str, corpo: bytes, cabecalho: dict, token: str) -> None:
    """Uma chamada ao Telegram. Separada para os testes trocarem por uma função simulada."""
    req = urllib.request.Request(f"https://api.telegram.org/bot{token}/{metodo}", data=corpo, headers=cabecalho)
    with urllib.request.urlopen(req, timeout=30) as r:
        r.read()


def _modo() -> str:
    return config.secao("avisos").get("modo", "nenhum")


def avisar(texto: str) -> bool:
    """Manda o texto. True se foi entregue (ou, no modo nenhum, se ficou registrado)."""
    _registrar(texto)
    if _modo() != "telegram":
        return True
    try:
        token, chat = _credenciais()
        corpo = urllib.parse.urlencode({"chat_id": chat, "text": texto[:LIMITE_TELEGRAM]}).encode()
        _enviar("sendMessage", corpo, {}, token)
        return True
    except Exception as e:
        print(f"Aviso não enviado ({type(e).__name__}).")
        return False


def _multipart(campos: dict, campo_arquivo: str, caminho: Path) -> tuple[bytes, dict]:
    limite = uuid.uuid4().hex
    partes = []
    for nome, valor in campos.items():
        partes.append(f'--{limite}\r\nContent-Disposition: form-data; name="{nome}"\r\n\r\n{valor}\r\n'.encode())
    partes.append((f'--{limite}\r\nContent-Disposition: form-data; name="{campo_arquivo}"; '
                   f'filename="{caminho.name}"\r\nContent-Type: application/octet-stream\r\n\r\n').encode())
    partes.append(caminho.read_bytes())
    partes.append(f"\r\n--{limite}--\r\n".encode())
    return b"".join(partes), {"Content-Type": f"multipart/form-data; boundary={limite}"}


def avisar_arquivo(caminho, legenda: str = "") -> bool:
    """Manda uma imagem ou um documento com legenda. No modo nenhum só registra o nome do arquivo."""
    caminho = Path(caminho)
    _registrar(f"[arquivo {caminho.name}] {legenda}")
    if _modo() != "telegram":
        return True
    try:
        token, chat = _credenciais()
        imagem = caminho.suffix.lower() in IMAGENS
        metodo, campo = ("sendPhoto", "photo") if imagem else ("sendDocument", "document")
        corpo, cab = _multipart({"chat_id": chat, "caption": legenda[:1000]}, campo, caminho)
        _enviar(metodo, corpo, cab, token)
        return True
    except Exception as e:
        print(f"Arquivo não enviado ({type(e).__name__}).")
        return False


def _cmd_enviar(args) -> int:
    return 0 if avisar(" ".join(args.texto)) else 1


def registrar(sub) -> None:
    p = sub.add_parser("avisos", help="Testa o canal de avisos.")
    s = p.add_subparsers(dest="avisos_cmd", required=True)
    e = s.add_parser("enviar", help="Manda um aviso agora, para conferir se o canal funciona.")
    e.add_argument("texto", nargs="+")
    e.set_defaults(func=_cmd_enviar)
