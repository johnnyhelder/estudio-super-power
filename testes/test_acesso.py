"""Entrada do painel por código de e-mail: comandos do terminal, e o código de emergência que o painel aceita.

Nada aqui toca a rede nem arquivos reais. A chave do Resend e o segredo de sessão são falsos.
"""
import contextlib
import io
import json
import os
import re
import stat
import subprocess
import threading
import time
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from unittest import mock

from base import BaseTeste
from estudio import acesso, config, conferir
from test_conexoes import RAIZ, _node, _node_roda_ts

SEGREDO = "segredo-de-sessao-falso-0123456789"
CHAVE_RESEND = "re_FALSA_chave_de_teste_0123456789"
EMAIL = "voce@exemplo.com"
FORMATO = re.compile(r"^[A-HJKMNP-Z2-9]{4}(-[A-HJKMNP-Z2-9]{4}){3}$")


class BaseAcesso(BaseTeste):
    def setUp(self):
        super().setUp()
        self.segredos = self.dados / ".env"
        with self.segredos.open("a", encoding="utf-8") as f:
            f.write(f"PAINEL_SEGREDO={SEGREDO}\nPAINEL_SENHA=senha-de-teste-123\n")
        for v in ("PAINEL_SEGREDO", "PAINEL_SENHA", "RESEND_API_KEY"):
            os.environ.pop(v, None)

    def conexoes(self, dados):
        (self.dados / "conexoes.json").write_text(json.dumps(dados), encoding="utf-8")

    def ler_conexoes(self):
        return json.loads((self.dados / "conexoes.json").read_text(encoding="utf-8"))

    def saida(self, args):
        buf = io.StringIO()
        with contextlib.redirect_stdout(buf):
            from estudio.__main__ import main
            codigo = main(args)
        return codigo, buf.getvalue()

    def codigo_gerado(self):
        _, texto = self.saida(["painel", "codigo"])
        return [p for p in texto.split() if FORMATO.match(p)][0]


class TesteCodigoDeEmergencia(BaseAcesso):
    def setUp(self):
        super().setUp()
        self.conexoes({"painel": {"login": "email", "emails": [EMAIL]}})

    def test_formato_16_caracteres_em_4_grupos_sem_ambiguos(self):
        vistos = set()
        for _ in range(30):
            c = acesso.gerar_codigo_emergencia()
            self.assertRegex(c, FORMATO)
            self.assertFalse(set(c.replace("-", "")) & set("01ILO"))
            vistos.add(c)
        self.assertEqual(len(vistos), 30)

    def test_aceita_com_ou_sem_hifens_e_sem_diferenciar_maiusculas(self):
        c = acesso.gerar_codigo_emergencia()
        for forma in (c, c.replace("-", ""), c.lower(), " " + c.lower().replace("-", " ") + " "):
            self.assertEqual(acesso.hash_emergencia(SEGREDO, forma), acesso.hash_emergencia(SEGREDO, c))
        self.assertEqual(acesso.normalizar_emergencia("123456"), "")

    def test_modo_senha_nao_gera_codigo_e_explica(self):
        self.conexoes({})
        codigo, texto = self.saida(["painel", "codigo"])
        self.assertEqual(codigo, 0)
        self.assertIn("modo senha", texto)
        self.assertIn("PAINEL_SENHA", texto)
        self.assertNotRegex(texto, r"[A-Z2-9]{4}-[A-Z2-9]{4}")
        self.assertFalse((self.dados / "acesso-codigos.json").exists())

    def test_grava_so_o_hmac_com_permissao_600_e_imprime_o_codigo(self):
        codigo, texto = self.saida(["painel", "codigo"])
        self.assertEqual(codigo, 0)
        numero = [p for p in texto.split() if FORMATO.match(p)]
        self.assertEqual(len(numero), 1, texto)
        arq = self.dados / "acesso-codigos.json"
        self.assertEqual(stat.S_IMODE(arq.stat().st_mode), 0o600)
        bruto = arq.read_text(encoding="utf-8")
        self.assertNotIn(numero[0], bruto, "o código nunca é gravado")
        self.assertNotIn(numero[0].replace("-", ""), bruto)
        estado = json.loads(bruto)
        self.assertEqual(estado["codigos"]["emergencia"][0]["h"], acesso.hash_emergencia(SEGREDO, numero[0]))
        self.assertFalse((self.dados / "acesso-codigos.json.lock").exists(), "a trava é solta")

    def test_sem_segredo_de_sessao_recusa(self):
        self.segredos.write_text("A=1\n", encoding="utf-8")
        codigo, texto = self.saida(["painel", "codigo"])
        self.assertEqual(codigo, 1)
        self.assertIn("PAINEL_SEGREDO", texto)
        self.assertFalse((self.dados / "acesso-codigos.json").exists())

    def test_preserva_o_resto_do_estado_do_painel(self):
        (self.dados / "acesso-codigos.json").write_text(json.dumps({
            "v": 2, "codigos": {f"login:{EMAIL}": [{"h": "ab", "ate": 9999999999999, "erros": 1, "b": "x"}]},
            "envios": {EMAIL: [1]}, "global": [1]}), encoding="utf-8")
        self.saida(["painel", "codigo"])
        estado = json.loads((self.dados / "acesso-codigos.json").read_text(encoding="utf-8"))
        self.assertIn(f"login:{EMAIL}", estado["codigos"])
        self.assertIn("emergencia", estado["codigos"])
        self.assertEqual(estado["envios"], {EMAIL: [1]})

    @unittest.skipUnless(_node_roda_ts(), "sem node que rode TypeScript ou sem npm install no painel")
    def test_o_codigo_gerado_pelo_python_e_aceito_pela_verificacao_em_typescript(self):
        codigo = self.codigo_gerado()
        erro = "AAAA-AAAA-AAAA-AAAA" if codigo != "AAAA-AAAA-AAAA-AAAA" else "BBBB-BBBB-BBBB-BBBB"
        sem_hifen_minusculo = codigo.replace("-", "").lower()
        js = f"""
import('./painel/src/lib/acesso.ts').then(a => {{
  const o = {{ pasta: {json.dumps(str(self.dados))}, chave: {json.dumps(SEGREDO)}, fin: 'emergencia', email: '' }};
  const r = [];
  for (let i = 0; i < 40; i++) r.push(a.conferirCodigo({{ ...o, codigo: {json.dumps(erro)} }}));
  r.push(a.conferirCodigo({{ ...o, chave: 'outra-chave-de-sessao-0123456789', codigo: {json.dumps(codigo)} }}));
  r.push(a.conferirCodigo({{ ...o, codigo: {json.dumps(sem_hifen_minusculo)} }}));
  r.push(a.conferirCodigo({{ ...o, codigo: {json.dumps(codigo)} }}));
  console.log(JSON.stringify(r));
}})"""
        r = _node(js, self.dados / "estudio.toml")
        self.assertEqual(r.returncode, 0, r.stderr)
        # 40 errados (nunca bloqueia nem gasta o código), chave errada, certo sem hifens e em minúsculas, de novo (uso único)
        self.assertEqual(json.loads(r.stdout), ["errado"] * 40 + ["errado", "ok", "vencido"])

    @unittest.skipUnless(_node_roda_ts(), "sem node que rode TypeScript ou sem npm install no painel")
    def test_codigo_de_emergencia_vencido_nao_vale_no_typescript(self):
        codigo = self.codigo_gerado()
        js = f"""
import('./painel/src/lib/acesso.ts').then(a => {{
  const r = a.conferirCodigo({{ pasta: {json.dumps(str(self.dados))}, chave: {json.dumps(SEGREDO)}, fin: 'emergencia', email: '',
    codigo: {json.dumps(codigo)}, agora: Date.now() + 10 * 60 * 1000 + 5000 }});
  console.log(JSON.stringify(r));
}})"""
        r = _node(js, self.dados / "estudio.toml")
        self.assertEqual(json.loads(r.stdout), "vencido")


