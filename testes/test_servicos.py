"""Serviços novos da tela Conexões, máquina com GPU e primeiro acesso, do lado do motor.

Nada aqui toca a rede nem o ssh de verdade. As chaves são todas falsas e as pastas são temporárias.
"""
import json
import os
import re
import shutil
import subprocess
import tomllib
import unittest
from pathlib import Path
from unittest import mock

from base import BaseTeste
from estudio import conferir, config, gpu

RAIZ = Path(__file__).resolve().parent.parent
FALSAS = {"PEXELS_API_KEY": "chave-falsa-pexels-0001", "HEYGEN_API_KEY": "chave-falsa-heygen-0002"}
HOSTS_BONS = ["maquina-gpu", "usuario@192.168.0.20", "ana@estudio.exemplo.com", "gpu_1"]
HOSTS_RUINS = ["a b", "a;b", "a`b`", "$(id)", "a$b", "-oProxyCommand=x", "-v", "u@-host", "a|b", "a\nb", "", "@host", "a&b", "a'b"]


def _node_ok() -> bool:
    return bool(shutil.which("node")) and (RAIZ / "painel" / "node_modules" / "smol-toml").is_dir()


def _segredos(texto: str) -> None:
    """Grava o arquivo de segredos do teste (pasta temporária)."""
    config.caminho_env().write_text(texto, encoding="utf-8")


class TesteServicosNode(unittest.TestCase):
    @unittest.skipUnless(_node_ok(), "sem node ou sem npm install no painel")
    def test_testes_do_node(self):
        r = subprocess.run(["node", "--experimental-strip-types", "--no-warnings", "--test", "testes/painel_servicos.test.mjs"],
                           cwd=RAIZ, capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stdout[-3000:] + r.stderr[-1000:])
        self.assertIn("fail 0", r.stdout)

    @unittest.skipUnless(_node_ok(), "sem node ou sem npm install no painel")
    def test_motor_e_painel_concordam_sobre_o_host_ssh(self):
        todos = HOSTS_BONS + HOSTS_RUINS + ["x" * 200, "a" * 32 + "@h", "a" * 33 + "@h"]
        codigo = "import('./painel/src/lib/gpu.ts').then(m => console.log(JSON.stringify(JSON.parse(process.argv[1]).map(h => m.hostSshValido(h)))))"
        r = subprocess.run(["node", "--experimental-strip-types", "--no-warnings", "-e", codigo, json.dumps(todos)],
                           cwd=RAIZ, capture_output=True, text=True)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(json.loads(r.stdout), [config.host_ssh_valido(h) for h in todos])


class TesteHostSsh(unittest.TestCase):
    def test_aceita_apelido_e_usuario_arroba_host(self):
        for h in HOSTS_BONS:
            self.assertTrue(config.host_ssh_valido(h), h)

    def test_recusa_espaco_ponto_e_virgula_crase_cifrao_e_hifen_inicial(self):
        for h in HOSTS_RUINS:
            self.assertFalse(config.host_ssh_valido(h), repr(h))

    def test_o_teste_da_gpu_nao_roda_ssh_com_host_perigoso(self):
        for h in ("-oProxyCommand=touch x", "a;b", "$(id)"):
            with mock.patch.object(gpu, "executar_ssh") as ssh:
                estado, texto = gpu.verificar({"ativo": True, "host_ssh": h})
            self.assertEqual(estado, gpu.ERRO)
            self.assertIn("host_ssh inválido", texto)
            ssh.assert_not_called()

    def test_o_motor_junta_o_ssh_depois_de_dois_hifens_e_com_batchmode(self):
        with mock.patch.object(gpu.subprocess, "run") as run:
            run.return_value = mock.Mock(returncode=0, stdout="", stderr="")
            gpu.executar_ssh("u@10.0.0.9", "nvidia-smi")
        cmd = run.call_args[0][0]
        self.assertIn("BatchMode=yes", cmd)
        for o in ("ForwardAgent=no", "ForwardX11=no", "ClearAllForwardings=yes", "PermitLocalCommand=no"):
            self.assertIn(o, cmd)
        self.assertEqual(cmd[cmd.index("--") + 1], "u@10.0.0.9")
        self.assertNotIn("shell", run.call_args[1])


    def test_ssh_ausente_e_127_remoto_sao_coisas_diferentes(self):
        with mock.patch.object(gpu.subprocess, "run", side_effect=FileNotFoundError):
            self.assertEqual(gpu.executar_ssh("u@10.0.0.9", "x"), (None, "", ""))
        cfg = {"ativo": True, "host_ssh": "u@10.0.0.9"}
        with mock.patch.object(gpu, "executar_ssh", return_value=(None, "", "")):
            self.assertIn("instale o cliente ssh", gpu.verificar(cfg)[1])
        with mock.patch.object(gpu, "executar_ssh", return_value=(127, "", "bash: nvidia-smi: command not found")):
            self.assertIn("nvidia-smi não existe na máquina de lá", gpu.verificar(cfg)[1])

    def test_erro_cru_do_ssh_nao_vai_para_a_mensagem(self):
        cfg = {"ativo": True, "host_ssh": "u@10.0.0.9"}
        casos = [
            ("ssh: Could not resolve hostname maquina", "não achei a máquina"),
            ("Permission denied (publickey).", "recusou a chave"),
            ("tempo esgotado", "tempo esgotou"),
            ("coisa estranha SEGREDO-123", "outro erro"),
        ]
        for erro, frase in casos:
            with mock.patch.object(gpu, "executar_ssh", return_value=(255, "", erro)):
                texto = gpu.verificar(cfg)[1]
            self.assertIn(frase, texto)
            for cru in ("SEGREDO-123", "hostname maquina", "publickey"):
                self.assertNotIn(cru, texto)


