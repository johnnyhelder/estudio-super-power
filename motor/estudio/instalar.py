"""Instalador do Estúdio Super Power.

Faz uma entrevista curta no terminal e grava dois arquivos
  estudio.toml  nomes, pastas, grade de publicação e marca (sem segredos)
  .env          chaves e tokens (permissão 600)

Uso
  python3 -m estudio instalar                        entrevista no terminal
  python3 -m estudio instalar --respostas r.json     sem perguntas (para uma sessão de IA instalar)
  python3 -m estudio instalar --so-mostrar           mostra o resultado e não grava nada
  python3 -m estudio instalar --substituir           permite trocar arquivos que já existem

Nada é instalado no sistema. No fim ele só imprime as linhas de cron sugeridas.
"""
import argparse
import getpass
import json
import os
import re
import secrets
import shlex
import sys
import tempfile
from pathlib import Path
from zoneinfo import ZoneInfo

from . import acesso, config, grade

VAR_IG_TOKEN = "INSTAGRAM_TOKEN"
VAR_IG_USER = "INSTAGRAM_USER_ID"
VAR_TG_TOKEN = "TELEGRAM_BOT_TOKEN"
VAR_TG_CHAT = "TELEGRAM_CHAT_ID"
VAR_SENHA = "PAINEL_SENHA"
VAR_RESEND = "RESEND_API_KEY"
VAR_SEGREDO_SESSAO = "PAINEL_SEGREDO"
VAR_SEGREDO_MIDIA = "MIDIA_SEGREDO"

COR = re.compile(r"^#[0-9a-fA-F]{6}$")
FONTE = re.compile(r"^[A-Za-z0-9 ]{2,40}$")
DOMINIO = re.compile(r"^(?=.{4,253}$)([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$")
PASTA_DADOS_PADRAO = "~/estudio-dados"
SENHA_MIN = 12
HORA = re.compile(r"^([0-9]{1,2}):([0-9]{2})$")

PADROES = {
    "nome": "Minha Marca",
    "perfil": "@minhamarca",
    "idioma": "pt-BR",
    "fuso": "America/Sao_Paulo",
    "onde": "servidor",
    "dominio": "",
    "oci_bucket": "",
    "oci_perfil": "DEFAULT",
    "pasta_dados": "",
    "instagram_ativo": True,
    "instagram_user_id": "",
    "instagram_token": "",
    "youtube_ativo": False,
    "youtube_cliente": "",
    "telegram_ativo": False,
    "telegram_token": "",
    "telegram_chat": "",
    "frase": "",
    "cor_fundo": "#0A0A0C",
    "cor_texto": "#F5F1E8",
    "cor_destaque": "#F59E0B",
    "fonte_titulo": "Anton",
    "fonte_texto": "Inter",
    "senha_painel": "",
    "login": "senha",
    "email_admin": "",
    "remetente": "",
    "resend_chave": "",
    "gpu_ativo": False,
    "gpu_host": "",
    "gpu_sistema": "windows",
    "gpu_pasta": "",
}


class ErroResposta(Exception):
    pass


# ---------------------------------------------------------------- validação

def _texto(r, chave):
    return str(r.get(chave, PADROES[chave]) or "").strip()


def _bool(valor):
    if isinstance(valor, bool):
        return valor
    return str(valor).strip().lower() in ("s", "sim", "y", "yes", "true", "1")


def _horarios(valor):
    partes = valor if isinstance(valor, list) else re.split(r"[,;\s]+", str(valor))
    saida = []
    for p in partes:
        p = str(p).strip()
        if not p:
            continue
        m = HORA.match(p)
        if not m or int(m.group(1)) > 23 or int(m.group(2)) > 59:
            raise ErroResposta(f"Horário inválido: '{p}'. Use o formato 09:00, 18:30.")
        saida.append(f"{int(m.group(1)):02d}:{m.group(2)}")
    if not saida:
        raise ErroResposta("Informe pelo menos um horário, por exemplo 09:00.")
    return saida


def _vagas_de_horarios(valor):
    """Chave antiga 'horarios' (horas separadas por vírgula) vira vagas de todos os dias."""
    return [{"hora": h, "rotulo": f"Horário {i}", "dias": list(grade.TODOS_OS_DIAS)} for i, h in enumerate(_horarios(valor), 1)]


def _vagas(resp):
    """A grade das respostas. Vale 'vagas' (lista de hora, rotulo e dias), depois 'horarios', depois o modelo de 2 por dia."""
    try:
        if "vagas" in resp:
            if not resp["vagas"]:
                raise ErroResposta("Informe pelo menos uma vaga em 'vagas'.")
            return grade.validar(resp["vagas"])
        if "horarios" in resp:
            return grade.validar(_vagas_de_horarios(resp["horarios"]))
    except grade.ErroGrade as e:
        raise ErroResposta(str(e)) from None
    return grade.modelo(2)


