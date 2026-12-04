"""Entrada do painel por código enviado por e-mail: comandos do terminal.

  python3 -m estudio painel codigo           gera um código de emergência (uso único, vale 10 minutos)
  python3 -m estudio painel modo senha       volta o painel para a senha
  python3 -m estudio painel modo email       liga o acesso por e-mail (só depois do teste feito na tela Conexões)
  python3 -m estudio painel sair-de-todos    encerra a sessão de todos os aparelhos

O código de emergência vai para acesso-codigos.json, na pasta de dados, no formato que o painel confere
(painel/src/lib/acesso.ts): só o HMAC-SHA256 do texto "emergencia|CODIGO", com o segredo de sessão como chave, onde CODIGO
são os 16 caracteres sem hifens e em maiúsculas. O painel e este módulo gravam o arquivo, então os dois usam a mesma
trava (acesso-codigos.json.lock, criada com abertura exclusiva).
"""
import contextlib
import hashlib
import hmac
import json
import os
import secrets
import shutil
import tempfile
import time
from pathlib import Path

from . import config

VALIDADE_MS = 10 * 60 * 1000
# 16 caracteres de um alfabeto sem 0, 1, I, L e O, em 4 grupos de 4. Igual a ALFABETO_EMERGENCIA no painel.
ALFABETO = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"


def _arquivo(nome: str) -> Path:
    return config.pasta_dados() / nome


def _ler_json(caminho: Path) -> dict:
    try:
        d = json.loads(caminho.read_text(encoding="utf-8"))
    except Exception:
        return {}
    return d if isinstance(d, dict) else {}


