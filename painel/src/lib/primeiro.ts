// Primeiro acesso guiado. As escolhas ficam em conexoes.json, na chave "primeiro_acesso". Sem importar nada do projeto.
import type { Conexoes } from "./preferencias.ts";

export type Escolha = "depois" | "nao";
export type PrimeiroAcesso = { concluido: boolean; escolhas: Record<string, Escolha> };

/** Só o que vale: ids conhecidos de texto simples e as duas escolhas possíveis. */
export function lerPrimeiroAcesso(c: Conexoes, ids: string[]): PrimeiroAcesso {
  const bruto = (c as Record<string, any>).primeiro_acesso;
  const escolhas: Record<string, Escolha> = {};
  const lista = bruto && typeof bruto === "object" && bruto.escolhas && typeof bruto.escolhas === "object" ? bruto.escolhas : {};
  for (const id of ids) {
    const v = lista[id];
    if (v === "depois" || v === "nao") escolhas[id] = v;
  }
  return { concluido: bruto?.concluido === true, escolhas };
}

/**
 * A tela de boas-vindas aparece até a pessoa concluir. Instalação que já tem alguma conexão feita não é forçada a passar por ela,
 * e quem já fez alguma escolha também não: já viu a tela.
 */
export function primeiroAcessoPendente(p: PrimeiroAcesso, algumaConectada: boolean): boolean {
  return !p.concluido && !algumaConectada && Object.keys(p.escolhas).length === 0;
}

/** Muda a escolha de um item (null apaga). Devolve o conexoes novo, sem mexer no resto. */
export function comEscolha(c: Conexoes, ids: string[], id: string, escolha: Escolha | null): Conexoes {
  const atual = lerPrimeiroAcesso(c, ids);
  const escolhas = { ...atual.escolhas };
  if (escolha) escolhas[id] = escolha;
  else delete escolhas[id];
  return { ...c, primeiro_acesso: { concluido: atual.concluido, escolhas } } as Conexoes;
}

export function comConcluido(c: Conexoes, ids: string[], concluido: boolean): Conexoes {
  const atual = lerPrimeiroAcesso(c, ids);
  return { ...c, primeiro_acesso: { concluido, escolhas: atual.escolhas } } as Conexoes;
}
