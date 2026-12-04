"""Entrada do painel por código enviado por e-mail: comandos do terminal.

  python3 -m estudio painel codigo           gera um código de emergência (uso único, vale 10 minutos)
  python3 -m estudio painel modo senha       volta o painel para a senha
  python3 -m estudio painel modo email       liga o acesso por e-mail (só depois do teste feito na tela Conexões ou pelo comando abaixo)
  python3 -m estudio painel acesso-email --email voce@exemplo.com --remetente "Estúdio <acesso@seudominio.com>"
                                             liga o acesso por e-mail direto do terminal, sem a senha: manda um e-mail de teste de
                                             verdade pelo Resend e, se ele aceitar, grava o modo e o selo de teste que o painel confere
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
import re
import secrets
import shutil
import tempfile
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from html import escape
from pathlib import Path

from . import config

VALIDADE_MS = 10 * 60 * 1000
# O único endereço para onde este módulo manda algo. Só os testes trocam, e só dentro do próprio teste.
URL_RESEND = "https://api.resend.com/emails"
TEMPO_RESEND_S = 10
# Igual a FORMATO_CHAVE_RESEND no painel.
FORMATO_CHAVE_RESEND = re.compile(r"^re_[A-Za-z0-9_-]{8,200}$")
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


# ---------------------------------------------------------------- acesso por e-mail ligado pelo terminal

def remetente_valido(texto) -> bool:
    """Remetente no formato "Nome <voce@dominio.com>" ou só o endereço. Espelho de remetenteValido no painel."""
    if not isinstance(texto, str):
        return False
    t = texto.strip()
    if len(t) > 200 or re.search(r"[\r\n\0]", t):
        return False
    if config.normalizar_email(t):
        return True
    m = re.match(r"^([^<>\"\r\n@]{1,80}?)\s*<([^<>\s]+)>$", t)
    return bool(m) and bool(config.normalizar_email(m.group(2)))


def montar_email_ligado(projeto: str) -> tuple[str, str, str]:
    """Assunto, texto e HTML do e-mail de teste. Sem código e sem link, no mesmo estilo do e-mail do código no painel."""
    assunto = f"O acesso por e-mail do {projeto} foi ligado"
    frase1 = f"O acesso por e-mail do {projeto} foi ligado neste computador."
    frase2 = "A partir de agora, a entrada no painel é por um código de 6 dígitos que chega aqui, no seu e-mail."
    frase3 = "Se não foi você, ignore este e-mail e confira quem tem acesso ao seu computador."
    texto = f"{frase1}\n\n{frase2}\n\n{frase3}\n"
    html = f"""<!doctype html><html lang="pt-BR"><body style="margin:0;padding:24px 12px;background:#f4f4f5;font-family:-apple-system,'Segoe UI',Roboto,Arial,sans-serif;color:#18181b">