class TesteTrava(BaseAcesso):
    def test_trava_usa_abertura_exclusiva_e_espera_pouco(self):
        lock = self.dados / "acesso-codigos.json.lock"
        with acesso.trava(self.dados):
            self.assertTrue(lock.exists())
            with self.assertRaises(config.ErroConfig):
                with acesso.trava(self.dados, espera_s=0.1):
                    self.fail("a segunda trava não pode abrir")
            self.assertTrue(lock.exists(), "a tentativa que falhou não solta a trava de outro")
        self.assertFalse(lock.exists())

    def test_trava_velha_de_processo_morto_e_removida(self):
        lock = self.dados / "acesso-codigos.json.lock"
        lock.write_text("")
        antigo = time.time() - 60
        os.utime(lock, (antigo, antigo))
        with acesso.trava(self.dados, espera_s=0.1):
            pass
        self.assertFalse(lock.exists())

    def test_quem_solta_so_apaga_a_propria_trava(self):
        lock = self.dados / "acesso-codigos.json.lock"
        with acesso.trava(self.dados):
            lock.write_text("outro-dono")  # a trava foi tomada por outro enquanto a tarefa rodava
        self.assertEqual(lock.read_text(), "outro-dono")

    def test_trava_velha_so_sai_se_for_a_mesma_examinada(self):
        lock = self.dados / "acesso-codigos.json.lock"
        lock.write_text("dono-novo")  # recente: nunca é removida
        self.assertFalse(acesso._remover_se_velha(lock, 10))
        self.assertEqual(lock.read_text(), "dono-novo")
        antigo = time.time() - 60
        os.utime(lock, (antigo, antigo))
        # entre examinar e remover, outro processo troca a trava por uma nova: ela volta para o dono
        original = Path.read_text
        trocada = []

        def lendo(self_, *a, **k):
            texto = original(self_, *a, **k)
            if self_ == lock and not trocada:
                trocada.append(1)
                lock.unlink()
                lock.write_text("dono-mais-novo")
            return texto

        with mock.patch.object(Path, "read_text", lendo):
            self.assertTrue(acesso._remover_se_velha(lock, 10))
        self.assertEqual(lock.read_text(), "dono-mais-novo")
        self.assertEqual([p.name for p in self.dados.glob("*.velha.*")], [])
        os.utime(lock, (antigo, antigo))
        self.assertTrue(acesso._remover_se_velha(lock, 10))
        self.assertFalse(lock.exists())

    def test_trava_do_conexoes_json_e_separada_da_dos_codigos(self):
        with acesso.trava(self.dados, "conexoes.json"):
            self.assertTrue((self.dados / "conexoes.json.lock").exists())
            with acesso.trava(self.dados):
                pass
        self.assertFalse((self.dados / "conexoes.json.lock").exists())

    def test_sair_de_todos_espera_o_painel_soltar_a_trava_do_conexoes(self):
        lock = self.dados / "conexoes.json.lock"
        lock.write_text("painel")
        threading.Timer(0.3, lambda: lock.unlink()).start()
        t0 = time.time()
        self.assertEqual(self.saida(["painel", "sair-de-todos"])[0], 0)
        self.assertGreaterEqual(time.time() - t0, 0.25)

    def test_sair_de_todos_com_a_trava_presa_falha_com_mensagem(self):
        (self.dados / "conexoes.json.lock").write_text("painel")
        codigo, texto = self.saida(["painel", "sair-de-todos"])
        self.assertEqual(codigo, 1)
        self.assertIn("em uso", texto)

    def test_gerar_codigo_espera_o_painel_soltar_a_trava(self):
        self.conexoes({"painel": {"login": "email", "emails": [EMAIL]}})
        lock = self.dados / "acesso-codigos.json.lock"
        lock.write_text("")
        threading.Timer(0.3, lambda: lock.unlink()).start()
        t0 = time.time()
        self.assertRegex(acesso.gerar_codigo_emergencia(), FORMATO)
        self.assertGreaterEqual(time.time() - t0, 0.25)


