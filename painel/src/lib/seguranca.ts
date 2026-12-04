// Regras de segurança da tela Conexões. Sem importar nada do projeto, para o teste rodar direto no node.

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

function hostSemPorta(host: string): string {
  const h = host.trim().toLowerCase();
  if (h.startsWith("[")) return h.slice(0, h.indexOf("]") + 1);
  return h.split(":")[0];
}

const ENDERECO_LOCAL = /^(127\.\d+\.\d+\.\d+|::1|::ffff:127\.\d+\.\d+\.\d+)$/;

/**
 * Diz se o pedido passou por um proxy de fora. O Next já preenche x-forwarded-* sozinho com o próprio Host e o
 * endereço local, então a presença do cabeçalho não prova nada. O que prova é um x-forwarded-for com endereço que
 * não é local, ou um x-forwarded-host diferente do Host. É uma checagem de boa-fé, o que protege de verdade é o https.
 */
export function veioPorProxy(cab: (nome: string) => string | null): boolean {
  const ips = (cab("x-forwarded-for") ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  if (ips.some((ip) => !ENDERECO_LOCAL.test(ip))) return true;
  const fh = (cab("x-forwarded-host") ?? "").split(",")[0].trim().toLowerCase();
  return !!fh && fh !== (cab("host") ?? "").trim().toLowerCase();
}

/**
 * Só aceita segredo por conexão protegida. Vale quando [painel].url é https, ou quando o acesso é direto
 * por localhost ou 127.0.0.1 (o painel só escuta em 127.0.0.1). Se o pedido passou por um proxy
 * (veioPorProxy), o Host não prova nada, então só vale o https da configuração, e ainda assim só se o proxy
 * não disser (x-forwarded-proto) que o pedido chegou por um protocolo diferente de https.
 */
export function conexaoSegura(o: { painelUrl: string; host: string; encaminhado: boolean; proto?: string | null }): boolean {
  // atrás de um proxy que diz que o pedido chegou por http, o https da configuração não vale
  const proto = (o.proto ?? "").split(",")[0].trim().toLowerCase();
  if (o.encaminhado && proto && proto !== "https") return false;
  if (o.painelUrl.startsWith("https://")) return true;
  return !o.encaminhado && LOOPBACK.has(hostSemPorta(o.host));
}

/** O host oficial de [painel].url, se a pessoa abriu o painel por outro host. Vazio quando bate, ou quando não há como comparar. */
export function hostDiferente(painelUrl: string, aberto: string): string {
  const a = aberto.split(",")[0].trim().toLowerCase();
  let oficial = "";
  try { oficial = new URL(painelUrl).host.toLowerCase(); } catch { return ""; }
  return a && oficial && a !== oficial ? oficial : "";
}

/**
 * O endereço IP de quem fez o pedido: o primeiro valor de x-forwarded-for. O Next preenche o cabeçalho a partir da conexão quando
 * ele não vem, e atrás de um proxy (como o Caddy) ele traz o IP real. Valor que não parece um endereço vira "desconhecido".
 */
export function ipDoCabecalho(cab: (nome: string) => string | null): string {
  const ip = (cab("x-forwarded-for") ?? "").split(",")[0].trim().toLowerCase().replace(/^::ffff:/, "");
  return /^[0-9a-f:.]{2,45}$/.test(ip) ? ip : "desconhecido";
}

export const MSG_INSEGURA =
  "Por segurança, o painel só recebe tokens por uma conexão protegida. Publique o painel com HTTPS e ponha o endereço https em [painel].url do estudio.toml, ou abra o painel por localhost ou 127.0.0.1.";

export type Limite = { tentar: (chave: string) => number; zerar: (chave: string) => void };

/** Limite de tentativas por chave. Cada chamada de tentar() conta uma. Devolve 0 se pode, ou quantos minutos faltam. */
export function criarLimite(max: number, janelaMs: number, agora: () => number = Date.now, memoria = new Map<string, number[]>()): Limite {
  return {
    tentar(chave: string): number {
      const t = agora();
      const lista = (memoria.get(chave) ?? []).filter((x) => x > t - janelaMs);
      if (lista.length >= max) {
        memoria.set(chave, lista);
        return Math.max(1, Math.ceil((lista[0] + janelaMs - t) / 60000));
      }
      lista.push(t);
      memoria.set(chave, lista);
      return 0;
    },
    zerar(chave: string): void {
      memoria.delete(chave);
    },
  };
}

/** O state do login com o Google vale 10 minutos. */
export const VALIDADE_ESTADO_MS = 10 * 60 * 1000;

type Assinar = (texto: string) => string;
type Iguais = (a: string, b: string) => boolean;

/** Valor do cookie do state: `aleatório.validade.assinatura`. A validade vai dentro do texto assinado. */
export function montarEstado(aleatorio: string, agora: number, assinar: Assinar): string {
  const texto = `${aleatorio}.${agora + VALIDADE_ESTADO_MS}`;
  return `${texto}.${assinar(texto)}`;
}

/** Confere cookie e state recebido: assinatura certa, ainda dentro da validade e o mesmo state que saiu daqui. */
export function estadoValido(cookie: string, recebido: string, agora: number, assinar: Assinar, iguais: Iguais): boolean {
  const [estado, validade, assinatura, resto] = cookie.split(".");
  if (!estado || !validade || !assinatura || resto !== undefined || !/^\d{1,15}$/.test(validade)) return false;
  if (Number(validade) < agora) return false;
  return iguais(assinatura, assinar(`${estado}.${validade}`)) && iguais(recebido, estado);
}

/** Código curto que a pessoa manda ao bot para provar que o chat é dela. Vale 10 minutos. */
export const VALIDADE_CODIGO_MS = 10 * 60 * 1000;

/** Cookie com o state do login com o Google (httpOnly e assinado). */
export const COOKIE_ESTADO = "estudio_yt_estado";
