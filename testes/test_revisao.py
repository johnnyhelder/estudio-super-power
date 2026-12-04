"""Testes das correções da revisão: publicação incerta, travas, formato dos segredos, ids e afins. Sem rede."""
import contextlib
import http.client
import io
import json
import os
import re
import shutil
import stat
import subprocess
import sys
import tempfile
import unittest
from argparse import Namespace
from pathlib import Path
from unittest import mock

import base
from estudio import __main__ as principal
from estudio import config, fila, instagram, instalar, midia, youtube

LINK = "https://instagram.test/p/abc"
RAIZ = Path(__file__).resolve().parent.parent


# ---------------------------------------------------------------- Instagram e YouTube incertos

class TesteInstagramIncerto(base.BaseTeste):
    def test_qualquer_erro_ao_publicar_vira_incerto(self):
        erros = [http.client.IncompleteRead(b"abc"), ConnectionResetError("cortou"), RuntimeError("estranho"),
                 instagram.ErroInstagram("503"), TimeoutError("lento")]
        for erro in erros:
            with self.subTest(erro=type(erro).__name__), mock.patch.object(instagram, "chamar", side_effect=erro):
                with self.assertRaises(instagram.ErroIncerto):
                    instagram._publicar_container("c1", "123", "tok")

    def test_resposta_sem_id_vira_incerto(self):
        with mock.patch.object(instagram, "chamar", return_value={}):
            with self.assertRaises(instagram.ErroIncerto):
                instagram._publicar_container("c1", "123", "tok")

    def test_chamar_traduz_leitura_incompleta_e_conexao_cortada(self):
        for erro in (http.client.IncompleteRead(b"a"), ConnectionResetError("x"), http.client.RemoteDisconnected("y")):
            with self.subTest(erro=type(erro).__name__), mock.patch("urllib.request.urlopen", side_effect=erro):
                with self.assertRaises(instagram.ErroInstagram):
                    instagram.chamar("POST", "https://graph.instagram.test/x", {"a": "b"})

    def _chamar_falso(self, falha_no_publicar=None):
        def chamar(metodo, url, params):
            if url.endswith("/me"):
                return {"username": "teste"}
            if url.endswith("/media"):
                return {"id": "c1"}
            if url.endswith("/c1"):
                return {"status_code": "FINISHED"}
            if url.endswith("/media_publish"):
                if falha_no_publicar:
                    raise falha_no_publicar
                return {"id": "m1"}
            return {"permalink": LINK}
        return chamar

    @contextlib.contextmanager
    def _publicando(self, remover):
        """Entrega (mock do remover, função que publica o Reel). Tudo o que fala com a rede está simulado."""
        video = self.dados / "v.mp4"
        video.write_bytes(b"v")
        with mock.patch.object(midia, "publicar", return_value="https://m.test/a"), \
                mock.patch.object(midia, "remover", side_effect=remover) as rem, \
                mock.patch.object(instagram, "_dormir"):
            yield rem, lambda: instagram.publicar_reel(video, "legenda", None, confirmar=True)

    def test_limpeza_que_falha_nao_troca_o_link_publicado(self):
        with self._publicando(RuntimeError("não apagou")) as (rem, executar), \
                mock.patch.object(instagram, "chamar", self._chamar_falso()):
            erro = io.StringIO()
            with contextlib.redirect_stderr(erro):
                self.assertEqual(executar(), LINK)
        self.assertEqual(rem.call_count, 1)
        self.assertIn("não consegui apagar", erro.getvalue())

    def test_limpeza_que_falha_nao_esconde_o_incerto(self):
        with self._publicando(RuntimeError("não apagou")) as (rem, executar), \
                mock.patch.object(instagram, "chamar", self._chamar_falso(ConnectionResetError("cortou"))):
            with contextlib.redirect_stderr(io.StringIO()):
                with self.assertRaises(instagram.ErroIncerto):
                    executar()


