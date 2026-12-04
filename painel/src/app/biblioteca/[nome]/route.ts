import { cookies } from "next/headers";
import { COOKIE, sessaoValida } from "@/lib/auth";
import { pastaDados } from "@/lib/config";
import { arquivoSeguro } from "@/lib/dados";
import { NOME_SEGURO } from "@/lib/imagens";
import { servirArquivo } from "@/lib/servir";
import { join } from "node:path";

export const dynamic = "force-dynamic";

/** Foto salva na biblioteca, só com login. Só serve nomes que o próprio servidor criou. */
export async function GET(req: Request, ctx: { params: Promise<{ nome: string }> }) {
  if (!sessaoValida((await cookies()).get(COOKIE)?.value)) {
    return new Response(null, { status: 302, headers: { Location: "/entrar" } });
  }
  const { nome } = await ctx.params;
  if (!NOME_SEGURO.test(nome)) return new Response("Não encontrado", { status: 404 });
  const a = arquivoSeguro(join(pastaDados(), "biblioteca"), [nome]);
  if (!a) return new Response("Não encontrado", { status: 404 });
  return servirArquivo(req, a, "private, max-age=300");
}
