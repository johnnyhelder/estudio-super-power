import contextlib
import io
import json
import os
import stat
import tempfile
import tomllib
import unittest
from pathlib import Path
from unittest import mock

from estudio import acesso, config, instalar


def _env_lido(arq):
    out = {}
    for ln in Path(arq).read_text(encoding="utf-8").splitlines():
        if "=" in ln and not ln.startswith("#"):
            k, v = ln.split("=", 1)
            out[k] = v.strip('"')
    return out


class FalsoTerminal:
    """Responde às perguntas em ordem, sem teclado e sem rede."""

    def __init__(self, textos, segredos):
        self.textos = list(textos)
        self.segredos = list(segredos)
        self.perguntas = []

    def texto(self, pergunta, padrao=""):
        self.perguntas.append(pergunta)
        r = self.textos.pop(0)
        return r or padrao

    def sim_nao(self, pergunta, padrao=False):
        self.perguntas.append(pergunta)
        r = self.textos.pop(0)
        return padrao if r == "" else r.lower() in ("s", "sim")

    def segredo(self, pergunta):
        self.perguntas.append(pergunta)
        return self.segredos.pop(0)

    def dizer(self, texto=""):
        pass


class TesteSenhaMinima(unittest.TestCase):
    def test_instalar_recusa_senha_com_menos_de_12_caracteres(self):
        with self.assertRaises(instalar.ErroResposta):
            instalar._senha("onze-chars1"[:11])
        self.assertEqual(instalar._senha("doze-chars-1"), "doze-chars-1")
        self.assertEqual(instalar._senha(""), "", "em branco o instalador gera uma forte")