def _dominio(valor):
    d = re.sub(r"^https?://", "", valor.strip().lower()).strip("/")
    if not DOMINIO.match(d):
        raise ErroResposta(f"'{valor}' não parece um domínio. Exemplo: estudio.exemplo.com")
    return d


def _fuso_ok(v):
    try:
        ZoneInfo(v)
        return True
    except Exception:
        return False


def _fuso(v):
    if not _fuso_ok(v):
        raise ErroResposta(f"Fuso horário desconhecido: '{v}'. Exemplo: America/Sao_Paulo ou Europe/Lisbon.")
    return v


def _senha(v):
    if v and len(v) < SENHA_MIN:
        raise ErroResposta(f"A senha do painel precisa ter pelo menos {SENHA_MIN} caracteres. Deixe em branco para eu gerar uma forte.")
    return v


def _cor(v):
    if not COR.match(v):
        raise ErroResposta("Use o formato #RRGGBB, por exemplo #F59E0B.")
    return v


def _fonte(v):
    if not FONTE.match(v):
        raise ErroResposta("Use o nome como aparece no Google Fonts, por exemplo Inter.")
    return v


def _login(v):
    t = str(v or "senha").strip().lower().replace("é", "e").replace("-", "")
    if t in ("email", "1"):
        return "email"
    if t in ("senha", "2", ""):
        return "senha"
    raise ErroResposta("O campo 'login' deve ser 'email' (código por e-mail) ou 'senha'.")


def _emails_admin(valor):
    """A lista de e-mails do administrador, de um texto (separado por vírgula, ponto e vírgula ou espaço) ou de uma lista."""
    itens = valor if isinstance(valor, list) else [x for x in re.split(r"[\s,;]+", str(valor or "")) if x]
    if not itens:
        raise ErroResposta("No login por e-mail, informe o e-mail do administrador em 'email_admin'.")
    ruim = next((str(x) for x in itens if not config.normalizar_email(x)), None)
    if ruim is not None:
        raise ErroResposta(f"'{ruim[:60]}' não parece um e-mail. Confira e tente de novo.")
    lista = config.lista_de_emails(itens)
    if not lista:
        raise ErroResposta(f"Use de 1 a {config.MAX_EMAILS} e-mails.")
    return lista


def _remetente(valor):
    t = str(valor or "").strip()
    if not acesso.remetente_valido(t):
        raise ErroResposta('O remetente não vale. Use o formato "Estúdio <acesso@seudominio.com>", com um endereço do domínio que você verificou no Resend.')
    return t


def completar(resp):
    """Junta as respostas com os padrões, valida e devolve um dicionário limpo."""
    r = {c: resp.get(c, v) for c, v in PADROES.items()}
    out = {}
    out["nome"] = _texto(r, "nome") or PADROES["nome"]
    perfil = _texto(r, "perfil") or PADROES["perfil"]
    out["perfil"] = perfil if perfil.startswith("@") else "@" + perfil
    out["idioma"] = _texto(r, "idioma") or PADROES["idioma"]
    out["fuso"] = _fuso(_texto(r, "fuso") or PADROES["fuso"])
    onde = _texto(r, "onde").lower()
    if onde in ("vps", "servidor", "1"):
        out["onde"] = "servidor"
    elif onde in ("maquina", "máquina", "local", "2"):
        out["onde"] = "maquina"
    else:
        raise ErroResposta("O campo 'onde' deve ser 'servidor' (com domínio) ou 'maquina' (sem domínio).")
    if out["onde"] == "servidor":
        out["dominio"] = _dominio(_texto(r, "dominio"))
        out["modo_midia"] = "pasta"
        out["oci_bucket"] = ""
    else:
        out["dominio"] = ""
        out["modo_midia"] = "oci"
        out["oci_bucket"] = _texto(r, "oci_bucket")
        if not out["oci_bucket"]:
            raise ErroResposta("Sem domínio, o Estúdio usa um bucket do Oracle Object Storage. Informe o nome em 'oci_bucket'.")
    out["oci_perfil"] = _texto(r, "oci_perfil") or "DEFAULT"
    dados = _texto(r, "pasta_dados") or PASTA_DADOS_PADRAO
    out["pasta_dados"] = str(Path(dados).expanduser())
    out["instagram_ativo"] = _bool(r["instagram_ativo"])
    out["instagram_user_id"] = _texto(r, "instagram_user_id")
    out["instagram_token"] = str(r.get("instagram_token") or "").strip()
    out["youtube_ativo"] = _bool(r["youtube_ativo"])
    out["youtube_cliente"] = _texto(r, "youtube_cliente") or str(Path(out["pasta_dados"]) / "segredos" / "youtube-cliente.json")
    out["telegram_ativo"] = _bool(r["telegram_ativo"])
    out["telegram_token"] = str(r.get("telegram_token") or "").strip()
    out["telegram_chat"] = _texto(r, "telegram_chat")
    out["vagas"] = _vagas(resp)
    out["frase"] = _texto(r, "frase")
    for c, validar in (("cor_fundo", _cor), ("cor_texto", _cor), ("cor_destaque", _cor),
                       ("fonte_titulo", _fonte), ("fonte_texto", _fonte)):
        try:
            out[c] = validar(_texto(r, c) or PADROES[c])
        except ErroResposta as e:
            raise ErroResposta(f"Valor inválido em {c}. {e}") from None
    out["senha_painel"] = str(r.get("senha_painel") or "")
    _senha(out["senha_painel"])
    out["login"] = _login(r["login"])
    out["email_admin"] = []
    out["remetente"] = ""
    out["resend_chave"] = str(r.get("resend_chave") or "").strip()
    if out["login"] == "email":
        out["email_admin"] = _emails_admin(r["email_admin"])
        out["remetente"] = _remetente(r["remetente"])
    for nome in ("senha_painel", "instagram_token", "telegram_token", "telegram_chat", "instagram_user_id", "resend_chave"):
        _valor_env(nome, out[nome])
    out["gpu_ativo"] = _bool(r["gpu_ativo"])
    out["gpu_host"] = _texto(r, "gpu_host")
    out["gpu_sistema"] = (_texto(r, "gpu_sistema") or "windows").lower()
    if out["gpu_sistema"] not in ("windows", "linux", "mac"):
        raise ErroResposta("gpu_sistema deve ser windows, linux ou mac.")
    out["gpu_pasta"] = _texto(r, "gpu_pasta")
    if out["gpu_ativo"] and (not out["gpu_host"] or out["gpu_host"].startswith("-")):
        raise ErroResposta("Para usar a GPU informe 'gpu_host', no formato usuario@endereco.")
    return out