<div style="max-width:420px;margin:0 auto;background:#ffffff;border-radius:16px;padding:32px 28px;border:1px solid #e4e4e7">
<p style="margin:0 0 4px;font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:#71717a">{escape(projeto)}</p>
<h1 style="margin:0 0 20px;font-size:20px;line-height:1.3">Acesso por e-mail ligado</h1>
<p style="margin:0 0 12px;font-size:15px;line-height:1.5">{escape(frase1)}</p>
<p style="margin:0 0 24px;font-size:15px;line-height:1.5">{escape(frase2)}</p>
<p style="margin:0;font-size:13px;line-height:1.5;color:#71717a">{escape(frase3)}</p>
</div></body></html>"""
    return assunto, texto, html


class _SemRedirecionar(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k):
        return None  # o envio nunca segue para outro endereço


def enviar_resend(chave: str, de: str, para: str, assunto: str, texto: str, html: str) -> str | None:
    """Manda um e-mail pelo Resend. Devolve None se ele aceitou, ou uma frase pronta com o motivo.
    A frase nunca repete a chave nem o corpo da resposta."""
    if not FORMATO_CHAVE_RESEND.match(chave):
        return "A chave do Resend não parece uma chave. Ela começa com re_ e deve estar inteira, sem espaços, no arquivo de segredos."
    corpo = json.dumps({"from": de, "to": [para], "subject": assunto, "text": texto, "html": html}).encode()
    req = urllib.request.Request(URL_RESEND, data=corpo, method="POST", headers={
        "Authorization": f"Bearer {chave}", "Content-Type": "application/json", "User-Agent": "estudio-super-power"})
    status, resposta = 0, b""
    try:
        with urllib.request.build_opener(_SemRedirecionar).open(req, timeout=TEMPO_RESEND_S) as r:
            status, resposta = r.status, r.read(65536)
    except urllib.error.HTTPError as e:
        status = e.code
        try:
            resposta = e.read(65536)
        except Exception:
            resposta = b""
    except Exception as e:
        if isinstance(e, TimeoutError) or isinstance(getattr(e, "reason", None), TimeoutError):
            return "O Resend demorou demais para responder. Tente de novo em instantes."
        return "Não consegui falar com o Resend agora. Confira a internet deste computador e tente de novo."
    try:
        dados = json.loads(resposta.decode("utf-8", "replace"))
    except Exception:
        dados = {}
    if not isinstance(dados, dict):
        dados = {}
    if 200 <= status < 300 and isinstance(dados.get("id"), str):
        return None
    nome = str(dados.get("name", ""))
    if status == 401 or nome in ("missing_api_key", "invalid_api_key", "restricted_api_key"):
        return "O Resend não aceitou a chave. Ela pode ter sido apagada ou copiada pela metade. Crie uma nova e coloque no arquivo de segredos."
    if status == 429:
        return "O Resend pediu para esperar um pouco. Tente de novo em instantes."
    if status == 403:
        return "O domínio do remetente ainda não está verificado no Resend. Termine a verificação do domínio e tente de novo."
    if status in (400, 422):
        return "O Resend recusou o remetente ou o destinatário. Confira o endereço do remetente, no formato Estúdio <acesso@seudominio.com>."
    return "O Resend recusou o pedido. Tente de novo em instantes."


def ligar_acesso_email(emails, remetente, sem_enviar: bool = False, enviar=None, avisos: list | None = None) -> tuple[bool, list[str]]:
    """Liga o modo e-mail pelo terminal. Devolve (ligou, linhas para mostrar).

    Com o envio de teste (o padrão), só liga se o Resend aceitar o e-mail. Grava no conexoes.json o modo, a lista, o remetente,
    o selo do teste (no formato que o painel confere) e sobe a época. `enviar` troca a função de envio, para os testes.
    """
    painel = config.secao("painel")
    var_resend = painel.get("var_resend", "RESEND_API_KEY")
    var_sessao = painel.get("var_segredo_sessao", "PAINEL_SEGREDO")
    itens = [emails] if isinstance(emails, str) else (emails if isinstance(emails, list) else [])
    lista = config.lista_de_emails(itens)
    if not lista:
        ruim = next((str(x) for x in itens if not config.normalizar_email(x)), None)
        if ruim is not None:
            return False, [f"\"{ruim[:60]}\" não parece um e-mail. Confira e tente de novo."]
        return False, [f"Informe de 1 a {config.MAX_EMAILS} e-mails com --email."]
    if not remetente_valido(remetente):
        return False, ["O remetente não vale. Use o formato \"Estúdio <acesso@seudominio.com>\", com um endereço do domínio que você verificou no Resend."]
    remetente = remetente.strip()
    chave_resend = config.segredo(var_resend, obrigatorio=False)
    if not chave_resend:
        return False, [
            f"Falta a chave do Resend. Coloque uma linha {var_resend}=sua_chave no arquivo de segredos ({config.caminho_env()}), salve e rode este comando de novo.",
            "A chave é criada em resend.com, em API Keys. Você mesmo a coloca no arquivo, sem passá-la por este comando nem por conversa.",
        ]
    chave_sessao = config.segredo(var_sessao, obrigatorio=False)
    if len(chave_sessao) < 16:
        return False, [f"Falta o segredo de sessão do painel ({var_sessao}, com 16 caracteres ou mais) no arquivo de segredos."]

    projeto = str(config.secao("projeto").get("nome") or "Estúdio")
    if not sem_enviar:
        assunto, texto, html = montar_email_ligado(projeto)
        motivo = (enviar or enviar_resend)(chave_resend, remetente, lista[0], assunto, texto, html)
        if motivo:
            return False, [motivo, "O acesso por e-mail não foi ligado. O painel continua entrando como estava."]

    agora = datetime.now(timezone.utc)
    with trava(config.pasta_dados(), "conexoes.json"):  # o painel grava este arquivo também, com a mesma trava
        dados, corrompido = _ler_conexoes()
        p = dados.get("painel") if isinstance(dados.get("painel"), dict) else {}
        p.update({"login": "email", "emails": lista, "remetente": remetente})
        p["epoca"] = _proxima_epoca(p)
        dados["painel"] = p
        info = dados.get("info") if isinstance(dados.get("info"), dict) else {}
        acesso = info.get("acesso") if isinstance(info.get("acesso"), dict) else {}
        acesso.pop("testado", None)
        if not sem_enviar:  # mesmo formato do teste confirmado na tela Conexões (testeVigente no painel)
            acesso["testado"] = {"email": lista[0], "em": agora.strftime("%Y-%m-%dT%H:%M:%S.") + f"{agora.microsecond // 1000:03d}Z",
                                 "h": selo_teste(chave_sessao, chave_resend, remetente)}
        info["acesso"] = acesso
        dados["info"] = info
        _gravar_conexoes(dados, corrompido, avisos)

    url = str(painel.get("url") or "").rstrip("/")
    n = len(lista)
    linhas = [f"Pronto. O acesso por e-mail está ligado para {n} e-mail{'s' if n != 1 else ''}."]
    if sem_enviar:
        linhas += [
            "ATENÇÃO. Eu não mandei o e-mail de teste, então nada foi testado. Se a chave ou o domínio do Resend estiverem errados, o código não vai chegar.",
            "Para entrar mesmo assim, gere um código de emergência com python3 -m estudio painel codigo e use \"Tenho um código de emergência\" na tela de entrada.",
        ]
    else:
        linhas.append(f"Mandei um e-mail de teste para {lista[0]} e o Resend aceitou. Confira a caixa de entrada.")
    linhas.append("As sessões abertas deixam de valer, e a senha deixa de valer na web.")
    if url:
        linhas.append(f"Abra {url}/entrar, digite o e-mail e use o código que chegar.")
    if sem_enviar:
        linhas.append("python3 -m estudio painel modo senha volta à senha.")
    else:
        linhas.append("Se um dia o e-mail falhar, python3 -m estudio painel codigo gera um código de emergência. python3 -m estudio painel modo senha volta à senha.")
    return True, linhas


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
        if args.acao == "acesso-email":
            ligou, linhas = ligar_acesso_email(args.email, args.remetente, args.sem_enviar, avisos=avisos)
            for ln in linhas:
                print(ln)
            return 0 if ligou else 1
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
    a = s.add_parser("acesso-email", help="Liga o acesso por e-mail direto do terminal, com um e-mail de teste pelo Resend")
    a.add_argument("--email", action="append", required=True, metavar="E-MAIL", help="E-mail com acesso. Repita para mais de um (até 10). O e-mail de teste vai para o primeiro.")
    a.add_argument("--remetente", required=True, metavar="REMETENTE", help='Quem aparece como remetente, por exemplo "Estúdio <acesso@seudominio.com>"')
    a.add_argument("--sem-enviar", action="store_true", help="Liga sem mandar o e-mail de teste (nada é testado)")
    a.set_defaults(func=executar)
    t = s.add_parser("sair-de-todos", help="Encerra a sessão de todos os aparelhos")
    t.set_defaults(func=executar)
    return p
