// Chamadas de rede da tela Conexões. Só os hosts fixos abaixo, nunca um endereço vindo do usuário.
// Nenhuma função devolve nem registra o corpo de uma resposta ou um token: o resultado é sempre uma
// mensagem já escrita para a pessoa. Sem importar nada do projeto, para o teste rodar direto no node.

export type Buscar = (url: string, init?: RequestInit) => Promise<Response>;

const HOSTS = new Set(["graph.instagram.com", "oauth2.googleapis.com", "www.googleapis.com", "api.telegram.org", "api.resend.com",
  "api.pexels.com", "pixabay.com", "api.unsplash.com", "api.firecrawl.dev", "api.elevenlabs.io", "api.heygen.com"]);
const TEMPO_MS = 10_000;

export const ESCOPO_YOUTUBE = "https://www.googleapis.com/auth/youtube";
export const URL_AUTORIZAR = "https://accounts.google.com/o/oauth2/v2/auth";

export class ErroRede extends Error {
  tipo: "rede" | "tempo" | "host";
  constructor(tipo: "rede" | "tempo" | "host") {
    super(tipo);
    this.tipo = tipo;
  }
}

export type Resposta = { status: number; json: any };

// o fetch global é lido na hora da chamada, não na carga do arquivo
export const padrao: Buscar = (url, init) => fetch(url, init);

export async function pedir(url: string, init: RequestInit | undefined, buscar: Buscar): Promise<Resposta> {
  const u = new URL(url);
  if (u.protocol !== "https:" || !HOSTS.has(u.hostname)) throw new ErroRede("host");
  try {
    const r = await buscar(url, { ...init, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(TEMPO_MS) });
    let json: any = {};
    try { json = await r.json(); } catch { /* corpo que não é JSON */ }
    return { status: r.status, json: json && typeof json === "object" ? json : {} };
  } catch (e) {
    if (e instanceof ErroRede) throw e;
    const nome = (e as Error)?.name;
    throw new ErroRede(nome === "TimeoutError" || nome === "AbortError" ? "tempo" : "rede");
  }
}

export function semRede(e: unknown, quem: string): string {
  if (e instanceof ErroRede && e.tipo === "tempo") return `${quem} demorou demais para responder. Tente de novo em instantes.`;
  return `Não consegui falar com ${quem} agora. Confira a internet deste computador e tente de novo.`;
}

export type Falha = { ok: false; motivo: string };

// ---------------------------------------------------------------- Instagram

export type ContaInstagram = { ok: true; conta: string; id: string };

const FORMATO_TOKEN_INSTAGRAM = /^[A-Za-z0-9_.\-]{20,800}$/;

/** Pergunta ao Instagram de quem é o token (mesmo endereço e versão que o motor usa). */
export async function consultarInstagram(token: string, versao: string, buscar: Buscar = padrao): Promise<ContaInstagram | Falha> {
  if (!FORMATO_TOKEN_INSTAGRAM.test(token)) {
    return { ok: false, motivo: "Esse texto não parece um token do Instagram. Copie o token inteiro, sem espaços nem quebras de linha." };
  }
  const v = /^v\d{1,2}\.\d$/.test(versao) ? versao : "v21.0";
  const url = `https://graph.instagram.com/${v}/me?fields=user_id,username&access_token=${encodeURIComponent(token)}`;
  let r: Resposta;
  try {
    r = await pedir(url, undefined, buscar);
  } catch (e) {
    return { ok: false, motivo: semRede(e, "o Instagram") };
  }
  const erro = r.json?.error;
  if (r.status === 200 && typeof r.json.username === "string" && r.json.username) {
    const id = String(r.json.user_id ?? r.json.id ?? "");
    if (!/^\d{3,30}$/.test(id)) return { ok: false, motivo: "O Instagram não informou o número da conta. Gere o token de novo, na conta profissional." };
    return { ok: true, conta: r.json.username, id };
  }
  const codigo = Number(erro?.code);
  if (r.status === 401 || codigo === 190) {
    return { ok: false, motivo: "O Instagram não aceitou esse token. Ele pode estar incompleto, vencido ou ter sido gerado em outro app. Gere um novo no passo 5 e cole inteiro." };
  }
  if ([4, 17, 32, 613].includes(codigo) || r.status === 429) {
    return { ok: false, motivo: "O Instagram pediu para esperar um pouco antes de novas tentativas. Tente de novo em alguns minutos." };
  }
  if ([3, 10, 200].includes(codigo) || r.status === 403) {
    return { ok: false, motivo: "Esse token não tem a permissão necessária. Confira as duas permissões do passo 3 e gere o token de novo." };
  }
  return { ok: false, motivo: "O Instagram recusou o pedido. Gere um token novo e tente outra vez." };
}

