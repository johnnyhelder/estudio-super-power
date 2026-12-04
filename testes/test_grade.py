import json

from base import BaseTeste
from estudio import config, grade

TOML_GRADE = """
[[grade.vaga]]
hora = "18:30"
rotulo = "Do toml tarde"
dias = [1, 2, 3, 4, 5]

[[grade.vaga]]
hora = "09:00"
rotulo = "Do toml manhã"
"""


class TesteGrade(BaseTeste):
    def setUp(self):
        super().setUp()
        arq = self.dados / "estudio.toml"
        arq.write_text(arq.read_text(encoding="utf-8") + TOML_GRADE, encoding="utf-8")
        config.carregar(recarregar=True)

    def gravar_json(self, texto):
        (self.dados / "grade.json").write_text(texto, encoding="utf-8")

    def test_sem_json_vale_o_toml_em_ordem_de_hora(self):
        v = grade.ler_grade()
        self.assertEqual([x["hora"] for x in v], ["09:00", "18:30"])
        self.assertEqual(v[0]["dias"], [1, 2, 3, 4, 5, 6, 7])

    def test_json_valido_vence_o_toml(self):
        self.gravar_json(json.dumps({"vagas": [{"hora": "21:00", "rotulo": "Alcance", "dias": [6, 7]}]}))
        self.assertEqual(grade.ler_grade(), [{"hora": "21:00", "rotulo": "Alcance", "dias": [6, 7]}])

    def test_json_com_lista_vazia_vale(self):
        self.gravar_json('{"vagas": []}')
        self.assertEqual(grade.ler_grade(), [])

    def test_json_invalido_cai_no_toml(self):
        casos = ["{não é json", '{"vagas": "x"}', '{"outra": 1}',
                 json.dumps({"vagas": [{"hora": "25:00", "rotulo": "A", "dias": [1]}]}),
                 json.dumps({"vagas": [{"hora": "09:00", "rotulo": "", "dias": [1]}]}),
                 json.dumps({"vagas": [{"hora": "09:00", "rotulo": "A", "dias": []}]}),
                 json.dumps({"vagas": [{"hora": "09:00", "rotulo": "A", "dias": [1]}, {"hora": "09:00", "rotulo": "B", "dias": [1, 2]}]})]
        for c in casos:
            with self.subTest(c=c):
                self.gravar_json(c)
                self.assertEqual([x["rotulo"] for x in grade.ler_grade()], ["Do toml manhã", "Do toml tarde"])

    def test_validar_regras(self):
        com = lambda **k: [dict({"hora": "09:00", "rotulo": "A", "dias": [1]}, **k)]
        with self.assertRaises(grade.ErroGrade):
            grade.validar(com(rotulo="x" * 41))
        with self.assertRaises(grade.ErroGrade):
            grade.validar([{"hora": f"{h:02d}:00", "rotulo": "A", "dias": [1]} for h in range(13)])
        # mesma hora em dias diferentes é permitido
        ok = grade.validar([{"hora": "09:00", "rotulo": "A", "dias": [1]}, {"hora": "09:00", "rotulo": "B", "dias": [2]}])
        self.assertEqual(len(ok), 2)

    def test_hora_so_com_digitos_ascii(self):
        for h in ("٠٩:٠٠", "09:٣0", "０９:００"):
            with self.subTest(h=h):
                with self.assertRaises(grade.ErroGrade):
                    grade.hora_valida(h)
        self.assertEqual(grade.hora_valida("9:05"), "09:05")

    def test_rotulo_precisa_ser_texto_sem_controle(self):
        base = {"hora": "09:00", "dias": [1]}
        for rotulo in (None, 5, ["A"], "a\x00b", "a\x7fb", "a\nb", "a\x85b"):
            with self.subTest(rotulo=rotulo):
                with self.assertRaises(grade.ErroGrade):
                    grade.validar([dict(base, rotulo=rotulo)])
        self.assertEqual(grade.validar([dict(base, rotulo="  Alcance ")])[0]["rotulo"], "Alcance")

    def test_limite_de_40_em_pontos_de_codigo(self):
        base = {"hora": "09:00", "dias": [1]}
        self.assertEqual(len(grade.validar([dict(base, rotulo="😀" * 40)])), 1)
        with self.assertRaises(grade.ErroGrade):
            grade.validar([dict(base, rotulo="😀" * 41)])

    def test_dia_precisa_ser_inteiro_de_1_a_7(self):
        base = {"hora": "09:00", "rotulo": "A"}
        for dias in ([1.0], [True], ["1"], [0], [8], [None]):
            with self.subTest(dias=dias):
                with self.assertRaises(grade.ErroGrade):
                    grade.validar([dict(base, dias=dias)])

    def test_proxima_hora_sempre_livre(self):
        usadas = []
        for _ in range(grade.MAX_VAGAS):
            h = grade.proxima_hora(usadas)
            self.assertNotIn(h, usadas)
            usadas.append(h)
        self.assertEqual(usadas[:4], grade.HORAS_SUGERIDAS)
