"""Tela Conexões: conexoes.json vence o estudio.toml, YouTube com cliente Web, e os testes do painel.

Nada aqui toca a rede nem arquivos reais. As chamadas externas são trocadas por funções simuladas.
"""
import io
import json
import os
import re
import shutil
import stat
import subprocess
import tempfile
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest import mock

from base import BaseTeste
from estudio import avisos, config, conferir, fila, youtube

RAIZ = Path(__file__).resolve().parent.parent
URI = "https://estudio.exemplo.test/conexoes/youtube/retorno"


def _node_roda_ts() -> bool:
    if not shutil.which("node") or not (RAIZ / "painel" / "node_modules" / "smol-toml").is_dir():
        return False
    r = subprocess.run(["node", "--experimental-strip-types", "--no-warnings", "-e", "import('./painel/src/lib/segredos.ts')"],
                       cwd=RAIZ, capture_output=True, text=True)
    return r.returncode == 0


def _node(codigo: str, toml: Path | None = None) -> subprocess.CompletedProcess:
    env = dict(os.environ)
    if toml:
        env["ESTUDIO_CONFIG"] = str(toml)
    return subprocess.run(["node", "--experimental-strip-types", "--no-warnings", "-e", codigo], cwd=RAIZ,
                          capture_output=True, text=True, env=env)


class TesteConexoesJsonVenceOToml(BaseTeste):
    """O painel grava conexoes.json. Se o valor é válido, ele vale mais que o estudio.toml, em todo o motor."""

    def gravar(self, dados):
        (self.dados / "conexoes.json").write_text(json.dumps(dados), encoding="utf-8")

    def test_sem_arquivo_vale_o_toml(self):
        self.assertTrue(config.secao("instagram")["ativo"])
        self.assertTrue(config.secao("youtube")["ativo"])
        self.assertEqual(config.secao("avisos")["modo"], "nenhum")

    def test_instagram_desligado_pelo_painel(self):
        self.gravar({"instagram": {"ativo": False}})
        self.assertFalse(fila._ativo("instagram"))
        self.assertEqual(fila.passos({"instagram": {"video": "r.mp4"}, "tipo": "video"}), [])
        self.assertTrue(fila._ativo("youtube"), "o que o arquivo não diz continua como no toml")

    def test_youtube_desligado_e_ligado_pelo_painel(self):
        self.gravar({"youtube": {"ativo": False}})
        self.assertFalse(fila._ativo("youtube"))
        arq = self.dados / "estudio.toml"
        arq.write_text(arq.read_text(encoding="utf-8").replace("[youtube]\nativo = true", "[youtube]\nativo = false"), encoding="utf-8")
        config.carregar(recarregar=True)
        self.assertFalse(fila._ativo("youtube"))
        self.gravar({"youtube": {"ativo": True}})
        self.assertTrue(fila._ativo("youtube"), "o painel liga uma rede que o toml deixou desligada")
        p = {"tipo": "video", "instagram": {"video": "r.mp4"}, "youtube": {"video": "r.mp4", "capa": "c.jpg"}}
        self.assertEqual(fila.passos(p), ["instagram", "youtube", "capa"])

    def test_modo_dos_avisos_pelo_painel(self):
        enviados = []
        with mock.patch.object(avisos, "_enviar", lambda m, c, h, t: enviados.append(m)):
            avisos.avisar("um")
            self.assertEqual(enviados, [], "no toml o modo é nenhum")
            self.gravar({"avisos": {"modo": "telegram"}})
            (self.dados / ".env").write_text("TELEGRAM_BOT_TOKEN=t\nTELEGRAM_CHAT_ID=1\n", encoding="utf-8")
            avisos.avisar("dois")
            self.assertEqual(enviados, ["sendMessage"])
            self.gravar({"avisos": {"modo": "nenhum"}})
            avisos.avisar("três")
            self.assertEqual(enviados, ["sendMessage"])
        self.assertEqual(avisos._modo(), "nenhum")

    def test_valores_invalidos_sao_ignorados(self):
        self.gravar({"instagram": {"ativo": "false"}, "youtube": {"ativo": 0}, "avisos": {"modo": "sms"}})
        self.assertTrue(config.secao("instagram")["ativo"])
        self.assertTrue(config.secao("youtube")["ativo"])
        self.assertEqual(config.secao("avisos")["modo"], "nenhum")
        (self.dados / "conexoes.json").write_text("{ quebrado", encoding="utf-8")
        self.assertTrue(config.secao("instagram")["ativo"])
        (self.dados / "conexoes.json").write_text("[1, 2]", encoding="utf-8")
        self.assertTrue(config.secao("instagram")["ativo"])

    def test_json_aninhado_demais_ou_ilegivel_cai_no_toml(self):
        (self.dados / "conexoes.json").write_text("[" * 200000 + "]" * 200000, encoding="utf-8")
        self.assertTrue(config.secao("instagram")["ativo"], "RecursionError não pode derrubar o motor")
        (self.dados / "conexoes.json").write_bytes(b"\xff\xfe\x00 nao e utf-8")
        self.assertTrue(config.secao("instagram")["ativo"])
        (self.dados / "conexoes.json").unlink()
        (self.dados / "conexoes.json").mkdir()  # um diretório no lugar do arquivo: erro de leitura
        self.assertTrue(config.secao("instagram")["ativo"])

    def test_rotulos_do_painel_nao_entram_na_configuracao(self):
        self.gravar({"instagram": {"ativo": False}, "info": {"instagram": {"conta": "@x"}}, "pastas": {"dados": "/outro"}})
        self.assertNotEqual(str(config.pasta_dados()), "/outro")
        self.assertNotIn("info", config.carregar())

    def test_conferir_enxerga_a_preferencia(self):
        self.gravar({"instagram": {"ativo": False}, "youtube": {"ativo": False}})
        cfg = config.carregar(recarregar=True)
        self.assertIn("desligado", conferir.verif_instagram(cfg)[0][2])
        self.assertIn("desligado", conferir.verif_youtube(cfg)[0][2])
        self.gravar({"avisos": {"modo": "nenhum"}})
        self.assertIn("desligado", conferir.verif_telegram(config.carregar(), False)[0][2])

    def test_o_toml_em_memoria_nao_e_alterado(self):
        self.gravar({"instagram": {"ativo": False}})
        config.carregar()
        self.assertTrue(config._toml()["instagram"]["ativo"])