// ---------------------------------------------------------------- Google e YouTube

export type ClienteGoogle = { client_id: string; client_secret: string; redirect_uris: string[]; project_id?: string };

const limpo = (v: unknown, max = 300): string | null => (typeof v === "string" && v.length > 0 && v.length <= max && !/[\r\n\0]/.test(v) ? v : null);

/** Confere o JSON do cliente OAuth. Só serve o tipo "Aplicativo da Web". */
export function lerClienteGoogle(texto: string): { ok: true; cliente: ClienteGoogle } | { ok: false; tipo?: "computador"; erro: string } {
  if (texto.length > 20_000) return { ok: false, erro: "Esse arquivo é grande demais para ser o JSON do cliente." };
  let dados: any;
  try {
    dados = JSON.parse(texto);
  } catch {
    return { ok: false, erro: "Isso não é um JSON válido. Abra o arquivo baixado do Google, copie tudo e cole aqui, ou envie o arquivo." };
  }
  if (!dados || typeof dados !== "object") return { ok: false, erro: "O JSON não tem o formato de um cliente do Google." };
  if (dados.installed && !dados.web) {
    return {
      ok: false,
      tipo: "computador",
      erro:
        "Este arquivo é de um cliente do tipo App para computador. O painel só conecta com um cliente do tipo Aplicativo da Web, porque o Google precisa devolver você ao painel. " +
        "Você tem duas saídas. Crie um novo cliente OAuth do tipo Aplicativo da Web (passo 5) e envie o JSON dele. Ou mantenha este cliente e faça o login pelo terminal, com python3 -m estudio youtube login.",
    };
  }
  const w = dados.web;
  const id = limpo(w?.client_id);
  const segredo = limpo(w?.client_secret);
  if (!id || !segredo) return { ok: false, erro: "Não achei client_id e client_secret dentro de \"web\". Baixe o JSON de um cliente do tipo Aplicativo da Web." };
  const uris = Array.isArray(w.redirect_uris) ? w.redirect_uris.map((x: unknown) => limpo(x, 500)).filter((x: string | null): x is string => !!x) : [];
  const cliente: ClienteGoogle = { client_id: id, client_secret: segredo, redirect_uris: uris };
  const projeto = limpo(w.project_id);
  if (projeto) cliente.project_id = projeto;
  return { ok: true, cliente };
}

export function urlAutorizarGoogle(clienteId: string, retorno: string, estado: string): string {
  const q = new URLSearchParams({
    client_id: clienteId, redirect_uri: retorno, response_type: "code", scope: ESCOPO_YOUTUBE,
    access_type: "offline", prompt: "consent", state: estado,
  });
  return `${URL_AUTORIZAR}?${q.toString()}`;
}

function motivoGoogle(r: Resposta, quem: string): string {
  const e = String(r.json?.error ?? "");
  if (e === "invalid_grant") return "O Google recusou o código (ele vale poucos minutos e só uma vez) ou o acesso foi removido. Comece de novo.";
  if (e === "redirect_uri_mismatch") return "A URI de retorno do painel não está cadastrada no cliente do Google. Confira o passo 5 e tente de novo.";
  if (e === "invalid_client" || e === "unauthorized_client") return "O Google não reconheceu o cliente. Confira se o JSON enviado é o do cliente certo.";
  return `${quem} recusou o pedido. Tente de novo em instantes.`;
}

