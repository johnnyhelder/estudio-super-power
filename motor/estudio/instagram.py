"""Publicação no Instagram pela API de Instagram Login (Reel com capa opcional, carrossel e imagem única).

O token e o id da conta vêm do arquivo de segredos, pelos nomes de [instagram] var_token e var_user_id.
Sem confirmar=True nada vai ao perfil. O ensaio cria o contêiner, espera ele ficar pronto e para.

Regra de ouro: se o pedido de publicar der resposta duvidosa (erro de rede, erro HTTP), o post pode ter saído.
Nesse caso levanta ErroIncerto e quem chamou NUNCA tenta de novo sozinho.
"""
import http.client
import json
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

from . import config, midia


class ErroInstagram(Exception):
    pass


class ErroIncerto(ErroInstagram):
    """O pedido de publicar não deu resposta clara: o post pode ter saído."""


def base() -> str:
    return f"https://graph.instagram.com/{config.secao('instagram').get('api_versao', 'v21.0')}"


def _dormir(segundos: float) -> None:
    time.sleep(segundos)


def chamar(metodo: str, url: str, params: dict) -> dict:
    """Uma chamada à API. Os testes trocam esta função por uma simulada."""
    dados = urllib.parse.urlencode(params)
    req = urllib.request.Request(url + "?" + dados) if metodo == "GET" else urllib.request.Request(url, data=dados.encode())
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.loads(r.read().decode())
    except urllib.error.HTTPError as e:
        raise ErroInstagram(f"a API do Instagram respondeu {e.code}: {e.read().decode(errors='replace')[:400]}") from None
    except (urllib.error.URLError, http.client.HTTPException, OSError, ValueError) as e:
        raise ErroInstagram(f"falha de rede ao falar com o Instagram ({type(e).__name__})") from None


def credenciais() -> tuple[str, str]:
    cfg = config.secao("instagram")
    return (config.segredo(cfg.get("var_token", "INSTAGRAM_TOKEN")),
            config.segredo(cfg.get("var_user_id", "INSTAGRAM_USER_ID")))


def conferir_conta(token: str) -> str:
    """Confirma que o token é do perfil do projeto (quando [projeto] perfil está preenchido). Devolve o usuário."""
    eu = chamar("GET", f"{base()}/me", {"fields": "username", "access_token": token})
    usuario = eu.get("username", "")
    esperado = str(config.secao("projeto").get("perfil", "")).lstrip("@").lower()
    if esperado and usuario.lower() != esperado:
        raise ErroInstagram(f"o token é de @{usuario}, mas o projeto é de @{esperado}. Parei sem publicar.")
    return usuario


def esperar_container(cid: str, token: str, tentativas: int = 150, pausa: float = 10) -> None:
    for _ in range(tentativas):
        st = chamar("GET", f"{base()}/{cid}", {"fields": "status_code,status", "access_token": token})
        codigo = st.get("status_code")
        if codigo == "FINISHED":
            return
        if codigo in ("ERROR", "EXPIRED"):
            raise ErroInstagram(f"o Instagram recusou o contêiner {cid}: {st}")
        _dormir(pausa)
    raise ErroInstagram(f"o contêiner {cid} não ficou pronto a tempo")


def _publicar_container(cid: str, user: str, token: str) -> str:
    """O passo que de fato publica. Qualquer dúvida na resposta vira ErroIncerto."""
    try:
        mid = chamar("POST", f"{base()}/{user}/media_publish", {"creation_id": cid, "access_token": token})["id"]
    except Exception as e:  # qualquer erro ao ler a resposta (corte da conexão, leitura incompleta, resposta torta)
        raise ErroIncerto(f"não sei se o post saiu ({e}). Confira o perfil antes de repetir.") from None
    try:
        return chamar("GET", f"{base()}/{mid}", {"fields": "permalink", "access_token": token}).get("permalink") or f"publicado, id {mid}"
    except Exception:
        return f"publicado, id {mid}"


def _limpar(publicados) -> None:
    """Apaga a mídia pública. Nunca levanta erro: um problema aqui não pode trocar o link do post já publicado."""
    for ref in publicados:
        try:
            midia.remover(ref)
        except Exception as e:
            print(f"aviso: não consegui apagar a mídia pública ({type(e).__name__})", file=sys.stderr)


def _finalizar(cid: str, user: str, token: str, confirmar: bool, rotulo: str) -> str:
    esperar_container(cid, token)
    if not confirmar:
        return f"ensaio: {rotulo} pronto (contêiner {cid}), nada foi publicado"
    return _publicar_container(cid, user, token)


