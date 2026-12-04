"""A fila de publicação.

Cada peça é uma pasta em <dados>/fila/<id>/ com:
  peca.json    título, tipo, hora e arquivos (veja o exemplo abaixo)
  textos.txt   blocos INSTAGRAM, YOUTUBE TÍTULO e YOUTUBE DESCRIÇÃO (cada bloco começa na linha com o nome)
  a mídia      vídeo, capa ou slides, dentro da própria pasta

  {
    "titulo": "Nome curto da peça",
    "tipo": "video",                         (ou "carrossel")
    "quando": "2026-01-15 09:00",            (hora do fuso de [projeto])
    "camada": "qualquer texto seu",          (opcional, só para organizar)
    "instagram": {"video": "reel.mp4", "capa": "capa.jpg"},   (carrossel: {"slides": ["01.jpg", "02.jpg"]})
    "youtube": {"video": "short.mp4", "capa": "capa.jpg"},    (opcional, só vídeo)
    "textos": "textos.txt"                   (opcional, esse é o padrão)
  }

Regras que nunca mudam:
  Só sai peça com o arquivo APROVADO. REPROVADO tira a peça da fila.
  Só publica de verdade com o arquivo AO_VIVO na pasta da fila. Sem ele cada peça ensaia uma vez (ensaio.json).
  PARADO na pasta da fila trava tudo.
  Cada passo (instagram, youtube) corre uma única vez. O resultado fica no estado da peça, gravado antes e depois.
  Falha avisa você e o passo NÃO repete sozinho, para não duplicar post. "fila repetir" libera a repetição.
  Peça com "sistema": true nunca publica.
  A capa do YouTube é o único passo que repete sozinho, porque nunca reenvia o vídeo.

Ações do painel chegam como arquivos .json na pasta acoes (nome qualquer, gravados primeiro com outro nome
e renomeados no fim). Cada arquivo tem o formato
  {"peca": "<id>", "acao": "aprovar|reprovar|alterar|legenda|adiar|capa|excluir", "texto": "...", "rede": "...", "slide": 1}
  reprovar  texto = motivo
  alterar   texto = o que mudar (slide opcional)
  legenda   texto = nova legenda do Instagram
  adiar     texto = "AAAA-MM-DD HH:MM"
  capa      texto = nome da imagem dentro da pasta da peça, rede = "instagram" ou "youtube"
  excluir   manda a pasta inteira para a lixeira
"""
import contextlib
import json
import os
import re
import shutil
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

try:
    import fcntl
except ImportError:  # sem fcntl (Windows) a fila roda sem travas de arquivo
    fcntl = None

from . import avisos, config, instagram, youtube

ATRASO_MAX = timedelta(hours=3)
CAPA_ESPERA = timedelta(minutes=30)
CAPA_ESPERA_MAX = timedelta(hours=3)
CAPA_RODADAS = 6
IG_MAX_BYTES = 290 * 1024 * 1024  # a API do Instagram só aceita Reel até 300 MB
CABECALHOS = ("INSTAGRAM", "YOUTUBE TÍTULO", "YOUTUBE DESCRIÇÃO")
PASSOS = ("instagram", "youtube", "capa")
CAPA_NOME = re.compile(r"^[\w][\w.-]*\.(png|jpe?g|webp)$", re.I)
ID_PECA = re.compile(r"[A-Za-z0-9_-]{1,100}")  # só letras ASCII, números, hífen e sublinhado (o painel usa a mesma regra)
TRAVA = ".estado.lock"
TRAVA_GLOBAL = "fila.lock"  # a mesma para "rodar" e "acoes": nunca correm ao mesmo tempo


class ErroFila(Exception):
    pass


# ---------------------------------------------------------------- pastas e tempo

def dir_fila() -> Path:
    return config.pasta("fila")


def dir_lixeira() -> Path:
    return config.pasta("lixeira")


def dir_acoes() -> Path:
    return config.pasta("acoes")


def fuso() -> ZoneInfo:
    return ZoneInfo(config.secao("projeto").get("fuso", "America/Sao_Paulo"))


def _agora() -> datetime:
    return datetime.now(fuso())


def quando(p: dict) -> datetime:
    return datetime.strptime(p["quando"], "%Y-%m-%d %H:%M").replace(tzinfo=fuso())


def pastas_das_pecas() -> list[Path]:
    return sorted(d for d in dir_fila().iterdir() if d.is_dir() and not d.name.startswith("."))


def pasta_da_peca(id_peca: str) -> Path:
    if not ID_PECA.fullmatch(id_peca or ""):
        raise ErroFila(f"Identificador de peça inválido: {id_peca!r}. Use só letras, números, hífen e sublinhado.")
    pasta = dir_fila() / id_peca
    if not (pasta / "peca.json").is_file():
        raise ErroFila(f"Não existe a peça {id_peca}.")
    return pasta