async function pedirTokenGoogle(corpo: Record<string, string>, buscar: Buscar): Promise<Resposta> {
  return pedir("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(corpo).toString(),
  }, buscar);
}

/** Troca o código do retorno do Google pelos tokens. */
export async function trocarCodigoGoogle(
  c: Pick<ClienteGoogle, "client_id" | "client_secret">, codigo: string, retorno: string, buscar: Buscar = padrao,
): Promise<{ ok: true; refresh: string; acesso: string } | Falha> {
  let r: Resposta;
  try {
    r = await pedirTokenGoogle({ code: codigo, client_id: c.client_id, client_secret: c.client_secret, redirect_uri: retorno, grant_type: "authorization_code" }, buscar);
  } catch (e) {
    return { ok: false, motivo: semRede(e, "o Google") };
  }
  if (r.status !== 200 || typeof r.json.access_token !== "string") return { ok: false, motivo: motivoGoogle(r, "O Google") };
  if (typeof r.json.refresh_token !== "string" || !r.json.refresh_token) {
    return { ok: false, motivo: "O Google não devolveu a permissão de longa duração. Abra myaccount.google.com/permissions, remova o acesso antigo deste app e conecte de novo." };
  }
  return { ok: true, refresh: r.json.refresh_token, acesso: r.json.access_token };
}

async function acessoGoogle(c: Pick<ClienteGoogle, "client_id" | "client_secret">, refresh: string, buscar: Buscar): Promise<{ ok: true; acesso: string } | Falha> {
  let r: Resposta;
  try {
    r = await pedirTokenGoogle({ client_id: c.client_id, client_secret: c.client_secret, refresh_token: refresh, grant_type: "refresh_token" }, buscar);
  } catch (e) {
    return { ok: false, motivo: semRede(e, "o Google") };
  }
  if (r.status !== 200 || typeof r.json.access_token !== "string") {
    return { ok: false, motivo: r.json?.error === "invalid_grant" ? "O Google não aceita mais o login salvo. Conecte de novo." : motivoGoogle(r, "O Google") };
  }
  return { ok: true, acesso: r.json.access_token };
}

/** Nome do canal que está no acesso (chamada de leitura channels?mine=true). */
export async function canalDoYoutube(acesso: string, buscar: Buscar = padrao): Promise<{ ok: true; canal: string } | Falha> {
  let r: Resposta;
  try {
    r = await pedir("https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true", { headers: { Authorization: `Bearer ${acesso}` } }, buscar);
  } catch (e) {
    return { ok: false, motivo: semRede(e, "o YouTube") };
  }
  const titulo = r.json?.items?.[0]?.snippet?.title;
  if (r.status === 200 && typeof titulo === "string" && titulo) return { ok: true, canal: titulo };
  if (r.status === 200) return { ok: false, motivo: "O login funciona, mas a conta não tem um canal. Conecte de novo escolhendo o canal certo." };
  return { ok: false, motivo: "O YouTube não deixou ler o canal. Conecte de novo." };
}

/** Renova o acesso com o login salvo e lê o nome do canal. */
export async function verificarYoutube(
  c: Pick<ClienteGoogle, "client_id" | "client_secret">, refresh: string, buscar: Buscar = padrao,
): Promise<{ ok: true; canal: string } | Falha> {
  const a = await acessoGoogle(c, refresh, buscar);
  if (!a.ok) return a;
  return canalDoYoutube(a.acesso, buscar);
}

// ---------------------------------------------------------------- Telegram

export const FORMATO_TOKEN_TELEGRAM = /^\d{6,15}:[A-Za-z0-9_-]{30,60}$/;
export const FORMATO_CHAT = /^-?\d{1,20}$/;