class TesteModoDeLogin(BaseAcesso):
    def configurar(self, testado=True, chave=True, remetente=True):
        selo = acesso.selo_teste(SEGREDO, CHAVE_RESEND, "Estúdio <acesso@exemplo.com>")
        info = {"acesso": {"testado": {"email": EMAIL, "em": "2026-01-01T00:00:00Z", "h": selo}}} if testado else {}
        painel = {"emails": [EMAIL.upper()]}
        if remetente:
            painel["remetente"] = "Estúdio <acesso@exemplo.com>"
        self.conexoes({"instagram": {"ativo": False}, "painel": painel, "info": info})
        base = f"PAINEL_SEGREDO={SEGREDO}\nPAINEL_SENHA=senha-de-teste-123\n"
        self.segredos.write_text(base + (f"RESEND_API_KEY={CHAVE_RESEND}\n" if chave else ""), encoding="utf-8")

    def test_o_padrao_e_a_senha(self):
        self.assertEqual(config.modo_login(), "senha")

    def test_preferencias_do_painel_so_com_valores_validos(self):
        self.conexoes({"painel": {"login": "email", "emails": ["ruim"], "remetente": "X <x@exemplo.com>"}})
        self.assertIsNone(config.secao("painel").get("login"))
        self.assertEqual(config.modo_login(), "senha", "e-mail sem lista válida nunca liga")
        self.conexoes({"painel": {"login": "email", "emails": [" Voce@Exemplo.com ", "voce@exemplo.com"]}})
        self.assertEqual(config.secao("painel")["emails"], [EMAIL])
        self.assertEqual(config.modo_login(), "email")
        self.conexoes({"painel": {"login": "email", "emails": [f"u{i}@x.com" for i in range(11)]}})
        self.assertEqual(config.modo_login(), "senha", "mais de 10 e-mails não vale")

    def test_modo_email_so_liga_depois_do_teste(self):
        self.configurar(testado=False)
        codigo, texto = self.saida(["painel", "modo", "email"])
        self.assertEqual(codigo, 1)
        self.assertIn("testado", texto)
        self.assertNotIn("login", self.ler_conexoes()["painel"])
        self.configurar(chave=False)
        self.assertEqual(self.saida(["painel", "modo", "email"])[0], 1)
        self.configurar(remetente=False)
        self.assertEqual(self.saida(["painel", "modo", "email"])[0], 1)

    def test_teste_antigo_nao_vale_com_outra_chave_ou_outro_remetente(self):
        self.configurar()
        self.segredos.write_text(f"PAINEL_SEGREDO={SEGREDO}\nPAINEL_SENHA=senha-de-teste-123\nRESEND_API_KEY=re_OUTRA_chave_0123456789\n", encoding="utf-8")
        self.assertEqual(self.saida(["painel", "modo", "email"])[0], 1, "chave trocada depois do teste")
        self.configurar()
        d = self.ler_conexoes()
        d["painel"]["remetente"] = "Estúdio <outro@exemplo.com>"
        self.conexoes(d)
        self.assertEqual(self.saida(["painel", "modo", "email"])[0], 1, "remetente trocado depois do teste")
        self.configurar()
        d = self.ler_conexoes()
        del d["info"]["acesso"]["testado"]["h"]
        self.conexoes(d)
        self.assertEqual(self.saida(["painel", "modo", "email"])[0], 1, "teste sem selo não vale")

    def test_trocar_de_modo_sobe_a_epoca_e_sair_de_todos_tambem(self):
        self.configurar()
        agora = int(time.time())
        self.assertEqual(self.saida(["painel", "modo", "email"])[0], 0)
        e1 = self.ler_conexoes()["painel"]["epoca"]
        self.assertGreaterEqual(e1, agora, "a época nunca é menor que o tempo em segundos")
        self.assertEqual(self.saida(["painel", "modo", "senha"])[0], 0)
        e2 = self.ler_conexoes()["painel"]["epoca"]
        self.assertGreater(e2, e1)
        codigo, texto = self.saida(["painel", "sair-de-todos"])
        self.assertEqual(codigo, 0)
        self.assertIn("encerrada", texto)
        d = self.ler_conexoes()
        self.assertGreater(d["painel"]["epoca"], e2)
        self.assertEqual(d["painel"]["login"], "senha", "o resto não muda")
        self.assertEqual(d["instagram"], {"ativo": False})

    def test_sair_de_todos_duas_vezes_seguidas_gera_epocas_crescentes(self):
        self.configurar()
        anteriores = []
        for _ in range(3):
            self.saida(["painel", "sair-de-todos"])
            anteriores.append(self.ler_conexoes()["painel"]["epoca"])
        self.assertEqual(anteriores, sorted(set(anteriores)))

    def test_epoca_vem_so_do_conexoes_e_valor_invalido_vale_zero(self):
        agora = 1_800_000_000
        self.assertEqual(acesso._proxima_epoca({}, agora), agora)
        self.assertEqual(acesso._proxima_epoca({"epoca": 5}, agora), agora)
        self.assertEqual(acesso._proxima_epoca({"epoca": agora}, agora), agora + 1)
        for ruim in (-1, "7", True, None, 1.5, 10**20, [], {}):
            self.assertEqual(acesso._proxima_epoca({"epoca": ruim}, agora), agora, repr(ruim))
        # época já gravada (inclusive número alto) nunca volta atrás, e o estudio.toml não conta
        self.configurar()
        self.conexoes({"painel": {"epoca": 5_000_000_000}})
        self.saida(["painel", "sair-de-todos"])
        self.assertEqual(self.ler_conexoes()["painel"]["epoca"], 5_000_000_001)

    def test_conexoes_corrompido_guarda_copia_e_avisa(self):
        (self.dados / "conexoes.json").write_text("{ isto não é json", encoding="utf-8")
        codigo, texto = self.saida(["painel", "modo", "senha"])
        self.assertEqual(codigo, 0)
        self.assertIn("conexoes.json.invalido", texto)
        self.assertIn("perdidas", texto)
        self.assertIn("estudio.toml", texto)
        copia = self.dados / "conexoes.json.invalido"
        self.assertEqual(copia.read_text(encoding="utf-8"), "{ isto não é json")
        self.assertEqual(stat.S_IMODE(copia.stat().st_mode), 0o600)
        self.assertEqual(self.ler_conexoes()["painel"]["login"], "senha")

    def test_conexoes_corrompido_tambem_avisa_no_sair_de_todos(self):
        (self.dados / "conexoes.json").write_text("{ isto não é json", encoding="utf-8")
        codigo, texto = self.saida(["painel", "sair-de-todos"])
        self.assertEqual(codigo, 0)
        self.assertIn("perdidas", texto)
        self.assertTrue((self.dados / "conexoes.json.invalido").exists())

    def test_conexoes_valido_nao_gera_copia_nem_aviso(self):
        self.configurar()
        _, texto = self.saida(["painel", "modo", "email"])
        self.assertNotIn("invalido", texto)
        self.assertFalse((self.dados / "conexoes.json.invalido").exists())

    def test_liga_e_desliga_sem_estragar_as_outras_chaves(self):
        self.configurar()
        self.assertEqual(self.saida(["painel", "modo", "email"])[0], 0)
        dados = self.ler_conexoes()
        self.assertEqual(dados["painel"]["login"], "email")
        self.assertEqual(dados["instagram"], {"ativo": False})
        self.assertEqual(dados["info"]["acesso"]["testado"]["email"], EMAIL)
        self.assertEqual(config.modo_login(), "email")
        self.assertEqual(stat.S_IMODE((self.dados / "conexoes.json").stat().st_mode), 0o600)
        self.assertEqual(self.saida(["painel", "modo", "senha"])[0], 0)
        self.assertEqual(self.ler_conexoes()["painel"]["login"], "senha")
        self.assertEqual(self.ler_conexoes()["painel"]["emails"], [EMAIL.upper()])
        self.assertEqual(config.modo_login(), "senha")

    def test_voltar_a_senha_exige_senha_salva(self):
        self.configurar()
        self.segredos.write_text(f"PAINEL_SEGREDO={SEGREDO}\n", encoding="utf-8")
        codigo, texto = self.saida(["painel", "modo", "senha"])
        self.assertEqual(codigo, 1)
        self.assertIn("PAINEL_SENHA", texto)

    def test_conferir_acusa_erro_com_senha_de_menos_de_12_caracteres(self):
        self.segredos.write_text(f"PAINEL_SEGREDO={SEGREDO}\nPAINEL_SENHA=curta123\n", encoding="utf-8")
        estado, nome, detalhe = conferir.verif_painel(config.carregar())[0]
        self.assertEqual((estado, nome), (conferir.ERRO, "Painel"))
        self.assertIn("12 caracteres", detalhe)
        self.assertNotIn("curta123", detalhe)
        self.segredos.write_text(f"PAINEL_SEGREDO={SEGREDO}\nPAINEL_SENHA=doze-chars-1\n", encoding="utf-8")
        self.assertEqual(conferir.verif_painel(config.carregar())[0][0], conferir.OK)

    def test_conferir_informa_o_modo_sem_chamar_a_rede(self):
        self.assertEqual(conferir.verif_painel(config.carregar()), [(conferir.OK, "Painel", "entra com senha")])
        self.configurar()
        self.saida(["painel", "modo", "email"])
        estado, nome, detalhe = conferir.verif_painel(config.carregar())[0]
        self.assertEqual((estado, nome), (conferir.OK, "Painel"))
        self.assertIn("e-mail", detalhe)
        self.assertNotIn(CHAVE_RESEND, detalhe)
        # sem a chave, a linha avisa e aponta a saída de emergência
        self.segredos.write_text(f"PAINEL_SEGREDO={SEGREDO}\n", encoding="utf-8")
        estado, _, detalhe = conferir.verif_painel(config.carregar())[0]
        self.assertEqual(estado, conferir.FALTA)
        self.assertIn("RESEND_API_KEY", detalhe)
        self.assertIn("painel codigo", detalhe)

    @unittest.skipUnless(_node_roda_ts(), "sem node que rode TypeScript ou sem npm install no painel")
    def test_painel_e_motor_enxergam_o_mesmo_modo(self):
        toml = self.dados / "estudio.toml"
        js = "import('./painel/src/lib/config.ts').then(m => { const p = m.painel(); console.log(JSON.stringify([p.login, p.emails, p.remetente, p.varResend])); })"
        casos = [
            {},
            {"painel": {"login": "email", "emails": ["ruim"]}},
            {"painel": {"login": "email", "emails": [" Voce@Exemplo.com ", "voce@exemplo.com"], "remetente": " Estúdio <acesso@exemplo.com> "}},
            {"painel": {"login": "senha", "emails": [EMAIL]}},
            {"painel": {"login": 7, "emails": [EMAIL]}},
            {"painel": {"login": "email", "emails": [f"u{i}@x.com" for i in range(11)]}},
        ]
        for dados in casos:
            self.conexoes(dados)
            r = _node(js, toml)
            self.assertEqual(r.returncode, 0, r.stderr)
            p = config.secao("painel")
            esperado = [config.modo_login(), p.get("emails") or [], p.get("remetente", ""), p.get("var_resend", "RESEND_API_KEY")]
            self.assertEqual(json.loads(r.stdout), esperado, dados)