def modo_real() -> bool:
    return (dir_fila() / "AO_VIVO").exists()


def parado() -> bool:
    return (dir_fila() / "PARADO").exists()


# ---------------------------------------------------------------- arquivos e estado

def ler(pasta: Path) -> dict:
    return json.loads((pasta / "peca.json").read_text(encoding="utf-8"))


def _escrever_json(arquivo: Path, dados) -> None:
    tmp = arquivo.with_name(arquivo.name + ".tmp")
    tmp.write_text(json.dumps(dados, ensure_ascii=False, indent=1), encoding="utf-8")
    os.replace(tmp, arquivo)  # quem lê nunca vê o arquivo pela metade


def gravar_peca(pasta: Path, p: dict) -> None:
    _escrever_json(pasta / "peca.json", p)


def estado(pasta: Path, nome: str = "estado.json") -> dict:
    f = pasta / nome
    try:
        return json.loads(f.read_text(encoding="utf-8")) if f.exists() else {}
    except ValueError:
        return {}


@contextlib.contextmanager
def trava(pasta: Path):
    """Trava exclusiva da peça, para ler, mudar e gravar o estado sem um sobrescrever o outro."""
    with open(pasta / TRAVA, "a") as f:
        if fcntl:
            fcntl.flock(f, fcntl.LOCK_EX)
        yield


def mudar(pasta: Path, nome: str, fn) -> dict:
    """Relê o estado do disco, aplica fn e grava. Devolve o estado novo."""
    with trava(pasta):
        est = estado(pasta, nome)
        fn(est)
        _escrever_json(pasta / nome, est)
        return est


@contextlib.contextmanager
def _trava_global(nome: str):
    """Impede duas rodadas ao mesmo tempo (dois agendamentos). Entrega False se já há outra em andamento."""
    with open(config.pasta("estado") / nome, "a") as f:
        if fcntl:
            try:
                fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError:
                yield False
                return
        yield True


# ---------------------------------------------------------------- textos

def _blocos(textos: Path) -> dict:
    try:
        linhas = Path(textos).read_text(encoding="utf-8").splitlines()
    except OSError:
        return {}
    blocos, atual = {}, None
    for linha in linhas:
        if linha.strip() in CABECALHOS:
            atual = linha.strip()
            blocos[atual] = []
        elif atual:
            blocos[atual].append(linha)
    return {k: "\n".join(v).strip() for k, v in blocos.items()}


def bloco(textos, nome: str) -> str:
    """Texto do bloco (da linha com o nome até o próximo nome). Vazio se não existir."""
    return _blocos(textos).get(nome, "")


def trocar_legenda(textos: Path, nova: str) -> None:
    """Troca o bloco INSTAGRAM e mantém os outros. Recusa legenda com uma linha igual a um cabeçalho de bloco."""
    if any(linha.strip() in CABECALHOS for linha in nova.splitlines()):
        raise ErroFila("A legenda não pode ter uma linha só com " + ", ".join(CABECALHOS) + ", porque isso partiria os blocos do textos.txt.")
    blocos = _blocos(textos)
    blocos["INSTAGRAM"] = nova.strip()
    ordem = [c for c in CABECALHOS if c in blocos]
    Path(textos).write_text("\n\n".join(f"{c}\n{blocos[c]}" for c in ordem) + "\n", encoding="utf-8")


# ---------------------------------------------------------------- o que a peça pede

def _ativo(rede: str) -> bool:
    return bool(config.secao(rede).get("ativo", rede == "instagram"))


def passos(p: dict) -> list[str]:
    """Os passos da peça, em ordem. A capa só existe quando há vídeo no YouTube e uma imagem de capa."""
    out = []
    if p.get("instagram") and _ativo("instagram"):
        out.append("instagram")
    if p.get("tipo") == "video" and p.get("youtube") and _ativo("youtube"):
        out.append("youtube")
        if p["youtube"].get("capa"):
            out.append("capa")
    return out