class TesteYoutubeIncerto(base.BaseTeste):
    def _video(self):
        v = self.dados / "v.mp4"
        v.write_bytes(b"video")
        return v

    def test_falha_no_envio_vira_incerto(self):
        for erro in (youtube.ErroYoutube("falha de rede"), http.client.IncompleteRead(b"a"), ConnectionResetError("x"),
                     KeyError("id")):
            with self.subTest(erro=type(erro).__name__), \
                    mock.patch.object(youtube, "_autorizado", return_value=({"Location": "https://up.test/x"}, b"")), \
                    mock.patch.object(youtube, "_abrir", side_effect=erro):
                with self.assertRaises(instagram.ErroIncerto):
                    youtube.publicar(self._video(), "Título", "desc", confirmar=True)

    def test_falha_antes_do_envio_continua_comum(self):
        with mock.patch.object(youtube, "_autorizado", side_effect=youtube.ErroYoutube("401")):
            with self.assertRaises(youtube.ErroYoutube) as c:
                youtube.publicar(self._video(), "Título", confirmar=True)
        self.assertNotIsInstance(c.exception, instagram.ErroIncerto)

    def test_fila_marca_incerto_e_repetir_exige_conferi(self):
        pasta = self.criar_peca(youtube=True, extra={"instagram": {"video": "reel.mp4"}})
        self.ao_vivo()
        with mock.patch.object(instagram, "publicar_reel", return_value=LINK), \
                mock.patch.object(youtube, "publicar", side_effect=instagram.ErroIncerto("não sei")) as pub:
            fila.rodar()
            fila.rodar()
        self.assertEqual(pub.call_count, 1)
        est = json.loads((pasta / "estado.json").read_text())
        self.assertTrue(est["falhas"]["youtube_incerto"])
        with self.assertRaises(fila.ErroFila):
            fila.repetir(pasta, "youtube")
        fila.repetir(pasta, "youtube", conferi=True)


# ---------------------------------------------------------------- fila: ações, travas, passos

