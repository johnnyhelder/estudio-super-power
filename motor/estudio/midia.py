"""Link público temporário para o arquivo que o Instagram precisa buscar.

O Instagram só aceita vídeo e imagem por endereço público. Este módulo entrega esse endereço
e depois apaga o arquivo. Dois modos, escolhidos em [midia] modo:

  pasta  copia o arquivo para midia.pasta.dir com nome aleatório e devolve um link assinado
         que expira. Quem serve a pasta (o painel ou um servidor web) confere a assinatura
         com conferir_assinatura().
  oci    envia para um bucket do Oracle Object Storage e devolve um link pré-autenticado.
"""
import hashlib
import hmac
import os
import shutil
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from . import config

# Só no modo oci: link -> (nome do objeto, id do link pré-autenticado).
_registro_oci: dict = {}


class ErroMidia(Exception):
    pass


def _agora() -> float:
    return time.time()


def _aleatorio(n: int = 16) -> str:
    return os.urandom(n).hex()


def _modo() -> str:
    modo = config.secao("midia").get("modo", "pasta")
    if modo not in ("pasta", "oci"):
        raise ErroMidia(f'[midia] modo "{modo}" não existe. Use "pasta" ou "oci".')
    return modo


def _cfg_pasta() -> dict:
    cfg = config.secao("midia").get("pasta", {})
    if not cfg.get("dir") or not cfg.get("url_base"):
        raise ErroMidia("Faltam dir e url_base em [midia.pasta] no estudio.toml.")
    return cfg


def _chave_hmac(chave: str | None = None) -> bytes:
    if chave is not None:
        return chave.encode()
    var = _cfg_pasta().get("var_segredo", "MIDIA_SEGREDO")
    return config.segredo(var).encode()


def assinar(nome: str, validade: int, chave: str | None = None) -> str:
    """Assinatura HMAC-SHA256 do par nome e validade (segundos desde 1970)."""
    texto = f"{nome}:{int(validade)}".encode()
    return hmac.new(_chave_hmac(chave), texto, hashlib.sha256).hexdigest()


def conferir_assinatura(nome: str, validade, assinatura: str, chave: str | None = None,
                        agora: float | None = None) -> bool:
    """True só se a assinatura confere e o link ainda não expirou. Serve para o painel liberar o arquivo."""
    try:
        validade = int(validade)
    except (TypeError, ValueError):
        return False
    if not nome or "/" in nome or "\\" in nome or nome.startswith("."):
        return False
    if validade < (agora if agora is not None else _agora()):
        return False
    esperada = assinar(nome, validade, chave)
    return hmac.compare_digest(esperada, str(assinatura or ""))


def _limpar_velhos(destino: Path, minutos: int) -> None:
    """Apaga o que sobrou de rodadas interrompidas (o dobro da validade já passou)."""
    corte = _agora() - 2 * minutos * 60
    for f in destino.iterdir():
        try:
            if f.is_file() and f.stat().st_mtime < corte:
                f.unlink()
        except OSError:
            pass


def _publicar_pasta(arquivo: Path) -> str:
    cfg = _cfg_pasta()
    destino = Path(cfg["dir"]).expanduser()
    destino.mkdir(parents=True, exist_ok=True)
    minutos = int(cfg.get("minutos", 120))
    _limpar_velhos(destino, minutos)
    nome = _aleatorio() + arquivo.suffix.lower()
    copia = destino / nome
    shutil.copyfile(arquivo, copia)
    copia.chmod(0o644)  # o servidor web precisa ler
    validade = int(_agora()) + minutos * 60
    base = cfg["url_base"].rstrip("/")
    return f"{base}/{nome}?v={validade}&a={assinar(nome, validade)}"


def _remover_pasta(ref: str) -> None:
    cfg = _cfg_pasta()
    nome = urlsplit(ref).path.rsplit("/", 1)[-1]
    if not nome or nome.startswith("."):
        return
    (Path(cfg["dir"]).expanduser() / nome).unlink(missing_ok=True)


def _cliente_oci():
    try:
        import oci
    except ImportError as e:
        raise ErroMidia("O modo oci precisa da biblioteca oci (pip install oci).") from e
    cfg = config.secao("midia").get("oci", {})
    if not cfg.get("bucket"):
        raise ErroMidia("Falta bucket em [midia.oci] no estudio.toml.")
    conf = oci.config.from_file(str(Path(cfg.get("arquivo_config", "~/.oci/config")).expanduser()),
                                cfg.get("perfil", "DEFAULT"))
    cliente = oci.object_storage.ObjectStorageClient(conf)
    return oci, cfg, conf, cliente, cliente.get_namespace().data


def _publicar_oci(arquivo: Path) -> str:
    oci, cfg, conf, cliente, ns = _cliente_oci()
    objeto = f"tmp-publicar/{_aleatorio(12)}{arquivo.suffix.lower()}"
    with arquivo.open("rb") as f:
        cliente.put_object(ns, cfg["bucket"], objeto, f)
    expira = datetime.now(timezone.utc) + timedelta(minutes=int(cfg.get("minutos", 120)))
    detalhes = oci.object_storage.models.CreatePreauthenticatedRequestDetails(
        name=f"estudio-{_aleatorio(4)}", access_type="ObjectRead",
        object_name=objeto, time_expires=expira)
    par = cliente.create_preauthenticated_request(ns, cfg["bucket"], detalhes).data
    url = f"https://objectstorage.{conf['region']}.oraclecloud.com{par.access_uri}"
    _registro_oci[url] = (objeto, par.id)
    return url


def _remover_oci(ref: str) -> None:
    _, cfg, _, cliente, ns = _cliente_oci()
    objeto, par_id = _registro_oci.pop(ref, (None, None))
    if objeto is None:  # outro processo publicou: o nome do objeto vem do próprio link
        corte = ref.split("/o/", 1)
        objeto = corte[1].split("?")[0] if len(corte) == 2 else None
    if par_id:
        cliente.delete_preauthenticated_request(ns, cfg["bucket"], par_id)
    if objeto:
        cliente.delete_object(ns, cfg["bucket"], objeto)


def publicar(arquivo) -> str:
    """Devolve a URL pública temporária do arquivo."""
    arquivo = Path(arquivo)
    if not arquivo.is_file():
        raise ErroMidia(f"Não achei o arquivo {arquivo}.")
    return _publicar_pasta(arquivo) if _modo() == "pasta" else _publicar_oci(arquivo)


def remover(ref: str) -> None:
    """Apaga o arquivo publicado. Aceita a URL devolvida por publicar(). Falha ao apagar vira só um aviso."""
    try:
        _remover_pasta(ref) if _modo() == "pasta" else _remover_oci(ref)
    except ErroMidia:
        raise
    except Exception as e:
        print(f"Aviso: não consegui apagar a mídia temporária ({e}).")


def parametros_do_link(url: str) -> tuple[str, str, str]:
    """Separa nome, validade e assinatura de um link feito por publicar() no modo pasta."""
    partes = urlsplit(url)
    q = parse_qs(partes.query)
    return partes.path.rsplit("/", 1)[-1], (q.get("v") or [""])[0], (q.get("a") or [""])[0]