# ---------------------------------------------------------------- arquivos

def _s(valor):
    return json.dumps(str(valor), ensure_ascii=False)


def _b(valor):
    return "true" if valor else "false"


def gerar_toml(r):
    dados = r["pasta_dados"]
    L = []
    a = L.append
    a("# Estúdio Super Power, configuração deste projeto.")
    a("# Gerado por 'estudio instalar'. Aqui nunca entra chave nem token, só os NOMES das variáveis do arquivo .env.")
    a("")
    a("[projeto]")
    a(f"nome = {_s(r['nome'])}")
    a(f"perfil = {_s(r['perfil'])}")
    a(f"idioma = {_s(r['idioma'])}")
    a(f"fuso = {_s(r['fuso'])}")
    a("")
    a("[pastas]")
    a(f"dados = {_s(dados)}")
    a(f"env = {_s(str(Path(dados) / '.env'))}")
    a("")
    a("[instagram]")
    a(f"ativo = {_b(r['instagram_ativo'])}")
    a(f"var_token = {_s(VAR_IG_TOKEN)}")
    a(f"var_user_id = {_s(VAR_IG_USER)}")
    a('api_versao = "v21.0"')
    a("")
    a("[youtube]")
    a(f"ativo = {_b(r['youtube_ativo'])}")
    a(f"arquivo_cliente = {_s(r['youtube_cliente'])}")
    a(f"arquivo_token = {_s(str(Path(dados) / 'segredos' / 'youtube-token.json'))}")
    a('privacidade = "public"')
    a('categoria = "22"')
    a("")
    a("[midia]")
    a(f"modo = {_s(r['modo_midia'])}")
    a("")
    a("[midia.pasta]")
    a(f"dir = {_s(str(Path(dados) / 'midia-publica'))}")
    base = f"https://{r['dominio']}/midia" if r["dominio"] else "https://estudio.exemplo.com/midia"
    a(f"url_base = {_s(base)}")
    a(f"var_segredo = {_s(VAR_SEGREDO_MIDIA)}")
    a("minutos = 120")
    a("")
    a("[midia.oci]")
    a(f"bucket = {_s(r['oci_bucket'] or 'meu-bucket')}")
    a('arquivo_config = "~/.oci/config"')
    a(f"perfil = {_s(r['oci_perfil'])}")
    a("minutos = 120")
    a("")
    a("[avisos]")
    a(f"modo = {_s('telegram' if r['telegram_ativo'] else 'nenhum')}")
    a(f"var_token = {_s(VAR_TG_TOKEN)}")
    a(f"var_chat = {_s(VAR_TG_CHAT)}")
    a("")
    a("[painel]")
    url = f"https://{r['dominio']}" if r["dominio"] else "http://localhost:3400"
    a(f"url = {_s(url)}")
    a("porta = 3400")
    a(f"var_senha = {_s(VAR_SENHA)}")
    a(f"var_segredo_sessao = {_s(VAR_SEGREDO_SESSAO)}")
    a("")
    a("# Grade do dia. Cada vaga é um horário em que o projeto costuma publicar.")
    a("# dias usa 1 para segunda até 7 para domingo. Edite à vontade.")
    a("# A tela Grade do painel grava grade.json na pasta de dados, e esse arquivo vale mais que estas vagas.")
    for v in r["vagas"]:
        a("[[grade.vaga]]")
        a(f"hora = {_s(v['hora'])}")
        a(f"rotulo = {_s(v['rotulo'])}")
        a(f"dias = [{', '.join(str(d) for d in v['dias'])}]")
        a("")
    a("[carrossel]")
    a(f"arroba = {_s(r['perfil'])}")
    a(f"nome = {_s(r['nome'])}")
    a(f"frase = {_s(r['frase'])}")
    a(f"cor_fundo = {_s(r['cor_fundo'])}")
    a(f"cor_texto = {_s(r['cor_texto'])}")
    a(f"cor_destaque = {_s(r['cor_destaque'])}")
    a(f"fonte_titulo = {_s(r['fonte_titulo'])}")
    a(f"fonte_texto = {_s(r['fonte_texto'])}")
    a('chromium = ""')
    a("")
    a("[gpu]")
    a(f"ativo = {_b(r['gpu_ativo'])}")
    a(f"host_ssh = {_s(r['gpu_host'])}")
    a(f"sistema = {_s(r['gpu_sistema'])}")
    a(f"pasta = {_s(r['gpu_pasta'])}")
    a("")
    return "\n".join(L)


