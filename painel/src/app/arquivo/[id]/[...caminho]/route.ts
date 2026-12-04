import { cookies } from "next/headers";
import { join } from "node:path";
import { COOKIE, sessaoValida } from "@/lib/auth";
import { arquivoSeguro, ID_PECA, pastaFila } from "@/lib/dados";
import { servirArquivo } from "@/lib/servir";

export const dynamic = "force-dynamic";

/** Mídia de uma peça, só com login. Lê de <dados>/fila/<id>/ e não sai dessa pasta. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string; caminho: string[] }> }) {
  if (!sessaoValida((await cookies()).get(COOKIE)?.value)) {
    return new Response(null, { status: 302, headers: { Location: "/entrar" } });
  }
  const { id, caminho } = await ctx.params;
  if (!ID_PECA.test(id) || id.includes("..")) return new Response("Não encontrado", { status: 404 });
  const a = arquivoSeguro(join(pastaFila(), id), caminho);
  if (!a) return new Response("Não encontrado", { status: 404 });
  return servirArquivo(req, a, "private, max-age=300");
}
