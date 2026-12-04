import json
import unittest
from unittest import mock

import base
from estudio import config, fila, instagram, youtube

LINK = "https://instagram.test/p/abc"


class TesteFila(base.BaseTeste):
    def rodar_com_reel(self, retorno=LINK, efeito=None):
        with mock.patch.object(instagram, "publicar_reel", return_value=retorno, side_effect=efeito) as m:
            fila.rodar()
        return m

    def test_peca_sem_aprovado_nao_sai(self):
        self.criar_peca(aprovada=False)
        self.ao_vivo()
        m = self.rodar_com_reel()
        m.assert_not_called()

    def test_sem_ao_vivo_so_ensaia(self):
        pasta = self.criar_peca()
        m = self.rodar_com_reel("ensaio: Reel pronto")
        self.assertEqual(m.call_count, 1)
        self.assertIs(m.call_args.kwargs["confirmar"], False)
        self.assertTrue((pasta / "ensaio.json").exists())
        self.assertFalse((pasta / "estado.json").exists())
        self.rodar_com_reel("ensaio: Reel pronto").assert_not_called()  # o ensaio também corre uma vez só

    def test_ao_vivo_publica_de_verdade(self):
        pasta = self.criar_peca()
        self.ao_vivo()
        m = self.rodar_com_reel()
        self.assertIs(m.call_args.kwargs["confirmar"], True)
        est = json.loads((pasta / "estado.json").read_text())
        self.assertEqual(est["instagram"], LINK)
        self.assertIn("fim", est)
        self.assertNotIn("emcurso", est)

    def test_parado_trava_tudo(self):
        pasta = self.criar_peca()
        self.ao_vivo()
        (config.pasta("fila") / "PARADO").write_text("x")
        m = self.rodar_com_reel()
        m.assert_not_called()
        self.assertFalse((pasta / "estado.json").exists())
        self.assertTrue(json.loads((config.pasta("estado") / "fila.json").read_text())["parado"])

    def test_passo_feito_nao_repete(self):
        self.criar_peca()
        self.ao_vivo()
        self.rodar_com_reel()
        self.rodar_com_reel().assert_not_called()

    def test_hora_futura_nao_sai(self):
        self.criar_peca(minutos=60)
        self.ao_vivo()
        self.rodar_com_reel().assert_not_called()

    def test_peca_de_sistema_nunca_publica(self):
        self.criar_peca(extra={"sistema": True})
        self.ao_vivo()
        self.rodar_com_reel().assert_not_called()

    def test_peca_muito_atrasada_espera_decisao(self):
        pasta = self.criar_peca(minutos=-300)
        self.ao_vivo()
        self.rodar_com_reel().assert_not_called()
        self.assertIn("aviso_atraso", json.loads((pasta / "estado.json").read_text()))

    def test_falha_nao_repete_sozinha_e_repetir_libera(self):
        pasta = self.criar_peca()
        self.ao_vivo()
        m = self.rodar_com_reel(efeito=instagram.ErroInstagram("erro qualquer"))
        self.assertEqual(m.call_count, 1)
        self.rodar_com_reel().assert_not_called()
        fila.repetir(pasta, "instagram")
        self.assertEqual(self.rodar_com_reel().call_count, 1)

    def test_resposta_duvidosa_exige_conferir(self):
        pasta = self.criar_peca()
        self.ao_vivo()
        self.rodar_com_reel(efeito=instagram.ErroIncerto("não sei se saiu"))
        with self.assertRaises(fila.ErroFila):
            fila.repetir(pasta, "instagram")
        fila.repetir(pasta, "instagram", conferi=True)

    def test_rodada_que_morreu_no_meio_nao_republica(self):
        pasta = self.criar_peca()
        self.ao_vivo()
        (pasta / "estado.json").write_text(json.dumps({"emcurso": {"instagram": "2020-01-01T00:00:00"}}))
        m = self.rodar_com_reel()
        m.assert_not_called()
        est = json.loads((pasta / "estado.json").read_text())
        self.assertIn("instagram", est["falhas"])

    def test_passo_que_ja_saiu_nao_volta_com_repetir(self):
        pasta = self.criar_peca()
        self.ao_vivo()
        self.rodar_com_reel()
        with self.assertRaises(fila.ErroFila):
            fila.repetir(pasta, "instagram")

    def test_aprovar_exige_peca_completa(self):
        pasta = self.criar_peca(aprovada=False)
        (pasta / "capa.jpg").unlink()
        with self.assertRaises(fila.ErroFila):
            fila.aprovar(pasta)
        (pasta / "capa.jpg").write_bytes(b"x")
        fila.aprovar(pasta)
        self.assertTrue((pasta / "APROVADO").exists())

    def test_acao_aprovar_do_painel(self):
        pasta = self.criar_peca(aprovada=False)
        (config.pasta("acoes") / "a1.json").write_text(json.dumps({"peca": "p1", "acao": "aprovar"}))
        fila.acoes()
        self.assertTrue((pasta / "APROVADO").exists())
        self.assertEqual(list(config.pasta("acoes").glob("*.json")), [])

    def test_acao_adiar_do_painel(self):
        pasta = self.criar_peca(aprovada=True, minutos=-300)
        self.ao_vivo()
        self.rodar_com_reel()  # avisa o atraso
        (config.pasta("acoes") / "a2.json").write_text(json.dumps({"peca": "p1", "acao": "adiar", "texto": "2031-05-04 09:30"}))
        fila.acoes()
        self.assertEqual(json.loads((pasta / "peca.json").read_text())["quando"], "2031-05-04 09:30")
        self.assertNotIn("aviso_atraso", json.loads((pasta / "estado.json").read_text()))

    def test_acao_com_peca_invalida_e_descartada(self):
        self.criar_peca()
        (config.pasta("acoes") / "a3.json").write_text(json.dumps({"peca": "../fora", "acao": "excluir"}))
        fila.acoes()
        self.assertTrue((config.pasta("fila") / "p1").exists())
        self.assertEqual(list(config.pasta("acoes").glob("*.json")), [])

    def test_acao_reprovar_legenda_excluir(self):
        pasta = self.criar_peca()
        a = config.pasta("acoes")
        (a / "1.json").write_text(json.dumps({"peca": "p1", "acao": "legenda", "texto": "Legenda nova\n\ncom parágrafo"}))
        (a / "2.json").write_text(json.dumps({"peca": "p1", "acao": "reprovar", "texto": "não gostei"}))
        fila.acoes()
        self.assertFalse((pasta / "APROVADO").exists())
        self.assertEqual(json.loads((pasta / "REPROVADO").read_text())["motivo"], "não gostei")
        textos = pasta / "textos.txt"
        self.assertEqual(fila.bloco(textos, "INSTAGRAM"), "Legenda nova\n\ncom parágrafo")
        self.assertEqual(fila.bloco(textos, "YOUTUBE TÍTULO"), "Título de teste")
        (a / "3.json").write_text(json.dumps({"peca": "p1", "acao": "excluir"}))
        fila.acoes()
        self.assertFalse(pasta.exists())
        self.assertEqual(len(list(config.pasta("lixeira").iterdir())), 1)

    def test_snapshot_para_o_painel(self):
        self.criar_peca()
        saida = fila.snapshot()
        dados = json.loads(saida.read_text())
        self.assertEqual(dados["modo"], "ensaio")
        self.assertEqual(dados["pecas"][0]["id"], "p1")
        self.assertEqual(dados["pecas"][0]["situacao"], "aprovada")


