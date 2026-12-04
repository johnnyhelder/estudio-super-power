// Tela Imagens: busca nos bancos gratuitos e salva a foto escolhida na pasta de dados, com o crédito do autor.
// Só os hosts fixos abaixo, só https, e o servidor é quem decide o nome do arquivo salvo. Nenhuma chave sai daqui:
// os resultados trazem foto, autor e links, e mais nada. Importa só o que é de rede (redes.ts), para o teste rodar no node.
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, statSync, writeSync } from "node:fs";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { criarLimite, type Limite } from "./seguranca.ts";
import { padrao, pedir, semRede, type Buscar, type Falha } from "./redes.ts";

export type Banco = "pexels" | "pixabay" | "unsplash";
export const BANCOS: Banco[] = ["pexels", "pixabay", "unsplash"];

export type Foto = {
  banco: Banco;
  id: string;
  miniatura: string;
  arquivo: string;
  autor: string;
  autorUrl: string;
  paginaUrl: string;
  descricao: string;
  largura: number;
  altura: number;
  /** Só no Unsplash: o endereço que precisa ser chamado quando a foto é usada. */
  rastreio?: string;
};

const INFO: Record<Banco, { nome: string; imagem: string[]; site: string[]; licenca: string; licencaUrl: string; inicio: string }> = {
  pexels: { nome: "Pexels", imagem: ["images.pexels.com"], site: ["www.pexels.com", "pexels.com"], licenca: "Licença do Pexels", licencaUrl: "https://www.pexels.com/license/", inicio: "https://www.pexels.com/" },
  pixabay: { nome: "Pixabay", imagem: ["pixabay.com", "cdn.pixabay.com"], site: ["pixabay.com"], licenca: "Licença de Conteúdo do Pixabay", licencaUrl: "https://pixabay.com/service/license-summary/", inicio: "https://pixabay.com/" },
  unsplash: { nome: "Unsplash", imagem: ["images.unsplash.com"], site: ["unsplash.com"], licenca: "Licença do Unsplash", licencaUrl: "https://unsplash.com/license", inicio: "https://unsplash.com/" },
};
export const nomeDoBanco = (b: Banco): string => INFO[b].nome;

/** Todos os hosts de onde o servidor aceita baixar uma imagem. */
export const HOSTS_IMAGEM: string[] = BANCOS.flatMap((b) => INFO[b].imagem);

export const MAX_BYTES = 25 * 1024 * 1024;
const TEMPO_BAIXAR_MS = 25_000;
const MAX_REDIRECIONAMENTOS = 3;
const TIPOS: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

function urlDe(url: unknown, hosts: string[]): string | null {
  if (typeof url !== "string" || url.length > 2000) return null;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && !u.username && !u.password && !u.port && hosts.includes(u.hostname) ? u.toString() : null;
  } catch {
    return null;
  }
}
const urlImagem = (b: Banco, url: unknown) => urlDe(url, INFO[b].imagem);
const urlSite = (b: Banco, url: unknown, padrao: string) => urlDe(url, INFO[b].site) ?? padrao;
const texto = (v: unknown, max = 120): string => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f<>]/g, " ").trim().slice(0, max) : "");
const inteiro = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.round(v) : 0);
const utm = (url: string): string => `${url}${url.includes("?") ? "&" : "?"}utm_source=estudio_super_power&utm_medium=referral`;

// ---------------------------------------------------------------- busca

function aPexels(j: any): Foto[] {
  const fotos: Foto[] = [];
  for (const p of Array.isArray(j?.photos) ? j.photos : []) {
    const miniatura = urlImagem("pexels", p?.src?.medium);
    const arquivo = urlImagem("pexels", p?.src?.large2x ?? p?.src?.large);
    if (!miniatura || !arquivo || !Number.isInteger(p.id)) continue;
    fotos.push({
      banco: "pexels", id: String(p.id), miniatura, arquivo, autor: texto(p.photographer) || "Autor sem nome",
      autorUrl: urlSite("pexels", p.photographer_url, INFO.pexels.inicio), paginaUrl: urlSite("pexels", p.url, INFO.pexels.inicio),
      descricao: texto(p.alt, 200), largura: inteiro(p.width), altura: inteiro(p.height),
    });
  }
  return fotos;
}

