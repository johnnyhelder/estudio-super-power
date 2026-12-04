import { createHmac, timingSafeEqual } from "node:crypto";
import { midiaPasta, segredo } from "@/lib/config";
import { arquivoSeguro } from "@/lib/dados";
import { servirArquivo } from "@/lib/servir";

export const dynamic = "force-dynamic";

/** Mesma conta do motor (midia.py): HMAC-SHA256 de "nome:validade" com o segredo da mídia. */
function conferir(nome: string, validade: string | null, assinatura: string | null, chave: string): boolean {
  if (!chave || !validade || !assinatura || !/^\d+$/.test(validade)) return false;
  if (!nome || /[\/\\]/.test(nome) || nome.startsWith(".")) return false;
  if (Number(validade) < Date.now() / 1000) return false;
  const esperada = createHmac("sha256", chave).update(`${nome}:${Number(validade)}`).digest();
  const recebida = Buffer.from(assinatura, "utf-8");
  const esperadaHex = Buffer.from(esperada.toString("hex"), "utf-8");
  return recebida.length === esperadaHex.length && timingSafeEqual(recebida, esperadaHex);
}

/** Arquivo temporário para o Instagram buscar. Sem login: a assinatura e a validade é que protegem. */
export async function GET(req: Request, ctx: { params: Promise<{ nome: string }> }) {
  const { nome } = await ctx.params;
  const q = new URL(req.url).searchParams;
  const cfg = midiaPasta();
  if (!cfg.dir || !conferir(nome, q.get("v"), q.get("a"), segredo(cfg.varSegredo))) {
    return new Response("Link inválido ou vencido", { status: 403 });
  }
  const a = arquivoSeguro(cfg.dir, [nome]);
  if (!a) return new Response("Não encontrado", { status: 404 });
  return servirArquivo(req, a, "private, no-store");
}
