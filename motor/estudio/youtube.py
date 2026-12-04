"""Publicação de Shorts e vídeos no YouTube pela YouTube Data API v3.

OAuth pelos dois arquivos de [youtube]: arquivo_cliente (baixado do Google Cloud) e arquivo_token
(criado por "python3 -m estudio youtube login"). Nenhum dos dois entra no repositório.

A capa é tratada à parte do envio do vídeo. O YouTube só gera a capa vertical de um Short depois
que o vídeo foi processado e está público, então a capa pode precisar de mais de uma tentativa.
Repetir a capa nunca reenvia o vídeo.
"""
import json
import os
import shutil
import subprocess
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

from . import config
from .instagram import ErroIncerto

ESCOPO = "https://www.googleapis.com/auth/youtube"
URL_AUTORIZAR = "https://accounts.google.com/o/oauth2/v2/auth"
URL_TOKEN = "https://oauth2.googleapis.com/token"
API = "https://www.googleapis.com/youtube/v3"
API_ENVIO = "https://www.googleapis.com/upload/youtube/v3"
REDIRECIONAMENTO = "http://localhost:8080"
LIMITE_CAPA = 2_000_000  # a API recusa capa maior que 2 MB


class ErroYoutube(Exception):
    pass


def _dormir(segundos: float) -> None:
    time.sleep(segundos)


def _abrir(req: urllib.request.Request, timeout: int = 60) -> tuple[dict, bytes]:
    """Uma chamada HTTP. Devolve (cabeçalhos, corpo). Os testes trocam por uma função simulada."""
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return dict(r.headers), r.read()
    except urllib.error.HTTPError as e:
        raise ErroYoutube(f"o YouTube respondeu {e.code}: {e.read().decode(errors='replace')[:600]}") from None
    except (urllib.error.URLError, TimeoutError) as e:
        raise ErroYoutube(f"falha de rede ao falar com o YouTube ({type(e).__name__})") from None


def _cfg() -> dict:
    return config.secao("youtube")


def _ler_json(arquivo: str) -> dict:
    caminho = Path(arquivo).expanduser()
    if not caminho.is_file():
        raise ErroYoutube(f"Não achei {caminho}. Rode 'python3 -m estudio youtube login' depois de baixar o arquivo do cliente.")
    return json.loads(caminho.read_text(encoding="utf-8"))


def _cliente_e_tipo() -> tuple[dict, str]:
    """O cliente OAuth e o tipo dele: "installed" (App para computador) ou "web" (Aplicativo da Web)."""
    dados = _ler_json(_cfg().get("arquivo_cliente", ""))
    if dados.get("installed"):
        return dados["installed"], "installed"
    if dados.get("web"):
        return dados["web"], "web"
    return dados, "installed"


def _cliente() -> dict:
    return _cliente_e_tipo()[0]


def redirecionamento(cliente: dict, tipo: str = "installed") -> str:
    """Para onde o Google leva o navegador no login pelo terminal. A pessoa cola o endereço da barra do navegador,
    por isso tem de ser um endereço que não responde por si só: http://localhost:8080.
    App para computador aceita localhost em qualquer porta. Aplicativo da Web só aceita as URIs cadastradas,
    então precisa ter http://localhost:8080 na lista. Sem isso, a tela Conexões do painel é o caminho."""
    if tipo == "web" and REDIRECIONAMENTO not in (cliente.get("redirect_uris") or []):
        raise ErroYoutube(f"Este cliente é do tipo Aplicativo da Web e não lista {REDIRECIONAMENTO} entre as URIs de redirecionamento. "
                          "Adicione essa URI ao cliente no Google Cloud para usar o terminal, ou conecte pela tela Conexões do painel.")
    return REDIRECIONAMENTO


def _gravar_json_seguro(caminho: Path, dados: dict) -> None:
    caminho.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=caminho.parent, prefix=".tmp-")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(dados, f, indent=1)
        os.chmod(tmp, 0o600)
        os.replace(tmp, caminho)
    except BaseException:
        Path(tmp).unlink(missing_ok=True)
        raise


_cache_acesso: dict = {}