function aPixabay(j: any): Foto[] {
  const fotos: Foto[] = [];
  for (const p of Array.isArray(j?.hits) ? j.hits : []) {
    const miniatura = urlImagem("pixabay", p?.webformatURL ?? p?.previewURL);
    const arquivo = urlImagem("pixabay", p?.largeImageURL ?? p?.webformatURL);
    if (!miniatura || !arquivo || !Number.isInteger(p.id)) continue;
    const autor = texto(p.user) || "Autor sem nome";
    const perfil = /^[\w-]{1,60}$/.test(String(p.user ?? "")) && Number.isInteger(p.user_id) ? `https://pixabay.com/users/${p.user}-${p.user_id}/` : INFO.pixabay.inicio;
    fotos.push({
      banco: "pixabay", id: String(p.id), miniatura, arquivo, autor, autorUrl: perfil, paginaUrl: urlSite("pixabay", p.pageURL, INFO.pixabay.inicio),
      descricao: texto(p.tags, 200), largura: inteiro(p.imageWidth ?? p.webformatWidth), altura: inteiro(p.imageHeight ?? p.webformatHeight),
    });
  }
  return fotos;
}

/**
 * O endereço de rastreio do Unsplash só vale se for da API oficial: https, host api.unsplash.com, sem usuário nem porta,
 * caminho /photos/<id>/download e, no máximo, o parâmetro ixid (a API real o manda). Devolve o endereço com a query intacta.
 */
export function rastreioUnsplash(url: unknown): string | null {
  if (typeof url !== "string" || url.length > 600) return null;
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" || u.hostname !== "api.unsplash.com" || u.username || u.password || u.port || u.hash) return null;
    if (!/^\/photos\/[A-Za-z0-9_-]{4,40}\/download$/.test(u.pathname)) return null;
    for (const [k, v] of u.searchParams) if (k !== "ixid" || !/^[A-Za-z0-9_=.-]{1,300}$/.test(v)) return null;
    if ([...u.searchParams.keys()].length > 1) return null;
    return u.toString();
  } catch {
    return null;
  }
}

function aUnsplash(j: any): Foto[] {
  const fotos: Foto[] = [];
  for (const p of Array.isArray(j?.results) ? j.results : []) {
    const miniatura = urlImagem("unsplash", p?.urls?.small);
    const arquivo = urlImagem("unsplash", p?.urls?.regular);
    const rastreio = rastreioUnsplash(p?.links?.download_location) ?? "";
    if (!miniatura || !arquivo || !rastreio || typeof p.id !== "string" || !/^[\w-]{4,40}$/.test(p.id)) continue;
    fotos.push({
      banco: "unsplash", id: p.id, miniatura, arquivo, autor: texto(p.user?.name) || "Autor sem nome",
      autorUrl: utm(urlSite("unsplash", p.user?.links?.html, INFO.unsplash.inicio)), paginaUrl: utm(urlSite("unsplash", p.links?.html, INFO.unsplash.inicio)),
      descricao: texto(p.alt_description ?? p.description, 200), largura: inteiro(p.width), altura: inteiro(p.height), rastreio,
    });
  }
  return fotos;
}

const POR_BANCO = 9;
const PEDIDOS: Record<Banco, (q: string, chave: string) => { url: string; cabecalho?: Record<string, string> }> = {
  pexels: (q, chave) => ({ url: `https://api.pexels.com/v1/search?query=${encodeURIComponent(q)}&per_page=${POR_BANCO}&locale=pt-BR`, cabecalho: { Authorization: chave } }),
  pixabay: (q, chave) => ({ url: `https://pixabay.com/api/?key=${encodeURIComponent(chave)}&q=${encodeURIComponent(q)}&per_page=${POR_BANCO}&lang=pt&image_type=photo&safesearch=true` }),
  unsplash: (q, chave) => ({ url: `https://api.unsplash.com/search/photos?query=${encodeURIComponent(q)}&per_page=${POR_BANCO}`, cabecalho: { Authorization: `Client-ID ${chave}` } }),
};
const CONVERSOR: Record<Banco, (j: any) => Foto[]> = { pexels: aPexels, pixabay: aPixabay, unsplash: aUnsplash };

