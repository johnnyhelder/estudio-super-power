// A situação de cada conexão para a tela Conexões, a tela Hoje e o menu. Só lê. Nada daqui devolve um segredo:
// os dados saem com "configurado", o @ da conta, o nome do canal e textos prontos, e mais nada.
import { existsSync, readFileSync } from "node:fs";
import { caminhoDe, config, painel, pastaDados, segredo } from "./config";
import { testeVigente } from "./acesso";
import { lerConexoes, valorOuPadrao } from "./preferencias";
import { hostDiferente } from "./seguranca";
import { noAmbiente } from "./segredos";
import { lerFila } from "./dados";
import { consultarBot, consultarInstagram, verificarYoutube, type Falha } from "./redes";

export type Rede = "instagram" | "youtube" | "avisos";
export type Estado = "conectado" | "falta" | "erro" | "desligada";

export type Cartao = {
  rede: Rede;
  estado: Estado;
  /** Linha curta sob o nome, por exemplo "Conectado como @conta". */
  resumo: string;
  ativo: boolean;
  configurado: boolean;
  instagram?: { conta: string };
  youtube?: { clienteSalvo: boolean; tipoCliente: "web" | "computador" | "invalido" | null; canal: string; uriRetorno: string; uriNoArquivo: boolean; clientePendente: boolean; hostDiferente: string };
  telegram?: { tokenSalvo: boolean; bot: string; chatSalvo: boolean; detectado: string; codigo: string };
  /** Nomes (nunca valores) das variáveis desta conexão que estão definidas no ambiente do painel e valem mais que o arquivo de segredos. */
  ambiente: string[];
  /** Peças na fila que pedem esta rede e ficam paradas enquanto ela estiver desligada. */
  pecasPresas: number;
};

const NOMES = { instagram: "Instagram", youtube: "YouTube", avisos: "Avisos no Telegram" } as const;
export const nomeDaRede = (r: Rede): string => NOMES[r];

type Nomes = {
  igToken: string; igId: string; igVersao: string;
  ytCliente: string; ytToken: string;
  tgToken: string; tgChat: string;
};

export function nomes(): Nomes {
  const c = config();
  const dados = pastaDados();
  return {
    igToken: String(c.instagram?.var_token ?? "INSTAGRAM_TOKEN"),
    igId: String(c.instagram?.var_user_id ?? "INSTAGRAM_USER_ID"),
    igVersao: String(c.instagram?.api_versao ?? "v21.0"),
    // texto vazio no toml cai no caminho padrão, o mesmo do estudio.exemplo.toml
    ytCliente: caminhoDe(valorOuPadrao(c.youtube?.arquivo_cliente, `${dados}/segredos/youtube-cliente.json`)),
    ytToken: caminhoDe(valorOuPadrao(c.youtube?.arquivo_token, `${dados}/segredos/youtube-token.json`)),
    tgToken: String(c.avisos?.var_token ?? "TELEGRAM_BOT_TOKEN"),
    tgChat: String(c.avisos?.var_chat ?? "TELEGRAM_CHAT_ID"),
  };
}

export function uriDeRetorno(): string {
  const base = painel().url.replace(/\/+$/, "");
  return base ? `${base}/conexoes/youtube/retorno` : "";
}

function lerJson(caminho: string): any {
  try {
    return existsSync(caminho) ? JSON.parse(readFileSync(caminho, "utf-8")) : null;
  } catch {
    return null;
  }
}

/** Onde o cliente "web" enviado pela tela espera o login terminar, ao lado do arquivo do cliente em uso. */
export function arquivoClientePendente(): string {
  return `${nomes().ytCliente}.pendente`;
}

/** O cliente OAuth salvo (ou, com um caminho, o pendente), de qualquer um dos dois tipos, ou null. */
export function clienteSalvo(caminho: string = nomes().ytCliente): { tipo: "web" | "computador"; client_id: string; client_secret: string; redirect_uris: string[] } | { tipo: "invalido" } | null {
  const d = lerJson(caminho);
  if (!d) return existsSync(caminho) ? { tipo: "invalido" } : null;
  const tipo = d.web ? "web" : "computador";
  const c = d.web ?? d.installed ?? d;
  if (typeof c?.client_id !== "string" || typeof c?.client_secret !== "string") return { tipo: "invalido" };
  return { tipo, client_id: c.client_id, client_secret: c.client_secret, redirect_uris: Array.isArray(c.redirect_uris) ? c.redirect_uris.map(String) : [] };
}

/** O conteúdo do arquivo do cliente pendente, como está, para passar a valer junto com o login novo. */
export function clientePendenteBruto(): unknown {
  return lerJson(arquivoClientePendente());
}