function motivoTelegram(r: Resposta): string {
  if (r.status === 401 || r.status === 404) return "O Telegram não aceitou esse token. Copie de novo a mensagem do @BotFather, inteira.";
  if (r.status === 409) return "Este bot usa um webhook, então não dá para detectar o chat. Use outro bot, criado só para os avisos.";
  if (r.status === 429) return "O Telegram pediu para esperar um pouco. Tente de novo em instantes.";
  return "O Telegram recusou o pedido. Confira o token e tente de novo.";
}

export async function consultarBot(token: string, buscar: Buscar = padrao): Promise<{ ok: true; usuario: string } | Falha> {
  if (!FORMATO_TOKEN_TELEGRAM.test(token)) {
    return { ok: false, motivo: "Esse texto não parece o token de um bot. Ele é parecido com 123456789:ABCdef..., e vem na mensagem do @BotFather." };
  }
  let r: Resposta;
  try {
    r = await pedir(`https://api.telegram.org/bot${token}/getMe`, undefined, buscar);
  } catch (e) {
    return { ok: false, motivo: semRede(e, "o Telegram") };
  }
  const usuario = r.json?.result?.username;
  if (r.status === 200 && r.json.ok && typeof usuario === "string") return { ok: true, usuario };
  return { ok: false, motivo: motivoTelegram(r) };
}

export const FORMATO_CODIGO = /^\d{6}$/;

/**
 * Acha o chat de quem mandou ao bot, em conversa privada, uma mensagem com exatamente o código que o painel gerou.
 * Mensagem de grupo, canal ou de outra pessoa sem o código nunca vale.
 */
export async function detectarChat(token: string, codigo: string, buscar: Buscar = padrao): Promise<{ ok: true; id: string; nome: string; usuario: string } | Falha> {
  if (!FORMATO_TOKEN_TELEGRAM.test(token)) return { ok: false, motivo: "O token do bot não está salvo ainda. Faça o passo anterior." };
  if (!FORMATO_CODIGO.test(codigo)) return { ok: false, motivo: "Gere o código primeiro e mande ao bot." };
  let r: Resposta;
  try {
    r = await pedir(`https://api.telegram.org/bot${token}/getUpdates?limit=100`, undefined, buscar);
  } catch (e) {
    return { ok: false, motivo: semRede(e, "o Telegram") };
  }
  if (r.status !== 200 || !r.json.ok) return { ok: false, motivo: motivoTelegram(r) };
  const lista: any[] = Array.isArray(r.json.result) ? r.json.result : [];
  for (let i = lista.length - 1; i >= 0; i--) {
    const m = lista[i]?.message;
    const chat = m?.chat;
    if (!chat || chat.type !== "private" || typeof m.text !== "string" || m.text.trim() !== codigo) continue;
    if (!FORMATO_CHAT.test(String(chat.id))) continue;
    const quem = m.from ?? chat;
    const nome = [quem.first_name, quem.last_name].filter(Boolean).join(" ") || "Sem nome";
    const usuario = typeof quem.username === "string" && /^\w{1,64}$/.test(quem.username) ? quem.username : "";
    return { ok: true, id: String(chat.id), nome: String(nome).slice(0, 80), usuario };
  }
  return { ok: false, motivo: "Ainda não chegou ao bot uma mensagem com o código. Abra o bot no Telegram, mande só o código e toque aqui de novo." };
}

export async function enviarTeste(token: string, chat: string, texto: string, buscar: Buscar = padrao): Promise<{ ok: true } | Falha> {
  if (!FORMATO_TOKEN_TELEGRAM.test(token) || !FORMATO_CHAT.test(chat)) return { ok: false, motivo: "Falta o token do bot ou o chat. Refaça os passos anteriores." };
  let r: Resposta;
  try {
    r = await pedir(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ chat_id: chat, text: texto }).toString(),
    }, buscar);
  } catch (e) {
    return { ok: false, motivo: semRede(e, "o Telegram") };
  }
  if (r.status === 200 && r.json.ok) return { ok: true };
  return { ok: false, motivo: "O bot existe, mas não conseguiu escrever nesse chat. Abra o bot no Telegram, toque em Iniciar e detecte o chat de novo." };
}