/** Par substituto solto (emoji cortado ao meio) faz o encodeURIComponent dar erro, então vira espaço. */
const SUBSTITUTO_SOLTO = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

export function limparConsulta(q: unknown): string {
  if (typeof q !== "string") return "";
  const limpo = q.replace(SUBSTITUTO_SOLTO, " ").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  // corta por pontos de código, nunca no meio de um emoji
  return Array.from(limpo).slice(0, 100).join("").trim();
}

export type Buscador = {
  buscar: (banco: Banco, chave: string, consulta: string) => Promise<{ ok: true; fotos: Foto[] } | Falha>;
  /** O que já está guardado de uma busca, sem ir à rede e sem gastar o limite. null se não há (ou venceu). */
  emCache: (banco: Banco, consulta: string) => Foto[] | null;
  /** Uma foto vista numa busca recente, pelo banco e pelo id. É daqui que "Salvar" tira o endereço, nunca do navegador. */
  lembrada: (banco: string, id: string) => Foto | null;
};

/** O Pixabay exige guardar cada resposta por 24 horas (regra da documentação dele). Nos outros, 5 minutos bastam. */
const VALIDADE_CACHE: Record<Banco, number> = { pexels: 5 * 60_000, pixabay: 24 * 3_600_000, unsplash: 5 * 60_000 };

/** Buscas por hora que o painel faz, abaixo da cota grátis de cada banco. */
export const LIMITE_HORA: Record<Banco, number> = { unsplash: 40, pexels: 150, pixabay: 600 };

/** Foto como a tela vê: sem o endereço do arquivo grande e sem o de rastreio. Esses ficam só no servidor. */
export type FotoPublica = { banco: Banco; bancoNome: string; id: string; miniatura: string; autor: string; autorUrl: string; descricao: string };
export const publica = (f: Foto): FotoPublica => ({ banco: f.banco, bancoNome: INFO[f.banco].nome, id: f.id, miniatura: f.miniatura, autor: f.autor, autorUrl: f.autorUrl, descricao: f.descricao });

/**
 * Busca com cache (5 minutos, ou 24 horas no Pixabay) e limites de pedidos por banco, por minuto e por hora,
 * para respeitar os limites gratuitos. Só busca que vai de fato à rede gasta o limite.
 */
