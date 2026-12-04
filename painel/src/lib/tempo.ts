import { projeto } from "./config";

const DIAS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const MESES_LONGOS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

export type Partes = { ano: number; mes: number; dia: number; hora: number; min: number; dow: number };

const cache = new Map<string, Intl.DateTimeFormat>();
function formatador(fuso: string) {
  let f = cache.get(fuso);
  if (!f) {
    f = new Intl.DateTimeFormat("en-CA", {
      timeZone: fuso, year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    });
    cache.set(fuso, f);
  }
  return f;
}

/** Ano, mês, dia e hora de um instante, vistos no fuso do projeto. dow: 1 segunda até 7 domingo. */
export function partes(instante: Date | string | number): Partes {
  const d = new Date(instante);
  const p: Record<string, number> = {};
  for (const x of formatador(projeto().fuso).formatToParts(d)) if (x.type !== "literal") p[x.type] = Number(x.value);
  const dow = new Date(Date.UTC(p.year, p.month - 1, p.day)).getUTCDay();
  return { ano: p.year, mes: p.month, dia: p.day, hora: p.hour, min: p.minute, dow: dow === 0 ? 7 : dow };
}

const d2 = (n: number) => String(n).padStart(2, "0");

export function chaveDia(p: Partes): string { return `${p.ano}-${d2(p.mes)}-${d2(p.dia)}`; }
export function chaveHora(p: Partes): string { return `${d2(p.hora)}:${d2(p.min)}`; }
export function hoje(): Partes { return partes(Date.now()); }

/** "qua, 4 dez" */
export function diaCurto(p: Partes): string { return `${DIAS[p.dow % 7]}, ${p.dia} ${MESES[p.mes - 1]}`; }
/** "qua, 4 dez, 09:00" */
export function diaHora(instante: string): string { const p = partes(instante); return `${diaCurto(p)}, ${chaveHora(p)}`; }
export function nomeMes(ano: number, mes: number): string { return `${MESES_LONGOS[mes - 1]} de ${ano}`; }
export function nomeDiaSemana(dow: number): string { return DIAS[dow % 7]; }
/** Valor para o campo datetime-local */
export function paraCampo(instante: string): string { const p = partes(instante); return `${chaveDia(p)}T${chaveHora(p)}`; }

/** "há 5 min", "agora há pouco" */
export function haQuanto(instante: string): string {
  const s = Math.max(0, (Date.now() - new Date(instante).getTime()) / 1000);
  if (s < 90) return "agora há pouco";
  if (s < 3600) return `há ${Math.round(s / 60)} min`;
  if (s < 86400) return `há ${Math.round(s / 3600)} h`;
  return `há ${Math.round(s / 86400)} dias`;
}

/** Partes de uma data de calendário (sem hora), com o dia da semana certo. */
export function partesDoDia(ano: number, mes: number, dia: number): Partes {
  const dow = new Date(Date.UTC(ano, mes - 1, dia)).getUTCDay();
  return { ano, mes, dia, hora: 0, min: 0, dow: dow === 0 ? 7 : dow };
}
