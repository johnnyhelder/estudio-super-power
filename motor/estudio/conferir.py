"""Conferência das conexões do Estúdio.

Testa cada coisa que está ligada no estudio.toml e escreve uma linha por item
  OK     está funcionando
  FALTA  você ainda precisa fornecer algo (a linha diz o quê)
  ERRO   tentei e falhou (a linha diz o que fazer)

Só lê. Não publica nada e não manda mensagem, a não ser que você peça com --enviar-aviso.
O código de saída é diferente de zero se houver algum ERRO.

Uso
  python3 -m estudio conferir
  python3 -m estudio conferir --enviar-aviso
"""
import argparse
import base64
import json
import os
import shutil
import stat
import sys
import tempfile
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

from . import config
from . import gpu
from .instalar import SENHA_MIN

OK, FALTA, ERRO = "OK", "FALTA", "ERRO"


# ---------------------------------------------------------------- rede (trocadas nos testes)

def http_get(url, timeout=15, cabecalhos=None):
    """Devolve (código, texto). Erro de conexão levanta OSError."""
    req = urllib.request.Request(url, headers=cabecalhos or {})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, r.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode("utf-8", "replace")
    except urllib.error.URLError as e:
        raise OSError(str(e.reason)) from None


def http_post(url, dados, timeout=15):
    """Envia um formulário. Devolve (código, texto)."""
    req = urllib.request.Request(url, data=urllib.parse.urlencode(dados).encode(), method="POST")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, r.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode("utf-8", "replace")
    except urllib.error.URLError as e:
        raise OSError(str(e.reason)) from None


def achar_chromium(caminho_config=""):
    """Devolve (caminho do Chromium ou None, explicação)."""
    if caminho_config:
        p = Path(caminho_config).expanduser()
        if p.is_file() and os.access(p, os.X_OK):
            return str(p), ""
        return None, f"o arquivo indicado em carrossel.chromium não existe ou não executa: {p}"
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        return None, "playwright"
    try:
        with sync_playwright() as pw:
            p = pw.chromium.executable_path
        if p and Path(p).exists():
            return p, ""
    except Exception as e:
        return None, f"playwright falhou ({type(e).__name__})"
    return None, "chromium"


# ---------------------------------------------------------------- utilidades

def _item(estado, nome, detalhe):
    return (estado, nome, detalhe)


def _json(texto):
    try:
        v = json.loads(texto)
        return v if isinstance(v, dict) else {}
    except ValueError:
        return {}


def _limpar(texto, segredos):
    for s in segredos:
        if s:
            texto = texto.replace(s, "***")
    return texto


def _erro_api(corpo):
    e = _json(corpo).get("error")
    if isinstance(e, dict):
        return str(e.get("message", ""))[:160]
    if isinstance(e, str):
        return e[:160]
    return ""


# ---------------------------------------------------------------- verificações

def verif_arquivos(caminho):
    if not caminho.is_file():
        return [_item(FALTA, "Configuração", f"não achei {caminho}. Rode 'estudio instalar'")], None
    try:
        cfg = config.carregar(recarregar=True)
    except Exception as e:
        return [_item(ERRO, "Configuração", f"o estudio.toml tem um erro de escrita ({e}). Abra o arquivo e corrija")], None
    itens = [_item(OK, "Configuração", str(caminho))]
    env = Path(cfg.get("pastas", {}).get("env", config.pasta_dados() / ".env")).expanduser()
    if not env.is_file():
        itens.append(_item(FALTA, "Segredos", f"não achei {env}. Rode 'estudio instalar'"))
    else:
        modo = stat.S_IMODE(env.stat().st_mode)
        if modo & 0o077:
            itens.append(_item(ERRO, "Segredos", f"{env} está legível por outras pessoas. Rode: chmod 600 {env}"))
        else:
            itens.append(_item(OK, "Segredos", f"{env} com permissão 600"))
    return itens, cfg


def _gravavel(pasta):
    pasta = Path(pasta).expanduser()
    pasta.mkdir(parents=True, exist_ok=True)
    fd, nome = tempfile.mkstemp(dir=pasta, prefix=".teste-")
    os.close(fd)
    os.unlink(nome)


