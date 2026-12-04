// Testes dos serviços novos da tela Conexões (Pexels, Pixabay, Unsplash, Firecrawl, ElevenLabs, HeyGen), da máquina com GPU,
// do primeiro acesso e da tela Imagens. Rodam no node, com rede simulada e pastas temporárias. Chaves aqui são todas falsas.
import test from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const lib = (n) => import(new URL(`../painel/src/lib/${n}.ts`, import.meta.url));
const redes = await lib("redes");
const { gravarSegredos, removerSegredos } = await lib("segredos");
const { lerPreferencias, aplicarPreferencias, atualizarConexoes, lerConexoes } = await lib("preferencias");
const primeiro = await lib("primeiro");
const gpu = await lib("gpu");
const img = await lib("imagens");
const { SERVICOS, ITENS } = await lib("catalogo");

const pasta = () => mkdtempSync(join(tmpdir(), "estudio-servicos-"));
const resp = (status, corpo) => new Response(JSON.stringify(corpo), { status, headers: { "content-type": "application/json" } });
const CHAVE = "CHAVE_FALSA_DE_TESTE_0123456789abcdef";

/** Rede de mentira que anota cada pedido. */
function rede(responder) {
  const pedidos = [];
  const buscar = async (url, init = {}) => {
    pedidos.push({ url: String(url), cab: init.headers ?? {}, redirect: init.redirect });
    return responder(String(url), init);
  };
  return { buscar, pedidos };
}

// ---------------------------------------------------------------- validação das chaves

const CASOS = [
  { nome: "pexels", fn: "consultarPexels", host: "api.pexels.com", cab: (c) => ({ Authorization: c }), certa: () => resp(200, { photos: [] }), resumo: "Conectado" },
  { nome: "pixabay", fn: "consultarPixabay", host: "pixabay.com", cab: () => ({}), certa: () => resp(200, { hits: [] }), resumo: "Conectado" },
  { nome: "unsplash", fn: "consultarUnsplash", host: "api.unsplash.com", cab: (c) => ({ Authorization: `Client-ID ${c}` }), certa: () => resp(200, { results: [] }), resumo: "Conectado" },
  { nome: "firecrawl", fn: "consultarFirecrawl", host: "api.firecrawl.dev", cab: (c) => ({ Authorization: `Bearer ${c}` }), certa: () => resp(200, { success: true, data: { remainingCredits: 1200 } }), resumo: "1.200 créditos restantes" },
  { nome: "elevenlabs", fn: "consultarElevenLabs", host: "api.elevenlabs.io", cab: (c) => ({ "xi-api-key": c }), certa: () => resp(200, { character_limit: 10000, character_count: 1000 }), resumo: "9.000 caracteres livres" },
  { nome: "heygen", fn: "consultarHeygen", host: "api.heygen.com", cab: (c) => ({ "X-Api-Key": c }), certa: () => resp(200, { data: { wallet: { currency: "usd", remaining_balance: 12.5 } } }), resumo: "Saldo de 12,5 USD" },
];

for (const c of CASOS) {
  test(`${c.nome}: chave certa conecta, vai ao host fixo por https e não segue redirecionamento`, async () => {
    const { buscar, pedidos } = rede(c.certa);
    const r = await redes[c.fn](CHAVE, buscar);
    assert.deepEqual(r, { ok: true, resumo: c.resumo });
    assert.equal(pedidos.length, 1);
    const u = new URL(pedidos[0].url);
    assert.equal(u.protocol, "https:");
    assert.equal(u.hostname, c.host);
    assert.equal(pedidos[0].redirect, "error");
    for (const [k, v] of Object.entries(c.cab(CHAVE))) assert.equal(pedidos[0].cab[k], v);
  });

  test(`${c.nome}: chave errada diz o motivo sem repetir a chave nem a resposta`, async () => {
    const { buscar } = rede(() => resp(401, { error: `bad key ${CHAVE}`, message: "SEGREDO_DA_RESPOSTA" }));
    const r = await redes[c.fn](CHAVE, buscar);
    assert.equal(r.ok, false);
    assert.match(r.motivo, /não aceitou essa chave/);
    assert.ok(!r.motivo.includes(CHAVE) && !r.motivo.includes("SEGREDO_DA_RESPOSTA"));
  });

  test(`${c.nome}: serviço fora do ar ou sem internet vira frase humana`, async () => {
    const fora = await redes[c.fn](CHAVE, rede(() => resp(503, {})).buscar);
    assert.equal(fora.ok, false);
    assert.match(fora.motivo, /recusou o pedido|esperar/);
    const semNet = await redes[c.fn](CHAVE, async () => { throw new TypeError(`fetch failed ${CHAVE}`); });
    assert.equal(semNet.ok, false);
    assert.match(semNet.motivo, /Não consegui falar/);
    assert.ok(!semNet.motivo.includes(CHAVE));
    const demora = await redes[c.fn](CHAVE, async () => { const e = new Error("t"); e.name = "TimeoutError"; throw e; });
    assert.match(demora.motivo, /demorou demais/);
  });

  test(`${c.nome}: texto que não parece chave nem chega à rede`, async () => {
    const { buscar, pedidos } = rede(c.certa);
    for (const ruim of ["curta", "com espaço no meio 12345678", "linha\nquebrada12345678", "x".repeat(400), "<script>alert(1)</script>"]) {
      const r = await redes[c.fn](ruim, buscar);
      assert.equal(r.ok, false);
      assert.match(r.motivo, /não parece uma chave/);
    }
    assert.equal(pedidos.length, 0);
  });
}

test("pixabay: a chave vai na URL só com escape", async () => {
  const { buscar, pedidos } = rede(() => resp(200, { hits: [] }));
  await redes.consultarPixabay("abc123-def456+/=ghi", buscar);
  assert.ok(pedidos[0].url.includes("key=abc123-def456%2B%2F%3Dghi"));
});

test("heygen: conta sem carteira ainda conecta, sem inventar saldo", async () => {
  const r = await redes.consultarHeygen(CHAVE, rede(() => resp(200, { data: { billing_type: "subscription" } })).buscar);
  assert.equal(r.ok, true);
  assert.ok(!/\d/.test(r.resumo));
});