def token_acesso() -> str:
    """Troca o refresh token por um token de acesso (guardado na memória até quase vencer)."""
    if _cache_acesso.get("vale_ate", 0) > time.time() + 60:
        return _cache_acesso["token"]
    cliente = _cliente()
    refresh = _ler_json(_cfg().get("arquivo_token", "")).get("refresh_token")
    if not refresh:
        raise ErroYoutube("O arquivo de token não tem refresh_token. Rode o login de novo.")
    corpo = urllib.parse.urlencode({"client_id": cliente["client_id"], "client_secret": cliente["client_secret"],
                                    "refresh_token": refresh, "grant_type": "refresh_token"}).encode()
    _, resp = _abrir(urllib.request.Request(URL_TOKEN, data=corpo))
    dados = json.loads(resp)
    _cache_acesso.update(token=dados["access_token"], vale_ate=time.time() + int(dados.get("expires_in", 3000)))
    return dados["access_token"]


def _autorizado(url: str, metodo: str = "GET", dados: bytes | None = None, tipo: str | None = None) -> tuple[dict, bytes]:
    cab = {"Authorization": f"Bearer {token_acesso()}"}
    if tipo:
        cab["Content-Type"] = tipo
    return _abrir(urllib.request.Request(url, data=dados, method=metodo, headers=cab))


# ---------------------------------------------------------------- login

def url_de_login(cliente: dict, estado: str, destino: str = REDIRECIONAMENTO) -> str:
    return URL_AUTORIZAR + "?" + urllib.parse.urlencode({
        "client_id": cliente["client_id"], "redirect_uri": destino, "response_type": "code",
        "scope": ESCOPO, "access_type": "offline", "prompt": "consent", "state": estado})


def extrair_codigo(colado: str, estado: str) -> str:
    """Aceita o código puro ou o endereço inteiro para onde o navegador foi levado."""
    colado = colado.strip()
    if colado.startswith("http"):
        q = urllib.parse.parse_qs(urllib.parse.urlsplit(colado).query)
        if q.get("state", [estado])[0] != estado:
            raise ErroYoutube("O endereço colado não é desta tentativa de login. Comece de novo.")
        if "error" in q:
            raise ErroYoutube(f"O Google recusou o acesso ({q['error'][0]}).")
        colado = (q.get("code") or [""])[0]
    if not colado:
        raise ErroYoutube("Não achei o código no que você colou.")
    return colado


def login() -> None:
    cliente, tipo = _cliente_e_tipo()
    destino = redirecionamento(cliente, tipo)
    estado = os.urandom(8).hex()
    print("1. Abra este endereço no navegador e autorize o acesso ao seu canal:\n")
    print(url_de_login(cliente, estado, destino))
    print("\n2. O navegador vai tentar abrir localhost e mostrar erro de conexão. Isso é normal.")
    print("   Copie o endereço completo que aparece na barra do navegador e cole aqui.\n")
    codigo = extrair_codigo(input("Endereço ou código: "), estado)
    corpo = urllib.parse.urlencode({"code": codigo, "client_id": cliente["client_id"],
                                    "client_secret": cliente["client_secret"],
                                    "redirect_uri": destino, "grant_type": "authorization_code"}).encode()
    _, resp = _abrir(urllib.request.Request(URL_TOKEN, data=corpo))
    dados = json.loads(resp)
    if not dados.get("refresh_token"):
        raise ErroYoutube("O Google não devolveu refresh_token. Remova o acesso antigo em myaccount.google.com/permissions e tente de novo.")
    _gravar_json_seguro(Path(_cfg().get("arquivo_token", "")).expanduser(), {"refresh_token": dados["refresh_token"]})
    print("Pronto. O login do YouTube foi salvo.")


# ---------------------------------------------------------------- vídeo

