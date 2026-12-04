import unittest

import base
from estudio import midia


class TesteMidia(base.BaseTeste):
    def arquivo(self):
        f = self.dados / "origem.mp4"
        f.write_bytes(b"conteudo")
        return f

    def test_publicar_copia_e_assina(self):
        url = midia.publicar(self.arquivo())
        self.assertTrue(url.startswith("https://exemplo.test/midia/"))
        nome, validade, assinatura = midia.parametros_do_link(url)
        self.assertTrue(nome.endswith(".mp4"))
        self.assertTrue((self.dados / "midia-publica" / nome).is_file())
        self.assertTrue(midia.conferir_assinatura(nome, validade, assinatura))

    def test_assinatura_expirada(self):
        url = midia.publicar(self.arquivo())
        nome, validade, assinatura = midia.parametros_do_link(url)
        self.assertFalse(midia.conferir_assinatura(nome, validade, assinatura, agora=int(validade) + 1))

    def test_assinatura_adulterada(self):
        url = midia.publicar(self.arquivo())
        nome, validade, assinatura = midia.parametros_do_link(url)
        self.assertFalse(midia.conferir_assinatura(nome, int(validade) + 9999, assinatura))
        self.assertFalse(midia.conferir_assinatura("outro.mp4", validade, assinatura))
        self.assertFalse(midia.conferir_assinatura("../" + nome, validade, assinatura))
        self.assertFalse(midia.conferir_assinatura(nome, validade, ""))
        self.assertFalse(midia.conferir_assinatura(nome, "abc", assinatura))

    def test_remover_apaga_o_arquivo(self):
        url = midia.publicar(self.arquivo())
        nome, _, _ = midia.parametros_do_link(url)
        midia.remover(url)
        self.assertFalse((self.dados / "midia-publica" / nome).exists())
        midia.remover(url)  # remover duas vezes não dá erro


if __name__ == "__main__":
    unittest.main()