class TesteFilaRevisao(base.BaseTeste):
    def rodar_com_reel(self, retorno=LINK, efeito=None):
        with mock.patch.object(instagram, "publicar_reel", return_value=retorno, side_effect=efeito) as m:
            fila.rodar()
        return m

    def test_rodar_aplica_acoes_do_painel_antes_de_publicar(self):
        pasta = self.criar_peca(aprovada=False)
        self.ao_vivo()
        (config.pasta("acoes") / "a1.json").write_text(json.dumps({"peca": "p1", "acao": "aprovar"}))
        m = self.rodar_com_reel()
        self.assertEqual(m.call_count, 1)
        self.assertEqual(json.loads((pasta / "estado.json").read_text())["instagram"], LINK)
        self.assertEqual(list(config.pasta("acoes").glob("*.json")), [])

    def test_rodar_aplica_reprovar_antes_de_publicar(self):
        self.criar_peca()
        self.ao_vivo()
        (config.pasta("acoes") / "a1.json").write_text(json.dumps({"peca": "p1", "acao": "reprovar", "texto": "não"}))
        self.rodar_com_reel().assert_not_called()

    def test_rodar_e_acoes_usam_a_mesma_trava(self):
        self.criar_peca(aprovada=False)
        (config.pasta("acoes") / "a1.json").write_text(json.dumps({"peca": "p1", "acao": "aprovar"}))
        with fila._trava_global(fila.TRAVA_GLOBAL) as livre:
            self.assertTrue(livre)
            fila.acoes()  # outra rodada está na trava: não aplica nada
            self.assertEqual(len(list(config.pasta("acoes").glob("*.json"))), 1)
            self.rodar_com_reel().assert_not_called()
            self.assertEqual(len(list(config.pasta("acoes").glob("*.json"))), 1)
        fila.acoes()
        self.assertEqual(list(config.pasta("acoes").glob("*.json")), [])

    def _dois_passos(self):
        pasta = self.criar_peca(youtube=True, extra={"instagram": {"video": "reel.mp4"}})
        self.ao_vivo()
        return pasta

    def _mudar_no_meio(self, mudanca):
        pasta = self._dois_passos()

        def reel(*a, **k):
            mudanca(pasta)
            return LINK
        with mock.patch.object(instagram, "publicar_reel", side_effect=reel), \
                mock.patch.object(youtube, "publicar", return_value="https://youtube.com/shorts/V1") as yt:
            fila.rodar()
        return pasta, yt

    def test_desaprovada_no_meio_para_a_peca(self):
        pasta, yt = self._mudar_no_meio(lambda p: (p / "APROVADO").unlink())
        yt.assert_not_called()
        est = json.loads((pasta / "estado.json").read_text())
        self.assertNotIn("falhas", est)
        self.assertNotIn("fim", est)

    def test_reprovada_no_meio_para_a_peca(self):
        pasta, yt = self._mudar_no_meio(lambda p: (p / "REPROVADO").write_text("{}"))
        yt.assert_not_called()
        self.assertNotIn("fim", json.loads((pasta / "estado.json").read_text()))

    def test_parado_no_meio_para_a_peca(self):
        pasta, yt = self._mudar_no_meio(lambda p: (config.pasta("fila") / "PARADO").write_text("x"))
        yt.assert_not_called()
        self.assertNotIn("fim", json.loads((pasta / "estado.json").read_text()))

    def test_pasta_apagada_no_meio_nao_derruba_a_rodada(self):
        self.criar_peca("p0", extra={"quando": self.hora(-30)})
        pasta, yt = self._mudar_no_meio(lambda p: shutil.rmtree(p))
        yt.assert_not_called()
        self.assertFalse(pasta.exists())
        self.assertTrue((config.pasta("estado") / "fila.json").exists())  # a rodada chegou ao fim

    def test_repetir_com_atraso_acima_do_limite_realmente_repete(self):
        pasta = self.criar_peca(minutos=-300)
        self.ao_vivo()
        (pasta / "estado.json").write_text(json.dumps({"falhas": {"instagram": "deu erro"}}))
        self.rodar_com_reel().assert_not_called()
        fila.repetir(pasta, "instagram")
        m = self.rodar_com_reel()
        self.assertEqual(m.call_count, 1)
        self.assertEqual(json.loads((pasta / "estado.json").read_text())["instagram"], LINK)

    def test_repetir_em_ensaio_limpa_o_ensaio(self):
        pasta = self.criar_peca()
        self.rodar_com_reel("ensaio: Reel pronto")
        self.assertTrue((pasta / "ensaio.json").exists())
        self.rodar_com_reel("ensaio: Reel pronto").assert_not_called()
        fila.repetir(pasta, "instagram")
        self.assertFalse((pasta / "ensaio.json").exists())
        self.assertEqual(self.rodar_com_reel("ensaio: Reel pronto").call_count, 1)

    def test_excecao_na_capa_conta_como_tentativa(self):
        pasta = self.criar_peca(youtube=True)
        (pasta / "estado.json").write_text(json.dumps(
            {"youtube": "https://youtube.com/shorts/VID1", "capa_pendente": {"tentativas": 0}}))
        with mock.patch.object(youtube, "eh_vertical", return_value=True), \
                mock.patch.object(youtube, "repor_capa", side_effect=RuntimeError("quebrou")) as capa:
            for n in range(1, fila.CAPA_RODADAS + 1):
                fila.processar_capas()
                pend = json.loads((pasta / "estado.json").read_text())["capa_pendente"]
                self.assertEqual(pend["tentativas"], n)
                pend["proxima"] = "2000-01-01T00:00:00+00:00"
                fila.mudar(pasta, "estado.json", lambda e, pend=pend: e.__setitem__("capa_pendente", pend))
            self.assertTrue(pend["desistiu"])
            fila.processar_capas()
            self.assertEqual(capa.call_count, fila.CAPA_RODADAS)  # desistiu: não tenta mais


