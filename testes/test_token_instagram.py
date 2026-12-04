import os
import stat
import unittest
from unittest import mock

import base
from estudio import instagram, token_instagram


class TesteTokenInstagram(base.BaseTeste):
    def test_gravar_env_troca_so_a_linha_certa_com_permissao_600(self):
        env = self.dados / "teste.env"
        env.write_text("# comentário\nA=1\nIG_TOKEN=velho\nB=2\n")
        token_instagram.gravar_env(env, "IG_TOKEN", "novo")
        self.assertEqual(env.read_text(), "# comentário\nA=1\nIG_TOKEN=novo\nB=2\n")
        self.assertEqual(stat.S_IMODE(os.stat(env).st_mode), 0o600)
        self.assertEqual([f.name for f in self.dados.glob(".tmp-*")], [])

    def test_gravar_env_acrescenta_e_cria_o_arquivo(self):
        env = self.dados / "novo" / "x.env"
        token_instagram.gravar_env(env, "IG_TOKEN", "abc")
        self.assertEqual(env.read_text(), "IG_TOKEN=abc\n")
        self.assertEqual(stat.S_IMODE(os.stat(env).st_mode), 0o600)

    def test_renovar_grava_o_token_novo(self):
        respostas = [{"username": "teste"}, {"access_token": "tok2", "expires_in": 5184000}]
        with mock.patch.object(instagram, "chamar", side_effect=respostas) as ch:
            self.assertTrue(token_instagram.renovar())
        conteudo = (self.dados / ".env").read_text()
        self.assertIn("IG_TOKEN=tok2", conteudo)
        self.assertIn("MIDIA_SEGREDO=segredo-de-teste", conteudo)
        self.assertEqual(ch.call_count, 2)

    def test_renovar_com_falha_nao_mexe_no_arquivo(self):
        antes = (self.dados / ".env").read_text()
        with mock.patch.object(instagram, "chamar", side_effect=[{"username": "teste"}, instagram.ErroInstagram("falhou")]):
            self.assertFalse(token_instagram.renovar())
        self.assertEqual((self.dados / ".env").read_text(), antes)

    def test_simular_nao_renova(self):
        with mock.patch.object(instagram, "chamar", return_value={"username": "teste"}) as ch:
            self.assertTrue(token_instagram.renovar(simular=True))
        self.assertEqual(ch.call_count, 1)


if __name__ == "__main__":
    unittest.main()