// ---------------------------------------------------------------- Resend (código de acesso por e-mail)

export const FORMATO_CHAVE_RESEND = /^re_[A-Za-z0-9_-]{8,200}$/;

/** Manda um e-mail pela API do Resend. A mensagem de erro é sempre uma frase pronta, sem repetir a resposta nem a chave. */
export async function enviarEmail(
  chave: string, de: string, para: string, conteudo: { assunto: string; texto: string; html: string }, buscar: Buscar = padrao,
): Promise<{ ok: true } | Falha> {
  if (!FORMATO_CHAVE_RESEND.test(chave)) {
    return { ok: false, motivo: "Esse texto não parece uma chave do Resend. Ela começa com re_ e deve ser copiada inteira, sem espaços." };
  }
  let r: Resposta;
  try {
    r = await pedir("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${chave}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: de, to: [para], subject: conteudo.assunto, text: conteudo.texto, html: conteudo.html }),
    }, buscar);
  } catch (e) {
    return { ok: false, motivo: semRede(e, "o Resend") };
  }
  if (r.status >= 200 && r.status < 300 && typeof r.json.id === "string") return { ok: true };
  const nome = String(r.json?.name ?? "");
  if (r.status === 401 || nome === "missing_api_key" || nome === "invalid_api_key" || nome === "restricted_api_key") {
    return { ok: false, motivo: "O Resend não aceitou essa chave. Ela pode ter sido apagada ou copiada pela metade. Crie uma nova e cole de novo." };
  }
  if (r.status === 429) return { ok: false, motivo: "O Resend pediu para esperar um pouco. Tente de novo em instantes." };
  if (r.status === 403) return { ok: false, motivo: "O domínio do remetente ainda não está verificado no Resend. Termine a verificação do domínio e tente de novo." };
  if (r.status === 400 || r.status === 422) return { ok: false, motivo: "O Resend recusou o remetente ou o destinatário. Confira o endereço do remetente, no formato Estúdio <acesso@seudominio.com>." };
  return { ok: false, motivo: "O Resend recusou o pedido. Tente de novo em instantes." };
}

// ---------------------------------------------------------------- bancos de imagem e serviços com chave

export type Verificado = { ok: true; resumo: string } | Falha;

/** Chave de API: uma linha, sem espaços, só caracteres comuns de chave. Nada além disso chega a uma URL ou cabeçalho. */
export const FORMATO_CHAVE = /^[A-Za-z0-9_.\-:=+/]{8,300}$/;

const MSG_FORMATO = "Esse texto não parece uma chave. Copie a chave inteira, sem espaços nem quebras de linha.";

const numero = (n: number): string => n.toLocaleString("pt-BR");

type Leitura = { url: string; cabecalho?: Record<string, string>; quem: string; tratar: (r: Resposta) => Verificado | null };

async function conferirChave(chave: string, l: Leitura, buscar: Buscar): Promise<Verificado> {
  if (!FORMATO_CHAVE.test(chave)) return { ok: false, motivo: MSG_FORMATO };
  let r: Resposta;
  try {
    r = await pedir(l.url, { headers: l.cabecalho }, buscar);
  } catch (e) {
    return { ok: false, motivo: semRede(e, l.quem) };
  }
  const v = r.status >= 200 && r.status < 300 ? l.tratar(r) : null;
  if (v) return v;
  if (r.status === 401 || r.status === 403 || r.status === 400) return { ok: false, motivo: `${l.quem[0].toUpperCase()}${l.quem.slice(1)} não aceitou essa chave. Ela pode estar incompleta, apagada ou ser de outro serviço. Copie de novo, inteira.` };
  if (r.status === 429) return { ok: false, motivo: `${l.quem[0].toUpperCase()}${l.quem.slice(1)} pediu para esperar um pouco. Tente de novo em alguns minutos.` };
  return { ok: false, motivo: `${l.quem[0].toUpperCase()}${l.quem.slice(1)} recusou o pedido. Tente de novo em instantes.` };
}