def eh_vertical(video) -> bool:
    """True se o vídeo é em pé (Short). Sem o ffprobe instalado, assume que é."""
    if not shutil.which("ffprobe"):
        return True
    r = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
                        "stream=width,height:stream_tags=rotate:stream_side_data=rotation",
                        "-of", "json", str(video)], capture_output=True, text=True)
    try:
        st = (json.loads(r.stdout or "{}").get("streams") or [{}])[0]
        w, h = int(st["width"]), int(st["height"])
        rot = abs(int(((st.get("side_data_list") or [{}])[0].get("rotation")) or (st.get("tags") or {}).get("rotate") or 0))
    except (ValueError, KeyError, TypeError):
        return True
    if rot in (90, 270):
        w, h = h, w
    return h > w


def publicar(video, titulo: str, descricao: str = "", confirmar: bool = False) -> str:
    """Envia o vídeo e devolve o link. Sem confirmar só descreve o que faria, sem tocar na rede.
    Se o envio falhar depois de iniciado, o vídeo pode ter subido: quem chamou não deve reenviar sozinho."""
    video = Path(video)
    cfg = _cfg()
    privacidade = cfg.get("privacidade", "public")
    if not confirmar:
        return f'ensaio: subiria {video.name} como {privacidade}, título "{titulo}"'
    meta = {"snippet": {"title": titulo[:100], "description": descricao[:5000], "categoryId": str(cfg.get("categoria", "22"))},
            "status": {"privacyStatus": privacidade, "selfDeclaredMadeForKids": False}}
    tamanho = video.stat().st_size
    cab, _ = _autorizado(f"{API_ENVIO}/videos?uploadType=resumable&part=snippet,status", "POST",
                         json.dumps(meta).encode(), "application/json; charset=UTF-8")
    destino = {k.lower(): v for k, v in cab.items()}.get("location")
    if not destino:
        raise ErroYoutube("o YouTube não devolveu o endereço de envio")
    try:
        with video.open("rb") as f:
            req = urllib.request.Request(destino, data=f, method="PUT",
                                         headers={"Content-Type": "video/mp4", "Content-Length": str(tamanho)})
            _, resp = _abrir(req, timeout=3600)
        vid = json.loads(resp)["id"]
    except Exception as e:  # o vídeo pode ter subido: a fila trata como incerto e nunca reenvia sozinha
        raise ErroIncerto(f"o envio terminou sem confirmação, o vídeo pode ter subido ({e}). Confira no YouTube Studio.") from None
    try:
        vertical = eh_vertical(video)
    except Exception:
        vertical = True
    return f"https://youtube.com/shorts/{vid}" if vertical else f"https://youtube.com/watch?v={vid}"


def status_video(video_id: str) -> dict | None:
    """Status do vídeo no canal, ou None se ele não existe."""
    _, resp = _autorizado(f"{API}/videos?part=status&id={urllib.parse.quote(video_id)}")
    return (json.loads(resp).get("items") or [{}])[0].get("status")


# ---------------------------------------------------------------- capa

def _jpg_para_capa(imagem: Path) -> bytes:
    """Capa em JPG com menos de 2 MB. Outros formatos passam pelo ffmpeg, se instalado."""
    if imagem.suffix.lower() in (".jpg", ".jpeg") and imagem.stat().st_size < LIMITE_CAPA:
        return imagem.read_bytes()
    if not shutil.which("ffmpeg"):
        raise ErroYoutube(f"{imagem.name} precisa ser JPG com menos de 2 MB (ou instale o ffmpeg para converter).")
    with tempfile.TemporaryDirectory() as tmp:
        jpg = Path(tmp) / "capa.jpg"
        for q in ("3", "6", "10", "18"):
            subprocess.run(["ffmpeg", "-y", "-v", "error", "-i", str(imagem), "-q:v", q, str(jpg)], check=True)
            if jpg.stat().st_size < LIMITE_CAPA:
                break
        return jpg.read_bytes()


def enviar_capa(video_id: str, imagem) -> None:
    _autorizado(f"{API_ENVIO}/thumbnails/set?videoId={urllib.parse.quote(video_id)}", "POST",
                _jpg_para_capa(Path(imagem)), "image/jpeg")


def capa_vertical_ok(video_id: str, espera: float = 30) -> bool:
    """A capa vertical (sardefault) existe quando esse endereço responde 200."""
    _dormir(espera)
    try:
        r = urllib.request.urlopen(f"https://i.ytimg.com/vi/{video_id}/sardefault.jpg", timeout=30)
        return r.status == 200
    except Exception:
        return False