class TesteGpuPreferencias(BaseTeste):
    def acrescentar_toml(self, extra):
        arq = self.dados / "estudio.toml"
        arq.write_text(arq.read_text(encoding="utf-8") + "\n" + extra, encoding="utf-8")
        config.carregar(recarregar=True)

    def prefs(self, dados):
        (self.dados / "conexoes.json").write_text(json.dumps(dados), encoding="utf-8")
        return config.secao("gpu")

    def test_conexoes_json_vence_o_toml(self):
        self.acrescentar_toml('[gpu]\nativo = false\nhost_ssh = "antigo@10.0.0.1"\nsistema = "linux"\npasta = "x"\n')
        self.assertEqual(config.secao("gpu")["host_ssh"], "antigo@10.0.0.1")
        g = self.prefs({"gpu": {"ativo": True, "host_ssh": "novo@10.0.0.2", "sistema": "windows", "pasta": "C:/Estudio"}})
        self.assertEqual(g, {"ativo": True, "host_ssh": "novo@10.0.0.2", "sistema": "windows", "pasta": "C:/Estudio"})

    def test_valor_perigoso_no_conexoes_json_e_ignorado(self):
        self.acrescentar_toml('[gpu]\nativo = true\nhost_ssh = "antigo@10.0.0.1"\nsistema = "linux"\n')
        g = self.prefs({"gpu": {"host_ssh": "a;b", "sistema": "mac", "pasta": "$(x)", "ativo": "sim"}})
        self.assertEqual(g, {"ativo": True, "host_ssh": "antigo@10.0.0.1", "sistema": "linux"})

    def test_texto_vazio_apaga_o_host_do_toml(self):
        self.acrescentar_toml('[gpu]\nativo = true\nhost_ssh = "antigo@10.0.0.1"\n')
        g = self.prefs({"gpu": {"ativo": False, "host_ssh": ""}})
        self.assertEqual((g["ativo"], g["host_ssh"]), (False, ""))

    @unittest.skipUnless(_node_ok(), "sem node")
    def test_painel_e_motor_leem_o_mesmo_gpu(self):
        self.acrescentar_toml('[gpu]\nativo = false\nhost_ssh = "antigo@10.0.0.1"\nsistema = "linux"\n')
        dados = {"gpu": {"ativo": True, "host_ssh": "novo@10.0.0.2", "sistema": "windows", "pasta": "C:/E"}}
        (self.dados / "conexoes.json").write_text(json.dumps(dados), encoding="utf-8")
        r = subprocess.run(["node", "--experimental-strip-types", "--no-warnings", "-e",
                            "import('./painel/src/lib/config.ts').then(m => console.log(JSON.stringify(m.config().gpu)))"],
                           cwd=RAIZ, capture_output=True, text=True, env={**os.environ, "ESTUDIO_CONFIG": str(self.dados / "estudio.toml")})
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(json.loads(r.stdout), config.secao("gpu"))

    def test_temperatura_aparece_no_teste(self):
        def falso(host, comando, timeout=20):
            if "nvidia-smi" in comando:
                return 0, "NVIDIA GeForce RTX 3050, 6144 MiB, 47\n", ""
            return 0, " V....D h264_nvenc NVIDIA NVENC\n", ""
        with mock.patch.object(gpu, "executar_ssh", falso):
            estado, texto = gpu.verificar({"ativo": True, "host_ssh": "u@10.0.0.9"})
        self.assertEqual(estado, gpu.OK)
        self.assertIn("47 °C", texto)
        self.assertIn("h264_nvenc", texto)