def segredos_novos(r):
    """Valores que vão para o arquivo de segredos. Devolve (dicionário, senha gerada ou '')."""
    env = {}
    gerada = ""
    senha = r["senha_painel"]
    if not senha:
        senha = gerada = secrets.token_urlsafe(18)
    env[VAR_SENHA] = senha
    env[VAR_SEGREDO_SESSAO] = secrets.token_hex(32)
    env[VAR_SEGREDO_MIDIA] = secrets.token_hex(32)
    if r["instagram_user_id"]:
        env[VAR_IG_USER] = r["instagram_user_id"]
    if r["instagram_token"]:
        env[VAR_IG_TOKEN] = r["instagram_token"]
    if r["telegram_token"]:
        env[VAR_TG_TOKEN] = r["telegram_token"]
    if r["telegram_chat"]:
        env[VAR_TG_CHAT] = r["telegram_chat"]
    if r["login"] == "email" and r["resend_chave"]:
        env[VAR_RESEND] = r["resend_chave"]
    return env, gerada


def _valor_env(nome, valor):
    """O arquivo de segredos guarda o valor cru, tudo o que vem depois do primeiro "=", sem aspas e sem escape.
    Por isso o valor não pode ter quebra de linha nem espaço nas pontas."""
    if re.search("[\r\n\0\x0b\x0c\x1c\x1d\x1e\x85\u2028\u2029]", valor):
        raise ErroResposta(f"O valor de {nome} tem quebra de linha. Cole o valor em uma linha só.")
    if valor != valor.strip():
        raise ErroResposta(f"O valor de {nome} começa ou termina com espaço. Tire o espaço.")


def _linha_env(chave, valor):
    _valor_env(chave, valor)
    return f"{chave}={valor}"