class TesteYoutubeComClienteWeb(BaseTeste):
    def setUp(self):
        super().setUp()
        self.cliente = self.dados / "segredos" / "cliente.json"
        self.token = self.dados / "segredos" / "token.json"
        arq = self.dados / "estudio.toml"
        arq.write_text(arq.read_text(encoding="utf-8").replace(
            "[youtube]\nativo = true",
            f'[youtube]\nativo = true\narquivo_cliente = "{self.cliente}"\narquivo_token = "{self.token}"'), encoding="utf-8")
        config.carregar(recarregar=True)
        youtube._cache_acesso.clear()

    def tearDown(self):
        youtube._cache_acesso.clear()
        super().tearDown()

    def escrever(self, dados):
        self.cliente.parent.mkdir(parents=True, exist_ok=True)
        self.cliente.write_text(json.dumps(dados), encoding="utf-8")

    def test_tipo_do_cliente(self):
        self.escrever({"installed": {"client_id": "i", "client_secret": "s", "redirect_uris": ["http://localhost"]}})
        self.assertEqual(youtube._cliente_e_tipo()[1], "installed")
        self.escrever({"web": {"client_id": "w", "client_secret": "s", "redirect_uris": [URI]}})
        cliente, tipo = youtube._cliente_e_tipo()
        self.assertEqual((tipo, cliente["client_id"]), ("web", "w"))
        self.assertEqual(youtube._cliente()["client_id"], "w")

    def test_redirecionamento(self):
        self.assertEqual(youtube.redirecionamento({"redirect_uris": ["http://localhost"]}, "installed"), youtube.REDIRECIONAMENTO)
        self.assertEqual(youtube.redirecionamento({}, "installed"), youtube.REDIRECIONAMENTO)
        self.assertEqual(youtube.redirecionamento({"redirect_uris": [URI, youtube.REDIRECIONAMENTO]}, "web"), youtube.REDIRECIONAMENTO)
        for uris in ([URI], []):
            with self.assertRaises(youtube.ErroYoutube) as e:
                youtube.redirecionamento({"redirect_uris": uris}, "web")
            self.assertIn("tela Conexões", str(e.exception))

    def test_endereco_de_login(self):
        u = youtube.url_de_login({"client_id": "w"}, "est", URI)
        self.assertIn("redirect_uri=" + URI.replace(":", "%3A").replace("/", "%2F"), u)
        self.assertIn("access_type=offline", u)
        self.assertIn("prompt=consent", u)
        self.assertIn("redirect_uri=http%3A%2F%2Flocalhost%3A8080", youtube.url_de_login({"client_id": "w"}, "est"))

    def login(self, pedidos):
        def abrir(req, timeout=60):
            pedidos.append(urllib_corpo(req))
            return {}, json.dumps({"refresh_token": "REFRESH_FALSO", "access_token": "A"}).encode()
        resposta = "http://localhost:8080/?state=0101010101010101&code=codigo-falso"
        with mock.patch.object(youtube, "_abrir", abrir), mock.patch.object(youtube.os, "urandom", lambda n: b"\x01" * n), \
                mock.patch("builtins.input", lambda _: resposta), redirect_stdout(io.StringIO()) as saida:
            youtube.login()
        return saida.getvalue()

    def test_login_pelo_terminal_com_cliente_web_usa_localhost(self):
        self.escrever({"web": {"client_id": "w", "client_secret": "seg", "redirect_uris": [URI, youtube.REDIRECIONAMENTO]}})
        pedidos = []
        saida = self.login(pedidos)
        self.assertIn("redirect_uri=http%3A%2F%2Flocalhost%3A8080", saida)
        self.assertEqual(pedidos[0]["redirect_uri"], [youtube.REDIRECIONAMENTO])
        self.assertEqual(pedidos[0]["code"], ["codigo-falso"])
        self.assertEqual(json.loads(self.token.read_text(encoding="utf-8")), {"refresh_token": "REFRESH_FALSO"})
        self.assertEqual(stat.S_IMODE(self.token.stat().st_mode), 0o600)

    def test_login_pelo_terminal_com_cliente_web_sem_localhost_explica(self):
        self.escrever({"web": {"client_id": "w", "client_secret": "seg", "redirect_uris": [URI]}})
        with redirect_stdout(io.StringIO()) as saida:
            self.assertEqual(youtube._executar(youtube.login), 1)
        self.assertIn("tela Conexões", saida.getvalue())
        self.assertFalse(self.token.exists())

    def test_login_pelo_terminal_com_cliente_de_computador_continua_igual(self):
        self.escrever({"installed": {"client_id": "i", "client_secret": "s", "redirect_uris": ["http://localhost"]}})
        pedidos = []
        self.login(pedidos)
        self.assertEqual(pedidos[0]["redirect_uri"], [youtube.REDIRECIONAMENTO])

    @unittest.skipUnless(_node_roda_ts(), "sem node que rode TypeScript ou sem npm install no painel")
    def test_o_motor_usa_o_token_que_o_painel_grava(self):
        """O painel grava o login com gravarJsonSeguro, e o motor renova o acesso a partir dele sem mudança."""
        self.escrever({"web": {"client_id": "w", "client_secret": "seg", "redirect_uris": [URI]}})
        r = _node(f"import('./painel/src/lib/segredos.ts').then(m => m.gravarJsonSeguro({json.dumps(str(self.token))}, "
                  "{ refresh_token: 'REFRESH_PAINEL' }))")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(stat.S_IMODE(self.token.stat().st_mode), 0o600)
        pedidos = []

        def abrir(req, timeout=60):
            pedidos.append(urllib_corpo(req))
            return {}, json.dumps({"access_token": "ACESSO_FALSO", "expires_in": 3600}).encode()
        with mock.patch.object(youtube, "_abrir", abrir):
            self.assertEqual(youtube.token_acesso(), "ACESSO_FALSO")
        self.assertEqual(pedidos[0]["refresh_token"], ["REFRESH_PAINEL"])
        self.assertEqual(pedidos[0]["client_id"], ["w"])
        # e a conferência do terminal também lê esse par de arquivos
        respostas = {"token": (200, json.dumps({"access_token": "A"})),
                     "channels": (200, json.dumps({"items": [{"snippet": {"title": "Canal Falso"}}]}))}
        with mock.patch.object(conferir, "http_post", lambda url, dados, **k: respostas["token"]), \
                mock.patch.object(conferir, "http_get", lambda url, **k: respostas["channels"]):
            estado, _, detalhe = conferir.verif_youtube(config.carregar())[0]
        self.assertEqual(estado, "OK")
        self.assertIn("Canal Falso", detalhe)