class _ResendFalso:
    """Servidor HTTP local que faz o papel do Resend. Guarda o que recebeu e responde o que o teste mandar."""

    def __init__(self, status=200, corpo=None, redirecionar_para=None):
        self.status, self.corpo, self.redirecionar_para = status, corpo if corpo is not None else {"id": "abc123"}, redirecionar_para
        self.recebidos = []
        falso = self

        class H(BaseHTTPRequestHandler):
            def do_POST(self):
                n = int(self.headers.get("Content-Length") or 0)
                falso.recebidos.append({"caminho": self.path, "auth": self.headers.get("Authorization"), "corpo": json.loads(self.rfile.read(n) or b"{}")})
                if falso.redirecionar_para and self.path == "/emails":
                    self.send_response(302)
                    self.send_header("Location", falso.redirecionar_para)
                    self.end_headers()
                    return
                dados = json.dumps(falso.corpo).encode()
                self.send_response(falso.status)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(dados)))
                self.end_headers()
                self.wfile.write(dados)

            def log_message(self, *a):
                pass

        self.servidor = HTTPServer(("127.0.0.1", 0), H)
        self.url = f"http://127.0.0.1:{self.servidor.server_port}/emails"
        threading.Thread(target=self.servidor.serve_forever, daemon=True).start()

    def fechar(self):
        self.servidor.shutdown()
        self.servidor.server_close()