def problemas(pasta: Path) -> list[str]:
    """O que falta para a peça poder sair. Lista vazia significa pronta."""
    try:
        p = ler(pasta)
    except Exception as e:
        return [f"peca.json ilegível ({e})"]
    erros = [] if ID_PECA.fullmatch(pasta.name) else [
        f"o nome da pasta {pasta.name!r} é inválido como identificador. Use só letras, números, hífen e sublinhado"]
    erros += [f"falta {c}" for c in ("titulo", "tipo", "quando") if not p.get(c)]
    if erros:
        return erros
    try:
        quando(p)
    except ValueError:
        erros.append("quando fora do formato AAAA-MM-DD HH:MM")
    if p["tipo"] not in ("video", "carrossel"):
        return erros + ["tipo tem de ser video ou carrossel"]
    textos = pasta / p.get("textos", "textos.txt")
    arquivos = [textos]
    ig, yt = p.get("instagram") or {}, p.get("youtube") or {}
    if not ig and not yt:
        erros.append("a peça não tem instagram nem youtube")
    if ig and not _ativo("instagram"):
        erros.append("a peça pede Instagram, mas [instagram] ativo está desligado")
    if yt and not _ativo("youtube"):
        erros.append("a peça pede YouTube, mas [youtube] ativo está desligado")
    if p["tipo"] == "carrossel":
        slides = ig.get("slides", [])
        if yt:
            erros.append("YouTube é só para vídeo")
        if not 1 <= len(slides) <= 10:
            erros.append("carrossel precisa de 1 a 10 slides")
        arquivos += [pasta / s for s in slides]
    else:
        if ig:
            arquivos += [pasta / v for v in (ig.get("video"), ig.get("capa")) if v]
            if not ig.get("video"):
                erros.append("falta instagram.video")
        if yt:
            arquivos += [pasta / v for v in (yt.get("video"), yt.get("capa")) if v]
            if not yt.get("video"):
                erros.append("falta youtube.video")
    erros += [f"arquivo em falta: {a.name}" for a in arquivos if not a.exists()]
    if textos.exists():
        if ig and not bloco(textos, "INSTAGRAM"):
            erros.append("textos sem o bloco INSTAGRAM")
        if yt and not bloco(textos, "YOUTUBE TÍTULO"):
            erros.append("textos sem o bloco YOUTUBE TÍTULO")
        if yt and len(bloco(textos, "YOUTUBE TÍTULO")) > 100:
            erros.append("o título do YouTube passa de 100 caracteres")
    tam = pasta / ig.get("video", "") if p["tipo"] == "video" and ig.get("video") else None
    if tam and tam.is_file() and tam.stat().st_size > IG_MAX_BYTES:
        erros.append(f"o vídeo do Instagram tem {tam.stat().st_size // 1048576} MiB e a API aceita até 300 MB. Gere uma versão mais leve")
    return erros


def pedidos(pasta: Path) -> list:
    f = pasta / "pedidos.json"
    try:
        return json.loads(f.read_text(encoding="utf-8")) if f.exists() else []
    except ValueError:
        return []


def situacao(pasta: Path, p: dict, est: dict) -> str:
    if p.get("sistema"):
        return "sistema"
    if (pasta / "REPROVADO").exists() and not est.get("fim"):
        return "reprovada"
    if est.get("emcurso"):
        return "publicando"
    if est.get("fim"):
        return "falhou" if est.get("falhas") else "publicada"
    if est.get("falhas"):
        return "falhou"
    if est.get("aviso_atraso"):
        return "atrasada"
    return "aprovada" if (pasta / "APROVADO").exists() else "aguarda"


# ---------------------------------------------------------------- executar um passo

def _executar(pasta: Path, passo: str, p: dict, real: bool) -> str:
    textos = pasta / p.get("textos", "textos.txt")
    if passo == "instagram":
        legenda = bloco(textos, "INSTAGRAM")
        ig = p["instagram"]
        if p["tipo"] == "carrossel":
            return instagram.publicar_carrossel([pasta / s for s in ig["slides"]], legenda, confirmar=real)
        capa = pasta / ig["capa"] if ig.get("capa") else None
        return instagram.publicar_reel(pasta / ig["video"], legenda, capa, confirmar=real)
    if passo == "youtube":
        return youtube.publicar(pasta / p["youtube"]["video"], bloco(textos, "YOUTUBE TÍTULO"),
                                bloco(textos, "YOUTUBE DESCRIÇÃO"), confirmar=real)
    raise ValueError(passo)


def correr_passo(pasta: Path, passo: str, p: dict, real: bool, nome_est: str) -> bool:
    """Corre um passo. Antes de agir marca "emcurso", para uma rodada que morra no meio nunca repetir às cegas."""
    agora = _agora().isoformat()
    if real:
        try:
            mudar(pasta, nome_est, lambda e: e.setdefault("emcurso", {}).__setitem__(passo, agora))
        except OSError as e:  # a pasta sumiu: nada começou, então não publico
            print(f"{pasta.name}: não consegui marcar o passo {passo} ({e}). Parei esta peça.")
            return False
    incerto = False
    try:
        res, ok = _executar(pasta, passo, p, real), True
    except instagram.ErroIncerto as e:
        res, ok, incerto = str(e), False, True
    except Exception as e:
        res, ok = (str(e) or type(e).__name__), False

    def gravar(est):
        (est.get("emcurso") or {}).pop(passo, None)
        if not est.get("emcurso"):
            est.pop("emcurso", None)
        if ok:
            est[passo] = res
            if real and passo == "youtube" and (p.get("youtube") or {}).get("capa"):
                est["capa_pendente"] = {"tentativas": 0, "proxima": agora}
        else:
            est.setdefault("falhas", {})[passo] = res
            if incerto:
                est["falhas"][f"{passo}_incerto"] = True
    try:
        mudar(pasta, nome_est, gravar)
    except OSError as e:  # a pasta sumiu no meio do passo: o resultado não tem onde ficar, então vai no aviso
        print(f"{pasta.name}: não consegui gravar o resultado do passo {passo} ({e}).")
        avisos.avisar(f"A peça \"{p['titulo']}\" sumiu da fila durante o passo {passo}, e o resultado não foi gravado. "
                      f"Resultado: {res[-300:]}\nConfira na rede antes de qualquer nova tentativa.")
        return False
    if not ok:
        avisos.avisar(f"{'Falhou' if real else 'O ensaio falhou'}: {passo} da peça \"{p['titulo']}\".\n{res[-300:]}\n"
                      f"Depois de conferir e corrigir: python3 -m estudio fila repetir {pasta.name} {passo}")
    return ok