def urllib_corpo(req) -> dict:
    from urllib.parse import parse_qs
    return parse_qs((req.data or b"").decode())


@unittest.skipUnless(_node_roda_ts(), "sem node que rode TypeScript ou sem npm install no painel")
class TestePainelNode(BaseTeste):
    def test_testes_do_node(self):
        r = subprocess.run(["node", "--experimental-strip-types", "--no-warnings", "--test", "testes/painel_conexoes.test.mjs"],
                           cwd=RAIZ, capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stdout[-3000:] + r.stderr[-1000:])
        self.assertIn("fail 0", r.stdout)

    def test_painel_e_motor_enxergam_a_mesma_configuracao(self):
        toml = self.dados / "estudio.toml"
        codigo = ("import('./painel/src/lib/config.ts').then(m => { const c = m.config(); "
                  "console.log(JSON.stringify([c.instagram.ativo, c.youtube.ativo, c.avisos.modo, c.instagram.var_token])); })")
        for dados in ({}, {"instagram": {"ativo": False}, "avisos": {"modo": "telegram"}},
                      {"instagram": {"ativo": "x"}, "youtube": {"ativo": False}, "avisos": {"modo": "sms"}}):
            (self.dados / "conexoes.json").write_text(json.dumps(dados), encoding="utf-8")
            r = _node(codigo, toml)
            self.assertEqual(r.returncode, 0, r.stderr)
            cfg = config.carregar()
            esperado = [cfg["instagram"]["ativo"], cfg["youtube"]["ativo"], cfg["avisos"]["modo"], cfg["instagram"]["var_token"]]
            self.assertEqual(json.loads(r.stdout), esperado, dados)

    def test_painel_grava_e_o_motor_le_o_valor_cru(self):
        valor = 'IGAA=com"aspas\'#e\\barra e espaço'
        arq = self.dados / ".env"
        r = _node(f"import('./painel/src/lib/segredos.ts').then(m => m.gravarSegredos({json.dumps(str(arq))}, "
                  f"{{ IG_TOKEN: {json.dumps(valor)}, NOVA: 'n' }}))")
        self.assertEqual(r.returncode, 0, r.stderr)
        config.carregar(recarregar=True)
        self.assertEqual(config.segredo("IG_TOKEN"), valor)
        self.assertEqual(config.segredo("NOVA"), "n")
        self.assertEqual(config.segredo("MIDIA_SEGREDO"), "segredo-de-teste", "as outras chaves ficam")
        self.assertEqual(config.segredo("IG_USER"), "123")
        self.assertEqual(stat.S_IMODE(arq.stat().st_mode), 0o600)

    def test_cada_passo_do_telegram_tem_o_seu_limite_de_tentativas(self):
        ts = (RAIZ / "painel" / "src" / "app" / "(painel)" / "conexoes" / "acoes.ts").read_text(encoding="utf-8")
        chaves = re.findall(r'barreira\("([^"]+)"\)', ts)
        self.assertEqual(len(chaves), len(set(chaves)), f"chaves repetidas dividem a mesma conta de tentativas: {chaves}")
        for passo in ("token", "codigo", "detectar", "confirmar", "teste"):
            self.assertIn(f"avisos:{passo}", chaves)

    def test_hosts_e_constantes_do_painel_sao_os_do_motor(self):
        ts = (RAIZ / "painel" / "src" / "lib" / "redes.ts").read_text(encoding="utf-8")
        self.assertIn(f'"{youtube.ESCOPO}"', ts)
        self.assertIn(f'"{youtube.URL_AUTORIZAR}"', ts)
        self.assertIn(youtube.URL_TOKEN, ts)
        self.assertIn("graph.instagram.com", ts)
        self.assertIn("graph.instagram.com", __import__("estudio.instagram", fromlist=["x"]).base())
        self.assertIn("https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true", ts)
        hosts = set(re.findall(r"https://([a-z0-9.\-]+)/", ts)) - {"www.w3.org"}
        self.assertLessEqual(hosts, {"graph.instagram.com", "oauth2.googleapis.com", "www.googleapis.com", "api.telegram.org", "accounts.google.com", "api.resend.com",
                                    "api.pexels.com", "pixabay.com", "api.unsplash.com", "api.firecrawl.dev", "api.elevenlabs.io", "api.heygen.com"})


if __name__ == "__main__":
    unittest.main()