REMETENTE = "Estúdio <acesso@exemplo.com>"
ARGS = ["painel", "acesso-email", "--email", EMAIL, "--remetente", REMETENTE]


class TesteAcessoEmailPeloTerminal(BaseAcesso):
    """O comando liga o acesso por e-mail sem a senha e sem a tela Conexões. Nada aqui toca a rede de verdade."""

    def setUp(self):
        super().setUp()
        self.segredos.write_text(f"PAINEL_SEGREDO={SEGREDO}\nPAINEL_SENHA=senha-de-teste-123\nRESEND_API_KEY={CHAVE_RESEND}\n", encoding="utf-8")
        p = mock.patch.dict(os.environ, {"NO_PROXY": "127.0.0.1", "no_proxy": "127.0.0.1"})
        p.start()
        self.addCleanup(p.stop)
        self.envios = []

    def enviar_ok(self, chave, de, para, assunto, texto, html):
        self.envios.append({"chave": chave, "de": de, "para": para, "assunto": assunto, "texto": texto, "html": html})
        return None

    def rodar(self, args=ARGS, enviar=None):
        with mock.patch.object(acesso, "enviar_resend", enviar or self.enviar_ok):
            return self.saida(args)

    def falso(self, **k):
        f = _ResendFalso(**k)
        self.addCleanup(f.fechar)
        return f

    def test_liga_o_modo_quando_o_envio_da_certo(self):
        self.conexoes({"instagram": {"ativo": False}, "painel": {"epoca": 5}})
        codigo, texto = self.rodar()
        self.assertEqual(codigo, 0, texto)
        d = self.ler_conexoes()
        self.assertEqual(d["painel"]["login"], "email")
        self.assertEqual(d["painel"]["emails"], [EMAIL])
        self.assertEqual(d["painel"]["remetente"], REMETENTE)
        self.assertGreater(d["painel"]["epoca"], 5)
        self.assertGreaterEqual(d["painel"]["epoca"], int(time.time()) - 5)
        self.assertEqual(d["instagram"], {"ativo": False}, "o resto não muda")
        t = d["info"]["acesso"]["testado"]
        self.assertEqual(t["email"], EMAIL)
        self.assertEqual(t["h"], acesso.selo_teste(SEGREDO, CHAVE_RESEND, REMETENTE))
        self.assertRegex(t["em"], r"^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$")
        self.assertEqual(config.modo_login(), "email")
        self.assertEqual(stat.S_IMODE((self.dados / "conexoes.json").stat().st_mode), 0o600)
        self.assertFalse((self.dados / "conexoes.json.lock").exists())
        self.assertIn("python3 -m estudio painel codigo", texto)
        self.assertIn("Mandei um e-mail de teste", texto)
        self.assertNotIn(CHAVE_RESEND, texto)

    def test_o_email_de_teste_vai_para_o_primeiro_e_nao_tem_codigo_nem_link(self):
        codigo, _ = self.rodar(["painel", "acesso-email", "--email", "Primeiro@Exemplo.com", "--email", "segundo@exemplo.com", "--remetente", REMETENTE])
        self.assertEqual(codigo, 0)
        self.assertEqual(len(self.envios), 1)
        e = self.envios[0]
        self.assertEqual((e["para"], e["de"], e["chave"]), ("primeiro@exemplo.com", REMETENTE, CHAVE_RESEND))
        self.assertNotRegex(e["texto"] + e["assunto"], r"\d{4,}")
        for campo in (e["assunto"], e["texto"], e["html"]):
            self.assertNotIn("http", campo)
            self.assertNotIn("—", campo)
        self.assertIn("foi ligado", e["assunto"])
        self.assertIn("código", e["texto"])
        self.assertEqual(self.ler_conexoes()["painel"]["emails"], ["primeiro@exemplo.com", "segundo@exemplo.com"])

    def test_painel_modo_email_aceita_o_que_o_comando_gravou(self):
        self.assertEqual(self.rodar()[0], 0)
        self.assertEqual(self.saida(["painel", "modo", "senha"])[0], 0)
        self.assertEqual(config.modo_login(), "senha")
        codigo, texto = self.saida(["painel", "modo", "email"])
        self.assertEqual(codigo, 0, texto)
        self.assertEqual(config.modo_login(), "email")

    def test_recusas_do_resend_nao_ligam_e_nao_vazam_a_chave(self):
        for status, corpo, trecho in (
            (401, {"name": "invalid_api_key", "message": f"chave {CHAVE_RESEND} ruim"}, "não aceitou a chave"),
            (403, {"name": "validation_error", "message": f"dominio {CHAVE_RESEND}"}, "domínio do remetente"),
            (422, {"name": "validation_error", "message": f"segredo {CHAVE_RESEND}"}, "recusou o remetente"),
            (429, {"name": "rate_limit_exceeded", "message": f"x {CHAVE_RESEND}"}, "esperar um pouco"),
            (500, {"message": f"x {CHAVE_RESEND}"}, "recusou o pedido"),
            (200, {"nada": "sem id"}, "recusou o pedido"),
        ):
            with self.subTest(status=status):
                f = self.falso(status=status, corpo=corpo)
                with mock.patch.object(acesso, "URL_RESEND", f.url):
                    codigo, texto = self.saida(ARGS)
                self.assertEqual(codigo, 1, texto)
                self.assertIn(trecho, texto)
                self.assertIn("não foi ligado", texto)
                self.assertNotIn(CHAVE_RESEND, texto)
                self.assertNotIn("segredo", texto.replace("arquivo de segredos", ""))
                self.assertFalse((self.dados / "conexoes.json").exists(), "nada é gravado")
                self.assertEqual(len(f.recebidos), 1)
                self.assertEqual(f.recebidos[0]["auth"], f"Bearer {CHAVE_RESEND}")

    def test_sem_rede_nao_liga(self):
        f = self.falso()
        url = f.url
        f.fechar()  # a porta fica sem ninguém
        with mock.patch.object(acesso, "URL_RESEND", url):
            codigo, texto = self.saida(ARGS)
        self.assertEqual(codigo, 1)
        self.assertIn("Confira a internet", texto)
        self.assertNotIn(CHAVE_RESEND, texto)
        self.assertFalse((self.dados / "conexoes.json").exists())

    def test_nao_segue_redirecionamento(self):
        destino = self.falso()
        f = self.falso(redirecionar_para=destino.url.replace("/emails", "/outro"))
        with mock.patch.object(acesso, "URL_RESEND", f.url):
            codigo, texto = self.saida(ARGS)
        self.assertEqual(codigo, 1)
        self.assertEqual(destino.recebidos, [], "a chave não vai para outro endereço")
        self.assertNotIn(CHAVE_RESEND, texto)

    def test_o_envio_de_verdade_manda_o_pedido_certo_e_liga(self):
        f = self.falso()
        with mock.patch.object(acesso, "URL_RESEND", f.url):
            codigo, texto = self.saida(ARGS)
        self.assertEqual(codigo, 0, texto)
        r = f.recebidos[0]
        self.assertEqual(r["auth"], f"Bearer {CHAVE_RESEND}")
        self.assertEqual(r["corpo"]["from"], REMETENTE)
        self.assertEqual(r["corpo"]["to"], [EMAIL])
        self.assertEqual(config.modo_login(), "email")

    def test_o_endereco_do_resend_e_fixo(self):
        self.assertEqual(acesso.URL_RESEND, "https://api.resend.com/emails")
        self.assertEqual(acesso.TEMPO_RESEND_S, 10)

    def test_sem_enviar_liga_sem_testar_e_avisa(self):
        self.conexoes({"info": {"acesso": {"testado": {"email": EMAIL, "em": "x", "h": "velho"}}}})
        codigo, texto = self.rodar(ARGS + ["--sem-enviar"])
        self.assertEqual(codigo, 0, texto)
        self.assertEqual(self.envios, [])
        self.assertIn("nada foi testado", texto)
        self.assertIn("painel codigo", texto)
        d = self.ler_conexoes()
        self.assertEqual(d["painel"]["login"], "email")
        self.assertNotIn("testado", d["info"]["acesso"], "um teste antigo não fica valendo")

    def test_email_ou_remetente_invalido(self):
        casos = [
            (["--email", "nao-e-email", "--remetente", REMETENTE], "não parece um e-mail"),
            (["--email", EMAIL, "--email", "ruim", "--remetente", REMETENTE], "não parece um e-mail"),
            (["--email", EMAIL, "--remetente", "Sem endereço"], "remetente não vale"),
            (["--email", EMAIL, "--remetente", "Nome <ruim>"], "remetente não vale"),
            (["--email", EMAIL, "--remetente", "A\nB <a@exemplo.com>"], "remetente não vale"),
            (["--email", EMAIL, "--remetente", "x" * 250 + "@exemplo.com"], "remetente não vale"),
        ]
        casos.append((sum((["--email", f"u{i}@exemplo.com"] for i in range(11)), []) + ["--remetente", REMETENTE], "de 1 a 10"))
        for args, trecho in casos:
            with self.subTest(args=args[:4]):
                codigo, texto = self.rodar(["painel", "acesso-email"] + args)
                self.assertEqual(codigo, 1)
                self.assertIn(trecho, texto)
        self.assertEqual(self.envios, [])
        self.assertFalse((self.dados / "conexoes.json").exists())

    def test_remetente_so_com_o_endereco_vale(self):
        self.assertEqual(self.rodar(["painel", "acesso-email", "--email", EMAIL, "--remetente", "acesso@exemplo.com"])[0], 0)

    def test_sem_chave_do_resend_explica_onde_colocar(self):
        self.segredos.write_text(f"PAINEL_SEGREDO={SEGREDO}\n", encoding="utf-8")
        codigo, texto = self.rodar()
        self.assertEqual(codigo, 1)
        self.assertIn("RESEND_API_KEY", texto)
        self.assertIn(str(self.segredos), texto)
        self.assertEqual(self.envios, [])
        self.assertFalse((self.dados / "conexoes.json").exists())

    def test_nome_da_variavel_da_chave_vem_do_toml(self):
        toml = self.dados / "estudio.toml"
        toml.write_text(toml.read_text(encoding="utf-8") + '\n[painel]\nvar_resend = "MINHA_CHAVE_RESEND"\n', encoding="utf-8")
        config.carregar(recarregar=True)
        codigo, texto = self.rodar()
        self.assertEqual(codigo, 1)
        self.assertIn("MINHA_CHAVE_RESEND", texto)

    def test_sem_segredo_de_sessao_nao_liga(self):
        self.segredos.write_text(f"RESEND_API_KEY={CHAVE_RESEND}\n", encoding="utf-8")
        codigo, texto = self.rodar()
        self.assertEqual(codigo, 1)
        self.assertIn("PAINEL_SEGREDO", texto)

    def test_chave_com_formato_estranho_e_recusada_sem_enviar(self):
        self.segredos.write_text(f"PAINEL_SEGREDO={SEGREDO}\nRESEND_API_KEY=isso nao e chave\n", encoding="utf-8")
        with mock.patch.object(acesso, "URL_RESEND", "http://127.0.0.1:1/emails"):
            codigo, texto = self.saida(ARGS)
        self.assertEqual(codigo, 1)
        self.assertIn("não parece uma chave", texto)
        self.assertNotIn("isso nao e chave", texto)

    def test_conexoes_ilegivel_guarda_copia_e_avisa(self):
        (self.dados / "conexoes.json").write_text("{quebrado", encoding="utf-8")
        codigo, texto = self.rodar()
        self.assertEqual(codigo, 0)
        self.assertTrue((self.dados / "conexoes.json.invalido").exists())
        self.assertIn("ilegível", texto)

    def test_espera_a_trava_do_painel(self):
        trava = self.dados / "conexoes.json.lock"
        trava.write_text("do painel", encoding="utf-8")
        codigo, texto = self.rodar()
        self.assertEqual(codigo, 1)
        self.assertIn("em uso pelo painel", texto)

    def test_o_texto_visivel_nao_tem_travessao(self):
        textos = [self.rodar()[1], self.rodar(ARGS + ["--sem-enviar"])[1], self.rodar(["painel", "acesso-email", "--email", "x", "--remetente", "y"])[1]]
        for t in textos:
            self.assertNotIn("—", t)

    @unittest.skipUnless(_node_roda_ts(), "sem node que rode TypeScript ou sem npm install no painel")
    def test_o_selo_gravado_pelo_python_e_aceito_pelo_testeVigente_do_painel(self):
        self.assertEqual(self.rodar(["painel", "acesso-email", "--email", "Voce@Exemplo.com", "--email", "outro@exemplo.com", "--remetente", " " + REMETENTE + " "])[0], 0)
        js = """
Promise.all([import('./painel/src/lib/acesso.ts'), import('./painel/src/lib/config.ts'), import('./painel/src/lib/preferencias.ts')]).then(([a, c, pr]) => {
  const p = c.painel();
  const t = pr.lerConexoes(process.argv[1]).info.acesso.testado;
  const vigente = (extra = {}) => a.testeVigente(t, { chave: c.segredo(p.varSegredo), chaveResend: c.segredo(p.varResend), remetente: p.remetente, emails: p.emails, ...extra });
  console.log(JSON.stringify({ login: p.login, emails: p.emails, remetente: p.remetente, vigente: vigente(),
    outraChave: vigente({ chaveResend: 're_OUTRA_chave_0123456789' }), outroRemetente: vigente({ remetente: 'Outro <o@exemplo.com>' }),
    foraDaLista: vigente({ emails: ['outro@exemplo.com'] }) }));
})"""
        r = subprocess.run(["node", "--experimental-strip-types", "--no-warnings", "-e", js, str(self.dados)], cwd=RAIZ, capture_output=True, text=True,
                           env={**os.environ, "ESTUDIO_CONFIG": str(self.dados / "estudio.toml")})
        self.assertEqual(r.returncode, 0, r.stderr)
        d = json.loads(r.stdout)
        self.assertEqual(d["login"], "email")
        self.assertEqual(d["emails"], ["voce@exemplo.com", "outro@exemplo.com"])
        self.assertEqual(d["remetente"], REMETENTE)
        self.assertEqual(d["vigente"], "voce@exemplo.com", "o painel enxerga o teste como confirmado")
        self.assertEqual((d["outraChave"], d["outroRemetente"], d["foraDaLista"]), ("", "", ""))

    def test_conferir_diz_quantos_emails_e_se_a_chave_esta(self):
        self.assertEqual(self.rodar(["painel", "acesso-email", "--email", EMAIL, "--email", "b@exemplo.com", "--remetente", REMETENTE])[0], 0)
        config.carregar(recarregar=True)
        estado, _, detalhe = conferir.verif_painel(config.carregar())[0]
        self.assertEqual(estado, "OK")
        self.assertIn("2 e-mails", detalhe)
        self.assertIn("chave do Resend salva", detalhe)
        self.segredos.write_text(f"PAINEL_SEGREDO={SEGREDO}\n", encoding="utf-8")
        estado, _, detalhe = conferir.verif_painel(config.carregar())[0]
        self.assertEqual(estado, "FALTA")
        self.assertIn("RESEND_API_KEY", detalhe)
        self.assertIn("acesso-email", detalhe)


@unittest.skipUnless(_node_roda_ts(), "sem node que rode TypeScript ou sem npm install no painel")
class TestePainelNodeAcesso(unittest.TestCase):
    def test_testes_do_node(self):
        r = subprocess.run(["node", "--experimental-strip-types", "--no-warnings", "--test", "testes/painel_acesso.test.mjs"],
                           cwd=RAIZ, capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stdout[-3000:] + r.stderr[-1000:])
        self.assertIn("fail 0", r.stdout)


if __name__ == "__main__":
    unittest.main()