class TesteIdELegenda(base.BaseTeste):
    def test_id_so_aceita_ascii_numero_hifen_e_sublinhado(self):
        for bom in ("p1", "peca-01", "peca_01", "ABC123"):
            with self.subTest(bom=bom):
                self.criar_peca(bom)
                self.assertEqual(fila.pasta_da_peca(bom).name, bom)
        for ruim in ("a.b", "peça", "a b", "a\n", "..", "", "../x", "a/b", "é"):
            with self.subTest(ruim=ruim):
                with self.assertRaises(fila.ErroFila):
                    fila.pasta_da_peca(ruim)

    def test_validar_avisa_id_invalido(self):
        pasta = self.criar_peca("peca.velha")
        self.assertTrue(any("inválido" in e for e in fila.problemas(pasta)))
        saida = io.StringIO()
        with contextlib.redirect_stdout(saida):
            fila._c_validar(Namespace(peca="peca.velha"))
        self.assertIn("inválido", saida.getvalue())

    def test_regra_do_painel_e_a_mesma(self):
        ts = (RAIZ / "painel" / "src" / "lib" / "dados.ts").read_text(encoding="utf-8")
        self.assertIn("export const ID_PECA = /^[A-Za-z0-9_-]{1,100}$/;", ts)
        self.assertEqual(fila.ID_PECA.pattern, "[A-Za-z0-9_-]{1,100}")

    def test_legenda_com_linha_de_cabecalho_e_recusada(self):
        pasta = self.criar_peca()
        textos = pasta / "textos.txt"
        antes = textos.read_text(encoding="utf-8")
        for ruim in ("Oi\nYOUTUBE TÍTULO\nfalso", "INSTAGRAM", "x\n  YOUTUBE DESCRIÇÃO  \ny"):
            with self.subTest(ruim=ruim):
                with self.assertRaises(fila.ErroFila):
                    fila.trocar_legenda(textos, ruim)
                self.assertEqual(textos.read_text(encoding="utf-8"), antes)
        fila.trocar_legenda(textos, "Legenda com INSTAGRAM no meio da frase")
        self.assertEqual(fila.bloco(textos, "YOUTUBE TÍTULO"), "Título de teste")

    def test_acao_de_legenda_ruim_e_descartada(self):
        pasta = self.criar_peca()
        (config.pasta("acoes") / "1.json").write_text(json.dumps({"peca": "p1", "acao": "legenda", "texto": "a\nYOUTUBE TÍTULO\nb"}))
        fila.acoes()
        self.assertEqual(fila.bloco(pasta / "textos.txt", "INSTAGRAM"), "Legenda de teste")
        self.assertEqual(list(config.pasta("acoes").glob("*.json")), [])


# ---------------------------------------------------------------- instalador e segredos

