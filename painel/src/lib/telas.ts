import type { Peca } from "./dados";

const visiveis = (l: Peca[]) => l.filter((p) => !p.sistema);

/** Peças esperando o ok (ainda não aprovadas, nem reprovadas). */
export const paraAprovar = (l: Peca[]) => visiveis(l).filter((p) => p.situacao === "aguarda");
export const agendadas = (l: Peca[]) => visiveis(l).filter((p) => p.situacao === "aprovada" || p.situacao === "publicando");
export const publicadas = (l: Peca[]) => visiveis(l).filter((p) => p.situacao === "publicada");

export type Aviso = { peca: Peca; tipo: "falha" | "atraso" | "problema" | "capa"; texto: string };

export function avisos(l: Peca[]): Aviso[] {
  const out: Aviso[] = [];
  for (const p of visiveis(l)) {
    if (p.situacao === "falhou") {
      out.push({ peca: p, tipo: "falha", texto: Object.entries(p.falhas).map(([k, v]) => `${k}: ${v}`).join("\n") || "Um passo falhou." });
    } else if (p.situacao === "atrasada") {
      out.push({ peca: p, tipo: "atraso", texto: "A hora passou e a peça não saiu." });
    }
    if (["aguarda", "aprovada", "atrasada"].includes(p.situacao) && p.problemas.length) {
      out.push({ peca: p, tipo: "problema", texto: p.problemas.join("\n") });
    }
    if (p.situacao === "publicada" && p.capa_pendente) {
      out.push({ peca: p, tipo: "capa", texto: "A capa do YouTube ainda está sendo refeita. O vídeo já saiu e não será reenviado." });
    }
  }
  return out;
}

/** Precisa de ação sua agora: esperando ok, atrasada ou falhou. */
export const precisaDeVoce = (l: Peca[]) =>
  visiveis(l).filter((p) => p.situacao === "aguarda" || p.situacao === "atrasada" || p.situacao === "falhou");
