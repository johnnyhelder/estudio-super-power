import { createReadStream } from "node:fs";
import { Readable } from "node:stream";

type Arquivo = { caminho: string; tipo: string; tamanho: number };

/** Interpreta um cabeçalho Range simples (um intervalo só). null = sem Range, "invalido" = 416. */
function intervalo(cab: string | null, tamanho: number): { ini: number; fim: number } | "invalido" | null {
  if (!cab) return null;
  const m = /^bytes=(\d*)-(\d*)$/.exec(cab.trim());
  if (!m || (m[1] === "" && m[2] === "")) return "invalido";
  let ini: number, fim: number;
  if (m[1] === "") {
    const n = Number(m[2]);
    ini = Math.max(0, tamanho - n);
    fim = tamanho - 1;
  } else {
    ini = Number(m[1]);
    fim = m[2] === "" ? tamanho - 1 : Math.min(Number(m[2]), tamanho - 1);
  }
  if (ini >= tamanho || ini > fim) return "invalido";
  return { ini, fim };
}

/** Responde um arquivo com suporte a Range (vídeo precisa disso para avançar e voltar). */
export function servirArquivo(req: Request, a: Arquivo, cache: string): Response {
  const base: Record<string, string> = {
    "Content-Type": a.tipo,
    "Accept-Ranges": "bytes",
    "Cache-Control": cache,
    "X-Content-Type-Options": "nosniff",
  };
  const r = intervalo(req.headers.get("range"), a.tamanho);
  if (r === "invalido") {
    return new Response(null, { status: 416, headers: { ...base, "Content-Range": `bytes */${a.tamanho}` } });
  }
  const ini = r ? r.ini : 0;
  const fim = r ? r.fim : a.tamanho - 1;
  const headers: Record<string, string> = { ...base, "Content-Length": String(a.tamanho === 0 ? 0 : fim - ini + 1) };
  if (r) headers["Content-Range"] = `bytes ${ini}-${fim}/${a.tamanho}`;
  if (req.method === "HEAD" || a.tamanho === 0) return new Response(null, { status: r ? 206 : 200, headers });
  const corpo = Readable.toWeb(createReadStream(a.caminho, { start: ini, end: fim })) as ReadableStream;
  return new Response(corpo, { status: r ? 206 : 200, headers });
}