class TesteSegredos(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.tmp = Path(self._tmp.name)
        self.toml = self.tmp / "estudio.toml"
        self.dados = self.tmp / "dados"
        self._antes = os.environ.get("ESTUDIO_CONFIG")
        os.environ["ESTUDIO_CONFIG"] = str(self.toml)

    def tearDown(self):
        if self._antes is None:
            os.environ.pop("ESTUDIO_CONFIG", None)
        else:
            os.environ["ESTUDIO_CONFIG"] = self._antes
        config.carregar.__globals__["_cache"] = None
        self._tmp.cleanup()

    def instalar(self, **extra):
        r = {"nome": "Loja", "perfil": "loja", "pasta_dados": str(self.dados), "dominio": "estudio.loja.test",
             "senha_painel": "uma-senha-longa-123"}
        r.update(extra)
        arq = self.tmp / "r.json"
        arq.write_text(json.dumps(r), encoding="utf-8")
        saida = io.StringIO()
        with contextlib.redirect_stdout(saida):
            codigo = instalar.main(["--respostas", str(arq), "--substituir"])
        return codigo, saida.getvalue()

    def test_valores_dificeis_voltam_iguais_pelo_motor(self):
        for valor in ('com"aspas"e\\barra#e\'simples', '"começa e termina com aspas"', "'simples'", "a b  c", "x=y=z",
                      "termina com barra\\", "#comentario-no-inicio-do-valor"):
            with self.subTest(valor=valor):
                codigo, saida = self.instalar(senha_painel=valor.ljust(12, "x") if len(valor) < 12 else valor,
                                              instagram_token=valor)
                self.assertEqual(codigo, 0, saida)
                config.carregar(recarregar=True)
                self.assertEqual(config.segredo("INSTAGRAM_TOKEN"), valor)
                esperada = valor.ljust(12, "x") if len(valor) < 12 else valor
                self.assertEqual(config.segredo("PAINEL_SENHA"), esperada)

    def test_painel_le_o_mesmo_formato(self):
        if not shutil.which("node") or not (RAIZ / "painel" / "node_modules" / "smol-toml").is_dir():
            self.skipTest("sem node ou sem npm install no painel")
        valor = 'com"aspas"e\\barra#e\'simples'
        self.assertEqual(self.instalar(senha_painel=valor, instagram_token="'tok'")[0], 0)
        codigo = ("import('./painel/src/lib/config.ts').then(m => "
                  "console.log(JSON.stringify([m.segredo('PAINEL_SENHA'), m.segredo('INSTAGRAM_TOKEN')])))")
        r = subprocess.run(["node", "--experimental-strip-types", "--no-warnings", "-e", codigo], cwd=RAIZ,
                           capture_output=True, text=True, env={**os.environ, "ESTUDIO_CONFIG": str(self.toml)})
        if r.returncode != 0:
            self.skipTest(f"esta versão do node não roda TypeScript direto ({r.stderr[-120:]})")
        self.assertEqual(json.loads(r.stdout), [valor, "'tok'"])

    def test_painel_cai_no_env_dentro_da_pasta_de_dados(self):
        ts = (RAIZ / "painel" / "src" / "lib" / "config.ts").read_text(encoding="utf-8")
        self.assertIn('join(pastaDados(), ".env")', ts)

    def test_senha_curta_e_recusada(self):
        codigo, saida = self.instalar(senha_painel="curta123")
        self.assertEqual(codigo, 1)
        self.assertIn("12 caracteres", saida)
        self.assertFalse((self.dados / ".env").exists())
        self.assertEqual(self.instalar(senha_painel="123456789012")[0], 0)

    def test_valor_com_quebra_de_linha_ou_espaco_nas_pontas_e_recusado(self):
        for extra in ({"instagram_token": "a\nb"}, {"senha_painel": "uma-senha-longa\r"}, {"telegram_chat": "1 2"},
                      {"senha_painel": " uma-senha-longa-123"}, {"senha_painel": "uma-senha-longa-123 "}):
            with self.subTest(extra=extra):
                codigo, saida = self.instalar(**extra)
                self.assertEqual(codigo, 1, saida)
                self.assertFalse((self.dados / ".env").exists())

    def test_gravacao_atomica_com_permissao_600(self):
        self.dados.mkdir()
        env = self.dados / ".env"
        env.write_text("A=1\n", encoding="utf-8")
        os.chmod(env, 0o644)
        trocas = []
        real = os.replace

        def replace(origem, destino):
            trocas.append((Path(origem), Path(destino), stat.S_IMODE(os.stat(origem).st_mode)))
            return real(origem, destino)
        with mock.patch("os.replace", replace):
            instalar.mesclar_env(env, {"B": "2"}, False)
        self.assertEqual(len(trocas), 1)
        origem, destino, modo = trocas[0]
        self.assertEqual(origem.parent, env.parent)
        self.assertEqual(modo, 0o600)
        self.assertEqual(stat.S_IMODE(env.stat().st_mode), 0o600)
        self.assertEqual(env.read_text(encoding="utf-8"), "A=1\nB=2\n")

    def test_falha_na_troca_preserva_o_arquivo_e_nao_deixa_lixo(self):
        self.dados.mkdir()
        env = self.dados / ".env"
        env.write_text("A=1\n", encoding="utf-8")
        with mock.patch("os.replace", side_effect=OSError("disco cheio")):
            with self.assertRaises(OSError):
                instalar.mesclar_env(env, {"B": "2"}, False)
        self.assertEqual(env.read_text(encoding="utf-8"), "A=1\n")
        self.assertEqual([f.name for f in self.dados.iterdir()], [".env"])

    def test_pasta_de_dados_padrao_fica_na_pasta_do_usuario(self):
        r = instalar.completar({"dominio": "estudio.loja.test"})
        self.assertEqual(r["pasta_dados"], str(Path("~/estudio-dados").expanduser()))
        r = instalar.completar({"onde": "maquina", "oci_bucket": "b"})
        self.assertEqual(r["pasta_dados"], str(Path("~/estudio-dados").expanduser()))

    def test_cron_tem_acoes_python_do_venv_e_registros_na_pasta_de_dados(self):
        linhas = instalar.linhas_cron(Path("/opt/estudio"), Path("/opt/estudio/estudio.toml"), Path("/home/u/estudio-dados"),
                                      python="/opt/estudio/.venv/bin/python")
        junto = "\n".join(linhas)
        self.assertNotIn("/tmp", junto)
        self.assertTrue(any(ln.startswith("* * * * * ") and "fila acoes" in ln for ln in linhas))
        self.assertTrue(any(ln.startswith("*/5 * * * * ") and "fila rodar" in ln for ln in linhas))
        self.assertTrue(all("/opt/estudio/.venv/bin/python -m estudio" in ln for ln in linhas))
        self.assertTrue(all("/home/u/estudio-dados/registros/" in ln for ln in linhas))


# ---------------------------------------------------------------- ponto de entrada

class TesteEntrada(unittest.TestCase):
    def test_python_antigo_sai_com_mensagem_clara(self):
        with mock.patch.object(sys, "version_info", (3, 10, 4, "final", 0)):
            with self.assertRaises(SystemExit) as c:
                principal.main(["--help"])
        self.assertIn("3.11", str(c.exception.code))

    def test_modulo_que_nao_existe_e_ignorado(self):
        with mock.patch.object(principal, "MODULOS", ["nao_existe_mesmo"]):
            principal.montar()

    def test_erro_de_import_por_outro_motivo_aparece(self):
        def falso(nome):
            raise ModuleNotFoundError("No module named 'playwright'", name="playwright")
        with mock.patch.object(principal, "MODULOS", ["fila"]), mock.patch.object(principal.importlib, "import_module", falso):
            with self.assertRaises(ModuleNotFoundError):
                principal.montar()

        def quebrado(nome):
            raise ImportError("cannot import name 'x'")
        with mock.patch.object(principal, "MODULOS", ["fila"]), mock.patch.object(principal.importlib, "import_module", quebrado):
            with self.assertRaises(ImportError):
                principal.montar()


# ---------------------------------------------------------------- repositório limpo

class TesteRepositorio(unittest.TestCase):
    def test_sem_dominio_registravel_de_exemplo(self):
        achados = []
        for pasta in ("docs", "testes", "motor"):
            for arq in (RAIZ / pasta).rglob("*"):
                if arq.is_file() and arq.suffix in (".md", ".py", ".toml", ".json", ".txt", ".html"):
                    if arq == Path(__file__):
                        continue
                    if re.search(r"loja(azul)?\.com\.br", arq.read_text(encoding="utf-8", errors="ignore")):
                        achados.append(str(arq))
        self.assertEqual(achados, [])

    def test_gitignore_cobre_respostas_e_venv(self):
        linhas = (RAIZ / ".gitignore").read_text(encoding="utf-8").split()
        self.assertIn("respostas*.json", linhas)
        self.assertIn(".venv/", linhas)

    def test_requisitos_tem_tzdata(self):
        self.assertIn("tzdata", (RAIZ / "motor" / "requisitos.txt").read_text(encoding="utf-8").split())


if __name__ == "__main__":
    unittest.main()
