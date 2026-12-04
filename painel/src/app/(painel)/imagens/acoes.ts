"use server";

import { revalidatePath } from "next/cache";
import { pastaDados, segredo } from "@/lib/config";
import { varDoServico } from "@/lib/conexoes";
import { exigirLogin } from "@/lib/auth";
import { BANCOS, apagarFoto, buscador, intercalar, limparConsulta, publica, salvarFoto, type FotoPublica } from "@/lib/imagens";
import { barreira } from "@/lib/barreira";

export type Resultado = { ok?: boolean; msg?: string; erro?: string };

/** Baixa a foto no servidor. O endereço vem da busca que o servidor mesmo guardou, nunca do navegador. */
export async function salvarImagem(_: Resultado, form: FormData): Promise<Resultado> {
  const recusa = await barreira("imagens:salvar", false);
  if (recusa) return { erro: recusa };
  const foto = buscador().lembrada(String(form.get("banco") ?? ""), String(form.get("id") ?? ""));
  if (!foto) return { erro: "Essa foto saiu da lista. Busque de novo e toque em Salvar." };
  const r = await salvarFoto(foto, pastaDados(), segredo(varDoServico("unsplash")));
  if (!r.ok) return { erro: r.motivo };
  revalidatePath("/imagens");
  return { ok: true, msg: `Salva na biblioteca, com o crédito de ${foto.autor}.${r.aviso ? ` ${r.aviso}` : ""}` };
}

export type Busca = { q: string; fotos: FotoPublica[]; erros: string[]; buscou: boolean };

/** Busca nos bancos conectados. É um envio de formulário (POST), então um link de outro site não gasta a cota. */
export async function buscarImagens(_: Busca, form: FormData): Promise<Busca> {
  await exigirLogin();
  const q = limparConsulta(form.get("q"));
  if (!q) return { q, fotos: [], erros: ["Digite o que você procura."], buscou: true };
  const ligados = BANCOS.map((banco) => ({ banco, chave: segredo(varDoServico(banco)) })).filter((c) => c.chave);
  if (!ligados.length) return { q, fotos: [], erros: ["Conecte um banco de imagens em Conexões para buscar."], buscou: true };
  const respostas = await Promise.all(ligados.map(({ banco, chave }) => buscador().buscar(banco, chave, q)));
  return {
    q,
    fotos: intercalar(respostas.map((r) => (r.ok ? r.fotos : []))).map(publica),
    erros: respostas.flatMap((r) => (r.ok ? [] : [r.motivo])),
    buscou: true,
  };
}

/** Apaga uma foto salva (e o crédito dela). Só com login, e só nomes que o servidor mesmo criou. */
export async function apagarImagem(_: Resultado, form: FormData): Promise<Resultado> {
  await exigirLogin();
  const r = apagarFoto(pastaDados(), form.get("nome"));
  if (!r.ok) return { erro: r.motivo };
  revalidatePath("/imagens");
  return { ok: true, msg: "Foto apagada." };
}