def resolver_interrompidos() -> None:
    """Passo marcado "emcurso" no começo de uma rodada = a rodada anterior morreu no meio dele. O post pode ter saído."""
    for pasta in pastas_das_pecas():
        est = estado(pasta)
        if not est.get("emcurso"):
            continue
        titulo = (ler(pasta).get("titulo") if (pasta / "peca.json").exists() else pasta.name)
        for passo in list(est["emcurso"]):
            def gravar(e, passo=passo):
                (e.get("emcurso") or {}).pop(passo, None)
                if not e.get("emcurso"):
                    e.pop("emcurso", None)
                if passo not in e:
                    e.setdefault("falhas", {})[passo] = "a rodada parou no meio deste passo, o post pode ter saído"
                    e["falhas"][f"{passo}_incerto"] = True
            mudar(pasta, "estado.json", gravar)
            avisos.avisar(f"A rodada parou no meio do passo {passo} da peça \"{titulo}\". Confira na rede se saiu. "
                          f"Para publicar de novo: python3 -m estudio fila repetir {pasta.name} {passo} --conferi")


def avisar_fim(pasta: Path, p: dict, est: dict) -> bool:
    linhas = [f"Publicado: {p['titulo']}"]
    for rede in ("instagram", "youtube"):
        if rede in passos(p):
            linhas.append(f"{rede.capitalize()}: {est.get(rede, 'falhou')}")
    return avisos.avisar("\n".join(linhas))


def _hora_da_peca(pasta: Path) -> tuple:
    try:
        return str(ler(pasta)["quando"] or "9999"), pasta.name
    except Exception:
        return "9999", pasta.name


def _ainda_vale(pasta: Path) -> bool:
    """A peça segue aprovada, sem REPROVADO, sem PARADO e com a pasta no lugar? Reconferido antes de cada passo."""
    return (pasta.is_dir() and (pasta / "peca.json").exists() and (pasta / "APROVADO").exists()
            and not (pasta / "REPROVADO").exists() and not parado())


def processar_vencidas(real: bool) -> None:
    """Percorre as peças aprovadas cuja hora chegou e corre o que falta de cada uma, um passo de cada vez."""
    nome_est = "estado.json" if real else "ensaio.json"
    for pasta in sorted(pastas_das_pecas(), key=_hora_da_peca):
        try:
            _processar_uma(pasta, real, nome_est)
        except OSError as e:  # a pasta sumiu no meio do caminho: segue para a próxima peça
            print(f"{pasta.name}: parei esta peça ({e}).")


def _processar_uma(pasta: Path, real: bool, nome_est: str) -> None:
    if not _ainda_vale(pasta):
        return
    try:
        p = ler(pasta)
        hora = quando(p)
    except (KeyError, ValueError, TypeError, OSError):
        return
    if p.get("sistema"):
        return
    agora = _agora()
    if hora > agora:
        return
    est = estado(pasta, nome_est)
    if est.get("fim"):
        if real and est.get("aviso_fim") is False:  # o aviso final não foi entregue: tenta de novo
            mudar(pasta, nome_est, lambda e: e.update(aviso_fim=avisar_fim(pasta, p, est)))
        return
    feitos = [x for x in PASSOS if x in est] + list(est.get("falhas", {}))
    if real and agora - hora > ATRASO_MAX and not feitos and not est.get("repetido"):
        if not est.get("aviso_atraso"):
            avisos.avisar(f"A peça \"{p['titulo']}\" estava marcada para {p['quando']} e não saiu (mais de 3 horas de atraso). "
                          f"Não publiquei sozinho. Para sair, escolha uma hora nova: python3 -m estudio fila adiar {pasta.name} \"AAAA-MM-DD HH:MM\"")
            mudar(pasta, nome_est, lambda e: e.update(aviso_atraso=agora.isoformat()))
        return
    erros = problemas(pasta)
    if erros:
        if not est.get("aviso_problemas"):
            avisos.avisar(f"A peça \"{p['titulo']}\" não pode sair: " + "; ".join(erros))
            mudar(pasta, nome_est, lambda e: e.update(aviso_problemas=agora.isoformat()))
        return
    for passo in passos(p):
        if not _ainda_vale(pasta):  # mudou durante a rodada (desaprovada, reprovada, parada ou apagada): para sem erro
            return
        est = estado(pasta, nome_est)
        if passo == "capa" or passo in est or passo in est.get("falhas", {}):
            continue
        correr_passo(pasta, passo, p, real, nome_est)
    est = estado(pasta, nome_est)
    if all(x in est or x in est.get("falhas", {}) for x in passos(p) if x != "capa"):
        mudar(pasta, nome_est, lambda e: e.update(fim=_agora().isoformat()))
        est = estado(pasta, nome_est)
        if real:
            ok = avisar_fim(pasta, p, est)
            mudar(pasta, nome_est, lambda e: e.update(aviso_fim=ok))
        else:
            print(f"ensaio concluído: {pasta.name} {json.dumps(est, ensure_ascii=False)[:300]}")