export function criarBuscador(buscar: Buscar = padrao, agora: () => number = Date.now, porMinuto = 12, porHora: Record<Banco, number> = LIMITE_HORA): Buscador {
  const cache = new Map<string, { em: number; fotos: Foto[] }>();
  const vistas = new Map<string, Foto>();
  const limite = criarLimite(porMinuto, 60_000, agora);
  const limitesHora = Object.fromEntries(BANCOS.map((b) => [b, criarLimite(porHora[b], 3_600_000, agora)])) as Record<Banco, Limite>;
  const lembrar = (fotos: Foto[]) => {
    for (const f of fotos) { vistas.delete(`${f.banco}:${f.id}`); vistas.set(`${f.banco}:${f.id}`, f); }
    while (vistas.size > 400) vistas.delete(vistas.keys().next().value as string);
  };
  const guardada = (banco: Banco, q: string): Foto[] | null => {
    const g = cache.get(`${banco}|${q.toLowerCase()}`);
    return g && agora() - g.em < VALIDADE_CACHE[banco] ? g.fotos : null;
  };
  return {
    emCache(banco, consulta) {
      const q = limparConsulta(consulta);
      const fotos = q ? guardada(banco, q) : null;
      if (fotos) lembrar(fotos);
      return fotos;
    },
    async buscar(banco, chave, consulta) {
      const q = limparConsulta(consulta);
      if (!q) return { ok: false, motivo: "Digite o que você procura." };
      const k = `${banco}|${q.toLowerCase()}`;
      const guardado = guardada(banco, q);
      if (guardado) { lembrar(guardado); return { ok: true, fotos: guardado }; }
      if (limite.tentar(banco)) return { ok: false, motivo: `Muitas buscas seguidas no ${INFO[banco].nome}. Espere um minuto para buscar de novo.` };
      const espera = limitesHora[banco].tentar(banco);
      if (espera) return { ok: false, motivo: `O ${INFO[banco].nome} ficou de fora desta busca para não passar da cota grátis por hora. Ele volta em cerca de ${espera} min.` };
      let r;
      try {
        const { url, cabecalho } = PEDIDOS[banco](q, chave);
        r = await pedir(url, { headers: cabecalho }, buscar);
      } catch (e) {
        return { ok: false, motivo: semRede(e, `o ${INFO[banco].nome}`) };
      }
      if (r.status === 429) return { ok: false, motivo: `O ${INFO[banco].nome} pediu para esperar. O limite grátis de buscas por hora acabou, tente mais tarde.` };
      if (r.status === 401 || r.status === 403) return { ok: false, motivo: `O ${INFO[banco].nome} não aceitou a chave salva. Cole uma chave nova em Conexões.` };
      if (r.status !== 200) return { ok: false, motivo: `O ${INFO[banco].nome} não respondeu direito. Tente de novo em instantes.` };
      const fotos = CONVERSOR[banco](r.json);
      cache.set(k, { em: agora(), fotos });
      lembrar(fotos);
      while (cache.size > 100) cache.delete(cache.keys().next().value as string);
      return { ok: true, fotos };
    },
    lembrada: (b, id) => vistas.get(`${b}:${id}`) ?? null,
  };
}

const memoria = globalThis as typeof globalThis & { __estudioBuscador?: Buscador };
export const buscador = (): Buscador => (memoria.__estudioBuscador ??= criarBuscador());

/** Intercala as fotos dos bancos, uma de cada vez, para a grade não ficar com um banco só no começo. */
export function intercalar(listas: Foto[][]): Foto[] {
  const out: Foto[] = [];
  const n = Math.max(0, ...listas.map((l) => l.length));
  for (let i = 0; i < n; i++) for (const l of listas) if (l[i]) out.push(l[i]);
  return out;
}

// ---------------------------------------------------------------- salvar

export type Credito = {
  banco: Banco; banco_nome: string; autor: string; autor_url: string; pagina_url: string; licenca: string; licenca_url: string;
  descricao: string; arquivo: string; largura: number; altura: number; baixado_em: string; credito: string;
};

export const textoDeCredito = (autor: string, banco: Banco): string => `Foto de ${autor} no ${INFO[banco].nome}`;
export const NOME_SEGURO = /^(pexels|pixabay|unsplash)-[0-9a-f]{12}\.(jpg|png|webp)$/;