def publicar_reel(video, legenda: str, capa=None, confirmar: bool = False) -> str:
    """Publica um Reel. Devolve o link do post, ou o texto do ensaio quando confirmar é False."""
    token, user = credenciais()
    conferir_conta(token)
    publicados = []
    try:
        params = {"media_type": "REELS", "caption": legenda, "share_to_feed": "true", "access_token": token}
        publicados.append(midia.publicar(video))
        params["video_url"] = publicados[-1]
        if capa:
            publicados.append(midia.publicar(capa))
            params["cover_url"] = publicados[-1]
        cid = chamar("POST", f"{base()}/{user}/media", params)["id"]
        return _finalizar(cid, user, token, confirmar, "Reel")
    finally:
        _limpar(publicados)


def _jpeg(origem: Path, pasta: Path) -> Path:
    """A API só aceita JPEG. Outros formatos passam pelo ffmpeg, se ele estiver instalado."""
    if origem.suffix.lower() in (".jpg", ".jpeg"):
        return origem
    if not shutil.which("ffmpeg"):
        raise ErroInstagram(f"{origem.name} não é JPEG e o ffmpeg não está instalado para converter.")
    destino = pasta / (origem.stem + ".jpg")
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", str(origem), "-q:v", "2", str(destino)], check=True)
    return destino


def publicar_carrossel(imagens, legenda: str, confirmar: bool = False) -> str:
    """Publica de 1 a 10 imagens. Uma só vira post de imagem única."""
    imagens = [Path(i) for i in imagens]
    if not 1 <= len(imagens) <= 10:
        raise ErroInstagram("o carrossel precisa de 1 a 10 imagens")
    token, user = credenciais()
    conferir_conta(token)
    publicados = []
    try:
        with tempfile.TemporaryDirectory() as tmp:
            filhos = []
            for img in imagens:
                publicados.append(midia.publicar(_jpeg(img, Path(tmp))))
                if len(imagens) == 1:
                    cid = chamar("POST", f"{base()}/{user}/media",
                                 {"image_url": publicados[-1], "caption": legenda, "access_token": token})["id"]
                    return _finalizar(cid, user, token, confirmar, "post de imagem")
                filho = chamar("POST", f"{base()}/{user}/media",
                               {"image_url": publicados[-1], "is_carousel_item": "true", "access_token": token})["id"]
                esperar_container(filho, token, tentativas=60, pausa=5)
                filhos.append(filho)
        cid = chamar("POST", f"{base()}/{user}/media", {"media_type": "CAROUSEL", "children": ",".join(filhos),
                                                       "caption": legenda, "access_token": token})["id"]
        return _finalizar(cid, user, token, confirmar, "carrossel")
    finally:
        _limpar(publicados)


def _legenda(args) -> str:
    if args.legenda:
        return args.legenda
    if args.legenda_txt:
        from . import fila
        return fila.bloco(Path(args.legenda_txt), "INSTAGRAM")
    raise ErroInstagram("use --legenda ou --legenda-txt")


def _rodar(args, fn) -> int:
    try:
        legenda = _legenda(args)
        if not legenda:
            raise ErroInstagram("a legenda está vazia")
        print(fn(legenda))
        if not args.confirmar:
            print("Era só um teste. Para publicar de verdade, acrescente --confirmar.")
        return 0
    except (ErroInstagram, config.ErroConfig, midia.ErroMidia) as e:
        print(f"Erro: {e}")
        return 1


def _cmd_reel(args) -> int:
    return _rodar(args, lambda leg: publicar_reel(args.video, leg, args.capa, args.confirmar))


def _cmd_carrossel(args) -> int:
    return _rodar(args, lambda leg: publicar_carrossel(args.imagens, leg, args.confirmar))


def _cmd_conta(args) -> int:
    try:
        token, _ = credenciais()
        print(f"Token do perfil @{conferir_conta(token)}.")
        return 0
    except (ErroInstagram, config.ErroConfig) as e:
        print(f"Erro: {e}")
        return 1


def registrar(sub) -> None:
    p = sub.add_parser("instagram", help="Publica ou testa o Instagram direto, sem passar pela fila.")
    s = p.add_subparsers(dest="instagram_cmd", required=True)
    c = s.add_parser("conta", help="Confere de qual perfil é o token.")
    c.set_defaults(func=_cmd_conta)
    for nome, ajuda, fn in (("reel", "Publica um Reel.", _cmd_reel), ("carrossel", "Publica de 1 a 10 imagens.", _cmd_carrossel)):
        q = s.add_parser(nome, help=ajuda)
        if nome == "reel":
            q.add_argument("video")
            q.add_argument("--capa")
        else:
            q.add_argument("imagens", nargs="+")
        q.add_argument("--legenda")
        q.add_argument("--legenda-txt", help="textos.txt com o bloco INSTAGRAM.")
        q.add_argument("--confirmar", action="store_true", help="Sem isso só testa e nada vai ao perfil.")
        q.set_defaults(func=fn)