/** O cliente que o próximo login com o Google vai usar: o pendente, se existe, senão o salvo. */
export function clienteDoLogin(): { cliente: ReturnType<typeof clienteSalvo>; pendente: boolean } {
  const pend = clienteSalvo(arquivoClientePendente());
  return pend && pend.tipo !== "invalido" ? { cliente: pend, pendente: true } : { cliente: clienteSalvo(), pendente: false };
}

export function refreshSalvo(): string {
  const t = lerJson(nomes().ytToken);
  return typeof t?.refresh_token === "string" ? t.refresh_token : "";
}

// ---------------------------------------------------------------- conferência ao vivo, com memória curta

type Veredito = { ok: true; nome: string } | Falha;
const TTL_MS = 90_000;
const mem = globalThis as typeof globalThis & { __estudioVerif?: Map<Rede, { em: number; v: Veredito }> };
const lembrados = (mem.__estudioVerif ??= new Map());

export function limparVerificacoes(): void {
  lembrados.clear();
}

async function lembrar(rede: Rede, fazer: () => Promise<Veredito>): Promise<Veredito> {
  const a = lembrados.get(rede);
  if (a && Date.now() - a.em < TTL_MS) return a.v;
  const v = await fazer();
  lembrados.set(rede, { em: Date.now(), v });
  return v;
}

async function conferirInstagram(): Promise<Veredito> {
  const n = nomes();
  const r = await consultarInstagram(segredo(n.igToken), n.igVersao);
  if (!r.ok) return r;
  if (segredo(n.igId) !== r.id) return { ok: false, motivo: `O token é da conta @${r.conta}, mas o número da conta salvo é de outra. Cole o token de novo para acertar.` };
  return { ok: true, nome: `@${r.conta}` };
}

async function conferirYoutube(): Promise<Veredito> {
  const c = clienteSalvo();
  if (!c || c.tipo === "invalido") return { ok: false, motivo: "O arquivo do cliente do Google não está legível. Envie o JSON de novo." };
  const r = await verificarYoutube(c, refreshSalvo());
  return r.ok ? { ok: true, nome: r.canal } : r;
}

async function conferirTelegram(): Promise<Veredito> {
  const r = await consultarBot(segredo(nomes().tgToken));
  return r.ok ? { ok: true, nome: `@${r.usuario}` } : r;
}

// ---------------------------------------------------------------- situação

type Local = { rede: Rede; ativo: boolean; configurado: boolean };

/** Sem rede nenhuma: o que está ligado e o que já tem segredo ou arquivo salvo. */
export function situacaoLocal(): Local[] {
  const c = config();
  const n = nomes();
  const refresh = refreshSalvo();
  const cli = clienteSalvo();
  return [
    { rede: "instagram", ativo: c.instagram?.ativo ?? true, configurado: !!segredo(n.igToken) && !!segredo(n.igId) },
    { rede: "youtube", ativo: c.youtube?.ativo ?? false, configurado: !!refresh && !!cli && cli.tipo !== "invalido" },
    { rede: "avisos", ativo: (c.avisos?.modo ?? "nenhum") === "telegram", configurado: !!segredo(n.tgToken) && !!segredo(n.tgChat) },
  ];
}

/** Redes ligadas a que ainda falta conectar (para o menu e o aviso da tela Hoje). */
export function faltandoConectar(): Rede[] {
  return situacaoLocal().filter((l) => l.ativo && !l.configurado).map((l) => l.rede);
}

function escolher(local: Local, v: Veredito | null, bom: string): { estado: Estado; resumo: string } {
  if (!local.ativo) return { estado: "desligada", resumo: "Ligue quando quiser usar." };
  if (!local.configurado) return { estado: "falta", resumo: "Falta conectar." };
  if (v && !v.ok) return { estado: "erro", resumo: v.motivo };
  return { estado: "conectado", resumo: v && v.ok ? `${bom} ${v.nome}` : bom };
}

/** O código que a pessoa deve mandar ao bot, se ainda vale (10 minutos). */
export function codigoVigente(): string {
  const c = lerConexoes(pastaDados()).info?.telegram?.codigo as { valor?: unknown; ate?: unknown } | undefined;
  return c && typeof c.valor === "string" && typeof c.ate === "number" && c.ate > Date.now() ? c.valor : "";
}

const NOME_NA_FILA = { instagram: "Instagram", youtube: "YouTube" } as const;