def verif_pastas(cfg):
    pastas = [("dados", config.pasta_dados())]
    if cfg.get("midia", {}).get("modo") == "pasta":
        pastas.append(("mídia pública", Path(cfg.get("midia", {}).get("pasta", {}).get("dir", config.pasta_dados() / "midia-publica"))))
    itens = []
    for nome, p in pastas:
        try:
            _gravavel(p)
            itens.append(_item(OK, f"Pasta {nome}", str(Path(p).expanduser())))
        except OSError:
            itens.append(_item(ERRO, f"Pasta {nome}", f"não consigo gravar em {p}. Rode: sudo mkdir -p {p} && sudo chown $USER {p}"))
    return itens


def verif_programas(cfg):
    itens = []
    if sys.version_info >= (3, 11):
        itens.append(_item(OK, "Python", sys.version.split()[0]))
    else:
        itens.append(_item(ERRO, "Python", f"versão {sys.version.split()[0]} é antiga. Instale o Python 3.11 ou mais novo"))
    if shutil.which("ffmpeg") and shutil.which("ffprobe"):
        itens.append(_item(OK, "ffmpeg", shutil.which("ffmpeg")))
    else:
        itens.append(_item(FALTA, "ffmpeg", "instale com 'sudo apt install ffmpeg' (Linux) ou 'brew install ffmpeg' (Mac)"))
    caminho, motivo = achar_chromium(cfg.get("carrossel", {}).get("chromium", ""))
    if caminho:
        itens.append(_item(OK, "Chromium", caminho))
    elif motivo == "playwright":
        itens.append(_item(FALTA, "Chromium", "instale com 'pip install playwright' e depois 'python3 -m playwright install chromium'"))
    elif motivo == "chromium":
        itens.append(_item(FALTA, "Chromium", "rode 'python3 -m playwright install chromium'"))
    else:
        itens.append(_item(ERRO, "Chromium", motivo))
    return itens


def verif_instagram(cfg):
    ig = cfg.get("instagram", {})
    if not ig.get("ativo"):
        return [_item(OK, "Instagram", "desligado (no estudio.toml ou na tela Conexões), nada a testar")]
    token = config.segredo(ig.get("var_token", "INSTAGRAM_TOKEN"), obrigatorio=False)
    uid = config.segredo(ig.get("var_user_id", "INSTAGRAM_USER_ID"), obrigatorio=False)
    if not token:
        return [_item(FALTA, "Instagram", f"falta {ig.get('var_token', 'INSTAGRAM_TOKEN')} no arquivo de segredos. Conecte pela tela Conexões do painel ou veja docs/CONECTAR-INSTAGRAM.md")]
    if not uid:
        return [_item(FALTA, "Instagram", f"falta {ig.get('var_user_id', 'INSTAGRAM_USER_ID')} no arquivo de segredos. Conecte pela tela Conexões do painel ou veja docs/CONECTAR-INSTAGRAM.md")]
    url = (f"https://graph.instagram.com/{ig.get('api_versao', 'v21.0')}/me?fields=user_id,username"
           f"&access_token={urllib.parse.quote(token)}")
    try:
        codigo, corpo = http_get(url)
    except OSError as e:
        return [_item(ERRO, "Instagram", _limpar(f"sem conexão com a Meta ({e}). Confira a internet deste computador", [token]))]
    dados = _json(corpo)
    if codigo != 200 or "username" not in dados:
        msg = _limpar(_erro_api(corpo), [token])
        extra = f" ({msg})" if msg else ""
        return [_item(ERRO, "Instagram", f"a Meta recusou o token, código {codigo}{extra}. Gere um token novo e cole na tela Conexões do painel (ou veja docs/CONECTAR-INSTAGRAM.md)")]
    quem = dados["username"]
    ids = {str(dados.get("user_id", "")), str(dados.get("id", ""))}
    if str(uid) not in ids:
        return [_item(ERRO, "Instagram", f"o token é da conta @{quem}, mas {ig.get('var_user_id')} aponta para outra. Corrija o ID no arquivo de segredos")]
    esperado = cfg.get("projeto", {}).get("perfil", "").lstrip("@").lower()
    if esperado and esperado != quem.lower():
        return [_item(ERRO, "Instagram", f"o token é da conta @{quem}, mas o projeto diz @{esperado}. Gere o token na conta certa")]
    return [_item(OK, "Instagram", f"conectado como @{quem}")]


def _credenciais_google(arq_cliente, token):
    c = {}
    try:
        bruto = json.loads(Path(arq_cliente).expanduser().read_text(encoding="utf-8"))
        c = bruto.get("installed") or bruto.get("web") or bruto
    except (OSError, ValueError):
        pass
    return (token.get("client_id") or c.get("client_id", ""), token.get("client_secret") or c.get("client_secret", ""))


