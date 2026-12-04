"""Apoio dos testes: uma pasta temporária por teste, com um estudio.toml de mentira. Nada de rede."""
import os
import sys
import tempfile
import unittest
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo
import json

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "motor"))

from estudio import config  # noqa: E402

TOML = """
[projeto]
nome = "Teste"
perfil = "@teste"
fuso = "America/Sao_Paulo"

[pastas]
dados = "{dados}"
env = "{dados}/.env"

[instagram]
ativo = true
var_token = "IG_TOKEN"
var_user_id = "IG_USER"

[youtube]
ativo = true

[midia]
modo = "pasta"

[midia.pasta]
dir = "{dados}/midia-publica"
url_base = "https://exemplo.test/midia"
var_segredo = "MIDIA_SEGREDO"
minutos = 120

[avisos]
modo = "nenhum"
"""


class BaseTeste(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.dados = Path(self._tmp.name)
        arq = self.dados / "estudio.toml"
        arq.write_text(TOML.format(dados=self.dados), encoding="utf-8")
        (self.dados / ".env").write_text("MIDIA_SEGREDO=segredo-de-teste\nIG_TOKEN=tok1\nIG_USER=123\n", encoding="utf-8")
        self._antes = os.environ.get("ESTUDIO_CONFIG")
        os.environ["ESTUDIO_CONFIG"] = str(arq)
        config.carregar(recarregar=True)

    def tearDown(self):
        if self._antes is None:
            os.environ.pop("ESTUDIO_CONFIG", None)
        else:
            os.environ["ESTUDIO_CONFIG"] = self._antes
        self._tmp.cleanup()

    @staticmethod
    def hora(minutos=-10) -> str:
        return (datetime.now(ZoneInfo("America/Sao_Paulo")) + timedelta(minutes=minutos)).strftime("%Y-%m-%d %H:%M")

    def criar_peca(self, id_peca="p1", aprovada=True, minutos=-10, tipo="video", youtube=False, extra=None) -> Path:
        pasta = config.pasta("fila") / id_peca
        pasta.mkdir(parents=True, exist_ok=True)
        (pasta / "reel.mp4").write_bytes(b"video")
        (pasta / "capa.jpg").write_bytes(b"capa")
        textos = "INSTAGRAM\nLegenda de teste\n\nYOUTUBE TÍTULO\nTítulo de teste\n\nYOUTUBE DESCRIÇÃO\nDescrição\ncom duas linhas\n"
        (pasta / "textos.txt").write_text(textos, encoding="utf-8")
        peca = {"titulo": "Peça de teste", "tipo": tipo, "quando": self.hora(minutos),
                "instagram": {"video": "reel.mp4", "capa": "capa.jpg"}}
        if youtube:
            peca["youtube"] = {"video": "reel.mp4", "capa": "capa.jpg"}
        peca.update(extra or {})
        (pasta / "peca.json").write_text(json.dumps(peca), encoding="utf-8")
        if aprovada:
            (pasta / "APROVADO").write_text("teste")
        return pasta

    def ao_vivo(self, ligado=True):
        arq = config.pasta("fila") / "AO_VIVO"
        arq.write_text("x") if ligado else arq.unlink(missing_ok=True)