const ASSINATURAS: Record<string, (b: Uint8Array) => boolean> = {
  jpg: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  png: (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47,
  webp: (b) => b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50,
};

type Baixada = { ok: true; bytes: Buffer; ext: string } | Falha;

/** Baixa uma imagem. Segue no máximo 3 redirecionamentos, e só para endereços https da lista do mesmo banco. */
export async function baixarImagem(banco: Banco, url: string, buscar: Buscar = padrao): Promise<Baixada> {
  let atual = urlImagem(banco, url);
  if (!atual) return { ok: false, motivo: "Esse endereço de imagem não é de um banco permitido, então não baixei." };
  for (let salto = 0; salto <= MAX_REDIRECIONAMENTOS; salto++) {
    let r: Response;
    try {
      r = await buscar(atual, { cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(TEMPO_BAIXAR_MS), headers: { Accept: "image/jpeg,image/png,image/webp" } });
    } catch {
      return { ok: false, motivo: "Não consegui baixar a foto agora. Confira a internet e tente de novo." };
    }
    if (r.status >= 300 && r.status < 400) {
      const destino = (() => { try { return new URL(r.headers.get("location") ?? "", atual as string).toString(); } catch { return ""; } })();
      const permitido = urlImagem(banco, destino);
      void r.body?.cancel().catch(() => undefined);
      if (!permitido) return { ok: false, motivo: "O banco mandou a foto para um endereço fora da lista permitida, então não baixei." };
      atual = permitido;
      continue;
    }
    if (r.status !== 200) { void r.body?.cancel().catch(() => undefined); return { ok: false, motivo: "O banco não entregou a foto. Busque de novo e tente salvar outra vez." }; }
    const tipo = (r.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
    const ext = TIPOS[tipo];
    if (!ext) { void r.body?.cancel().catch(() => undefined); return { ok: false, motivo: "O arquivo que veio não é uma imagem JPEG, PNG ou WebP, então não salvei." }; }
    const declarado = Number(r.headers.get("content-length") ?? 0);
    if (declarado > MAX_BYTES) { void r.body?.cancel().catch(() => undefined); return { ok: false, motivo: "A foto é grande demais (mais de 25 MB), então não salvei." }; }
    const partes: Uint8Array[] = [];
    let total = 0;
    const leitor = r.body?.getReader();
    if (!leitor) return { ok: false, motivo: "O banco não entregou a foto. Tente de novo." };
    try {
      for (;;) {
        const { done, value } = await leitor.read();
        if (done) break;
        total += value.length;
        if (total > MAX_BYTES) { void leitor.cancel().catch(() => undefined); return { ok: false, motivo: "A foto é grande demais (mais de 25 MB), então não salvei." }; }
        partes.push(value);
      }
    } catch {
      return { ok: false, motivo: "A conexão caiu no meio do download. Tente de novo." };
    }
    const bytes = Buffer.concat(partes);
    if (!bytes.length || !ASSINATURAS[ext](bytes)) return { ok: false, motivo: "O arquivo que veio não é uma imagem de verdade, então não salvei." };
    return { ok: true, bytes, ext };
  }
  return { ok: false, motivo: "O banco mandou a foto por caminhos demais, então parei." };
}

/** Teto da biblioteca: o disco do computador da pessoa não é infinito. */
export type Teto = { fotos: number; bytes: number };
export const TETO: Teto = { fotos: 500, bytes: 2 * 1024 * 1024 * 1024 };
const MSG_CHEIA = "A biblioteca chegou ao limite (500 fotos ou 2 GB). Apague algumas fotos salvas e tente de novo.";

/** Quantas fotos e quantos bytes a pasta já tem (conta os arquivos de imagem e os .json de crédito). */
export function usoBiblioteca(pasta: string): { fotos: number; bytes: number } {
  let fotos = 0, bytes = 0;
  if (!existsSync(pasta)) return { fotos, bytes };
  for (const arq of readdirSync(pasta)) {
    try {
      const st = statSync(join(pasta, arq));
      if (!st.isFile()) continue;
      bytes += st.size;
      if (NOME_SEGURO.test(arq)) fotos++;
    } catch { /* sumiu no meio */ }
  }
  return { fotos, bytes };
}

/** Apaga uma foto salva e o .json de crédito dela. O nome é validado: nunca vira caminho fora da biblioteca. */
export function apagarFoto(pastaDados: string, nome: unknown): { ok: true } | Falha {
  if (typeof nome !== "string" || !NOME_SEGURO.test(nome)) return { ok: false, motivo: "Esse nome de foto não vale." };
  const pasta = join(pastaDados, "biblioteca");
  const arquivo = join(pasta, nome);
  if (!existsSync(arquivo)) return { ok: false, motivo: "Essa foto já não está na biblioteca." };
  try {
    rmSync(arquivo, { force: true });
    rmSync(join(pasta, `${nome.replace(/\.[a-z]+$/, "")}.json`), { force: true });
  } catch {
    return { ok: false, motivo: "Não consegui apagar a foto. Confira se a pasta de dados aceita escrita." };
  }
  return { ok: true };
}

function gravarNovo(caminho: string, dados: Buffer): void {
  const fd = openSync(caminho, "wx", 0o600);
  try { writeSync(fd, dados); } finally { closeSync(fd); }
}

/**
 * Salva a foto em <dados>/biblioteca com um nome que o servidor inventa, e o .json do crédito ao lado.
 * No Unsplash, avisa o banco do download (regra da API deles). Se isso falhar, a foto fica salva e o aviso diz.
 */
export async function salvarFoto(
  foto: Foto, pastaDados: string, chaveUnsplash: string, buscar: Buscar = padrao, teto: Teto = TETO,
): Promise<{ ok: true; nome: string; aviso?: string } | Falha> {
  const pasta = join(pastaDados, "biblioteca");
  const antes = usoBiblioteca(pasta);
  if (antes.fotos >= teto.fotos) return { ok: false, motivo: MSG_CHEIA };
  const b = await baixarImagem(foto.banco, foto.arquivo, buscar);
  if (!b.ok) return b;
  if (antes.bytes + b.bytes.length > teto.bytes) return { ok: false, motivo: MSG_CHEIA };
  mkdirSync(pasta, { recursive: true, mode: 0o700 });
  const base = `${foto.banco}-${randomBytes(6).toString("hex")}`;
  const nome = `${base}.${b.ext}`;
  const credito: Credito = {
    banco: foto.banco, banco_nome: INFO[foto.banco].nome, autor: foto.autor, autor_url: foto.autorUrl, pagina_url: foto.paginaUrl,
    licenca: INFO[foto.banco].licenca, licenca_url: INFO[foto.banco].licencaUrl, descricao: foto.descricao, arquivo: nome,
    largura: foto.largura, altura: foto.altura, baixado_em: new Date().toISOString(), credito: textoDeCredito(foto.autor, foto.banco),
  };
  try {
    gravarNovo(join(pasta, nome), b.bytes);
    gravarNovo(join(pasta, `${base}.json`), Buffer.from(JSON.stringify(credito, null, 1) + "\n"));
  } catch {
    rmSync(join(pasta, nome), { force: true });
    rmSync(join(pasta, `${base}.json`), { force: true });
    return { ok: false, motivo: "Não consegui gravar a foto. Confira se a pasta de dados aceita escrita." };
  }
  let aviso: string | undefined;
  if (foto.banco === "unsplash") {
    let r;
    try {
      const alvo = rastreioUnsplash(foto.rastreio);
      r = alvo ? await pedir(alvo, { headers: { Authorization: `Client-ID ${chaveUnsplash}` } }, buscar) : null;
    } catch { r = null; }
    if (!r || r.status !== 200) aviso = "A foto foi salva, mas não consegui avisar o Unsplash do download. Tente salvar de novo mais tarde se quiser registrar.";
  }
  return { ok: true, nome, aviso };
}

// ---------------------------------------------------------------- biblioteca

/** As fotos já salvas, da mais nova para a mais velha. Ignora o que não tem o nome seguro ou o .json de crédito. */
export function listarBiblioteca(pastaDados: string): Credito[] {
  const pasta = join(pastaDados, "biblioteca");
  if (!existsSync(pasta)) return [];
  const lista: Credito[] = [];
  for (const arq of readdirSync(pasta)) {
    if (!arq.endsWith(".json")) continue;
    try {
      const c = JSON.parse(readFileSync(join(pasta, arq), "utf-8")) as Credito;
      if (NOME_SEGURO.test(c.arquivo) && c.arquivo.startsWith(arq.slice(0, -5)) && existsSync(join(pasta, c.arquivo)) && BANCOS.includes(c.banco)) {
        lista.push({ ...c, autor: texto(c.autor), credito: texto(c.credito, 200), descricao: texto(c.descricao, 200), autor_url: urlSite(c.banco, c.autor_url, INFO[c.banco].inicio), pagina_url: urlSite(c.banco, c.pagina_url, INFO[c.banco].inicio) });
      }
    } catch { /* arquivo de outro programa ou quebrado */ }
  }
  return lista.sort((a, b) => String(b.baixado_em).localeCompare(String(a.baixado_em))).slice(0, 60);
}