# ---------------------------------------------------------------- capa do YouTube

def tentar_capa(pasta: Path, p: dict) -> None:
    """Uma tentativa da capa pendente. Não reenvia o vídeo e é o único passo que repete sozinho."""
    est = estado(pasta)
    pend = est.get("capa_pendente")
    link = re.search(r"(?:/shorts/|v=)([\w-]+)", str(est.get("youtube", "")))
    imagem = (p.get("youtube") or {}).get("capa")
    if not pend or pend.get("desistiu") or not link or not imagem:
        return
    agora = _agora()
    if pend.get("proxima") and agora < datetime.fromisoformat(pend["proxima"]):
        return
    try:
        video = pasta / p["youtube"]["video"]
        res, msg = youtube.repor_capa(link.group(1), pasta / imagem, vertical=youtube.eh_vertical(video))
    except Exception as e:  # erro inesperado também gasta uma tentativa, para não repetir sem fim a cada rodada
        res, msg = "falha", f"{type(e).__name__}: {e}"
    aviso = None

    def gravar(e):
        nonlocal aviso
        pe = e.setdefault("capa_pendente", pend)
        pe["erro"] = msg
        pe["proxima"] = (agora + CAPA_ESPERA).isoformat()
        if res == "ok":
            e.pop("capa_pendente")
            e["capa"] = f"ok {agora.isoformat()}"
            aviso = f"A capa do YouTube de \"{p['titulo']}\" foi posta." if pend.get("avisado") else None
        elif res == "espera":
            pe.setdefault("espera_desde", agora.isoformat())
            if agora - datetime.fromisoformat(pe["espera_desde"]) > CAPA_ESPERA_MAX:
                pe["desistiu"] = True
                aviso = f"O vídeo \"{p['titulo']}\" segue sem processar ou sem ficar público no YouTube há mais de 3 horas, e a capa não foi posta. Confira no YouTube Studio."
        elif res == "desistir":
            pe["desistiu"] = True
            aviso = f"O vídeo \"{p['titulo']}\" tem problema no YouTube e a capa não pode ser posta. {msg}"
        else:
            pe.pop("espera_desde", None)
            pe["tentativas"] = pe.get("tentativas", 0) + 1
            if pe["tentativas"] >= CAPA_RODADAS:
                pe["desistiu"] = True
                aviso = (f"Desisti da capa do YouTube de \"{p['titulo']}\" depois de {CAPA_RODADAS} rodadas. "
                         f"Para tentar de novo: python3 -m estudio fila repetir {pasta.name} capa")
            elif not pe.get("avisado"):
                pe["avisado"] = True
                aviso = (f"O vídeo \"{p['titulo']}\" subiu no YouTube sem a capa. A fila tenta de novo sozinha a cada 30 minutos "
                         f"(até {CAPA_RODADAS} vezes). Erro: {msg[-200:]}")
    mudar(pasta, "estado.json", gravar)
    if aviso:
        avisos.avisar(aviso)


def processar_capas() -> None:
    """Capas pendentes seguem para qualquer peça cujo vídeo já está no ar, aprovada ou não."""
    for pasta in pastas_das_pecas():
        if (pasta / "peca.json").exists() and estado(pasta).get("capa_pendente"):
            try:
                tentar_capa(pasta, ler(pasta))
            except Exception as e:
                print(f"capa de {pasta.name} falhou: {e}")


# ---------------------------------------------------------------- rodar

def rodar() -> None:
    """Uma rodada. Pensada para ser chamada por um agendador a cada poucos minutos."""
    with _trava_global(TRAVA_GLOBAL) as livre:
        if not livre:
            print("Outra rodada ainda está em andamento.")
            return
        _aplicar_acoes()  # o que você pediu no painel vale antes de decidir o que publicar
        if parado():
            print("PARADO: nada corre.")
            snapshot()
            return
        real = modo_real()
        if real:
            resolver_interrompidos()
            processar_capas()
        processar_vencidas(real)
        if real:
            processar_capas()
        snapshot()