/** Quantas peças da fila pedem esta rede e estão paradas por ela estar desligada (o motor escreve isso no problemas da peça). */
function pecasPresas(rede: Rede): number {
  if (rede === "avisos") return 0;
  const fila = lerFila();
  if (!fila) return 0;
  const frase = `pede ${NOME_NA_FILA[rede]}, mas`;
  return fila.pecas.filter((p) => !p.sistema && p.situacao !== "publicada" && p.situacao !== "reprovada" && (p.problemas ?? []).some((x) => x.includes(frase))).length;
}

export async function cartoes(hostAberto = ""): Promise<Cartao[]> {
  const [ig, yt, tg] = situacaoLocal();
  const info = lerConexoes(pastaDados()).info ?? {};
  const n = nomes();
  const { cliente: cli } = clienteDoLogin();
  const salvo = clienteSalvo();
  const uri = uriDeRetorno();

  const [vig, vyt, vtg] = await Promise.all([
    ig.ativo && ig.configurado ? lembrar("instagram", conferirInstagram) : null,
    yt.ativo && yt.configurado ? lembrar("youtube", conferirYoutube) : null,
    tg.ativo && tg.configurado ? lembrar("avisos", conferirTelegram) : null,
  ]);

  const conta = vig && vig.ok ? vig.nome : String(info.instagram?.conta ?? "");
  const canal = vyt && vyt.ok ? vyt.nome : String(info.youtube?.canal ?? "");
  const bot = vtg && vtg.ok ? vtg.nome : String(info.telegram?.bot ?? "");
  const detectado = info.telegram?.detectado as { nome?: string; usuario?: string } | undefined;
  const nomeDetectado = detectado?.nome ? `${detectado.nome}${detectado.usuario ? ` (@${detectado.usuario})` : ""}` : "";

  const sIg = escolher(ig, vig, "Conectado como");
  const sYt = escolher(yt, vyt, "Conectado ao canal");
  let sTg = escolher(tg, vtg, "Avisos pelo bot");
  // avisos desligados e sem nada salvo: ainda falta conectar, não é uma rede que a pessoa desligou
  if (!tg.ativo && !tg.configurado) sTg = { estado: "falta", resumo: "Falta conectar. Você recebe aviso quando algo precisa de você." };

  return [
    { rede: "instagram", ...sIg, ativo: ig.ativo, configurado: ig.configurado, instagram: { conta }, ambiente: noAmbiente([n.igToken, n.igId]), pecasPresas: !ig.ativo ? pecasPresas("instagram") : 0 },
    {
      rede: "youtube", ...sYt, ativo: yt.ativo, configurado: yt.configurado,
      youtube: {
        clienteSalvo: !!salvo && salvo.tipo !== "invalido",
        tipoCliente: salvo ? salvo.tipo : null,
        canal, uriRetorno: uri,
        // vale o cliente que o login vai usar (o pendente, se existe)
        uriNoArquivo: !!cli && cli.tipo === "web" && !!uri && cli.redirect_uris.includes(uri),
        clientePendente: clienteDoLogin().pendente,
        hostDiferente: hostDiferente(painel().url, hostAberto),
      },
      ambiente: [], pecasPresas: !yt.ativo ? pecasPresas("youtube") : 0,
    },
    {
      rede: "avisos", ...sTg, ativo: sTg.estado !== "desligada", configurado: tg.configurado,
      telegram: { tokenSalvo: !!segredo(n.tgToken), bot, chatSalvo: !!segredo(n.tgChat), detectado: nomeDetectado, codigo: codigoVigente() },
      ambiente: noAmbiente([n.tgToken, n.tgChat]), pecasPresas: 0,
    },
  ];
}

// ---------------------------------------------------------------- acesso por e-mail

export type AcessoEmail = {
  modo: "senha" | "email";
  chaveSalva: boolean;
  remetente: string;
  emails: string[];
  /** O e-mail que recebeu e confirmou o código de teste, ou "" se ainda não houve confirmação. */
  testado: string;
  senhaSalva: boolean;
  /** Nome (nunca valor) da variável da chave do Resend, se ela está definida no ambiente do painel. */
  ambiente: string[];
};

export function acessoEmail(): AcessoEmail {
  const p = painel();
  const t = (lerConexoes(pastaDados()).info?.acesso as { testado?: unknown } | undefined)?.testado;
  return {
    modo: p.login,
    chaveSalva: !!segredo(p.varResend),
    remetente: p.remetente,
    emails: p.emails,
    // o teste só vale se foi feito com a chave e o remetente de agora
    testado: testeVigente(t, { chave: segredo(p.varSegredo), chaveResend: segredo(p.varResend), remetente: p.remetente, emails: p.emails }),
    senhaSalva: !!segredo(p.varSenha),
    ambiente: noAmbiente([p.varResend]),
  };
}