def verif_youtube(cfg):
    yt = cfg.get("youtube", {})
    if not yt.get("ativo"):
        return [_item(OK, "YouTube", "desligado (no estudio.toml ou na tela Conexões), nada a testar")]
    cliente = Path(yt.get("arquivo_cliente", "")).expanduser()
    arq_token = Path(yt.get("arquivo_token", "")).expanduser()
    if not cliente.is_file():
        return [_item(FALTA, "YouTube", f"não achei o arquivo do cliente em {cliente}. Envie na tela Conexões do painel ou veja docs/CONECTAR-YOUTUBE.md, passo 6")]
    if not arq_token.is_file():
        return [_item(FALTA, "YouTube", f"ainda não há login em {arq_token}. Toque em Conectar com o Google na tela Conexões do painel ou veja docs/CONECTAR-YOUTUBE.md, passo 7")]
    try:
        token = json.loads(arq_token.read_text(encoding="utf-8"))
    except ValueError:
        return [_item(ERRO, "YouTube", f"o arquivo {arq_token} está corrompido. Apague e refaça o login pela tela Conexões do painel (ou docs/CONECTAR-YOUTUBE.md, passo 7)")]
    refresh = token.get("refresh_token", "")
    cid, csec = _credenciais_google(cliente, token)
    if not (refresh and cid):
        return [_item(ERRO, "YouTube", "o login salvo está incompleto. Refaça o login pela tela Conexões do painel (ou docs/CONECTAR-YOUTUBE.md, passo 7)")]
    try:
        codigo, corpo = http_post("https://oauth2.googleapis.com/token", {
            "grant_type": "refresh_token", "refresh_token": refresh, "client_id": cid, "client_secret": csec})
    except OSError as e:
        return [_item(ERRO, "YouTube", f"sem conexão com o Google ({e})")]
    acesso = _json(corpo).get("access_token", "")
    if codigo != 200 or not acesso:
        return [_item(ERRO, "YouTube", "o Google recusou a renovação do login. Refaça o login pela tela Conexões do painel (ou docs/CONECTAR-YOUTUBE.md, passo 7)")]
    try:
        codigo, corpo = http_get("https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true",
                                 cabecalhos={"Authorization": f"Bearer {acesso}"})
        itens = _json(corpo).get("items") or []
    except OSError:
        codigo, itens = 0, []
    if codigo == 200 and itens:
        return [_item(OK, "YouTube", f"login renovável, canal '{itens[0].get('snippet', {}).get('title', '?')}'. Confira se é o canal certo")]
    return [_item(ERRO, "YouTube", "o login renova, mas não achei um canal nele. Refaça o login escolhendo o canal certo, pela tela Conexões do painel (ou passo 7 do guia)")]


def _importar_midia():
    try:
        from estudio import midia
        return midia
    except ImportError:
        return None


# JPEG válido de 8x8 pixels. O teste de mídia usa uma imagem de verdade, porque o painel só serve imagem e vídeo.
JPEG_TESTE = base64.b64decode(
    "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDABALDA4MChAODQ4SERATGCgaGBYWGDEjJR0oOjM9PDkzODdASFxOQERX"
    "RTc4UG1RV19iZ2hnPk1xeXBkeFxlZ2P/2wBDARESEhgVGC8aGi9jQjhCY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2Nj"
    "Y2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2P/wAARCAAIAAgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAA"
    "AAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAk"
    "M2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKT"
    "lJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QA"
    "HwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdh"
    "cRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hp"
    "anN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk"
    "5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwCSiiivGPWP/9k="
)


