"""Teste do computador com placa NVIDIA.

Nesta versão o Estúdio só testa e informa. Ele entra por ssh (sem pedir senha), pergunta o nome da placa e a
memória, e confere se o ffmpeg de lá sabe usar o NVENC, que é o codificador de vídeo da placa.
Para criar a chave ssh, veja docs/GPU-SSH.md.

Uso
  python3 -m estudio gpu testar
"""
import argparse
import subprocess
import sys

from . import config

OK, FALTA, ERRO = "OK", "FALTA", "ERRO"

CONSULTA_PLACA = "nvidia-smi --query-gpu=name,memory.total,temperature.gpu --format=csv,noheader"
CONSULTA_FFMPEG = "ffmpeg -hide_banner -encoders"


def executar_ssh(host, comando, timeout=20):
    """Roda um comando no outro computador. Devolve (código, saída, erro). Código 255 é falha de conexão,
    127 é comando que não existe na máquina remota e None é o programa ssh que não existe neste computador."""
    cmd = ["ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=8", "-o", "StrictHostKeyChecking=accept-new",
           "-o", "ForwardAgent=no", "-o", "ForwardX11=no", "-o", "ClearAllForwardings=yes", "-o", "PermitLocalCommand=no",
           "--", host, comando]
    try:
        p = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
    except subprocess.TimeoutExpired:
        return 255, "", "tempo esgotado"
    except FileNotFoundError:
        return None, "", ""
    return p.returncode, p.stdout, p.stderr


def frase_falha_ssh(erro):
    """Traduz o que o ssh reclamou numa frase fixa. O texto cru do ssh nunca vai para a tela."""
    e = (erro or "").lower()
    if any(t in e for t in ("tempo esgotado", "timed out", "timeout")):
        return "o tempo esgotou, a máquina não respondeu a tempo"
    if any(t in e for t in ("could not resolve", "name or service not known", "no route to host", "network is unreachable",
                            "connection refused", "connection closed", "nodename nor servname")):
        return "não achei a máquina, confira o endereço e se ela está ligada e na mesma rede"
    if any(t in e for t in ("permission denied", "publickey", "host key verification", "authentication")):
        return "a máquina recusou a chave de acesso"
    return "houve outro erro na conexão"


def verificar(cfg=None):
    """Devolve (estado, texto). cfg é a seção [gpu]; sem ela, lê do estudio.toml."""
    cfg = config.secao("gpu") if cfg is None else cfg
    if not cfg.get("ativo"):
        return OK, "desligado no estudio.toml (ativo = false), nada a testar"
    host = str(cfg.get("host_ssh", "")).strip()
    if not host:
        return FALTA, "preencha host_ssh na seção [gpu] do estudio.toml, no formato usuario@endereco"
    if not config.host_ssh_valido(host):
        return ERRO, "host_ssh inválido. Use um apelido do arquivo de configuração do ssh ou usuario@endereco, sem espaços, sem símbolos e sem hífen no começo"

    cod, saida, erro = executar_ssh(host, CONSULTA_PLACA)
    if cod is None:
        return ERRO, "instale o cliente ssh nesta máquina (no Linux, 'sudo apt install openssh-client')"
    if cod == 255:
        return ERRO, f"não consegui entrar por ssh em {host} ({frase_falha_ssh(erro)}). Siga docs/GPU-SSH.md"
    if cod == 127:
        return ERRO, "entrei, mas o nvidia-smi não existe na máquina de lá. Instale o driver NVIDIA nela"
    if cod != 0 or not saida.strip():
        return ERRO, "entrei, mas o nvidia-smi não respondeu. Instale ou atualize o driver NVIDIA no outro computador"
    partes = [p.strip() for p in saida.strip().splitlines()[0].split(",")]
    placa = partes[0]
    memoria = partes[1] if len(partes) > 1 else "memória desconhecida"
    temperatura = f", {partes[2]} °C" if len(partes) > 2 and partes[2].isdigit() else ""

    cod, saida, erro = executar_ssh(host, CONSULTA_FFMPEG)
    if cod != 0 and not saida.strip():
        return FALTA, f"placa {placa} ({memoria}) achada, mas não achei o ffmpeg lá. Instale o ffmpeg e deixe-o no PATH"
    nvenc = sorted({ln.split()[1] for ln in saida.splitlines() if "nvenc" in ln.lower() and len(ln.split()) > 1})
    if not nvenc:
        return ERRO, f"placa {placa} ({memoria}) achada, mas o ffmpeg de lá não tem NVENC. Instale uma versão completa do ffmpeg"
    return OK, f"placa {placa} ({memoria}){temperatura}, codificadores {', '.join(nvenc)}"


def testar(args=None):
    estado, texto = verificar()
    print(f"{estado:<5} GPU  {texto}")
    return 1 if estado == ERRO else 0


def registrar(sub):
    p = sub.add_parser("gpu", help="Testa o computador com placa NVIDIA")
    s = p.add_subparsers(dest="gpu_comando", required=True)
    t = s.add_parser("testar", help="Entra por ssh e confere a placa e o NVENC")
    t.set_defaults(func=testar)
    return p


def main(argv=None):
    p = argparse.ArgumentParser(prog="estudio gpu")
    s = p.add_subparsers(dest="gpu_comando", required=True)
    s.add_parser("testar").set_defaults(func=testar)
    a = p.parse_args(argv)
    return a.func(a)


if __name__ == "__main__":
    sys.exit(main())
