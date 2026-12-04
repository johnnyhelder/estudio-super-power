"""Ponto de entrada: python3 -m estudio <comando>.

Cada módulo da lista abaixo expõe registrar(sub), que acrescenta os próprios comandos.
Módulo da lista que não existe é ignorado. Qualquer outro erro de importação aparece.
"""
import argparse
import importlib
import os
import sys

MODULOS = ["fila", "instagram", "youtube", "token_instagram", "avisos", "carrossel", "instalar", "conferir", "gpu", "acesso"]


def montar() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="python3 -m estudio", description="Estúdio Super Power.")
    sub = parser.add_subparsers(dest="comando", required=True, metavar="comando")
    for nome in MODULOS:
        try:
            modulo = importlib.import_module(f"estudio.{nome}")
            modulo.registrar(sub)
        except ModuleNotFoundError as e:
            if e.name != f"estudio.{nome}":  # faltou outra coisa dentro do módulo: não esconder
                raise
            if os.environ.get("ESTUDIO_DEBUG"):
                print(f"(módulo {nome} ignorado: {e})", file=sys.stderr)
    return parser


def main(argv=None) -> int:
    if sys.version_info < (3, 11):
        sys.exit(f"O Estúdio precisa do Python 3.11 ou mais novo. Esta máquina tem {sys.version_info[0]}.{sys.version_info[1]}.")
    args = montar().parse_args(argv)
    try:
        return args.func(args) or 0
    except KeyboardInterrupt:
        return 130


if __name__ == "__main__":
    sys.exit(main())