export const consultarPexels = (chave: string, buscar: Buscar = padrao): Promise<Verificado> =>
  conferirChave(chave, {
    url: "https://api.pexels.com/v1/search?query=nature&per_page=1", cabecalho: { Authorization: chave }, quem: "o Pexels",
    tratar: (r) => (Array.isArray(r.json.photos) ? { ok: true, resumo: "Conectado" } : null),
  }, buscar);

export const consultarPixabay = (chave: string, buscar: Buscar = padrao): Promise<Verificado> =>
  conferirChave(chave, {
    url: `https://pixabay.com/api/?key=${encodeURIComponent(chave)}&q=nature&per_page=3`, quem: "o Pixabay",
    tratar: (r) => (Array.isArray(r.json.hits) ? { ok: true, resumo: "Conectado" } : null),
  }, buscar);

export const consultarUnsplash = (chave: string, buscar: Buscar = padrao): Promise<Verificado> =>
  conferirChave(chave, {
    url: "https://api.unsplash.com/search/photos?query=nature&per_page=1", cabecalho: { Authorization: `Client-ID ${chave}` }, quem: "o Unsplash",
    tratar: (r) => (Array.isArray(r.json.results) ? { ok: true, resumo: "Conectado" } : null),
  }, buscar);

export const consultarFirecrawl = (chave: string, buscar: Buscar = padrao): Promise<Verificado> =>
  conferirChave(chave, {
    url: "https://api.firecrawl.dev/v2/team/credit-usage", cabecalho: { Authorization: `Bearer ${chave}` }, quem: "o Firecrawl",
    tratar: (r) => {
      const c = r.json?.data?.remainingCredits;
      return typeof c === "number" && Number.isFinite(c) ? { ok: true, resumo: `${numero(c)} créditos restantes` } : null;
    },
  }, buscar);

export async function consultarElevenLabs(chave: string, buscar: Buscar = padrao): Promise<Verificado> {
  const v = await conferirChave(chave, {
    url: "https://api.elevenlabs.io/v1/user/subscription", cabecalho: { "xi-api-key": chave }, quem: "o ElevenLabs",
    tratar: (r) => {
      const { character_limit: limite, character_count: usados } = r.json ?? {};
      if (typeof limite !== "number" || typeof usados !== "number") return null;
      return { ok: true, resumo: `${numero(Math.max(0, limite - usados))} caracteres livres` };
    },
  }, buscar);
  return v;
}

export const consultarHeygen = (chave: string, buscar: Buscar = padrao): Promise<Verificado> =>
  conferirChave(chave, {
    url: "https://api.heygen.com/v3/users/me", cabecalho: { "X-Api-Key": chave }, quem: "o HeyGen",
    tratar: (r) => {
      const d = r.json?.data ?? r.json;
      if (!d || typeof d !== "object") return null;
      const saldo = d.wallet?.remaining_balance;
      if (typeof saldo === "number" && Number.isFinite(saldo)) {
        const moeda = typeof d.wallet?.currency === "string" && /^[A-Za-z]{2,5}$/.test(d.wallet.currency) ? ` ${d.wallet.currency.toUpperCase()}` : "";
        return { ok: true, resumo: `Saldo de ${numero(saldo)}${moeda}` };
      }
      // chave válida de uma conta que cobra por assinatura ou por uso (billing_type): não há carteira para mostrar
      const tipo = d.billing_type === "subscription" ? "por assinatura" : d.billing_type === "usage_based" ? "por uso" : "";
      return { ok: true, resumo: `Conectado. Esta conta ${tipo ? `cobra ${tipo} e ` : ""}não tem saldo de carteira para mostrar.` };
    },
  }, buscar);
