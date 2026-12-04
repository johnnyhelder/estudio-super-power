// Regras e sugestões da grade. Sem acesso a arquivo, para servir ao servidor e ao navegador.
// As regras são as mesmas de motor/estudio/grade.py.

export type Vaga = { hora: string; rotulo: string; dias: number[] };

export const MAX_VAGAS = 12;
export const TODOS_OS_DIAS: number[] = [1, 2, 3, 4, 5, 6, 7];
export const DIAS_CURTOS: string[] = ["seg", "ter", "qua", "qui", "sex", "sáb", "dom"];

export const SUGESTOES: { nome: string; frase: string }[] = [
  { nome: "Alcance", frase: "Assunto do momento, para gente nova chegar." },
  { nome: "Quem sou", frase: "Bastidores e a sua história." },
  { nome: "O que faço", frase: "Seu trabalho e os resultados." },
  { nome: "O que vendo", frase: "A sua oferta, sem rodeio." },
  { nome: "Dica rápida", frase: "Uma ideia útil em poucos segundos." },
  { nome: "Outra", frase: "Você escolhe o nome." },
];

export const HORAS_SUGERIDAS: string[] = ["09:00", "12:30", "18:30", "21:00"];

export const MODELOS: { titulo: string; vagas: Vaga[] }[] = [
  { titulo: "1 por dia", vagas: [{ hora: "12:30", rotulo: "Alcance", dias: TODOS_OS_DIAS }] },
  {
    titulo: "2 por dia",
    vagas: [
      { hora: "09:00", rotulo: "Alcance", dias: TODOS_OS_DIAS },
      { hora: "18:30", rotulo: "O que vendo", dias: TODOS_OS_DIAS },
    ],
  },
  {
    titulo: "3 por dia",
    vagas: [
      { hora: "09:00", rotulo: "Alcance", dias: TODOS_OS_DIAS },
      { hora: "12:30", rotulo: "Quem sou", dias: TODOS_OS_DIAS },
      { hora: "18:30", rotulo: "O que vendo", dias: TODOS_OS_DIAS },
    ],
  },
];

export function ordenar(vagas: Vaga[]): Vaga[] {
  return [...vagas].sort((a, b) => a.hora.localeCompare(b.hora));
}

/** Confere a lista inteira. Devolve a lista limpa e em ordem de hora, ou uma mensagem curta de erro. */
export function validarVagas(entrada: unknown): { vagas: Vaga[] } | { erro: string } {
  if (!Array.isArray(entrada)) return { erro: "A grade precisa ser uma lista de vagas." };
  if (entrada.length > MAX_VAGAS) return { erro: `A grade aceita no máximo ${MAX_VAGAS} vagas.` };
  const limpas: Vaga[] = [];
  for (const v of entrada as Record<string, unknown>[]) {
    if (!v || typeof v !== "object") return { erro: "Cada vaga precisa ter hora, nome e dias." };
    const m = /^([0-9]{1,2}):([0-9]{2})$/.exec(String(v.hora ?? "").trim());
    if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return { erro: "Use uma hora no formato 09:00." };
    const hora = `${m[1].padStart(2, "0")}:${m[2]}`;
    if (typeof v.rotulo !== "string") return { erro: "O nome da vaga precisa ser um texto." };
    const rotulo = v.rotulo.trim();
    const tamanho = [...rotulo].length; // pontos de código, como no Python
    if (tamanho < 1 || tamanho > 40) return { erro: "O nome da vaga precisa ter de 1 a 40 caracteres." };
    if (/[\u0000-\u001f\u007f-\u009f]/.test(rotulo)) return { erro: "O nome da vaga não pode ter caracteres de controle." };
    const bruto = v.dias;
    if (!Array.isArray(bruto) || !bruto.every((d) => typeof d === "number" && Number.isInteger(d) && d >= 1 && d <= 7)) {
      return { erro: "Os dias vão de 1 (segunda) a 7 (domingo)." };
    }
    const dias = [...new Set(bruto as number[])].sort((a, b) => a - b);
    if (!dias.length) return { erro: `Marque pelo menos um dia na vaga das ${hora}.` };
    if (limpas.some((o) => o.hora === hora && o.dias.some((d) => dias.includes(d)))) {
      return { erro: `Já existe uma vaga às ${hora} em um dos mesmos dias. Mude a hora ou os dias.` };
    }
    limpas.push({ hora, rotulo, dias });
  }
  return { vagas: ordenar(limpas) };
}

/** Hora sugerida que ainda não está em uso. Depois das quatro sugeridas, a próxima hora cheia livre. */
export function proximaHora(usadas: string[]): string {
  const livre = HORAS_SUGERIDAS.find((h) => !usadas.includes(h));
  if (livre) return livre;
  for (let h = 8; h < 24; h++) {
    const hora = `${String(h).padStart(2, "0")}:00`;
    if (!usadas.includes(hora)) return hora;
  }
  return "07:00";
}
