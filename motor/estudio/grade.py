"""Grade do dia: as vagas de publicação (hora, nome e dias da semana).

Há duas fontes e uma regra só.
  grade.json na pasta de dados   gravado pela tela Grade do painel
  [[grade.vaga]] no estudio.toml  gravado pelo instalador

Se o grade.json existe e é válido, vale ele. Senão vale o estudio.toml.
As regras de validação são as mesmas do painel (painel/src/lib/grade.ts).
"""
import json
import re
import unicodedata
from pathlib import Path

from . import config

MAX_VAGAS = 12
HORA = re.compile(r"^([0-9]{1,2}):([0-9]{2})$")
TODOS_OS_DIAS = [1, 2, 3, 4, 5, 6, 7]

# Nomes sugeridos, com uma frase curta de cada um.
SUGESTOES = [
    ("Alcance", "assunto do momento, para gente nova chegar"),
    ("Quem sou", "bastidores e a sua história"),
    ("O que faço", "seu trabalho e os resultados"),
    ("O que vendo", "a sua oferta, sem rodeio"),
    ("Dica rápida", "uma ideia útil em poucos segundos"),
]
HORAS_SUGERIDAS = ["09:00", "12:30", "18:30", "21:00"]

# Modelos de partida, por quantidade de publicações por dia.
MODELOS = {
    1: [("12:30", "Alcance")],
    2: [("09:00", "Alcance"), ("18:30", "O que vendo")],
    3: [("09:00", "Alcance"), ("12:30", "Quem sou"), ("18:30", "O que vendo")],
}


class ErroGrade(Exception):
    pass


def modelo(n):
    """Vagas prontas para n publicações por dia, todos os dias."""
    return [{"hora": h, "rotulo": r, "dias": list(TODOS_OS_DIAS)} for h, r in MODELOS[n]]


def hora_valida(valor):
    m = HORA.match(str(valor).strip())
    if not m or int(m.group(1)) > 23 or int(m.group(2)) > 59:
        raise ErroGrade("Use uma hora no formato 09:00.")
    return f"{int(m.group(1)):02d}:{m.group(2)}"


def validar(vagas):
    """Confere a lista de vagas e devolve uma cópia limpa e em ordem de hora."""
    if not isinstance(vagas, list):
        raise ErroGrade("A grade precisa ser uma lista de vagas.")
    if len(vagas) > MAX_VAGAS:
        raise ErroGrade(f"A grade aceita no máximo {MAX_VAGAS} vagas.")
    limpas = []
    for v in vagas:
        if not isinstance(v, dict):
            raise ErroGrade("Cada vaga precisa ter hora, nome e dias.")
        hora = hora_valida(v.get("hora", ""))
        rotulo = v.get("rotulo")
        if not isinstance(rotulo, str):
            raise ErroGrade("O nome da vaga precisa ser um texto.")
        rotulo = rotulo.strip()
        if not 1 <= len(rotulo) <= 40:
            raise ErroGrade("O nome da vaga precisa ter de 1 a 40 caracteres.")
        if any(unicodedata.category(c) == "Cc" for c in rotulo):
            raise ErroGrade("O nome da vaga não pode ter caracteres de controle.")
        dias = v.get("dias")
        if not isinstance(dias, list) or not all(isinstance(d, int) and not isinstance(d, bool) and 1 <= d <= 7 for d in dias):
            raise ErroGrade("Os dias vão de 1 (segunda) a 7 (domingo).")
        dias = sorted(set(dias))
        if not dias:
            raise ErroGrade(f"Marque pelo menos um dia na vaga das {hora}.")
        for o in limpas:
            if o["hora"] == hora and set(o["dias"]) & set(dias):
                raise ErroGrade(f"Já existe uma vaga às {hora} em um dos mesmos dias. Mude a hora ou os dias.")
        limpas.append({"hora": hora, "rotulo": rotulo, "dias": dias})
    return sorted(limpas, key=lambda v: v["hora"])


def proxima_hora(usadas):
    """Hora sugerida que ainda não está em uso. Depois das sugeridas, a próxima hora cheia livre."""
    for h in HORAS_SUGERIDAS:
        if h not in usadas:
            return h
    for h in range(8, 24):
        hora = f"{h:02d}:00"
        if hora not in usadas:
            return hora
    return "07:00"


def arquivo_grade():
    return config.pasta_dados() / "grade.json"


def _do_json():
    try:
        dados = json.loads(arquivo_grade().read_text(encoding="utf-8"))
        return validar(dados["vagas"])
    except (OSError, ValueError, KeyError, TypeError, ErroGrade):
        return None


def _do_toml():
    out = []
    for v in config.secao("grade").get("vaga", []):
        hora = str(v.get("hora", ""))
        out.append({"hora": hora, "rotulo": str(v.get("rotulo", hora)), "dias": [int(d) for d in v.get("dias", TODOS_OS_DIAS)]})
    return sorted(out, key=lambda v: v["hora"])


def ler_grade():
    """A grade em vigor, em ordem de hora. O grade.json válido vence o estudio.toml."""
    vagas = _do_json()
    return vagas if vagas is not None else _do_toml()