test("firecrawl: resposta 200 sem o campo esperado não vira conectado", async () => {
  const r = await redes.consultarFirecrawl(CHAVE, rede(() => resp(200, { data: {} })).buscar);
  assert.equal(r.ok, false);
});

test("o catálogo cobre os seis serviços, com link https e variável padrão", () => {
  assert.deepEqual(SERVICOS.map((s) => s.id), ["pexels", "pixabay", "unsplash", "firecrawl", "elevenlabs", "heygen"]);
  for (const s of SERVICOS) {
    assert.match(s.criarConta, /^https:\/\//);
    assert.match(s.paginaChave, /^https:\/\//);
    assert.match(s.varPadrao, /^[A-Z_]+$/);
    // quem ainda não tem função diz isso com clareza
    if (s.funcao === "breve") assert.match(s.hoje, /próxima versão/);
  }
  assert.deepEqual(SERVICOS.map((s) => s.varPadrao), ["PEXELS_API_KEY", "PIXABAY_API_KEY", "UNSPLASH_ACCESS_KEY", "FIRECRAWL_API_KEY", "ELEVENLABS_API_KEY", "HEYGEN_API_KEY"]);
});

test("texto visível sem travessão e sem palavras de Portugal", () => {
  const todo = JSON.stringify([SERVICOS, ITENS]);
  assert.ok(!todo.includes("—") && !todo.includes("–"));
  assert.ok(!/\b(ecrã|ficheiro|telemóvel|utilizador|registo)\b/i.test(todo));
});

// ---------------------------------------------------------------- gravar e remover segredos

test("segredos: a chave nova entra, as outras ficam, e remover tira só a dela", () => {
  const arq = join(pasta(), "segredos");
  writeFileSync(arq, "# meus segredos\nPAINEL_SENHA=abc\n", { mode: 0o644 });
  gravarSegredos(arq, { PEXELS_API_KEY: CHAVE });
  gravarSegredos(arq, { PIXABAY_API_KEY: "outra-chave-1234" });
  assert.equal(readFileSync(arq, "utf-8"), `# meus segredos\nPAINEL_SENHA=abc\nPEXELS_API_KEY=${CHAVE}\nPIXABAY_API_KEY=outra-chave-1234\n`);
  assert.equal(statSync(arq).mode & 0o777, 0o600);
  removerSegredos(arq, ["PEXELS_API_KEY"]);
  assert.equal(readFileSync(arq, "utf-8"), "# meus segredos\nPAINEL_SENHA=abc\nPIXABAY_API_KEY=outra-chave-1234\n");
  removerSegredos(arq, ["NAO_EXISTE"]);
  removerSegredos(join(pasta(), "nao-existe"), ["X"]);
  assert.equal(readFileSync(arq, "utf-8"), "# meus segredos\nPAINEL_SENHA=abc\nPIXABAY_API_KEY=outra-chave-1234\n");
});

test("segredos: valor com quebra de linha não é gravado", () => {
  const arq = join(pasta(), "segredos");
  assert.throws(() => gravarSegredos(arq, { PEXELS_API_KEY: "a\nB=2" }));
  assert.equal(existsSync(arq), false);
});

// ---------------------------------------------------------------- primeiro acesso

const IDS = ITENS.map((i) => i.id);

test("primeiro acesso: instalação nova é levada para a tela, e concluir encerra", () => {
  const p = pasta();
  let est = primeiro.lerPrimeiroAcesso(lerConexoes(p), IDS);
  assert.deepEqual(est, { concluido: false, escolhas: {} });
  assert.equal(primeiro.primeiroAcessoPendente(est, false), true);
  atualizarConexoes(p, (a) => primeiro.comConcluido(a, IDS, true));
  est = primeiro.lerPrimeiroAcesso(lerConexoes(p), IDS);
  assert.equal(est.concluido, true);
  assert.equal(primeiro.primeiroAcessoPendente(est, false), false);
});

test("primeiro acesso: instalação que já tem rede conectada não é forçada", () => {
  const est = primeiro.lerPrimeiroAcesso({}, IDS);
  assert.equal(primeiro.primeiroAcessoPendente(est, true), false);
});

test("primeiro acesso: 'depois' e 'não vou usar' ficam em conexoes.json, e dá para desfazer", () => {
  const p = pasta();
  atualizarConexoes(p, (a) => primeiro.comEscolha(a, IDS, "heygen", "nao"));
  atualizarConexoes(p, (a) => primeiro.comEscolha(a, IDS, "pexels", "depois"));
  assert.deepEqual(JSON.parse(readFileSync(join(p, "conexoes.json"), "utf-8")).primeiro_acesso, { concluido: false, escolhas: { heygen: "nao", pexels: "depois" } });
  // quem já escolheu algo já viu a tela, então não é levado de novo
  assert.equal(primeiro.primeiroAcessoPendente(primeiro.lerPrimeiroAcesso(lerConexoes(p), IDS), false), false);
  atualizarConexoes(p, (a) => primeiro.comEscolha(a, IDS, "heygen", null));
  assert.deepEqual(primeiro.lerPrimeiroAcesso(lerConexoes(p), IDS).escolhas, { pexels: "depois" });
});

test("primeiro acesso: escolha inventada ou de item desconhecido é ignorada, e o resto do arquivo é mantido", () => {
  const p = pasta();
  writeFileSync(join(p, "conexoes.json"), JSON.stringify({ instagram: { ativo: true }, primeiro_acesso: { escolhas: { pexels: "talvez", ninguem: "nao", gpu: "nao" } } }));
  assert.deepEqual(primeiro.lerPrimeiroAcesso(lerConexoes(p), IDS).escolhas, { gpu: "nao" });
  atualizarConexoes(p, (a) => primeiro.comEscolha(a, IDS, "unsplash", "depois"));
  assert.deepEqual(lerPreferencias(p).instagram, { ativo: true });
});

test("primeiro acesso: lista os grupos pedidos e marca TikTok e anúncios como 'chega em breve'", () => {
  const grupos = [...new Set(ITENS.map((i) => i.grupo))];
  for (const g of ["Publicar", "Avisos", "Acesso", "Imagens", "Pesquisa", "Voz", "Avatar", "Máquina com GPU"]) assert.ok(grupos.includes(g), g);
  assert.deepEqual(ITENS.filter((i) => i.breve).map((i) => i.id), ["tiktok", "anuncios"]);
});

// ---------------------------------------------------------------- host ssh e teste da GPU

test("host ssh: aceita apelido e usuario@host", () => {
  for (const ok of ["maquina-gpu", "gpu_1", "usuario@192.168.0.20", "ana@estudio.exemplo.com", "a", "mr.white"]) assert.equal(gpu.hostSshValido(ok), true, ok);
});

test("host ssh: recusa espaço, ponto e vírgula, crase, cifrão, hífen inicial e outros símbolos", () => {
  const ruins = ["a b", "usuario@host extra", "a;b", "a`b`", "$(id)", "a$b", "-oProxyCommand=x", "-v", "u@-host", "a|b", "a&b", "a>b", "a'b", 'a"b', "a\nb", "a\\b", "", " ", "@host", "u@@h", "a(b)", "a{b}", "a*b", "a!b", "x".repeat(200)];
  for (const r of ruins) assert.equal(gpu.hostSshValido(r), false, JSON.stringify(r));
});

test("gpu: pasta de trabalho e sistema são validados", () => {
  assert.equal(gpu.pastaGpuValida("C:/Estudio"), true);
  assert.equal(gpu.pastaGpuValida("/home/usuario/estudio gpu"), true);
  for (const r of ["a;b", "$(x)", "a`b`", "a|b", "", " x"]) assert.equal(gpu.pastaGpuValida(r), false, r);
  assert.equal(gpu.sistemaValido("windows") && gpu.sistemaValido("linux"), true);
  assert.equal(gpu.sistemaValido("mac"), false);
});

const ssh = (a, b) => async (host, comando) => (comando.startsWith("nvidia-smi") ? a : b);
const NVENC = " V....D h264_nvenc NVIDIA NVENC H.264\n V....D hevc_nvenc NVENC HEVC\n V..... libx264 x\n";

test("gpu: placa, temperatura e NVENC aparecem no teste", async () => {
  const r = await gpu.testarGpu("u@10.0.0.9", ssh({ codigo: 0, saida: "NVIDIA GeForce RTX 3050, 6144 MiB, 47\n", erro: "" }, { codigo: 0, saida: NVENC, erro: "" }));
  assert.deepEqual(r, { ok: true, placa: "NVIDIA GeForce RTX 3050", memoria: "6144 MiB", temperatura: "47 °C", nvenc: ["h264_nvenc", "hevc_nvenc"] });
});

test("gpu: host inválido nunca chega ao ssh", async () => {
  let chamou = false;
  const r = await gpu.testarGpu("a;b", async () => { chamou = true; return { codigo: 0, saida: "", erro: "" }; });
  assert.equal(r.ok, false);
  assert.equal(chamou, false);
});

test("gpu: falhas viram frases (sem ssh, sem acesso, sem driver, sem ffmpeg, sem NVENC)", async () => {
  const cenarios = [
    [{ codigo: 127, saida: "", erro: "", semSsh: true }, null, /ssh não está instalado/],
    [{ codigo: 127, saida: "", erro: "bash: nvidia-smi: command not found" }, null, /nvidia-smi não existe na máquina de lá/],
    [{ codigo: 255, saida: "", erro: "Permission denied (publickey)" }, null, /GPU-SSH\.md/],
    [{ codigo: 1, saida: "", erro: "" }, null, /nvidia-smi não respondeu/],
    [{ codigo: 0, saida: "RTX 3050, 6144 MiB, 40\n", erro: "" }, { codigo: 1, saida: "", erro: "nao achei" }, /não achei o ffmpeg/],
    [{ codigo: 0, saida: "RTX 3050, 6144 MiB, 40\n", erro: "" }, { codigo: 0, saida: " V..... libx264 x\n", erro: "" }, /não tem NVENC/],
  ];
  for (const [a, b, esperado] of cenarios) {
    const r = await gpu.testarGpu("u@10.0.0.9", ssh(a, b));
    assert.equal(r.ok, false);
    assert.match(r.motivo, esperado);
  }
});

test("gpu: o teste usa execFile, sem shell, com BatchMode e o host depois de --", async () => {
  const fonte = readFileSync(new URL("../painel/src/lib/gpu.ts", import.meta.url), "utf-8");
  assert.match(fonte, /execFile\("ssh"/);
  assert.ok(!/\bexec\(|execSync|spawnSync|shell\s*:\s*true|from "node:child_process"[^;]*\bexec\b/.test(fonte.replace(/execFile/g, "")), "nada de exec ou shell");
  // roda de verdade, com um ssh de mentira no PATH que só anota os argumentos
  const dir = pasta();
  const anota = join(dir, "args.txt");
  writeFileSync(join(dir, "ssh"), `#!/bin/sh\nprintf '%s\\n' "$@" > '${anota}'\necho "RTX 3050, 6144 MiB, 51"\n`);
  chmodSync(join(dir, "ssh"), 0o755);
  const antes = process.env.PATH;
  process.env.PATH = `${dir}:${antes}`;
  try {
    const r = await gpu.executarSsh("usuario@gpu.exemplo.com", "nvidia-smi --query-gpu=name");
    assert.equal(r.codigo, 0);
  } finally {
    process.env.PATH = antes;
  }
  const args = readFileSync(anota, "utf-8").trim().split("\n");
  assert.ok(args.includes("BatchMode=yes"));
  for (const o of ["ForwardAgent=no", "ForwardX11=no", "ClearAllForwardings=yes", "PermitLocalCommand=no"]) assert.ok(args.includes(o), o);
  assert.equal(args[args.indexOf("--") + 1], "usuario@gpu.exemplo.com");
  assert.equal(args[args.indexOf("--") + 2], "nvidia-smi --query-gpu=name");
});

test("gpu: conexoes.json vence o estudio.toml, e valor inválido é ignorado", () => {
  const p = pasta();
  const toml = { gpu: { ativo: false, host_ssh: "antigo@10.0.0.1", sistema: "linux", pasta: "x" } };
  writeFileSync(join(p, "conexoes.json"), JSON.stringify({ gpu: { ativo: true, host_ssh: "novo@10.0.0.2", sistema: "windows", pasta: "C:/Estudio" } }));
  assert.deepEqual(aplicarPreferencias(toml, lerPreferencias(p)).gpu, { ativo: true, host_ssh: "novo@10.0.0.2", sistema: "windows", pasta: "C:/Estudio" });
  writeFileSync(join(p, "conexoes.json"), JSON.stringify({ gpu: { host_ssh: "a;b", sistema: "mac", pasta: "$(x)", ativo: "sim" } }));
  assert.deepEqual(aplicarPreferencias(toml, lerPreferencias(p)).gpu, toml.gpu);
  // texto vazio apaga o host do toml
  writeFileSync(join(p, "conexoes.json"), JSON.stringify({ gpu: { ativo: false, host_ssh: "" } }));
  assert.deepEqual(aplicarPreferencias(toml, lerPreferencias(p)).gpu, { ativo: false, host_ssh: "", sistema: "linux", pasta: "x" });
});

// ---------------------------------------------------------------- imagens: busca

const JPEG = (n = 2048) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(n, 7)]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(100, 1)]);
const imagem = (bytes = JPEG(), tipo = "image/jpeg", extra = {}) => new Response(bytes, { status: 200, headers: { "content-type": tipo, ...extra } });

const PEXELS = { photos: [
  { id: 101, width: 4000, height: 3000, url: "https://www.pexels.com/photo/cafe-101/", photographer: "Ana Souza", photographer_url: "https://www.pexels.com/@ana", alt: "Xícara de café", src: { medium: "https://images.pexels.com/photos/101/m.jpeg", large2x: "https://images.pexels.com/photos/101/g.jpeg" } },
  { id: 102, width: 10, height: 10, url: "https://www.pexels.com/photo/x-102/", photographer: "Fora", src: { medium: "https://evil.example.com/m.jpeg", large2x: "https://evil.example.com/g.jpeg" } },
  { id: 103, width: 10, height: 10, url: "javascript:alert(1)", photographer: "Link mau", photographer_url: "javascript:alert(2)", src: { medium: "https://images.pexels.com/photos/103/m.jpeg", large2x: "https://images.pexels.com/photos/103/g.jpeg" } },
] };
const PIXABAY = { hits: [{ id: 7, user: "joao", user_id: 55, pageURL: "https://pixabay.com/photos/cafe-7/", tags: "café, mesa", webformatURL: "https://pixabay.com/get/abc_640.jpg", largeImageURL: "https://pixabay.com/get/abc_1280.jpg", imageWidth: 4000, imageHeight: 3000 }] };
const UNSPLASH = { results: [{ id: "Dwu85P9SOIk", width: 2448, height: 3264, alt_description: "pessoa tomando café", urls: { small: "https://images.unsplash.com/photo-1?w=400", regular: "https://images.unsplash.com/photo-1?w=1080" }, links: { html: "https://unsplash.com/photos/Dwu85P9SOIk", download_location: "https://api.unsplash.com/photos/Dwu85P9SOIk/download?ixid=M3w1MDM2NTR8MHwxfHNlYXJjaHwxfHxjYWZlfGVufDB8fHx8MTczMDAwMDAwMHww" }, user: { name: "Maria Lima", links: { html: "https://unsplash.com/@maria" } } }] };

test("busca: cada banco vira o mesmo formato, e item com host fora da lista ou link perigoso é descartado ou neutralizado", async () => {
  const b = img.criarBuscador(rede((u) => resp(200, u.includes("pexels") ? PEXELS : u.includes("pixabay") ? PIXABAY : UNSPLASH)).buscar);
  const p = await b.buscar("pexels", CHAVE, "café");
  assert.equal(p.ok, true);
  assert.deepEqual(p.fotos.map((f) => f.id), ["101", "103"], "a foto de evil.example.com sumiu");
  assert.equal(p.fotos[0].autor, "Ana Souza");
  assert.equal(p.fotos[0].autorUrl, "https://www.pexels.com/@ana");
  assert.equal(p.fotos[1].autorUrl, "https://www.pexels.com/", "javascript: virou o início do banco");
  assert.equal(p.fotos[1].paginaUrl, "https://www.pexels.com/");
  const x = await b.buscar("pixabay", CHAVE, "café");
  assert.equal(x.fotos[0].autorUrl, "https://pixabay.com/users/joao-55/");
  const u = await b.buscar("unsplash", CHAVE, "café");
  assert.ok(u.fotos[0].autorUrl.includes("utm_source=") && u.fotos[0].paginaUrl.includes("utm_medium=referral"));
  assert.equal(u.fotos[0].rastreio, "https://api.unsplash.com/photos/Dwu85P9SOIk/download?ixid=M3w1MDM2NTR8MHwxfHNlYXJjaHwxfHxjYWZlfGVufDB8fHx8MTczMDAwMDAwMHww", "a query com ixid fica intacta");
  assert.equal(u.fotos.length, 1, "a foto com rastreio real não é descartada");
  assert.equal(b.lembrada("unsplash", "Dwu85P9SOIk").autor, "Maria Lima");
  assert.equal(b.lembrada("unsplash", "inexistente"), null);
});

test("busca: cache de 5 minutos e limite por minuto protegem o plano gratuito", async () => {
  let agora = 1_000_000;
  const { buscar, pedidos } = rede(() => resp(200, PEXELS));
  const b = img.criarBuscador(buscar, () => agora, 3);
  await b.buscar("pexels", CHAVE, "café");
  await b.buscar("pexels", CHAVE, "  CAFÉ ");
  assert.equal(pedidos.length, 1, "mesma busca vem do cache");
  agora += 60_000 * 6;
  await b.buscar("pexels", CHAVE, "café");
  assert.equal(pedidos.length, 2, "depois de 5 minutos busca de novo");
  await b.buscar("pexels", CHAVE, "um");
  await b.buscar("pexels", CHAVE, "dois");
  const r = await b.buscar("pexels", CHAVE, "três");
  assert.equal(r.ok, false);
  assert.match(r.motivo, /Muitas buscas seguidas/);
  assert.equal(pedidos.length, 4);
  agora += 61_000;
  assert.equal((await b.buscar("pexels", CHAVE, "três")).ok, true);
});

test("busca: erros do banco viram frases, e a consulta é limpa", async () => {
  const b = (s) => img.criarBuscador(rede(() => resp(s, {})).buscar);
  assert.match((await b(429).buscar("pexels", CHAVE, "a")).motivo, /limite grátis/);
  assert.match((await b(401).buscar("unsplash", CHAVE, "a")).motivo, /não aceitou a chave/);
  assert.match((await b(500).buscar("pixabay", CHAVE, "a")).motivo, /não respondeu direito/);
  assert.match((await b(200).buscar("pixabay", CHAVE, "  ")).motivo, /Digite o que/);
  assert.equal(img.limparConsulta("a\u0000b\n\nc".padEnd(300, "x")).length, 100);
  const { buscar, pedidos } = rede(() => resp(200, PEXELS));
  await img.criarBuscador(buscar).buscar("pexels", CHAVE, "a&b=c d");
  assert.ok(pedidos[0].url.includes("query=a%26b%3Dc%20d"));
});

// ---------------------------------------------------------------- imagens: baixar e salvar

const FOTO = (extra = {}) => ({ banco: "pexels", id: "101", miniatura: "https://images.pexels.com/photos/101/m.jpeg", arquivo: "https://images.pexels.com/photos/101/g.jpeg", autor: "Ana Souza", autorUrl: "https://www.pexels.com/@ana", paginaUrl: "https://www.pexels.com/photo/cafe-101/", descricao: "Xícara de café", largura: 4000, altura: 3000, ...extra });

test("download: salva com nome do servidor e o .json de crédito ao lado", async () => {
  const dados = pasta();
  const { buscar, pedidos } = rede(() => imagem());
  const r = await img.salvarFoto(FOTO({ id: "../../etc/passwd", autor: "../x" }), dados, "", buscar);
  assert.equal(r.ok, true);
  assert.match(r.nome, img.NOME_SEGURO);
  assert.ok(r.nome.startsWith("pexels-") && r.nome.endsWith(".jpg"));
  assert.equal(pedidos[0].redirect, "manual");
  const lib = join(dados, "biblioteca");
  const arquivos = readdirSync(lib).sort();
  assert.equal(arquivos.length, 2);
  const credito = JSON.parse(readFileSync(join(lib, r.nome.replace(/\.jpg$/, ".json")), "utf-8"));
  assert.equal(credito.autor, "../x");
  assert.equal(credito.banco, "pexels");
  assert.equal(credito.arquivo, r.nome);
  assert.equal(credito.licenca, "Licença do Pexels");
  assert.equal(credito.credito, "Foto de ../x no Pexels");
  assert.equal(credito.pagina_url, "https://www.pexels.com/photo/cafe-101/");
  assert.equal(statSync(join(lib, r.nome)).mode & 0o777, 0o600);
  assert.deepEqual(readFileSync(join(lib, r.nome)), JPEG());
});

test("download: dois salvamentos da mesma foto nunca colidem no nome", async () => {
  const dados = pasta();
  const buscar = rede(() => imagem()).buscar;
  const a = await img.salvarFoto(FOTO(), dados, "", buscar);
  const b = await img.salvarFoto(FOTO(), dados, "", buscar);
  assert.notEqual(a.nome, b.nome);
});

test("download: host fora da lista é recusado sem chamar a rede", async () => {
  const dados = pasta();
  for (const url of ["https://evil.example.com/a.jpg", "https://images.pexels.com.evil.example.com/a.jpg", "https://pixabay.com@evil.example.com/a.jpg", "https://images.unsplash.com/a.jpg", "file:///etc/passwd", "ftp://images.pexels.com/a.jpg", "not a url", "https://images.pexels.com:8443/a.jpg"]) {
    const { buscar, pedidos } = rede(() => imagem());
    const r = await img.salvarFoto(FOTO({ arquivo: url }), dados, "", buscar);
    assert.equal(r.ok, false, url);
    assert.equal(pedidos.length, 0, url);
  }
  assert.equal(existsSync(join(dados, "biblioteca")), false);
});

test("download: http puro é recusado", async () => {
  const { buscar, pedidos } = rede(() => imagem());
  const r = await img.salvarFoto(FOTO({ arquivo: "http://images.pexels.com/photos/101/g.jpeg" }), pasta(), "", buscar);
  assert.equal(r.ok, false);
  assert.equal(pedidos.length, 0);
});

test("download: redirecionamento para fora da lista ou para http é recusado, para dentro da lista é seguido", async () => {
  for (const destino of ["https://evil.example.com/a.jpg", "http://images.pexels.com/a.jpg", "https://images.unsplash.com/a.jpg", "//evil.example.com/a.jpg"]) {
    const { buscar, pedidos } = rede(() => new Response(null, { status: 302, headers: { location: destino } }));
    const r = await img.salvarFoto(FOTO(), pasta(), "", buscar);
    assert.equal(r.ok, false, destino);
    assert.equal(pedidos.length, 1, "não chegou a pedir o destino");
  }
  const dados = pasta();
  const { buscar, pedidos } = rede((u) => (u.endsWith("/g.jpeg") ? new Response(null, { status: 301, headers: { location: "/photos/101/outro.jpeg" } }) : imagem()));
  const ok = await img.salvarFoto(FOTO(), dados, "", buscar);
  assert.equal(ok.ok, true);
  assert.equal(pedidos.length, 2);
  // laço de redirecionamentos
  const laco = rede(() => new Response(null, { status: 302, headers: { location: "/photos/101/g.jpeg" } }));
  assert.equal((await img.salvarFoto(FOTO(), pasta(), "", laco.buscar)).ok, false);
  assert.ok(laco.pedidos.length <= 4);
});

test("download: arquivo grande demais é recusado, pelo cabeçalho e pelo que realmente chega", async () => {
  const dados = pasta();
  const pelaCabecalho = rede(() => imagem(JPEG(), "image/jpeg", { "content-length": String(img.MAX_BYTES + 1) }));
  const a = await img.salvarFoto(FOTO(), dados, "", pelaCabecalho.buscar);
  assert.equal(a.ok, false);
  assert.match(a.motivo, /grande demais/);
  const grande = Buffer.alloc(img.MAX_BYTES + 10, 3);
  grande[0] = 0xff; grande[1] = 0xd8; grande[2] = 0xff;
  const pelaCorrente = rede(() => imagem(grande));
  const b = await img.salvarFoto(FOTO(), dados, "", pelaCorrente.buscar);
  assert.equal(b.ok, false);
  assert.match(b.motivo, /grande demais/);
  assert.equal(existsSync(join(dados, "biblioteca")), false, "nada foi gravado");
});

test("download: tipo que não é imagem é recusado, e o conteúdo precisa bater com o tipo", async () => {
  for (const [tipo, corpo] of [["text/html", "<html></html>"], ["image/svg+xml", "<svg onload=alert(1)/>"], ["application/octet-stream", JPEG()], ["", JPEG()]]) {
    const dados = pasta();
    const r = await img.salvarFoto(FOTO(), dados, "", rede(() => new Response(corpo, { status: 200, headers: tipo ? { "content-type": tipo } : {} })).buscar);
    assert.equal(r.ok, false, tipo);
    assert.equal(existsSync(join(dados, "biblioteca")), false);
  }
  // diz que é imagem, mas é HTML
  const falso = await img.salvarFoto(FOTO(), pasta(), "", rede(() => imagem(Buffer.from("<html>oi</html>"), "image/jpeg")).buscar);
  assert.equal(falso.ok, false);
  assert.match(falso.motivo, /não é uma imagem de verdade/);
  // PNG de verdade vira .png
  const png = await img.salvarFoto(FOTO(), pasta(), "", rede(() => imagem(PNG, "image/png")).buscar);
  assert.ok(png.nome.endsWith(".png"));
});

test("download: erro do banco ou queda de rede não grava nada", async () => {
  const dados = pasta();
  assert.equal((await img.salvarFoto(FOTO(), dados, "", rede(() => new Response("x", { status: 404 })).buscar)).ok, false);
  assert.equal((await img.salvarFoto(FOTO(), dados, "", async () => { throw new TypeError("fetch failed"); })).ok, false);
  assert.equal(existsSync(join(dados, "biblioteca")), false);
});

test("download: foto de um banco não pode apontar para o host de outro", async () => {
  const { buscar, pedidos } = rede(() => imagem());
  const r = await img.salvarFoto(FOTO({ banco: "pexels", arquivo: "https://images.unsplash.com/photo-1" }), pasta(), "", buscar);
  assert.equal(r.ok, false);
  assert.equal(pedidos.length, 0);
});

test("unsplash: ao salvar, o download_location é chamado com a chave do app", async () => {
  const dados = pasta();
  const unsplash = FOTO({ banco: "unsplash", id: "Dwu85P9SOIk", arquivo: "https://images.unsplash.com/photo-1?w=1080", rastreio: "https://api.unsplash.com/photos/Dwu85P9SOIk/download?ixid=M3w1MDM2NTR8MHwxfHNlYXJjaHwxfHxjYWZlfGVufDB8fHx8MTczMDAwMDAwMHww", autor: "Maria Lima" });
  const { buscar, pedidos } = rede((u) => (u.startsWith("https://api.unsplash.com/") ? resp(200, { url: "https://images.unsplash.com/x" }) : imagem()));
  const r = await img.salvarFoto(unsplash, dados, CHAVE, buscar);
  assert.equal(r.ok, true);
  assert.equal(r.aviso, undefined);
  const chamada = pedidos.find((p) => p.url.startsWith("https://api.unsplash.com/photos/"));
  assert.ok(chamada, "download_location foi chamado");
  assert.equal(chamada.cab.Authorization, `Client-ID ${CHAVE}`);
  assert.equal(chamada.url, "https://api.unsplash.com/photos/Dwu85P9SOIk/download?ixid=M3w1MDM2NTR8MHwxfHNlYXJjaHwxfHxjYWZlfGVufDB8fHx8MTczMDAwMDAwMHww", "chamado com a query intacta");
  // se o aviso falhar, a foto fica salva e a tela é avisada
  const falha = await img.salvarFoto(unsplash, pasta(), CHAVE, rede((u) => (u.startsWith("https://api.unsplash.com/") ? resp(500, {}) : imagem())).buscar);
  assert.equal(falha.ok, true);
  assert.match(falha.aviso, /não consegui avisar o Unsplash/);
  // rastreio que não é o da API oficial nunca é chamado
  const falso = rede(() => imagem());
  const r3 = await img.salvarFoto({ ...unsplash, rastreio: "https://evil.example.com/photos/x/download" }, pasta(), CHAVE, falso.buscar);
  assert.equal(r3.ok, true);
  assert.ok(!falso.pedidos.some((p) => p.url.includes("evil.example.com")));
});

test("biblioteca: lista as salvas com o crédito, e ignora nomes e arquivos que o servidor não criou", async () => {
  const dados = pasta();
  const buscar = rede(() => imagem()).buscar;
  const a = await img.salvarFoto(FOTO(), dados, "", buscar);
  const lib = join(dados, "biblioteca");
  writeFileSync(join(lib, "pexels-aaaaaaaaaaaa.json"), JSON.stringify({ banco: "pexels", autor: "x", arquivo: "../../etc/passwd" }));
  writeFileSync(join(lib, "estranho.json"), JSON.stringify({ banco: "pexels", arquivo: "estranho.jpg" }));
  writeFileSync(join(lib, "quebrado.json"), "{ nao e json");
  const lista = img.listarBiblioteca(dados);
  assert.equal(lista.length, 1);
  assert.equal(lista[0].arquivo, a.nome);
  assert.equal(lista[0].credito, "Foto de Ana Souza no Pexels");
  assert.deepEqual(img.listarBiblioteca(pasta()), []);
});

test("lista de hosts de imagem é só dos três bancos, todos https", () => {
  assert.deepEqual([...img.HOSTS_IMAGEM].sort(), ["cdn.pixabay.com", "images.pexels.com", "images.unsplash.com", "pixabay.com"]);
  assert.equal(img.MAX_BYTES, 25 * 1024 * 1024);
  assert.equal(img.textoDeCredito("Ana", "unsplash"), "Foto de Ana no Unsplash");
});

test("busca: o Pixabay fica em cache por 24 horas (exigência dele), os outros bancos por 5 minutos", async () => {
  let agora = 1_000_000;
  const { buscar, pedidos } = rede((u) => resp(200, u.includes("pixabay") ? PIXABAY : PEXELS));
  const b = img.criarBuscador(buscar, () => agora, 100);
  await b.buscar("pixabay", CHAVE, "café");
  await b.buscar("pexels", CHAVE, "café");
  agora += 6 * 60_000;
  await b.buscar("pixabay", CHAVE, "café");
  await b.buscar("pexels", CHAVE, "café");
  assert.equal(pedidos.length, 3, "só o Pexels refez o pedido depois de 6 minutos");
  agora += 24 * 3_600_000;
  await b.buscar("pixabay", CHAVE, "café");
  assert.equal(pedidos.length, 4);
});

test("heygen: o texto diz o tipo de cobrança quando a conta não tem carteira", async () => {
  const f = async (corpo) => (await redes.consultarHeygen(CHAVE, rede(() => resp(200, corpo)).buscar)).resumo;
  assert.match(await f({ data: { billing_type: "usage_based" } }), /cobra por uso e não tem saldo/);
  assert.match(await f({ data: { billing_type: "subscription" } }), /cobra por assinatura/);
  assert.match(await f({ data: {} }), /^Conectado\. Esta conta não tem saldo/);
});


// ---------------------------------------------------------------- revisão: unsplash, limites, ssh, biblioteca

const RAST = (q = "") => `https://api.unsplash.com/photos/Dwu85P9SOIk/download${q}`;

test("unsplash: rastreio só vale se for da API oficial, e aceita só o parâmetro ixid", () => {
  assert.equal(img.rastreioUnsplash(RAST()), RAST());
  assert.equal(img.rastreioUnsplash(RAST("?ixid=abc_DEF-123=")), RAST("?ixid=abc_DEF-123="));
  for (const ruim of [
    "https://evil.example.com/photos/Dwu85P9SOIk/download?ixid=a", "https://api.unsplash.com.evil.example.com/photos/Dwu85P9SOIk/download",
    "https://api.unsplash.com@evil.example.com/photos/Dwu85P9SOIk/download", "https://user:pw@api.unsplash.com/photos/Dwu85P9SOIk/download",
    "https://api.unsplash.com:8443/photos/Dwu85P9SOIk/download", "http://api.unsplash.com/photos/Dwu85P9SOIk/download",
    "https://api.unsplash.com/users/Dwu85P9SOIk/download", "https://api.unsplash.com/photos/Dwu85P9SOIk", "https://api.unsplash.com/photos/Dwu85P9SOIk/download/x",
    RAST("?ixid=a&x=1"), RAST("?x=1"), RAST("?ixid=a&ixid=b"), RAST("?ixid=a%20b"), RAST("?ixid=a#frag"), null, 42, "não é url",
  ]) assert.equal(img.rastreioUnsplash(ruim), null, String(ruim));
});

test("busca: limite por hora de cada banco, e os outros bancos seguem funcionando", async () => {
  let agora = 5_000_000;
  const { buscar, pedidos } = rede((u) => resp(200, u.includes("pexels") ? PEXELS : UNSPLASH));
  const b = img.criarBuscador(buscar, () => agora, 1000, { pexels: 150, pixabay: 600, unsplash: 3 });
  assert.deepEqual(img.LIMITE_HORA, { unsplash: 40, pexels: 150, pixabay: 600 });
  for (const q of ["a", "b", "c"]) assert.equal((await b.buscar("unsplash", CHAVE, q)).ok, true);
  const r = await b.buscar("unsplash", CHAVE, "d");
  assert.equal(r.ok, false);
  assert.match(r.motivo, /cota grátis por hora/);
  assert.equal(pedidos.length, 3, "a quarta nem saiu para a rede");
  assert.equal((await b.buscar("pexels", CHAVE, "d")).ok, true, "outro banco segue");
  assert.equal((await b.buscar("unsplash", CHAVE, "a")).ok, true, "o que está no cache não gasta limite");
  agora += 3_600_001;
  assert.equal((await b.buscar("unsplash", CHAVE, "d")).ok, true, "passou uma hora");
});

test("busca: a tela busca por envio de formulário (POST), e a URL com ?q= só lê o cache", () => {
  const le = (c) => readFileSync(new URL(`../painel/src/${c}`, import.meta.url), "utf-8");
  const pagina = le("app/(painel)/imagens/page.tsx");
  const comp = le("components/Imagens.tsx");
  assert.ok(!/\.buscar\(/.test(pagina), "a página não faz busca na rede");
  assert.match(pagina, /emCache\(/);
  assert.ok(!/method="get"/.test(pagina + comp));
  assert.match(comp, /useActionState<Busca, FormData>\(buscarImagens/);
  const b = img.criarBuscador(rede(() => resp(200, PEXELS)).buscar);
  assert.equal(b.emCache("pexels", "café"), null);
});

test("busca: foto que veio do cache também pode ser salva (vistas é preenchido)", async () => {
  const muitas = { photos: Array.from({ length: 450 }, (_, i) => ({ id: 1000 + i, width: 1, height: 1, url: "https://www.pexels.com/photo/x/", photographer: "Fulano", src: { medium: "https://images.pexels.com/photos/m.jpeg", large2x: "https://images.pexels.com/photos/g.jpeg" } })) };
  const { buscar, pedidos } = rede((u) => resp(200, u.includes("query=muitas") ? muitas : PEXELS));
  const b = img.criarBuscador(buscar);
  await b.buscar("pexels", CHAVE, "café");
  await b.buscar("pexels", CHAVE, "muitas");
  assert.equal(b.lembrada("pexels", "101"), null, "a lista longa empurrou a foto para fora da memória de vistas");
  assert.equal((await b.buscar("pexels", CHAVE, "café")).ok, true);
  assert.equal(pedidos.length, 2, "a segunda busca de café veio do cache");
  assert.equal(b.lembrada("pexels", "101").autor, "Ana Souza", "e a foto pode ser salva");
  await b.buscar("pexels", CHAVE, "muitas");
  assert.equal(b.lembrada("pexels", "101"), null);
  assert.ok(b.emCache("pexels", "café").length);
  assert.equal(b.lembrada("pexels", "101").autor, "Ana Souza", "emCache também lembra");
});

test("consulta: corta por pontos de código e nunca deixa par substituto solto", async () => {
  const q = img.limparConsulta("😀".repeat(150));
  assert.equal(Array.from(q).length, 100);
  assert.ok(!/[\uD800-\uDFFF](?![\uDC00-\uDFFF])/.test(q.replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g, "")), "sem metade de emoji");
  const solto = img.limparConsulta("café \uD83D");
  assert.equal(solto, "café");
  const { buscar, pedidos } = rede(() => resp(200, PEXELS));
  const r = await img.criarBuscador(buscar).buscar("pexels", CHAVE, "a".repeat(99) + "😀\uDE00x");
  assert.equal(r.ok, true);
  assert.ok(pedidos.length === 1 && !pedidos[0].url.includes("%ED"), "nada de byte inválido na URL");
});

test("gpu: o erro cru do ssh nunca vai para a mensagem, só frases fixas", async () => {
  const caso = async (erro) => (await gpu.testarGpu("u@10.0.0.9", ssh({ codigo: 255, saida: "", erro }, null))).motivo;
  assert.match(await caso("ssh: Could not resolve hostname maquina: Name or service not known"), /Não achei a máquina/);
  assert.match(await caso("u@10.0.0.9: Permission denied (publickey)."), /recusou a chave/);
  assert.match(await caso("tempo esgotado"), /tempo esgotou/);
  assert.match(await caso("algo estranho SEGREDO-123"), /outro erro/);
  for (const e of ["Permission denied (publickey).", "algo estranho SEGREDO-123", "Could not resolve hostname maquina"]) {
    const m = await caso(e);
    assert.ok(!m.includes("SEGREDO-123") && !m.includes("hostname maquina") && !m.includes("publickey"), m);
  }
});

test("gpu: ENOENT ao iniciar o ssh vira semSsh, e 127 do comando remoto é outra coisa", async () => {
  const dir = pasta();
  const antes = process.env.PATH;
  process.env.PATH = dir; // sem ssh no PATH
  try {
    const r = await gpu.executarSsh("usuario@gpu.exemplo.com", "nvidia-smi");
    assert.equal(r.semSsh, true);
    assert.match((await gpu.testarGpu("usuario@gpu.exemplo.com")).motivo, /ssh não está instalado/);
  } finally {
    process.env.PATH = antes;
  }
});

test("biblioteca: teto de 500 fotos e de 2 GB, com mensagem humana", async () => {
  const dados = pasta();
  const rede1 = rede(() => imagem());
  assert.equal((await img.salvarFoto(FOTO(), dados, "", rede1.buscar, { fotos: 2, bytes: 1 << 30 })).ok, true);
  assert.equal((await img.salvarFoto(FOTO(), dados, "", rede1.buscar, { fotos: 2, bytes: 1 << 30 })).ok, true);
  const n = rede1.pedidos.length;
  const cheia = await img.salvarFoto(FOTO(), dados, "", rede1.buscar, { fotos: 2, bytes: 1 << 30 });
  assert.equal(cheia.ok, false);
  assert.match(cheia.motivo, /Apague algumas fotos/);
  assert.equal(rede1.pedidos.length, n, "nem baixou");
  const pesada = await img.salvarFoto(FOTO(), pasta(), "", rede1.buscar, { fotos: 10, bytes: 1000 });
  assert.equal(pesada.ok, false);
  assert.match(pesada.motivo, /500 fotos ou 2 GB/);
  assert.deepEqual(img.TETO, { fotos: 500, bytes: 2 * 1024 ** 3 });
  assert.equal(img.usoBiblioteca(join(dados, "biblioteca")).fotos, 2);
});

test("biblioteca: apagar remove a imagem e o .json, e recusa nome que não é do servidor", async () => {
  const dados = pasta();
  const r = await img.salvarFoto(FOTO(), dados, "", rede(() => imagem()).buscar);
  const base = r.nome.replace(/\.jpg$/, "");
  for (const ruim of ["../x.jpg", "pexels-0123456789ab.jpg/../../x", "a.json", "", null, "pexels-ZZZZZZZZZZZZ.jpg", `${base}.jpg\0`]) {
    assert.equal(img.apagarFoto(dados, ruim).ok, false, String(ruim));
  }
  assert.ok(existsSync(join(dados, "biblioteca", r.nome)));
  assert.equal(img.apagarFoto(dados, r.nome).ok, true);
  assert.ok(!existsSync(join(dados, "biblioteca", r.nome)) && !existsSync(join(dados, "biblioteca", `${base}.json`)));
  assert.match(img.apagarFoto(dados, r.nome).motivo, /já não está/);
  assert.equal(img.listarBiblioteca(dados).length, 0);
});

test("telas: gravação que falha em Começar mostra mensagem, e remover chave diz o nome da variável", () => {
  const le = (c) => readFileSync(new URL(`../painel/src/${c}`, import.meta.url), "utf-8");
  const acoes = le("app/(painel)/comecar/acoes.ts");
  assert.equal((acoes.match(/redirect\("\/comecar\?erro=gravar"\)/g) ?? []).length, 2);
  assert.match(le("app/(painel)/comecar/page.tsx"), /erro === "gravar"/);
  assert.match(le("components/ConexoesServicos.tsx"), /variável \$\{c\.variavel\}/);
  assert.match(le("lib/conexoes.ts"), /variavel: nome/);
});
