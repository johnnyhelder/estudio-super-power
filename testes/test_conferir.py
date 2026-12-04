import contextlib
import io
import json
import os
import tempfile
import types
import unittest
from pathlib import Path
from unittest import mock

from estudio import conferir, gpu


class Rede:
    """Rede simulada. Cada endereço (começo da URL) devolve (código, corpo) ou levanta OSError."""

    def __init__(self, respostas):
        self.respostas = respostas
        self.chamadas = []

    def __call__(self, url, *args, **kw):
        self.chamadas.append(url)
        for prefixo, resp in self.respostas.items():
            if url.startswith(prefixo):
                if isinstance(resp, Exception):
                    raise resp
                return resp
        raise AssertionError(f"chamada de rede inesperada: {url}")


class TesteConferir(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.tmp = Path(self._tmp.name)
        self.dados = self.tmp / "dados"
        self.dados.mkdir()
        self.toml = self.tmp / "estudio.toml"
        self._antes = os.environ.get("ESTUDIO_CONFIG")
        os.environ["ESTUDIO_CONFIG"] = str(self.toml)
        for v in ("INSTAGRAM_TOKEN", "INSTAGRAM_USER_ID", "TELEGRAM_BOT_TOKEN", "TELEGRAM_CHAT_ID", "MIDIA_SEGREDO"):
            os.environ.pop(v, None)
        self.env = self.dados / ".env"

    def tearDown(self):
        if self._antes is None:
            os.environ.pop("ESTUDIO_CONFIG", None)
        else:
            os.environ["ESTUDIO_CONFIG"] = self._antes
        self._tmp.cleanup()

    def escrever(self, extra="", env="INSTAGRAM_TOKEN=tok-abc\nINSTAGRAM_USER_ID=777\nMIDIA_SEGREDO=xx\n", modo_env=0o600,
                 instagram=True, midia="pasta"):
        self.toml.write_text(f'''
[projeto]
nome = "Loja"
perfil = "@loja"
[pastas]
dados = "{self.dados}"
env = "{self.env}"
[instagram]
ativo = {"true" if instagram else "false"}
var_token = "INSTAGRAM_TOKEN"
var_user_id = "INSTAGRAM_USER_ID"
api_versao = "v21.0"
[midia]
modo = "{midia}"
[midia.pasta]
dir = "{self.dados / 'midia-publica'}"
url_base = "https://estudio.loja.test/midia"
var_segredo = "MIDIA_SEGREDO"
[carrossel]
chromium = ""
{extra}
''', encoding="utf-8")
        if env is not None:
            self.env.write_text(env, encoding="utf-8")
            os.chmod(self.env, modo_env)

    def rodar(self, *args, rede=None, chromium=("/bin/chromium", ""), ffmpeg="/usr/bin/ffmpeg"):
        rede = rede or Rede({})
        saida = io.StringIO()
        with mock.patch.object(conferir, "http_get", rede), mock.patch.object(conferir, "http_post", rede), \
                mock.patch.object(conferir, "achar_chromium", return_value=chromium), \
                mock.patch("shutil.which", return_value=ffmpeg), \
                contextlib.redirect_stdout(saida):
            codigo = conferir.main(list(args))
        linhas = {}
        for ln in saida.getvalue().splitlines():
            partes = ln.split(None, 2)
            if len(partes) >= 2 and partes[0] in ("OK", "FALTA", "ERRO"):
                # o nome do item pode ter duas palavras, então guardamos a linha inteira
                linhas[ln[6:20].strip()] = (partes[0], ln)
        return codigo, linhas, saida.getvalue()

    def test_sem_config_diz_falta(self):
        codigo, linhas, _ = self.rodar()
        self.assertEqual(linhas["Configuração"][0], "FALTA")
        self.assertEqual(codigo, 0)

    def test_permissao_do_env_errada_e_erro(self):
        self.escrever(modo_env=0o644, instagram=False)
        codigo, linhas, _ = self.rodar()
        self.assertEqual(linhas["Segredos"][0], "ERRO")
        self.assertIn("chmod 600", linhas["Segredos"][1])
        self.assertEqual(codigo, 1)

    def test_env_ausente_e_falta(self):
        self.escrever(env=None, instagram=False)
        _, linhas, _ = self.rodar()
        self.assertEqual(linhas["Segredos"][0], "FALTA")

    def test_instagram_ok_mostra_o_arroba(self):
        self.escrever()
        rede = Rede({"https://graph.instagram.com/": (200, json.dumps({"user_id": "777", "username": "loja"}))})
        _, linhas, _ = self.rodar(rede=rede)
        self.assertEqual(linhas["Instagram"][0], "OK")
        self.assertIn("@loja", linhas["Instagram"][1])
        self.assertIn("access_token=tok-abc", rede.chamadas[0])

    def test_instagram_token_recusado_e_erro_sem_vazar_token(self):
        self.escrever()
        rede = Rede({"https://graph.instagram.com/": (400, json.dumps({"error": {"message": "Invalid OAuth access token tok-abc"}}))})
        codigo, linhas, saida = self.rodar(rede=rede)
        self.assertEqual(linhas["Instagram"][0], "ERRO")
        self.assertNotIn("tok-abc", saida)
        self.assertEqual(codigo, 1)

    def test_instagram_sem_token_e_falta(self):
        self.escrever(env="MIDIA_SEGREDO=xx\n")
        _, linhas, _ = self.rodar()
        self.assertEqual(linhas["Instagram"][0], "FALTA")
        self.assertIn("INSTAGRAM_TOKEN", linhas["Instagram"][1])

    def test_instagram_conta_diferente_e_erro(self):
        self.escrever()
        rede = Rede({"https://graph.instagram.com/": (200, json.dumps({"user_id": "777", "username": "outraconta"}))})
        _, linhas, _ = self.rodar(rede=rede)
        self.assertEqual(linhas["Instagram"][0], "ERRO")
        self.assertIn("@outraconta", linhas["Instagram"][1])

    def test_instagram_sem_internet_e_erro(self):
        self.escrever()
        _, linhas, _ = self.rodar(rede=Rede({"https://graph.instagram.com/": OSError("timed out")}))
        self.assertEqual(linhas["Instagram"][0], "ERRO")

    def test_ffmpeg_e_chromium_ausentes_sao_falta(self):
        self.escrever(instagram=False)
        _, linhas, _ = self.rodar(chromium=(None, "chromium"), ffmpeg=None)
        self.assertEqual(linhas["ffmpeg"][0], "FALTA")
        self.assertEqual(linhas["Chromium"][0], "FALTA")
        self.assertIn("playwright install chromium", linhas["Chromium"][1])

    def test_youtube_faltando_arquivos(self):
        self.escrever(f'[youtube]\nativo = true\narquivo_cliente = "{self.dados}/c.json"\narquivo_token = "{self.dados}/t.json"\n',
                      instagram=False)
        _, linhas, _ = self.rodar()
        self.assertEqual(linhas["YouTube"][0], "FALTA")
        (self.dados / "c.json").write_text(json.dumps({"installed": {"client_id": "i", "client_secret": "s"}}))
        _, linhas, _ = self.rodar()
        self.assertEqual(linhas["YouTube"][0], "FALTA")
        self.assertIn("login", linhas["YouTube"][1])

    def _youtube(self, resp_token, resp_canal=(200, json.dumps({"items": [{"snippet": {"title": "Canal da Loja"}}]}))):
        self.escrever(f'[youtube]\nativo = true\narquivo_cliente = "{self.dados}/c.json"\narquivo_token = "{self.dados}/t.json"\n',
                      instagram=False)
        (self.dados / "c.json").write_text(json.dumps({"installed": {"client_id": "i", "client_secret": "s"}}))
        (self.dados / "t.json").write_text(json.dumps({"refresh_token": "r"}))
        rede = Rede({"https://oauth2.googleapis.com/": resp_token, "https://www.googleapis.com/youtube/": resp_canal})
        return self.rodar(rede=rede)

    def test_youtube_renovavel_ok(self):
        _, linhas, _ = self._youtube((200, json.dumps({"access_token": "a"})))
        self.assertEqual(linhas["YouTube"][0], "OK")
        self.assertIn("Canal da Loja", linhas["YouTube"][1])

    def test_youtube_token_revogado_e_erro(self):
        codigo, linhas, _ = self._youtube((400, json.dumps({"error": "invalid_grant"})))
        self.assertEqual(linhas["YouTube"][0], "ERRO")
        self.assertEqual(codigo, 1)

    def test_telegram_getme_e_envio(self):
        extra = '[avisos]\nmodo = "telegram"\nvar_token = "TELEGRAM_BOT_TOKEN"\nvar_chat = "TELEGRAM_CHAT_ID"\n'
        self.escrever(extra, env="TELEGRAM_BOT_TOKEN=tg-tok\nTELEGRAM_CHAT_ID=55\nMIDIA_SEGREDO=x\n", instagram=False)
        rede = Rede({"https://api.telegram.org/bottg-tok/getMe": (200, json.dumps({"ok": True, "result": {"username": "meubot"}})),
                     "https://api.telegram.org/bottg-tok/sendMessage": (200, json.dumps({"ok": True}))})
        _, linhas, _ = self.rodar(rede=rede)
        self.assertEqual(linhas["Telegram"][0], "OK")
        self.assertFalse(any("sendMessage" in c for c in rede.chamadas))
        rede.chamadas.clear()
        _, linhas, _ = self.rodar("--enviar-aviso", rede=rede)
        self.assertTrue(any("sendMessage" in c for c in rede.chamadas))
        self.assertIn("enviada", linhas["Telegram"][1])

    def test_telegram_token_ruim_e_erro_sem_vazar(self):
        extra = '[avisos]\nmodo = "telegram"\nvar_token = "TELEGRAM_BOT_TOKEN"\nvar_chat = "TELEGRAM_CHAT_ID"\n'
        self.escrever(extra, env="TELEGRAM_BOT_TOKEN=tg-tok\nTELEGRAM_CHAT_ID=55\nMIDIA_SEGREDO=x\n", instagram=False)
        rede = Rede({"https://api.telegram.org/": (401, json.dumps({"ok": False}))})
        _, linhas, saida = self.rodar(rede=rede)
        self.assertEqual(linhas["Telegram"][0], "ERRO")
        self.assertNotIn("tg-tok", saida)

    def _midia_falsa(self, url="https://estudio.loja.test/midia/a.txt"):
        removidos = []
        mod = types.ModuleType("estudio.midia")
        mod.publicar = lambda arquivo: url
        mod.remover = lambda ref: removidos.append(ref)
        patcher = mock.patch.object(conferir, "_importar_midia", return_value=mod)
        patcher.start()
        self.addCleanup(patcher.stop)
        return removidos

    def test_midia_ok_e_remove_o_arquivo_de_teste(self):
        self.escrever(instagram=False)
        removidos = self._midia_falsa()
        rede = Rede({"https://estudio.loja.test/": (200, "conferência")})
        _, linhas, _ = self.rodar(rede=rede)
        self.assertEqual(linhas["Mídia pública"][0], "OK")
        self.assertEqual(removidos, ["https://estudio.loja.test/midia/a.txt"])

    def test_midia_de_teste_e_um_jpg_valido(self):
        self.escrever(instagram=False)
        recebido = {}
        mod = types.ModuleType("estudio.midia")

        def publicar(arquivo):
            recebido["nome"] = Path(arquivo).name
            recebido["bytes"] = Path(arquivo).read_bytes()
            return "https://estudio.loja.test/midia/a.jpg"
        mod.publicar = publicar
        mod.remover = lambda ref: None
        with mock.patch.object(conferir, "_importar_midia", return_value=mod):
            _, linhas, _ = self.rodar(rede=Rede({"https://estudio.loja.test/": (200, "ok")}))
        self.assertEqual(linhas["Mídia pública"][0], "OK")
        self.assertTrue(recebido["nome"].endswith(".jpg"))
        self.assertTrue(recebido["bytes"].startswith(b"\xff\xd8\xff") and recebido["bytes"].endswith(b"\xff\xd9"))
        self.assertLess(len(recebido["bytes"]), 2000)

    def test_midia_link_que_nao_abre_e_erro(self):
        self.escrever(instagram=False)
        self._midia_falsa()
        _, linhas, _ = self.rodar(rede=Rede({"https://estudio.loja.test/": (404, "")}))
        self.assertEqual(linhas["Mídia pública"][0], "ERRO")
        self.assertIn("404", linhas["Mídia pública"][1])

    def test_midia_sem_modulo_e_falta(self):
        self.escrever(instagram=False)
        with mock.patch.object(conferir, "_importar_midia", return_value=None):
            _, linhas, _ = self.rodar()
        self.assertEqual(linhas["Mídia pública"][0], "FALTA")

    def test_midia_com_dominio_de_exemplo_e_falta(self):
        self.escrever(instagram=False)
        self.toml.write_text(self.toml.read_text().replace("estudio.loja.test", "estudio.exemplo.com"))
        _, linhas, _ = self.rodar()
        self.assertEqual(linhas["Mídia pública"][0], "FALTA")

    def test_gpu_ssh_falha_e_erro(self):
        self.escrever('[gpu]\nativo = true\nhost_ssh = "u@10.0.0.9"\nsistema = "linux"\npasta = "x"\n', instagram=False)
        with mock.patch.object(gpu, "executar_ssh", return_value=(255, "", "Permission denied (publickey)")):
            codigo, linhas, _ = self.rodar()
        self.assertEqual(linhas["GPU"][0], "ERRO")
        self.assertIn("GPU-SSH.md", linhas["GPU"][1])
        self.assertEqual(codigo, 1)

    def test_gpu_ok_com_nvenc(self):
        self.escrever('[gpu]\nativo = true\nhost_ssh = "u@10.0.0.9"\nsistema = "linux"\npasta = "x"\n', instagram=False)

        def falso(host, comando, timeout=20):
            if "nvidia-smi" in comando:
                return 0, "NVIDIA GeForce RTX 4060 Ti, 16380 MiB\n", ""
            return 0, " V....D h264_nvenc           NVIDIA NVENC H.264 encoder\n V....D hevc_nvenc  NVENC HEVC\n V..... libx264  x\n", ""
        with mock.patch.object(gpu, "executar_ssh", falso):
            _, linhas, _ = self.rodar()
        self.assertEqual(linhas["GPU"][0], "OK")
        self.assertIn("h264_nvenc", linhas["GPU"][1])
        self.assertIn("4060", linhas["GPU"][1])

    def test_gpu_sem_nvenc_e_erro_e_sem_ffmpeg_e_falta(self):
        self.escrever('[gpu]\nativo = true\nhost_ssh = "u@10.0.0.9"\n', instagram=False)

        def sem_nvenc(host, comando, timeout=20):
            return (0, "RTX 3050, 6144 MiB\n", "") if "nvidia-smi" in comando else (0, " V..... libx264 x\n", "")

        def sem_ffmpeg(host, comando, timeout=20):
            return (0, "RTX 3050, 6144 MiB\n", "") if "nvidia-smi" in comando else (1, "", "ffmpeg: not found")
        with mock.patch.object(gpu, "executar_ssh", sem_nvenc):
            self.assertEqual(self.rodar()[1]["GPU"][0], "ERRO")
        with mock.patch.object(gpu, "executar_ssh", sem_ffmpeg):
            self.assertEqual(self.rodar()[1]["GPU"][0], "FALTA")

    def test_gpu_desligada_nao_chama_ssh(self):
        self.escrever('[gpu]\nativo = false\n', instagram=False)
        with mock.patch.object(gpu, "executar_ssh", side_effect=AssertionError("não devia chamar")):
            _, linhas, _ = self.rodar()
        self.assertEqual(linhas["GPU"][0], "OK")

    def test_tudo_certo_sai_com_zero(self):
        self.escrever()
        self._midia_falsa()
        rede = Rede({"https://graph.instagram.com/": (200, json.dumps({"user_id": "777", "username": "loja"})),
                     "https://estudio.loja.test/": (200, "ok")})
        codigo, linhas, saida = self.rodar(rede=rede)
        self.assertEqual(codigo, 0, saida)
        self.assertIn("0 com erro", saida)


if __name__ == "__main__":
    unittest.main()