def verif_midia(cfg):
    m = cfg.get("midia", {})
    modo = m.get("modo", "pasta")
    if modo == "pasta":
        base = m.get("pasta", {}).get("url_base", "")
        if not base or "exemplo.com" in base:
            return [_item(FALTA, "Mídia pública", "troque url_base em [midia.pasta] pelo seu domínio de verdade")]
        if not config.segredo(m.get("pasta", {}).get("var_segredo", "MIDIA_SEGREDO"), obrigatorio=False):
            return [_item(FALTA, "Mídia pública", "falta MIDIA_SEGREDO no arquivo de segredos. Rode 'estudio instalar --substituir'")]
    elif modo == "oci":
        o = m.get("oci", {})
        if not o.get("bucket") or o.get("bucket") == "meu-bucket":
            return [_item(FALTA, "Mídia pública", "preencha o nome do seu bucket em [midia.oci] do estudio.toml")]
        if not Path(o.get("arquivo_config", "~/.oci/config")).expanduser().is_file():
            return [_item(FALTA, "Mídia pública", "não achei o arquivo ~/.oci/config. Instale a ferramenta de linha de comando da Oracle e rode 'oci setup config'")]
    else:
        return [_item(ERRO, "Mídia pública", f"modo '{modo}' desconhecido. Use 'pasta' ou 'oci'")]
    midia = _importar_midia()
    if midia is None:
        return [_item(FALTA, "Mídia pública", "o módulo de mídia não está instalado nesta cópia do Estúdio")]
    with tempfile.TemporaryDirectory(prefix="estudio-midia-") as tmp:
        arq = Path(tmp) / "teste-conexao.jpg"
        arq.write_bytes(JPEG_TESTE)
        ref = None
        try:
            r = midia.publicar(arq)
            url, ref = (r[0], r[1]) if isinstance(r, (tuple, list)) and len(r) > 1 else (r, r)
            if not isinstance(url, str) or not url.startswith("http"):
                return [_item(ERRO, "Mídia pública", "o módulo de mídia não devolveu um link válido")]
            try:
                codigo, _ = http_get(url)
            except OSError as e:
                return [_item(ERRO, "Mídia pública", f"gravei o arquivo, mas o link não abre de fora ({e}). Confira domínio, HTTPS e a porta aberta")]
            if codigo != 200:
                return [_item(ERRO, "Mídia pública", f"o link devolveu o código {codigo}. Confira se o servidor web serve a pasta de mídia")]
            return [_item(OK, "Mídia pública", f"arquivo gravado e link aberto de fora ({modo})")]
        except Exception as e:
            return [_item(ERRO, "Mídia pública", f"não consegui publicar um arquivo de teste ({type(e).__name__}: {str(e)[:120]})")]
        finally:
            if ref is not None:
                try:
                    midia.remover(ref)
                except Exception:
                    pass


def verif_telegram(cfg, enviar):
    av = cfg.get("avisos", {})
    if av.get("modo", "nenhum") != "telegram":
        return [_item(OK, "Telegram", "desligado (no estudio.toml ou na tela Conexões), nada a testar")]
    token = config.segredo(av.get("var_token", "TELEGRAM_BOT_TOKEN"), obrigatorio=False)
    chat = config.segredo(av.get("var_chat", "TELEGRAM_CHAT_ID"), obrigatorio=False)
    if not token:
        return [_item(FALTA, "Telegram", f"falta {av.get('var_token')} no arquivo de segredos. Crie um bot falando com o @BotFather e cole o token na tela Conexões do painel")]
    if not chat:
        return [_item(FALTA, "Telegram", f"falta {av.get('var_chat')} no arquivo de segredos. A tela Conexões do painel detecta o seu chat")]
    try:
        codigo, corpo = http_get(f"https://api.telegram.org/bot{token}/getMe")
    except OSError as e:
        return [_item(ERRO, "Telegram", _limpar(f"sem conexão com o Telegram ({e})", [token]))]
    d = _json(corpo)
    if codigo != 200 or not d.get("ok"):
        return [_item(ERRO, "Telegram", "o Telegram não aceitou o token. Copie de novo com o @BotFather")]
    nome = d.get("result", {}).get("username", "?")
    if not enviar:
        return [_item(OK, "Telegram", f"bot @{nome} respondeu. Use --enviar-aviso para mandar uma mensagem de teste")]
    try:
        codigo, corpo = http_post(f"https://api.telegram.org/bot{token}/sendMessage",
                                  {"chat_id": chat, "text": "Conferência do Estúdio: este aviso chegou."})
    except OSError as e:
        return [_item(ERRO, "Telegram", _limpar(f"não consegui enviar ({e})", [token]))]
    if codigo == 200 and _json(corpo).get("ok"):
        return [_item(OK, "Telegram", f"bot @{nome} respondeu e a mensagem de teste foi enviada")]
    return [_item(ERRO, "Telegram", "o bot existe, mas não conseguiu escrever no chat. Abra o bot no Telegram, toque em Iniciar e confira o ID do chat")]