# ---------------------------------------------------------------- comandos sobre uma peça

def aprovar(pasta: Path, origem: str = "terminal") -> str:
    p = ler(pasta)
    if p.get("sistema"):
        raise ErroFila('Esta peça é "sistema" e nunca é publicada, por isso não aprovei.')
    erros = problemas(pasta)
    if erros:
        raise ErroFila("Não aprovei, falta: " + "; ".join(erros))
    (pasta / "APROVADO").write_text(f"{origem} {_agora().isoformat()}", encoding="utf-8")
    (pasta / "REPROVADO").unlink(missing_ok=True)
    return f"Aprovada: {p['titulo']} sai em {p['quando']}."


def desaprovar(pasta: Path) -> str:
    (pasta / "APROVADO").unlink(missing_ok=True)
    return "Desaprovada."


def reprovar(pasta: Path, motivo: str = "") -> None:
    _escrever_json(pasta / "REPROVADO", {"motivo": motivo.strip(), "quando": _agora().isoformat()})
    (pasta / "APROVADO").unlink(missing_ok=True)


def pedir_alteracao(pasta: Path, texto: str, slide=None) -> None:
    lista = pedidos(pasta)
    lista.append({"quando": _agora().isoformat(), "texto": texto, "slide": slide})
    _escrever_json(pasta / "pedidos.json", lista)
    (pasta / "APROVADO").unlink(missing_ok=True)


def adiar(pasta: Path, nova: str) -> str:
    try:
        datetime.strptime(nova, "%Y-%m-%d %H:%M")
    except ValueError:
        raise ErroFila('A data precisa estar no formato "AAAA-MM-DD HH:MM".') from None
    p = ler(pasta)
    p["quando"] = nova
    gravar_peca(pasta, p)
    for nome in ("estado.json", "ensaio.json"):
        if (pasta / nome).exists():
            mudar(pasta, nome, lambda e: [e.pop(k, None) for k in ("aviso_atraso", "aviso_problemas")])
    return f"Nova hora: {nova}."


def trocar_capa(pasta: Path, nome: str, rede: str) -> None:
    if not CAPA_NOME.match(nome or "") or not (pasta / nome).is_file() or rede not in ("instagram", "youtube"):
        raise ErroFila("capa inválida")
    p = ler(pasta)
    if rede == "youtube" and not p.get("youtube"):
        raise ErroFila("a peça não tem YouTube")
    p.setdefault(rede, {})["capa"] = nome
    gravar_peca(pasta, p)
    est = estado(pasta)
    if rede == "youtube" and "youtube" in est:  # o vídeo já subiu: só a capa é refeita
        mudar(pasta, "estado.json", lambda e: (e.pop("capa", None), e.__setitem__("capa_pendente", {"tentativas": 0})))


def excluir(pasta: Path) -> None:
    """A pasta vai para a lixeira. Nada é apagado de vez, e o que já foi publicado continua nas redes."""
    est = estado(pasta)
    if est.get("fim") and est.get("instagram"):
        avisos.avisar(f"\"{ler(pasta)['titulo']}\" já foi publicada. Saiu do painel, mas o post continua nas redes (apague pelo app).")
    shutil.move(str(pasta), str(dir_lixeira() / f"{pasta.name}--{_agora():%Y%m%d-%H%M%S}"))


def repetir(pasta: Path, passo: str, conferi: bool = False) -> str:
    if passo not in PASSOS:
        raise ErroFila("O passo tem de ser instagram, youtube ou capa.")
    if not modo_real():  # sem AO_VIVO o resultado de cada passo mora no ensaio.json: apagá-lo recomeça o ensaio
        with trava(pasta):
            (pasta / "ensaio.json").unlink(missing_ok=True)
        return "O ensaio desta peça foi limpo e recomeça na próxima rodada. Nada foi publicado."
    est = estado(pasta)
    if passo == "capa":
        if "youtube" not in est:
            raise ErroFila("O YouTube desta peça ainda não saiu.")
        mudar(pasta, "estado.json", lambda e: (e.pop("capa", None), e.__setitem__("capa_pendente", {"tentativas": 0})))
        return "A capa volta a correr na próxima rodada. O vídeo não é reenviado."
    if passo in est:
        raise ErroFila(f"O passo {passo} já saiu ({est[passo]}). Não repito uma publicação que deu certo.")
    if est.get("falhas", {}).get(f"{passo}_incerto") and not conferi:
        raise ErroFila(f"Não sei se o {passo} chegou a sair. Confira na rede. Se tiver certeza de que não saiu, rode de novo com --conferi.")

    def limpar(e):
        for k in (passo, f"{passo}_incerto"):
            (e.get("falhas") or {}).pop(k, None)
        if not e.get("falhas"):
            e.pop("falhas", None)
        for k in ("fim", "aviso_atraso", "aviso_problemas"):
            e.pop(k, None)
        e["repetido"] = True  # vale mesmo com a hora da peça já passada de 3 horas: você pediu para repetir
    mudar(pasta, "estado.json", limpar)
    return f"O passo {passo} volta a correr na próxima rodada."