class TesteCapaYoutube(base.BaseTeste):
    def test_capa_espera_e_depois_entra_sem_reenviar_o_video(self):
        pasta = self.criar_peca(youtube=True, extra={"instagram": {"video": "reel.mp4"}})
        self.ao_vivo()
        with mock.patch.object(instagram, "publicar_reel", return_value=LINK), \
             mock.patch.object(youtube, "publicar", return_value="https://youtube.com/shorts/VID123") as pub, \
             mock.patch.object(youtube, "eh_vertical", return_value=True), \
             mock.patch.object(youtube, "repor_capa", return_value=("espera", "ainda processando")) as capa:
            fila.rodar()
            self.assertEqual(pub.call_count, 1)
            est = json.loads((pasta / "estado.json").read_text())
            self.assertIn("capa_pendente", est)
            self.assertNotIn("capa", est)
            capa.return_value = ("ok", "capa posta")
            fila.rodar()  # ainda não é hora da próxima tentativa
            self.assertEqual(capa.call_count, 1)
            est = json.loads((pasta / "estado.json").read_text())
            est["capa_pendente"]["proxima"] = "2000-01-01T00:00:00+00:00"
            (pasta / "estado.json").write_text(json.dumps(est))
            fila.rodar()
        est = json.loads((pasta / "estado.json").read_text())
        self.assertTrue(est["capa"].startswith("ok"))
        self.assertNotIn("capa_pendente", est)
        self.assertEqual(pub.call_count, 1)


if __name__ == "__main__":
    unittest.main()