def capa_com_tentativas(video_id: str, imagem, esperas=(0, 20, 60), vertical: bool = True) -> str | None:
    """Até 3 tentativas. Devolve None se a capa entrou, ou o último erro."""
    erro = None
    for n, espera in enumerate(esperas):
        _dormir(espera)
        if n and vertical and capa_vertical_ok(video_id, 0):
            return None  # a versão vertical demorou a aparecer, mas já está no ar
        try:
            enviar_capa(video_id, imagem)
        except Exception as e:
            erro = str(e)
            continue
        if not vertical or capa_vertical_ok(video_id):
            return None
        erro = "a capa vertical não apareceu"
    return erro


def repor_capa(video_id: str, imagem, vertical: bool = True) -> tuple[str, str]:
    """Só a capa, sem reenviar o vídeo. Devolve (resultado, mensagem), com resultado em
    "ok", "espera" (vídeo ainda não processado ou não público), "falha" (tente de novo depois) ou "desistir"."""
    try:
        st = status_video(video_id)
    except ErroYoutube as e:
        return "falha", str(e)[-300:]
    if not st or st.get("uploadStatus") in ("failed", "rejected"):
        return "desistir", f"o vídeo está {(st or {}).get('uploadStatus', 'ausente')} no canal"
    if st.get("uploadStatus") != "processed" or st.get("privacyStatus") != "public":
        return "espera", f"vídeo {st.get('uploadStatus')}/{st.get('privacyStatus')}, a capa só vale processado e público"
    erro = capa_com_tentativas(video_id, imagem, vertical=vertical)
    return ("ok", "capa posta") if erro is None else ("falha", erro[-300:])


# ---------------------------------------------------------------- linha de comando

def _executar(fn) -> int:
    try:
        fn()
        return 0
    except (ErroYoutube, ErroIncerto, config.ErroConfig) as e:
        print(f"Erro: {e}")
        return 1


def _cmd_login(args) -> int:
    return _executar(login)


def _cmd_publicar(args) -> int:
    return _executar(lambda: (print(publicar(args.video, args.titulo, args.descricao, args.confirmar)),
                              None if args.confirmar else print("Era só um teste. Para enviar de verdade, acrescente --confirmar.")))


def _cmd_capa(args) -> int:
    def fazer():
        if not args.confirmar:
            print(f"Simulação: poria a capa em {args.video_id}. Acrescente --confirmar para valer.")
            return
        res, msg = repor_capa(args.video_id, args.capa, vertical=not args.horizontal)
        print(f"{res}: {msg}")
        if res != "ok":
            raise ErroYoutube("a capa não foi posta")
    return _executar(fazer)


def _cmd_status(args) -> int:
    return _executar(lambda: print(json.dumps(status_video(args.video_id), ensure_ascii=False)))


def registrar(sub) -> None:
    p = sub.add_parser("youtube", help="Login, envio e capa do YouTube, direto, sem passar pela fila.")
    s = p.add_subparsers(dest="youtube_cmd", required=True)
    s.add_parser("login", help="Autoriza o Estúdio a publicar no seu canal (feito uma vez).").set_defaults(func=_cmd_login)
    e = s.add_parser("publicar", help="Envia um vídeo.")
    e.add_argument("video")
    e.add_argument("--titulo", required=True)
    e.add_argument("--descricao", default="")
    e.add_argument("--confirmar", action="store_true", help="Sem isso só descreve o que faria.")
    e.set_defaults(func=_cmd_publicar)
    c = s.add_parser("capa", help="Põe só a capa de um vídeo já enviado.")
    c.add_argument("video_id")
    c.add_argument("--capa", required=True)
    c.add_argument("--horizontal", action="store_true", help="Vídeo deitado, sem capa vertical para conferir.")
    c.add_argument("--confirmar", action="store_true")
    c.set_defaults(func=_cmd_capa)
    t = s.add_parser("status", help="Mostra o status de um vídeo do canal.")
    t.add_argument("video_id")
    t.set_defaults(func=_cmd_status)