# ---------------------------------------------------------------- ações do painel

def acoes() -> None:
    """Aplica os arquivos de ação deixados pelo painel e apaga os aplicados."""
    with _trava_global(TRAVA_GLOBAL) as livre:
        if not livre:  # uma rodada está correndo: ela já aplicou as ações no começo, as novas esperam o próximo minuto
            return
        _aplicar_acoes()
        snapshot()


def _aplicar_acoes() -> None:
    """O trabalho de acoes(), sem a trava. Quem chama já a segura."""
    arquivos = sorted(f for f in dir_acoes().iterdir() if f.is_file() and f.suffix == ".json" and not f.name.startswith("."))
    for arq in arquivos:
        try:
            a = json.loads(arq.read_text(encoding="utf-8"))
            assert isinstance(a, dict)
        except (ValueError, AssertionError, OSError):
            arq.rename(arq.with_suffix(".erro"))
            print(f"ação ilegível, guardei como {arq.with_suffix('.erro').name}")
            continue
        try:
            pasta = pasta_da_peca(str(a.get("peca", "")))
        except ErroFila as e:
            print(f"ação descartada: {e}")
            arq.unlink()
            continue
        if estado(pasta).get("emcurso"):  # um passo está correndo agora: tenta no próximo ciclo
            continue
        try:
            print(_aplicar(pasta, a))
        except ErroFila as e:
            print(f"ação descartada ({a.get('acao')} em {pasta.name}): {e}")
        arq.unlink(missing_ok=True)


def _aplicar(pasta: Path, a: dict) -> str:
    acao, texto = a.get("acao"), str(a.get("texto") or "")
    if acao == "aprovar":
        aprovar(pasta, "painel")
    elif acao == "reprovar":
        reprovar(pasta, texto)
    elif acao == "alterar":
        pedir_alteracao(pasta, texto, a.get("slide"))
    elif acao == "legenda":
        trocar_legenda(pasta / ler(pasta).get("textos", "textos.txt"), texto)
    elif acao == "adiar":
        adiar(pasta, texto.strip())
    elif acao == "capa":
        trocar_capa(pasta, texto.strip(), a.get("rede"))
    elif acao == "excluir":
        excluir(pasta)
    else:
        raise ErroFila(f"ação desconhecida: {acao!r}")
    return f"aplicada: {acao} em {pasta.name}"


# ---------------------------------------------------------------- o que o painel lê

def snapshot() -> Path:
    """Grava estado/fila.json, que o painel lê direto do disco."""
    corte = _agora() - timedelta(days=14)
    pecas = []
    for pasta in pastas_das_pecas():
        try:
            p = ler(pasta)
            hora = quando(p)
        except Exception:
            continue
        est = estado(pasta)
        if est.get("fim") and hora < corte:
            continue
        textos = pasta / p.get("textos", "textos.txt")
        ig, yt = p.get("instagram") or {}, p.get("youtube") or {}
        pecas.append({
            "id": pasta.name, "titulo": p.get("titulo", pasta.name), "tipo": p.get("tipo"), "quando": hora.isoformat(),
            "camada": p.get("camada"), "sistema": bool(p.get("sistema")),
            "situacao": situacao(pasta, p, est), "problemas": problemas(pasta),
            "aprovada": (pasta / "APROVADO").exists(), "motivo": (estado_reprovado(pasta) or {}).get("motivo"),
            "passos": passos(p),
            "resultados": {k: est[k] for k in PASSOS if k in est},
            "falhas": {k: v for k, v in (est.get("falhas") or {}).items() if isinstance(v, str)},
            "capa_pendente": est.get("capa_pendente"),
            "legenda": bloco(textos, "INSTAGRAM"),
            "youtube_titulo": bloco(textos, "YOUTUBE TÍTULO"),
            "youtube_descricao": bloco(textos, "YOUTUBE DESCRIÇÃO"),
            "arquivos": {"video": ig.get("video") or yt.get("video"), "slides": ig.get("slides", []),
                         "capa_instagram": ig.get("capa"), "capa_youtube": yt.get("capa"),
                         "imagens": sorted(f.name for f in pasta.iterdir() if f.is_file() and CAPA_NOME.match(f.name))},
            "pedidos": pedidos(pasta),
        })
    dados = {"atualizado": _agora().isoformat(), "projeto": config.secao("projeto").get("nome", ""),
             "modo": "ao_vivo" if modo_real() else "ensaio", "parado": parado(), "pecas": pecas}
    saida = config.pasta("estado") / "fila.json"
    _escrever_json(saida, dados)
    return saida