class TesteInstalar(unittest.TestCase):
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
        self._tmp.cleanup()

    def respostas(self, **extra):
        r = {"nome": "Loja Azul", "perfil": "lojaazul", "pasta_dados": str(self.dados), "dominio": "estudio.lojaazul.test",
             "instagram_user_id": "12345", "instagram_token": "TOKEN-SECRETO-XYZ", "horarios": "09:00, 18:30",
             "senha_painel": "minha-senha-forte"}
        r.update(extra)
        arq = self.tmp / "respostas.json"
        arq.write_text(json.dumps(r), encoding="utf-8")
        return arq

    def rodar(self, *args):
        saida = io.StringIO()
        with contextlib.redirect_stdout(saida):
            codigo = instalar.main(list(args))
        return codigo, saida.getvalue()

    def test_gera_toml_valido_e_env_600(self):
        codigo, saida = self.rodar("--respostas", str(self.respostas()))
        self.assertEqual(codigo, 0, saida)
        cfg = tomllib.loads(self.toml.read_text(encoding="utf-8"))
        self.assertEqual(cfg["projeto"]["perfil"], "@lojaazul")
        self.assertEqual(cfg["midia"]["modo"], "pasta")
        self.assertEqual(cfg["midia"]["pasta"]["url_base"], "https://estudio.lojaazul.test/midia")
        self.assertEqual([v["hora"] for v in cfg["grade"]["vaga"]], ["09:00", "18:30"])
        self.assertEqual(cfg["carrossel"]["arroba"], "@lojaazul")
        env = self.dados / ".env"
        self.assertEqual(stat.S_IMODE(env.stat().st_mode), 0o600)
        valores = _env_lido(env)
        self.assertEqual(valores["INSTAGRAM_TOKEN"], "TOKEN-SECRETO-XYZ")
        self.assertEqual(len(valores["MIDIA_SEGREDO"]), 64)
        self.assertEqual(len(valores["PAINEL_SEGREDO"]), 64)
        self.assertEqual(valores["PAINEL_SENHA"], "minha-senha-forte")

    def test_token_nao_vai_para_o_toml_nem_para_a_tela(self):
        _, saida = self.rodar("--respostas", str(self.respostas()))
        self.assertNotIn("TOKEN-SECRETO-XYZ", self.toml.read_text(encoding="utf-8"))
        self.assertNotIn("TOKEN-SECRETO-XYZ", saida)

    def test_so_mostrar_nao_grava(self):
        codigo, saida = self.rodar("--respostas", str(self.respostas()), "--so-mostrar")
        self.assertEqual(codigo, 0)
        self.assertFalse(self.toml.exists())
        self.assertFalse(self.dados.exists())
        self.assertIn("[projeto]", saida)
        self.assertNotIn("TOKEN-SECRETO-XYZ", saida)

    def test_nao_sobrescreve_sem_substituir(self):
        self.toml.write_text('# meu\n[projeto]\nnome = "Antigo"\n', encoding="utf-8")
        codigo, saida = self.rodar("--respostas", str(self.respostas()))
        self.assertEqual(codigo, 1)
        self.assertIn("--substituir", saida)
        self.assertIn("Antigo", self.toml.read_text(encoding="utf-8"))
        self.assertFalse((self.dados / ".env").exists())

    def test_substituir_troca_o_toml(self):
        self.toml.write_text('[projeto]\nnome = "Antigo"\n', encoding="utf-8")
        codigo, _ = self.rodar("--respostas", str(self.respostas()), "--substituir")
        self.assertEqual(codigo, 0)
        self.assertEqual(tomllib.loads(self.toml.read_text(encoding="utf-8"))["projeto"]["nome"], "Loja Azul")

    def test_preserva_chaves_do_env(self):
        self.dados.mkdir()
        env = self.dados / ".env"
        env.write_text("# minhas chaves\nOUTRA_CHAVE=valor-antigo\nINSTAGRAM_TOKEN=token-que-ja-existia\n", encoding="utf-8")
        codigo, _ = self.rodar("--respostas", str(self.respostas()))
        self.assertEqual(codigo, 0)
        v = _env_lido(env)
        self.assertEqual(v["OUTRA_CHAVE"], "valor-antigo")
        self.assertEqual(v["INSTAGRAM_TOKEN"], "token-que-ja-existia")
        self.assertIn("PAINEL_SENHA", v)
        self.assertIn("# minhas chaves", env.read_text(encoding="utf-8"))
        self.assertEqual(stat.S_IMODE(env.stat().st_mode), 0o600)

    def test_substituir_troca_so_as_chaves_novas(self):
        self.dados.mkdir()
        env = self.dados / ".env"
        env.write_text("OUTRA_CHAVE=fica\nINSTAGRAM_TOKEN=velho\n", encoding="utf-8")
        self.toml.write_text("[projeto]\n", encoding="utf-8")
        self.rodar("--respostas", str(self.respostas()), "--substituir")
        v = _env_lido(env)
        self.assertEqual(v["OUTRA_CHAVE"], "fica")
        self.assertEqual(v["INSTAGRAM_TOKEN"], "TOKEN-SECRETO-XYZ")

    def test_maquina_sem_dominio_usa_oci(self):
        arq = self.respostas(onde="maquina", dominio="", oci_bucket="meu-balde")
        codigo, saida = self.rodar("--respostas", str(arq))
        self.assertEqual(codigo, 0, saida)
        cfg = tomllib.loads(self.toml.read_text(encoding="utf-8"))
        self.assertEqual(cfg["midia"]["modo"], "oci")
        self.assertEqual(cfg["midia"]["oci"]["bucket"], "meu-balde")
        self.assertTrue(cfg["painel"]["url"].startswith("http://localhost"))

    def test_respostas_invalidas(self):
        for extra, trecho in [({"horarios": "25:99"}, "Horário"), ({"fuso": "Marte/Olimpo"}, "Fuso"),
                              ({"cor_destaque": "laranja"}, "cor_destaque"), ({"dominio": "nao e dominio"}, "domínio"),
                              ({"onde": "maquina", "dominio": "", "oci_bucket": ""}, "bucket")]:
            with self.subTest(extra=extra):
                codigo, saida = self.rodar("--respostas", str(self.respostas(**extra)))
                self.assertEqual(codigo, 1)
                self.assertIn(trecho, saida)
                self.assertFalse(self.toml.exists())

    def test_vagas_nas_respostas_vao_para_o_toml(self):
        vagas = [{"hora": "9:00", "rotulo": "Alcance", "dias": [1, 2, 3, 4, 5]},
                 {"hora": "21:00", "rotulo": "Dica rápida", "dias": [6, 7]}]
        codigo, saida = self.rodar("--respostas", str(self.respostas(vagas=vagas, horarios="07:00")))
        self.assertEqual(codigo, 0, saida)
        cfg = tomllib.loads(self.toml.read_text(encoding="utf-8"))
        self.assertEqual(cfg["grade"]["vaga"], [{"hora": "09:00", "rotulo": "Alcance", "dias": [1, 2, 3, 4, 5]},
                                                {"hora": "21:00", "rotulo": "Dica rápida", "dias": [6, 7]}])
        self.assertIn("tela Grade", saida)

    def test_horarios_antigo_continua_valendo(self):
        codigo, _ = self.rodar("--respostas", str(self.respostas(horarios="08:00, 20:15")))
        self.assertEqual(codigo, 0)
        vaga = tomllib.loads(self.toml.read_text(encoding="utf-8"))["grade"]["vaga"]
        self.assertEqual([(v["hora"], v["dias"]) for v in vaga], [("08:00", [1, 2, 3, 4, 5, 6, 7]), ("20:15", [1, 2, 3, 4, 5, 6, 7])])

    def test_sem_grade_nas_respostas_usa_o_modelo_de_dois_por_dia(self):
        arq = self.respostas()
        r = json.loads(arq.read_text(encoding="utf-8"))
        r.pop("horarios")
        arq.write_text(json.dumps(r), encoding="utf-8")
        self.rodar("--respostas", str(arq))
        vaga = tomllib.loads(self.toml.read_text(encoding="utf-8"))["grade"]["vaga"]
        self.assertEqual([v["hora"] for v in vaga], ["09:00", "18:30"])

    def test_vagas_invalidas_nas_respostas(self):
        for vagas in ([], [{"hora": "09:00", "rotulo": "", "dias": [1]}], [{"hora": "09:00", "rotulo": "A", "dias": []}],
                      [{"hora": "09:00", "rotulo": "A", "dias": [1]}, {"hora": "09:00", "rotulo": "B", "dias": [1]}]):
            with self.subTest(vagas=vagas):
                codigo, saida = self.rodar("--respostas", str(self.respostas(vagas=vagas)))
                self.assertEqual(codigo, 1)
                self.assertFalse(self.toml.exists())

    def test_entrevista_ajusta_vaga_e_monta_a_minha(self):
        # 4 = montar a minha, 2 vagas; a vaga 1 é ajustada (nome, hora, dias), a 2 aceita a sugestão
        textos = ["Loja Azul", "@lojaazul", "", "", "1", "estudio.lojaazul.test", str(self.dados),
                  "n", "n", "n", "4", "2", "n", "Minha vaga", "07:45", "seg a sex", "", "", "n", "", "n"]
        term = FalsoTerminal(textos, [""])
        r = instalar.completar(instalar.entrevistar(term))
        self.assertEqual(r["vagas"], [{"hora": "07:45", "rotulo": "Minha vaga", "dias": [1, 2, 3, 4, 5]},
                                      {"hora": "12:30", "rotulo": "Quem sou", "dias": [1, 2, 3, 4, 5, 6, 7]}])

    def test_montar_a_minha_com_muitas_vagas_nasce_valida(self):
        n = 8
        textos = ["Loja Azul", "@lojaazul", "", "", "1", "estudio.lojaazul.test", str(self.dados),
                  "n", "n", "n", "4", str(n)] + [""] * n + ["", "n", "", "n"]
        r = instalar.completar(instalar.entrevistar(FalsoTerminal(textos, [""])))
        horas = [v["hora"] for v in r["vagas"]]
        self.assertEqual(len(horas), n)
        self.assertEqual(len(set(horas)), n)

    def test_dias_do_instalador(self):
        self.assertEqual(instalar._dias("seg a sex"), [1, 2, 3, 4, 5])
        self.assertEqual(instalar._dias("sáb, dom"), [6, 7])
        self.assertEqual(instalar._dias("sab"), [6])
        self.assertEqual(instalar._dias("todos os dias"), [1, 2, 3, 4, 5, 6, 7])
        with self.assertRaises(instalar.ErroResposta):
            instalar._dias("quando der")

    def test_senha_gerada_quando_vazia(self):
        codigo, saida = self.rodar("--respostas", str(self.respostas(senha_painel="")))
        self.assertEqual(codigo, 0)
        senha = _env_lido(self.dados / ".env")["PAINEL_SENHA"]
        self.assertGreaterEqual(len(senha), 20)
        self.assertIn(senha, saida)

    def test_saida_traz_cron_sem_instalar(self):
        _, saida = self.rodar("--respostas", str(self.respostas()))
        self.assertIn("*/5 * * * *", saida)
        self.assertIn("Eu não instalei nada", saida)
        self.assertIn("AO_VIVO", saida)

    def test_entrevista_interativa_com_terminal_falso(self):
        # ordem das perguntas: nome, perfil, idioma, fuso, onde, domínio, pasta, instagram?, id, youtube?, telegram?,
        # publicações por dia, vaga 1 está boa?, frase, cores?, como entrar no painel?, GPU?
        textos = ["Loja Azul", "@lojaazul", "", "", "1", "estudio.lojaazul.test", str(self.dados),
                  "s", "999", "n", "n", "1", "", "", "n", "", "n"]
        # segredos, em ordem: token do Instagram e senha do painel
        term = FalsoTerminal(textos, ["tok-digitado", ""])
        bruto = instalar.entrevistar(term)
        r = instalar.completar(bruto)
        self.assertEqual(r["instagram_token"], "tok-digitado")
        self.assertEqual(r["vagas"], [{"hora": "12:30", "rotulo": "Alcance", "dias": [1, 2, 3, 4, 5, 6, 7]}])
        self.assertEqual(r["modo_midia"], "pasta")
        self.assertTrue(any("link público" in p or "Domínio" in p or "domínio" in p for p in term.perguntas))
        self.assertEqual(term.segredos, [])

    # ---------------------------------------------------------------- como entrar no painel

    CHAVE = "re_FALSA_chave_do_instalador_0123"

    def respostas_email(self, **extra):
        base = {"login": "email", "email_admin": "Dono@Exemplo.com", "remetente": "Estúdio <acesso@exemplo.com>"}
        base.update(extra)
        return self.respostas(**base)

    def rodar_com_envio(self, *args, ok=True):
        enviados = []

        def enviar(chave, de, para, assunto, texto, html):
            enviados.append((chave, de, para))
            return None if ok else "O Resend recusou o pedido. Tente de novo em instantes."
        with mock.patch.object(acesso, "enviar_resend", enviar):
            codigo, saida = self.rodar(*args)
        return codigo, saida, enviados

    def test_sem_as_respostas_novas_continua_em_modo_senha(self):
        codigo, saida = self.rodar("--respostas", str(self.respostas(senha_painel="")))
        self.assertEqual(codigo, 0, saida)
        self.assertNotIn("acesso-email", saida)
        self.assertFalse((self.dados / "conexoes.json").exists())
        self.assertEqual(config.modo_login(), "senha")
        self.assertNotIn("RESEND_API_KEY", _env_lido(self.dados / ".env"))
        self.assertIn("Senha do painel gerada", saida)

    def test_login_email_com_chave_liga_pelo_mesmo_caminho_do_comando(self):
        codigo, saida, enviados = self.rodar_com_envio("--respostas", str(self.respostas_email(resend_chave=self.CHAVE, senha_painel="")))
        self.assertEqual(codigo, 0, saida)
        self.assertEqual(enviados, [(self.CHAVE, "Estúdio <acesso@exemplo.com>", "dono@exemplo.com")])
        self.assertEqual(config.modo_login(), "email")
        d = json.loads((self.dados / "conexoes.json").read_text(encoding="utf-8"))
        self.assertEqual(d["painel"]["emails"], ["dono@exemplo.com"])
        env = _env_lido(self.dados / ".env")
        self.assertEqual(d["info"]["acesso"]["testado"]["h"], acesso.selo_teste(env["PAINEL_SEGREDO"], self.CHAVE, "Estúdio <acesso@exemplo.com>"))
        self.assertNotIn(self.CHAVE, saida)
        self.assertNotIn(self.CHAVE, self.toml.read_text(encoding="utf-8"))
        # a senha reserva existe, não aparece, e o modo senha volta a usá-la
        self.assertGreaterEqual(len(env["PAINEL_SENHA"]), 20)
        self.assertNotIn(env["PAINEL_SENHA"], saida)
        self.assertIn("senha reserva", saida)
        self.assertIn("modo senha", saida)
        self.assertNotIn("Senha do painel gerada", saida)

    def test_login_email_sem_chave_diz_o_comando_exato_e_nao_liga(self):
        codigo, saida, enviados = self.rodar_com_envio("--respostas", str(self.respostas_email(email_admin=["a@exemplo.com", "b@exemplo.com"])))
        self.assertEqual(codigo, 0, saida)
        self.assertEqual(enviados, [])
        self.assertFalse((self.dados / "conexoes.json").exists(), "nada liga sem a chave")
        self.assertEqual(config.modo_login(), "senha")
        self.assertIn("RESEND_API_KEY", saida)
        self.assertIn("painel acesso-email --email a@exemplo.com --email b@exemplo.com --remetente 'Estúdio <acesso@exemplo.com>'", saida)
        self.assertIn(str(self.dados / ".env"), saida)
        self.assertIn("senha reserva", saida)

    def test_login_email_com_chave_que_o_resend_recusa_nao_liga_e_diz_como_repetir(self):
        codigo, saida, enviados = self.rodar_com_envio("--respostas", str(self.respostas_email(resend_chave=self.CHAVE)), ok=False)
        self.assertEqual(codigo, 0)
        self.assertEqual(len(enviados), 1)
        self.assertFalse((self.dados / "conexoes.json").exists())
        self.assertIn("Resend recusou", saida)
        self.assertIn("painel acesso-email", saida)
        self.assertNotIn(self.CHAVE, saida)

    def test_chave_que_ja_estava_no_arquivo_de_segredos_tambem_serve(self):
        self.dados.mkdir(parents=True)
        (self.dados / ".env").write_text(f"RESEND_API_KEY={self.CHAVE}\n", encoding="utf-8")
        codigo, saida, enviados = self.rodar_com_envio("--respostas", str(self.respostas_email()))
        self.assertEqual(codigo, 0, saida)
        self.assertEqual(len(enviados), 1)
        self.assertEqual(config.modo_login(), "email")

    def test_respostas_de_login_invalidas(self):
        for extra in ({"login": "talvez"}, {"email_admin": ""}, {"email_admin": "ruim"}, {"remetente": "sem endereço"}, {"remetente": ""}):
            with self.subTest(extra=extra):
                codigo, saida, _ = self.rodar_com_envio("--respostas", str(self.respostas_email(**extra)))
                self.assertEqual(codigo, 1, saida)
                self.assertFalse(self.toml.exists())

    def test_login_senha_ignora_os_campos_de_email(self):
        codigo, saida, enviados = self.rodar_com_envio("--respostas", str(self.respostas(login="senha", email_admin="ruim", resend_chave=self.CHAVE)))
        self.assertEqual(codigo, 0, saida)
        self.assertEqual(enviados, [])
        self.assertNotIn("RESEND_API_KEY", _env_lido(self.dados / ".env"))

    def test_entrevista_no_modo_email_pergunta_o_administrador_o_remetente_e_a_chave(self):
        textos = ["Loja Azul", "@lojaazul", "", "", "1", "estudio.lojaazul.test", str(self.dados),
                  "n", "n", "n", "1", "", "", "n", "1", "ruim", "Dono@Exemplo.com", "sem endereço", "Estúdio <acesso@exemplo.com>", "n"]
        term = FalsoTerminal(textos, [self.CHAVE])
        r = instalar.completar(instalar.entrevistar(term))
        self.assertEqual((r["login"], r["email_admin"], r["remetente"], r["resend_chave"]), ("email", ["dono@exemplo.com"], "Estúdio <acesso@exemplo.com>", self.CHAVE))
        self.assertEqual(term.segredos, [], "a chave é digitada sem aparecer, e a senha nem é perguntada")

    def test_entrevista_no_modo_senha_continua_pedindo_a_senha(self):
        textos = ["Loja Azul", "@lojaazul", "", "", "1", "estudio.lojaazul.test", str(self.dados),
                  "n", "n", "n", "1", "", "", "n", "2", "n"]
        term = FalsoTerminal(textos, ["senha-digitada-forte"])
        r = instalar.completar(instalar.entrevistar(term))
        self.assertEqual((r["login"], r["senha_painel"]), ("senha", "senha-digitada-forte"))

    def test_texto_do_instalador_sem_travessao(self):
        _, saida, _ = self.rodar_com_envio("--respostas", str(self.respostas_email()))
        self.assertNotIn("—", saida)


if __name__ == "__main__":
    unittest.main()