def verif_painel(cfg):
    """Modo de entrada do painel. Não chama a rede."""
    p = cfg.get("painel", {})
    if config.modo_login() != "email":
        senha = config.segredo(p.get("var_senha", "PAINEL_SENHA"), obrigatorio=False)
        if senha and len(senha) < SENHA_MIN:
            return [_item(ERRO, "Painel", f"a senha do painel tem menos de {SENHA_MIN} caracteres e o painel recusa o login. Defina uma com {SENHA_MIN} caracteres ou mais no arquivo de segredos ({p.get('var_senha', 'PAINEL_SENHA')})")]
        return [_item(OK, "Painel", "entra com senha")]
    faltas = []
    if not config.segredo(p.get("var_resend", "RESEND_API_KEY"), obrigatorio=False):
        faltas.append(f"falta {p.get('var_resend', 'RESEND_API_KEY')} (chave do Resend)")
    if not p.get("remetente"):
        faltas.append("falta o remetente")
    if len(config.segredo(p.get("var_segredo_sessao", "PAINEL_SEGREDO"), obrigatorio=False)) < 16:
        faltas.append(f"falta {p.get('var_segredo_sessao', 'PAINEL_SEGREDO')} (segredo de sessão, 16 caracteres ou mais)")
    if faltas:
        return [_item(FALTA, "Painel", "entra por e-mail, mas " + "; ".join(faltas) + ". Coloque o que falta no arquivo de segredos e rode python3 -m estudio painel acesso-email, ou veja o cartão Acesso por e-mail na tela Conexões. Para entrar agora, python3 -m estudio painel codigo")]
    n = len(config.lista_de_emails(p.get("emails")) or [])
    return [_item(OK, "Painel", f"entra por código enviado por e-mail ({n} e-mail{'s' if n != 1 else ''} com acesso, chave do Resend salva)")]


def verif_gpu(cfg):
    estado, texto = gpu.verificar(cfg.get("gpu", {}))
    return [_item(estado, "GPU", texto)]


def verif_servicos(cfg):
    """Uma linha por serviço com chave (imagens, pesquisa, voz e avatar) que já tem chave salva. Não chama a rede:
    quem confere a chave de verdade é a tela Conexões do painel, na hora de salvar."""
    itens = []
    for sid, (nome, _) in config.SERVICOS_CHAVE.items():
        var = config.var_servico(sid)
        if config.segredo(var, obrigatorio=False):
            funcao = "usada na tela Imagens do painel" if sid in ("pexels", "pixabay", "unsplash") else "chave guardada, a função chega numa próxima versão"
            itens.append(_item(OK, nome, f"chave salva em {var}, {funcao}"))
    return itens


# ---------------------------------------------------------------- execução

def conferir(enviar_aviso=False):
    """Devolve a lista de (estado, item, detalhe)."""
    itens, cfg = verif_arquivos(config.caminho_config())
    if cfg is None:
        return itens + _sem_config()
    etapas = [lambda: verif_pastas(cfg), lambda: verif_programas(cfg), lambda: verif_instagram(cfg),
              lambda: verif_youtube(cfg), lambda: verif_midia(cfg), lambda: verif_telegram(cfg, enviar_aviso),
              lambda: verif_painel(cfg), lambda: verif_servicos(cfg), lambda: verif_gpu(cfg)]
    for etapa in etapas:
        try:
            itens += etapa()
        except Exception as e:
            itens.append(_item(ERRO, "Conferência", f"falha inesperada ({type(e).__name__}). Rode de novo ou peça ajuda"))
    return itens


def _sem_config():
    itens = [_item(OK if sys.version_info >= (3, 11) else ERRO, "Python", sys.version.split()[0])]
    itens.append(_item(OK if shutil.which("ffmpeg") else FALTA, "ffmpeg",
                       shutil.which("ffmpeg") or "instale com 'sudo apt install ffmpeg' ou 'brew install ffmpeg'"))
    return itens


def executar(args):
    itens = conferir(getattr(args, "enviar_aviso", False))
    for estado, nome, detalhe in itens:
        print(f"{estado:<5} {nome:<14} {detalhe}")
    cont = {e: sum(1 for i in itens if i[0] == e) for e in (OK, FALTA, ERRO)}
    print("")
    print(f"{cont[OK]} ok, {cont[FALTA]} faltando, {cont[ERRO]} com erro.")
    return 1 if cont[ERRO] else 0


def _argumentos(p):
    p.add_argument("--enviar-aviso", action="store_true", help="Manda uma mensagem de teste pelo Telegram.")


def registrar(sub):
    p = sub.add_parser("conferir", help="Testa as conexões configuradas")
    _argumentos(p)
    p.set_defaults(func=executar)
    return p


def main(argv=None):
    p = argparse.ArgumentParser(prog="estudio conferir", description="Testa as conexões do Estúdio.")
    _argumentos(p)
    return executar(p.parse_args(argv))


if __name__ == "__main__":
    sys.exit(main())