def mesclar_env(arquivo, novos, substituir):
    """Grava o arquivo de segredos preservando o que já existe.
    Uma chave que já existe só muda com --substituir. Devolve as chaves acrescentadas ou trocadas."""
    arquivo = Path(arquivo)
    linhas = arquivo.read_text(encoding="utf-8").splitlines() if arquivo.is_file() else []
    existentes = {}
    for i, ln in enumerate(linhas):
        s = ln.strip()
        if s and not s.startswith("#") and "=" in s:
            existentes[s.split("=", 1)[0].strip()] = i
    mudou = []
    for chave, valor in novos.items():
        if chave in existentes:
            if substituir:
                linhas[existentes[chave]] = _linha_env(chave, valor)
                mudou.append(chave)
        else:
            linhas.append(_linha_env(chave, valor))
            mudou.append(chave)
    arquivo.parent.mkdir(parents=True, exist_ok=True)
    # arquivo temporário na mesma pasta (nasce com permissão 600) e troca atômica: nunca fica pela metade
    fd, tmp = tempfile.mkstemp(dir=arquivo.parent, prefix=f".{arquivo.name}.", suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write("\n".join(linhas) + "\n")
            f.flush()
            os.fsync(f.fileno())
        os.chmod(tmp, 0o600)
        os.replace(tmp, arquivo)
    except BaseException:
        Path(tmp).unlink(missing_ok=True)
        raise
    return mudou


# ---------------------------------------------------------------- entrevista

class Terminal:
    """Entrada e saída da entrevista. Nos testes é trocada por uma versão falsa."""

    def texto(self, pergunta, padrao=""):
        sufixo = f" [{padrao}]" if padrao != "" else ""
        try:
            resp = input(f"{pergunta}{sufixo} ").strip()
        except EOFError:
            raise ErroResposta("Não há teclado para responder. Use 'estudio instalar --respostas arquivo.json'.")
        return resp or padrao

    def sim_nao(self, pergunta, padrao=False):
        while True:
            resp = self.texto(pergunta + " (s/n)", "s" if padrao else "n").lower()
            if resp in ("s", "sim", "y", "yes"):
                return True
            if resp in ("n", "nao", "não", "no"):
                return False
            print("Responda s para sim ou n para não.")

    def segredo(self, pergunta):
        # getpass não mostra o que você digita nem deixa o texto na tela.
        try:
            return getpass.getpass(f"{pergunta} (não aparece enquanto você digita) ").strip()
        except EOFError:
            raise ErroResposta("Não há teclado para responder. Use 'estudio instalar --respostas arquivo.json'.")

    def dizer(self, texto=""):
        print(texto)


def _ate_certo(io, pergunta, padrao, validar):
    while True:
        valor = io.texto(pergunta, padrao)
        try:
            return validar(valor)
        except ErroResposta as e:
            io.dizer(f"  {e}")


NOMES_DIAS = {"seg": 1, "ter": 2, "qua": 3, "qui": 4, "sex": 5, "sab": 6, "sáb": 6, "dom": 7}
ROTULO_DIAS = ["seg", "ter", "qua", "qui", "sex", "sáb", "dom"]


def _dias(valor):
    """Aceita 'todos', 'seg a sex', 'seg, qua, sex' ou números de 1 (segunda) a 7 (domingo)."""
    v = valor.strip().lower().replace("á", "a").replace("ç", "c")
    if v in ("", "todos", "todo dia", "todos os dias", "diario"):
        return list(grade.TODOS_OS_DIAS)

    def um(t):
        t = t.strip()
        if t in NOMES_DIAS:
            return NOMES_DIAS[t]
        if t.isdigit() and 1 <= int(t) <= 7:
            return int(t)
        raise ErroResposta("Dias assim: todos, seg a sex, ou seg, qua, sex.")

    m = re.match(r"^(\w+)(?:\s+(?:a|ate)\s+|\s*-\s*)(\w+)$", v)
    if m:
        ini, fim = um(m.group(1)), um(m.group(2))
        if ini > fim:
            raise ErroResposta("Escreva o intervalo na ordem da semana, por exemplo seg a sex.")
        return list(range(ini, fim + 1))
    return sorted({um(t) for t in re.split(r"[,;\s]+", v) if t})


def _resumo_dias(dias):
    if dias == list(grade.TODOS_OS_DIAS):
        return "todos os dias"
    if dias == [1, 2, 3, 4, 5]:
        return "seg a sex"
    return ", ".join(ROTULO_DIAS[d - 1] for d in dias)


def _escolher_grade(io):
    """Pergunta quantas publicações por dia, sugere nomes e horas e deixa ajustar cada vaga."""
    io.dizer("Quantas publicações por dia?")
    io.dizer("  1  Uma por dia")
    io.dizer("  2  Duas por dia")
    io.dizer("  3  Três por dia")
    io.dizer("  4  Quero montar a minha")
    esc = _ate_certo(io, "Digite 1, 2, 3 ou 4", "2", lambda v: v if v in ("1", "2", "3", "4") else _erro("Digite 1, 2, 3 ou 4."))
    if esc == "4":
        n = _ate_certo(io, f"Quantas vagas por dia? (1 a {grade.MAX_VAGAS})", "3",
                       lambda v: int(v) if v.isdigit() and 1 <= int(v) <= grade.MAX_VAGAS else _erro(f"Digite um número de 1 a {grade.MAX_VAGAS}."))
        nomes = [s[0] for s in grade.SUGESTOES]
        sugeridas = []
        for i in range(n):
            hora = grade.proxima_hora([x["hora"] for x in sugeridas])
            sugeridas.append({"hora": hora, "rotulo": nomes[i] if i < len(nomes) else f"Vaga {i + 1}", "dias": list(grade.TODOS_OS_DIAS)})
    else:
        sugeridas = grade.modelo(int(esc))
    io.dizer("Para cada vaga, Enter aceita a sugestão. Digite n para mudar o nome, a hora ou os dias.")
    vagas = []
    for i, v in enumerate(sugeridas, 1):
        ajustar = False
        while True:
            io.dizer(f"  Vaga {i}. {v['rotulo']}, às {v['hora']}, {_resumo_dias(v['dias'])}.")
            if not ajustar and io.sim_nao("  Está bom?", True):
                nova = dict(v)
            else:
                nova = {
                    "rotulo": _ate_certo(io, "    Nome da vaga (ex. Alcance, Quem sou, O que vendo)", v["rotulo"],
                                         lambda t: t if 1 <= len(t) <= 40 else _erro("O nome precisa ter de 1 a 40 caracteres.")),
                    "hora": _ate_certo(io, "    Hora (ex. 09:00)", v["hora"], _hora_ou_erro),
                    "dias": _ate_certo(io, "    Dias (todos, seg a sex, ou seg, qua, sex)", _resumo_dias(v["dias"]), _dias),
                }
            try:
                grade.validar(vagas + [nova])
            except grade.ErroGrade as e:
                io.dizer(f"  {e}")
                v, ajustar = nova, True
                continue
            vagas.append(nova)
            break
    return vagas


def _hora_ou_erro(t):
    try:
        return grade.hora_valida(t)
    except grade.ErroGrade as e:
        raise ErroResposta(str(e)) from None


def entrevistar(io):
    P = PADROES
    r = {}
    io.dizer("Vou fazer algumas perguntas. Para aceitar o valor entre colchetes, aperte Enter.")
    io.dizer("")
    r["nome"] = io.texto("Qual é o nome do seu projeto ou marca?", P["nome"])
    r["perfil"] = io.texto("Qual é o @ do seu perfil nas redes?", P["perfil"])
    r["idioma"] = io.texto("Idioma dos textos?", P["idioma"])
    r["fuso"] = _ate_certo(io, "Fuso horário? (ex. America/Sao_Paulo, Europe/Lisbon)", P["fuso"], _fuso)
    io.dizer("")
    io.dizer("Onde o Estúdio vai rodar?")
    io.dizer("  1  Em um servidor ou VPS, com um domínio seu apontando para ele")
    io.dizer("  2  Na sua própria máquina, sem domínio")
    r["onde"] = "maquina" if io.texto("Digite 1 ou 2", "1") == "2" else "servidor"
    io.dizer("O Instagram só consegue pegar vídeos e imagens por um link público na internet.")
    io.dizer("Por isso o Estúdio coloca o arquivo em um endereço público por alguns minutos e depois apaga.")
    if r["onde"] == "servidor":
        r["dominio"] = _ate_certo(io, "Qual domínio aponta para este servidor? (ex. estudio.exemplo.com)", "", _dominio)
    else:
        io.dizer("Sem domínio, o link público sai de um bucket do Oracle Object Storage (existe plano gratuito).")
        r["oci_bucket"] = _ate_certo(io, "Nome do bucket", "", lambda v: v or _erro("O nome do bucket é obrigatório."))
        r["oci_perfil"] = io.texto("Nome do perfil no arquivo ~/.oci/config", P["oci_perfil"])
    r["pasta_dados"] = io.texto("Em qual pasta o Estúdio guarda seus dados (fila, carrosséis, registros)?", PASTA_DADOS_PADRAO)
    io.dizer("")
    r["instagram_ativo"] = io.sim_nao("Vai publicar no Instagram?", True)
    if r["instagram_ativo"]:
        io.dizer("  Se ainda não tem o token, siga docs/CONECTAR-INSTAGRAM.md. Pode deixar em branco e preencher depois.")
        r["instagram_user_id"] = io.texto("  ID numérico da conta do Instagram", "")
        r["instagram_token"] = io.segredo("  Token de acesso do Instagram")
    r["youtube_ativo"] = io.sim_nao("Vai publicar no YouTube?", False)
    if r["youtube_ativo"]:
        io.dizer("  Se ainda não tem o arquivo do cliente OAuth, siga docs/CONECTAR-YOUTUBE.md.")
        r["youtube_cliente"] = io.texto("  Caminho do arquivo do cliente OAuth do Google",
                                        str(Path(r["pasta_dados"]).expanduser() / "segredos" / "youtube-cliente.json"))
    r["telegram_ativo"] = io.sim_nao("Quer receber avisos no Telegram?", False)
    if r["telegram_ativo"]:
        r["telegram_token"] = io.segredo("  Token do seu bot do Telegram")
        r["telegram_chat"] = io.texto("  ID do chat que vai receber os avisos", "")
    io.dizer("")
    r["vagas"] = _escolher_grade(io)
    io.dizer("")
    r["frase"] = io.texto("Frase curta da marca para o rodapé do carrossel (pode ficar vazia)", "")
    if io.sim_nao("Quer escolher as cores e fontes do carrossel agora?", False):
        r["cor_fundo"] = _ate_certo(io, "  Cor de fundo (#RRGGBB)", P["cor_fundo"], _cor)
        r["cor_texto"] = _ate_certo(io, "  Cor do texto (#RRGGBB)", P["cor_texto"], _cor)
        r["cor_destaque"] = _ate_certo(io, "  Cor de destaque (#RRGGBB)", P["cor_destaque"], _cor)
        r["fonte_titulo"] = _ate_certo(io, "  Fonte dos títulos (nome no Google Fonts)", P["fonte_titulo"], _fonte)
        r["fonte_texto"] = _ate_certo(io, "  Fonte dos textos (nome no Google Fonts)", P["fonte_texto"], _fonte)
    io.dizer("")
    io.dizer("Como você quer entrar no painel?")
    io.dizer("  1  Com um código que chega no seu e-mail (recomendado, se você tem conta no Resend com um domínio verificado)")
    io.dizer("  2  Com uma senha")
    r["login"] = "email" if _ate_certo(io, "Digite 1 ou 2", "2", lambda v: v if v in ("1", "2") else _erro("Digite 1 ou 2.")) == "1" else "senha"
    if r["login"] == "email":
        r["email_admin"] = _ate_certo(io, "  E-mail do administrador (quem vai entrar no painel)", "", _emails_admin)
        r["remetente"] = _ate_certo(io, '  Remetente dos códigos, por exemplo "Estúdio <acesso@seudominio.com>"', "", _remetente)
        io.dizer(f"  A chave do Resend fica só no seu computador. Se ainda não tem, pode deixar em branco e colocar depois no arquivo de segredos, na variável {VAR_RESEND}.")
        r["resend_chave"] = io.segredo("  Chave do Resend")
        io.dizer("  Vou gerar também uma senha reserva, guardada no arquivo de segredos.")
    while r["login"] == "senha":
        r["senha_painel"] = io.segredo(f"Senha do painel, com pelo menos {SENHA_MIN} caracteres (Enter para eu gerar uma forte)")
        try:
            _senha(r["senha_painel"])
            break
        except ErroResposta as e:
            io.dizer(f"  {e}")
    r["gpu_ativo"] = io.sim_nao("Você tem um computador com placa de vídeo NVIDIA para editar vídeo?", False)
    if r["gpu_ativo"]:
        r["gpu_host"] = _ate_certo(io, "  Endereço para entrar por ssh (ex. usuario@192.168.0.20)", "",
                                   lambda v: v if v and not v.startswith("-") else _erro("Informe no formato usuario@endereco."))
        r["gpu_sistema"] = io.texto("  Sistema dele (windows, linux ou mac)", "windows")
        r["gpu_pasta"] = io.texto("  Pasta de trabalho nele", "")
    return r


def _erro(msg):
    raise ErroResposta(msg)


# ---------------------------------------------------------------- execução

def linhas_cron(raiz, toml, dados, python=None):
    """Linhas de cron sugeridas. Usam o Python que está rodando agora (o do ambiente virtual, se for o caso)
    e gravam os registros na pasta de dados, não em /tmp."""
    q = shlex.quote
    base = f"cd {q(str(raiz))} && ESTUDIO_CONFIG={q(str(toml))} PYTHONPATH=motor {q(python or sys.executable or 'python3')} -m estudio"
    reg = Path(dados) / "registros"
    return [
        f"*/5 * * * * {base} fila rodar >> {q(str(reg / 'fila.log'))} 2>&1",
        f"* * * * * {base} fila acoes >> {q(str(reg / 'acoes.log'))} 2>&1",
        f"0 5 * * 1 {base} token-instagram renovar >> {q(str(reg / 'token.log'))} 2>&1",
    ]


def _comando_acesso_email(r, toml):
    emails = " ".join(f"--email {shlex.quote(e)}" for e in r["email_admin"])
    return f"cd {shlex.quote(str(Path(__file__).resolve().parents[2]))} && ESTUDIO_CONFIG={shlex.quote(str(toml))} PYTHONPATH=motor python3 -m estudio painel acesso-email {emails} --remetente {shlex.quote(r['remetente'])}"


def _ligar_email(r, toml):
    """Liga o acesso por e-mail no fim da instalação, se a chave do Resend já está no arquivo de segredos. Senão diz o comando."""
    print("")
    print("Acesso ao painel por e-mail")
    try:
        config.carregar(recarregar=True)
        if config.segredo(VAR_RESEND, obrigatorio=False):
            ligou, linhas = acesso.ligar_acesso_email(r["email_admin"], r["remetente"])
            for ln in linhas:
                print(f"  {ln}")
            if ligou:
                return
            print("  O painel entra com a senha reserva por enquanto. Quando resolver, rode")
        else:
            print(f"  Ainda falta a chave do Resend. Coloque a linha {VAR_RESEND}=sua_chave no arquivo de segredos ({config.caminho_env()}), você mesmo, e rode")
    except config.ErroConfig as e:
        print(f"  {e}")
        print("  Quando resolver, rode")
    print(f"    {_comando_acesso_email(r, toml)}")
    print("  O painel só passa a pedir código depois que esse comando der certo. Até lá, a senha reserva vale.")


def executar(args, io=None):
    io = io or Terminal()
    toml = config.caminho_config()
    if toml.exists() and not args.substituir and not args.so_mostrar:
        print(f"Já existe {toml}. Para não perder o que você ajustou, não vou trocar.")
        print("Se quer refazer tudo, rode de novo com --substituir. As chaves de segredos que não mudam são preservadas.")
        return 1
    try:
        if args.respostas:
            bruto = json.loads(Path(args.respostas).read_text(encoding="utf-8"))
        else:
            bruto = entrevistar(io)
        r = completar(bruto)
    except ErroResposta as e:
        print(f"Erro nas respostas. {e}")
        return 1
    except (OSError, ValueError) as e:
        print(f"Não consegui ler o arquivo de respostas. {e}")
        return 1

    texto_toml = gerar_toml(r)
    env, senha_gerada = segredos_novos(r)
    arq_env = Path(r["pasta_dados"]) / ".env"
    if args.so_mostrar:
        print(f"# Seria gravado em {toml}\n")
        print(texto_toml)
        print(f"# Seria gravado em {arq_env} (permissão 600). Chaves: {', '.join(env)}")
        return 0

    dados = Path(r["pasta_dados"])
    try:
        for sub in ("", "segredos", "fila", "lixeira", "carrosseis", "registros"):
            (dados / sub).mkdir(parents=True, exist_ok=True)
        os.chmod(dados / "segredos", 0o700)
        toml.parent.mkdir(parents=True, exist_ok=True)
        toml.write_text(texto_toml, encoding="utf-8")
        mudou = mesclar_env(arq_env, env, args.substituir)
    except ErroResposta as e:
        print(f"Erro nas respostas. {e}")
        return 1
    except PermissionError as e:
        print(f"Sem permissão para gravar em {e.filename}.")
        print(f"Crie a pasta antes com 'sudo mkdir -p {dados} && sudo chown $USER {dados}' e rode de novo.")
        return 1
    except OSError as e:
        print(f"Não consegui gravar os arquivos. {e}")
        return 1

    print(f"Pronto. Configuração em {toml}")
    print(f"Segredos em {arq_env} (permissão 600). Chaves gravadas agora: {', '.join(mudou) or 'nenhuma, já existiam'}")
    if VAR_SENHA in mudou and r["login"] == "email":
        print("")
        print(f"Há uma senha reserva do painel no arquivo de segredos (variável {VAR_SENHA}). Ela não é mostrada aqui.")
        print("Se um dia o e-mail falhar, python3 -m estudio painel modo senha volta a usá-la.")
    elif senha_gerada and VAR_SENHA in mudou:
        print("")
        print(f"Senha do painel gerada: {senha_gerada}")
        print("Anote agora. Ela fica só no arquivo de segredos e não será mostrada de novo.")
    if r["login"] == "email":
        _ligar_email(r, toml)
    raiz = Path(__file__).resolve().parents[2]
    print("")
    print("Próximos passos")
    print("  1. Conecte o Instagram e o YouTube, se for usar (guias em docs/CONECTAR-INSTAGRAM.md e docs/CONECTAR-YOUTUBE.md).")
    print(f"  2. Confira tudo com 'ESTUDIO_CONFIG={toml} PYTHONPATH=motor python3 -m estudio conferir'.")
    print("  3. Só depois de conferir, se quiser publicação automática, coloque estas linhas no cron (rode 'crontab -e').")
    print("     Eu não instalei nada.")
    for ln in linhas_cron(raiz, toml, dados):
        print(f"       {ln}")
    print("  4. Para mudar os horários e os dias depois, abra a tela Grade no painel. Não precisa mexer no arquivo.")
    print("  5. A publicação de verdade só liga quando você criar o arquivo AO_VIVO na pasta da fila. Isso é decisão sua.")
    return 0


def _argumentos(p):
    p.add_argument("--respostas", metavar="ARQUIVO.json", help="Responde sem perguntar, a partir de um arquivo JSON.")
    p.add_argument("--so-mostrar", action="store_true", help="Mostra o resultado sem gravar nada.")
    p.add_argument("--substituir", action="store_true", help="Permite trocar o estudio.toml que já existe.")


def registrar(sub):
    p = sub.add_parser("instalar", help="Entrevista e criação do estudio.toml e do arquivo de segredos")
    _argumentos(p)
    p.set_defaults(func=executar)
    return p


def main(argv=None):
    p = argparse.ArgumentParser(prog="estudio instalar", description="Instalador do Estúdio Super Power.")
    _argumentos(p)
    return executar(p.parse_args(argv))


if __name__ == "__main__":
    sys.exit(main())