class TesteConferirServicos(BaseTeste):
    def test_uma_linha_por_servico_com_chave_e_nenhuma_para_os_outros(self):
        _segredos("".join(f"{k}={v}\n" for k, v in FALSAS.items()))
        itens = conferir.verif_servicos(config.carregar(recarregar=True))
        self.assertEqual([i[1] for i in itens], ["Pexels", "HeyGen"])
        self.assertTrue(all(i[0] == conferir.OK for i in itens))
        self.assertIn("tela Imagens", itens[0][2])
        self.assertIn("próxima versão", itens[1][2])
        # a chave nunca aparece na linha
        self.assertFalse(any(v in i[2] for i in itens for v in FALSAS.values()))

    def test_nao_chama_a_rede(self):
        _segredos("FIRECRAWL_API_KEY=chave-falsa-firecrawl\n")
        with mock.patch("socket.socket", side_effect=AssertionError("rede")), mock.patch("urllib.request.urlopen", side_effect=AssertionError("rede")):
            itens = conferir.verif_servicos(config.carregar(recarregar=True))
        self.assertEqual([i[1] for i in itens], ["Firecrawl"])

    def test_variavel_trocada_no_toml_vale(self):
        arq = self.dados / "estudio.toml"
        arq.write_text(arq.read_text(encoding="utf-8") + '\n[elevenlabs]\nvar_chave = "MINHA_VOZ"\n', encoding="utf-8")
        _segredos("MINHA_VOZ=chave-falsa-voz-1234\n")
        config.carregar(recarregar=True)
        self.assertEqual(config.var_servico("elevenlabs"), "MINHA_VOZ")
        self.assertEqual([i[1] for i in conferir.verif_servicos(config.carregar())], ["ElevenLabs"])
        self.assertEqual(config.var_servico("heygen"), "HEYGEN_API_KEY")

    def test_sem_chave_nenhuma_nao_acrescenta_linha(self):
        _segredos("")
        self.assertEqual(conferir.verif_servicos(config.carregar(recarregar=True)), [])


class TesteArquivosEDocs(unittest.TestCase):
    def test_exemplo_do_toml_continua_valido_e_traz_as_secoes_novas_comentadas(self):
        texto = (RAIZ / "estudio.exemplo.toml").read_text(encoding="utf-8")
        tomllib.loads(texto)
        for nome, var in [("pexels", "PEXELS_API_KEY"), ("pixabay", "PIXABAY_API_KEY"), ("unsplash", "UNSPLASH_ACCESS_KEY"),
                          ("firecrawl", "FIRECRAWL_API_KEY"), ("elevenlabs", "ELEVENLABS_API_KEY"), ("heygen", "HEYGEN_API_KEY")]:
            self.assertIn(f"# [{nome}]", texto)
            self.assertIn(f'# var_chave = "{var}"', texto)
            self.assertEqual(config.SERVICOS_CHAVE[nome][1], var)
        self.assertNotRegex(texto, r"(?m)^\[(pexels|pixabay|unsplash|firecrawl|elevenlabs|heygen)\]")

    def test_docs_dizem_o_que_ainda_nao_funciona(self):
        conexoes = (RAIZ / "docs" / "CONEXOES.md").read_text(encoding="utf-8")
        for palavra in ("Pexels", "Pixabay", "Unsplash", "Firecrawl", "ElevenLabs", "HeyGen", "GPU", "TikTok", "próxima versão"):
            self.assertIn(palavra, conexoes)
        for arq in ("README.md", "docs/PAINEL.md", "docs/INSTALAR.md", "docs/CONEXOES.md"):
            t = (RAIZ / arq).read_text(encoding="utf-8")
            self.assertNotIn("—", t, arq)
            self.assertIsNone(re.search(r"\b(ecrã|ficheiro|telemóvel|utilizador)\b", t, re.I), arq)

    def test_nenhuma_dependencia_nova(self):
        pacote = json.loads((RAIZ / "painel" / "package.json").read_text(encoding="utf-8"))
        self.assertEqual(sorted(pacote["dependencies"]), ["@tailwindcss/postcss", "next", "react", "react-dom", "smol-toml", "tailwindcss"])
        self.assertEqual(sorted(pacote["devDependencies"]), ["@types/node", "@types/react", "@types/react-dom", "typescript"])


if __name__ == "__main__":
    unittest.main()