def estado_reprovado(pasta: Path) -> dict | None:
    f = pasta / "REPROVADO"
    if not f.exists():
        return None
    try:
        return json.loads(f.read_text(encoding="utf-8"))
    except ValueError:
        return {"motivo": f.read_text(encoding="utf-8").strip()}


# ---------------------------------------------------------------- linha de comando

def _cmd(fn):
    def envelope(args) -> int:
        try:
            r = fn(args)
            return r or 0
        except (ErroFila, config.ErroConfig) as e:
            print(f"Erro: {e}")
            return 1
    return envelope


@_cmd
def _c_rodar(args):
    rodar()


@_cmd
def _c_acoes(args):
    acoes()


@_cmd
def _c_snapshot(args):
    print(snapshot())


@_cmd
def _c_listar(args):
    print(f"modo: {'AO VIVO' if modo_real() else 'ENSAIO (sem AO_VIVO)'}{' · PARADO' if parado() else ''}")
    for pasta in pastas_das_pecas():
        try:
            p = ler(pasta)
        except Exception:
            print(f"{pasta.name}: sem peca.json válido")
            continue
        erros = problemas(pasta) if not p.get("sistema") else []
        n = len(pedidos(pasta))
        print(f"{pasta.name} · {p.get('quando')} · {p.get('tipo')} · {p.get('titulo')} · {situacao(pasta, p, estado(pasta))}"
              + (f" · {n} pedido(s) de alteração" if n else "") + (f" · PROBLEMAS: {'; '.join(erros)}" if erros else ""))


@_cmd
def _c_validar(args):
    try:
        pasta = pasta_da_peca(args.peca)
    except ErroFila:
        # id fora da regra, mas a pasta existe: mostra o que está errado em vez de só recusar
        pasta = next((d for d in pastas_das_pecas() if d.name == args.peca and (d / "peca.json").is_file()), None)
        if pasta is None:
            raise
    if ler(pasta).get("sistema"):
        print('Peça "sistema": não é publicada, nada a validar.')
        return
    erros = problemas(pasta)
    print("pronta" if not erros else "\n".join(erros))


@_cmd
def _c_aprovar(args):
    print(aprovar(pasta_da_peca(args.peca)))


@_cmd
def _c_desaprovar(args):
    print(desaprovar(pasta_da_peca(args.peca)))


@_cmd
def _c_adiar(args):
    print(adiar(pasta_da_peca(args.peca), args.quando))


@_cmd
def _c_repetir(args):
    print(repetir(pasta_da_peca(args.peca), args.passo, args.conferi))


@_cmd
def _c_modo(args):
    fila = dir_fila()
    acao = args.modo
    if acao == "ao-vivo":
        (fila / "AO_VIVO").write_text(_agora().isoformat(), encoding="utf-8")
    elif acao == "ensaio":
        (fila / "AO_VIVO").unlink(missing_ok=True)
    elif acao == "parar":
        (fila / "PARADO").write_text(_agora().isoformat(), encoding="utf-8")
    elif acao == "liberar":
        (fila / "PARADO").unlink(missing_ok=True)
    print(f"modo: {'AO VIVO' if modo_real() else 'ENSAIO'}{' · PARADO' if parado() else ''}")


def registrar(sub) -> None:
    p = sub.add_parser("fila", help="A fila de publicação.")
    s = p.add_subparsers(dest="fila_cmd", required=True)

    def novo(nome, ajuda, fn, peca=False):
        q = s.add_parser(nome, help=ajuda)
        if peca:
            q.add_argument("peca", help="Identificador da peça (o nome da pasta).")
        q.set_defaults(func=fn)
        return q

    novo("rodar", "Uma rodada: publica o que está aprovado e na hora. Agende a cada 5 minutos.", _c_rodar)
    novo("acoes", "Aplica as ações deixadas pelo painel. Agende a cada minuto.", _c_acoes)
    novo("snapshot", "Atualiza o arquivo que o painel lê.", _c_snapshot)
    novo("listar", "Lista as peças e a situação de cada uma.", _c_listar)
    novo("validar", "Mostra o que falta para a peça poder sair.", _c_validar, True)
    novo("aprovar", "Aprova a peça para sair na hora marcada.", _c_aprovar, True)
    novo("desaprovar", "Tira a aprovação.", _c_desaprovar, True)
    novo("adiar", "Muda a hora da peça.", _c_adiar, True).add_argument("quando", help='"AAAA-MM-DD HH:MM"')
    r = novo("repetir", "Libera um passo que falhou para correr de novo.", _c_repetir, True)
    r.add_argument("passo", choices=PASSOS)
    r.add_argument("--conferi", action="store_true", help="Confirma que você viu na rede que o post não saiu.")
    m = novo("modo", "Liga ou desliga a publicação de verdade.", _c_modo)
    m.add_argument("modo", choices=("ao-vivo", "ensaio", "parar", "liberar"),
                   help="ao-vivo publica de verdade, ensaio só simula, parar trava tudo, liberar destrava.")
