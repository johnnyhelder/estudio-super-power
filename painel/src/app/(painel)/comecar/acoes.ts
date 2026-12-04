"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { exigirLogin } from "@/lib/auth";
import { pastaDados } from "@/lib/config";
import { ITENS } from "@/lib/catalogo";
import { atualizarConexoes } from "@/lib/preferencias";
import { comConcluido, comEscolha, type Escolha } from "@/lib/primeiro";
import { serializar } from "@/lib/segredos";

const IDS = ITENS.filter((i) => !i.breve).map((i) => i.id);

function atualizado(): void {
  revalidatePath("/comecar");
  revalidatePath("/conexoes");
  revalidatePath("/");
}

/** "Depois", "Não vou usar" ou desfazer a escolha de um item. Só preferência, nenhum segredo passa por aqui. */
export async function escolherItem(form: FormData): Promise<void> {
  await exigirLogin();
  const id = String(form.get("id") ?? "");
  const e = String(form.get("escolha") ?? "");
  if (!IDS.includes(id as never) || !["depois", "nao", "limpar"].includes(e)) return;
  try {
    await serializar(() => atualizarConexoes(pastaDados(), (a) => comEscolha(a, IDS, id, e === "limpar" ? null : (e as Escolha))));
  } catch {
    redirect("/comecar?erro=gravar");
  }
  atualizado();
}

export async function concluirPrimeiroAcesso(): Promise<void> {
  await exigirLogin();
  try {
    await serializar(() => atualizarConexoes(pastaDados(), (a) => comConcluido(a, IDS, true)));
  } catch {
    redirect("/comecar?erro=gravar");
  }
  atualizado();
  redirect("/");
}