def _gravar_json(caminho: Path, dados: dict) -> None:
    """Gravação atômica com permissão 600 (arquivo temporário e rename), como o painel faz."""
    caminho.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    alvo = caminho.resolve()
    fd, tmp = tempfile.mkstemp(dir=alvo.parent, prefix=f".{alvo.name}.", suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(json.dumps(dados, indent=1, ensure_ascii=False) + "\n")
            f.flush()
            os.fsync(f.fileno())
        os.chmod(tmp, 0o600)
        os.replace(tmp, alvo)
    except BaseException:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise


def _conteudo(caminho: Path) -> str:
    try:
        return caminho.read_text(encoding="utf-8")
    except OSError:
        return ""


def _remover_se_velha(caminho: Path, velha_s: float) -> bool:
    """Remove a trava se tem mais de `velha_s`. Antes de apagar, tira o arquivo do caminho e confere que é o mesmo que foi examinado."""
    try:
        if time.time() - caminho.stat().st_mtime <= velha_s:
            return False
        visto = caminho.read_text(encoding="utf-8")
    except OSError:
        return True  # a trava sumiu entre as duas chamadas: tenta de novo
    tmp = caminho.with_name(f"{caminho.name}.velha.{secrets.token_hex(4)}")
    try:
        os.rename(caminho, tmp)
    except OSError:
        return True
    if _conteudo(tmp) != visto:
        try:
            os.link(tmp, caminho)  # era outra trava, mais nova: devolve ao dono se o caminho ainda está livre
        except OSError:
            pass
    tmp.unlink(missing_ok=True)
    return True


@contextlib.contextmanager
def trava(pasta: Path, nome: str = "acesso-codigos.json", espera_s: float = 3.0, velha_s: float = 10.0):
    """
    Trava de um arquivo da pasta de dados (acesso-codigos.json ou conexoes.json), a mesma do painel: arquivo `<nome>.lock` criado
    com O_EXCL, com um identificador aleatório do dono dentro. Trava com mais de `velha_s` é de um processo que morreu e é removida,
    conferindo que o arquivo removido é o mesmo que foi examinado. Quem solta só apaga a própria trava.
    """
    caminho = pasta / f"{nome}.lock"
    meu = secrets.token_hex(16)
    pasta.mkdir(parents=True, exist_ok=True, mode=0o700)
    limite = time.monotonic() + espera_s
    while True:
        try:
            fd = os.open(caminho, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
            try:
                os.write(fd, meu.encode())
            finally:
                os.close(fd)
            break
        except FileExistsError:
            if _remover_se_velha(caminho, velha_s):
                continue
            if time.monotonic() >= limite:
                raise config.ErroConfig(f"O arquivo {nome} está em uso pelo painel. Tente de novo em instantes.")
            time.sleep(0.02)
    try:
        yield
    finally:
        if _conteudo(caminho) == meu:
            caminho.unlink(missing_ok=True)


def normalizar_emergencia(texto) -> str:
    """O código sem hifens e espaços, em maiúsculas, ou "" se não tem o formato. Espelho de normalizarEmergencia no painel."""
    t = "".join(str(texto).split()).replace("-", "").upper() if isinstance(texto, str) else ""
    return t if len(t) == 16 and all(c in ALFABETO for c in t) else ""


def hash_emergencia(chave: str, codigo: str) -> str:
    return hmac.new(chave.encode(), f"emergencia|{normalizar_emergencia(codigo)}".encode(), hashlib.sha256).hexdigest()


def selo_teste(chave: str, chave_resend: str, remetente: str) -> str:
    """Espelho de seloDoTeste no painel. O teste só vale com a chave do Resend e o remetente de quando foi feito."""
    return hmac.new(chave.encode(), f"selo|{chave_resend}|{remetente}".encode(), hashlib.sha256).hexdigest()


def gerar_codigo_emergencia(agora_ms: int | None = None) -> str:
    """Grava o código de emergência no arquivo de estado do painel e devolve o código, em 4 grupos de 4 separados por hífen."""
    painel = config.secao("painel")
    chave = config.segredo(painel.get("var_segredo_sessao", "PAINEL_SEGREDO"), obrigatorio=False)
    if len(chave) < 16:
        raise config.ErroConfig("Falta o segredo de sessão do painel (PAINEL_SEGREDO, com 16 caracteres ou mais) no arquivo de segredos.")
    agora = int(time.time() * 1000) if agora_ms is None else agora_ms
    puro = "".join(secrets.choice(ALFABETO) for _ in range(16))
    arq = _arquivo("acesso-codigos.json")
    with trava(arq.parent):
        estado = _ler_json(arq)
        estado["v"] = 2
        codigos = estado.get("codigos") if isinstance(estado.get("codigos"), dict) else {}
        codigos["emergencia"] = [{"h": hash_emergencia(chave, puro), "ate": agora + VALIDADE_MS, "erros": 0, "b": ""}]
        estado["codigos"] = codigos
        estado.setdefault("envios", {})
        estado.setdefault("global", [])
        _gravar_json(arq, estado)
    return "-".join(puro[i:i + 4] for i in range(0, 16, 4))


def _ler_conexoes() -> tuple[dict, bool]:
    """O conexoes.json e se ele existe mas não é um JSON válido (objeto). Neste caso devolve {} e True."""
    arq = _arquivo("conexoes.json")
    if not arq.exists():
        return {}, False
    try:
        d = json.loads(arq.read_text(encoding="utf-8"))
    except Exception:
        return {}, True
    return (d, False) if isinstance(d, dict) else ({}, True)


def _gravar_conexoes(dados: dict, corrompido: bool, avisos: list | None) -> None:
    arq = _arquivo("conexoes.json")
    if corrompido:
        copia = arq.with_name("conexoes.json.invalido")
        shutil.copyfile(arq, copia)
        os.chmod(copia, 0o600)
        if avisos is not None:
            avisos.append("ATENÇÃO. O conexoes.json estava ilegível, então as preferências dele foram perdidas (redes ligadas, e-mails com acesso, remetente, modo de entrada). Guardei uma cópia em conexoes.json.invalido e criei um arquivo novo. O painel volta ao modo de entrada do estudio.toml. Refaça o resto na tela Conexões.")
    _gravar_json(arq, dados)


def _epoca_valida(n) -> int:
    """Época válida: inteiro de 0 a 10^15. Ausente, de outro tipo ou fora disso vale 0. Espelho de epocaValida no painel."""
    if isinstance(n, float) and n.is_integer():
        n = int(n)
    return n if isinstance(n, int) and not isinstance(n, bool) and 0 <= n < 10**15 else 0


def _proxima_epoca(painel: dict, agora_s: int | None = None) -> int:
    """Sempre maior que a época atual (a do conexoes.json, o estudio.toml não conta) e nunca menor que o tempo em segundos."""
    return max(_epoca_valida(painel.get("epoca")) + 1, int(time.time()) if agora_s is None else agora_s)


def definir_modo(modo: str, avisos: list | None = None) -> str | None:
    """Troca o modo de entrada e encerra as sessões abertas. Devolve o motivo da recusa, ou None se trocou."""
    with trava(config.pasta_dados(), "conexoes.json"):  # o painel grava este arquivo também, com a mesma trava
        return _definir_modo(modo, avisos)


def _definir_modo(modo: str, avisos: list | None) -> str | None:
    painel = config.secao("painel")
    dados, corrompido = _ler_conexoes()
    if modo == "senha":
        if not config.segredo(painel.get("var_senha", "PAINEL_SENHA"), obrigatorio=False):
            return "Não há senha do painel no arquivo de segredos. Defina PAINEL_SENHA antes de voltar ao modo senha."
    else:
        emails = config.lista_de_emails(painel.get("emails")) or []
        teste = ((dados.get("info") or {}).get("acesso") or {}).get("testado") or {}
        chave_resend = config.segredo(painel.get("var_resend", "RESEND_API_KEY"), obrigatorio=False)
        if not emails:
            return "Faltam os e-mails com acesso. Configure o cartão Acesso por e-mail na tela Conexões do painel."
        if not chave_resend:
            return "Falta a chave do Resend. Configure o cartão Acesso por e-mail na tela Conexões do painel."
        if not painel.get("remetente"):
            return "Falta o remetente. Configure o cartão Acesso por e-mail na tela Conexões do painel."
        selo = selo_teste(config.segredo(painel.get("var_segredo_sessao", "PAINEL_SEGREDO"), obrigatorio=False), chave_resend, str(painel["remetente"]).strip())
        if not isinstance(teste, dict) or teste.get("email") not in emails or not isinstance(teste.get("h"), str) or not hmac.compare_digest(teste["h"], selo):
            return "O envio ainda não foi testado com a chave e o remetente de agora. Na tela Conexões, mande um código de teste e digite o código que chegar. Só depois o modo e-mail liga."
    p = dados.get("painel") if isinstance(dados.get("painel"), dict) else {}
    p["login"] = modo
    p["epoca"] = _proxima_epoca(p)
    dados["painel"] = p
    _gravar_conexoes(dados, corrompido, avisos)
    return None


def sair_de_todos(avisos: list | None = None) -> None:
    """Sobe a época das sessões: todas as sessões abertas, de qualquer aparelho, deixam de valer."""
    with trava(config.pasta_dados(), "conexoes.json"):
        _sair_de_todos(avisos)


def _sair_de_todos(avisos: list | None) -> None:
    dados, corrompido = _ler_conexoes()
    p = dados.get("painel") if isinstance(dados.get("painel"), dict) else {}
    p["epoca"] = _proxima_epoca(p)
    dados["painel"] = p
    _gravar_conexoes(dados, corrompido, avisos)


def executar(args) -> int:
    avisos: list = []
    try:
        if args.acao == "codigo":
            painel = config.secao("painel")
            if config.modo_login() == "senha":
                print("O painel está em modo senha, então não há código para gerar.")
                print(f"A senha fica no arquivo de segredos, na variável {painel.get('var_senha', 'PAINEL_SENHA')}.")
                return 0
            codigo = gerar_codigo_emergencia()
            print(f"Código de emergência {codigo}")
            print("Vale por 10 minutos e só funciona uma vez. Na tela de entrada, toque em \"Tenho um código de emergência\". Pode digitar com ou sem hifens.")
            return 0
        if args.acao == "sair-de-todos":
            sair_de_todos(avisos)
            print("Pronto. A sessão de todos os aparelhos foi encerrada. Entre de novo no painel.")
        else:
            motivo = definir_modo(args.modo, avisos)
            if motivo:
                print(motivo)
                return 1
            print("Pronto. O painel entra com senha." if args.modo == "senha" else "Pronto. O painel entra com código enviado por e-mail.")
            print("As sessões abertas deixam de valer. Entre de novo no painel.")
    except config.ErroConfig as e:
        print(e)
        return 1
    finally:
        for a in avisos:
            print(a)
    return 0


def registrar(sub):
    p = sub.add_parser("painel", help="Entrada do painel (código de emergência, modo de login e sessões)")
    s = p.add_subparsers(dest="acao", required=True, metavar="ação")
    c = s.add_parser("codigo", help="Gera um código de emergência de uso único, válido por 10 minutos")
    c.set_defaults(func=executar)
    m = s.add_parser("modo", help="Troca a entrada do painel entre senha e e-mail")
    m.add_argument("modo", choices=["senha", "email"])
    m.set_defaults(func=executar)
    t = s.add_parser("sair-de-todos", help="Encerra a sessão de todos os aparelhos")
    t.set_defaults(func=executar)
    return p
