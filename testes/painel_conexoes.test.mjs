// Testes da tela Conexões que rodam no node, com rede simulada e pastas temporárias.
// Rodados por testes/test_conexoes.py (node --test). Nada aqui toca a rede nem arquivos reais.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, statSync, readdirSync, symlinkSync, lstatSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHmac } from "node:crypto";

const lib = (n) => import(new URL(`../painel/src/lib/${n}.ts`, import.meta.url));
const { gravarSegredos, gravarJsonSeguro, gravarJsonJuntos, serializar, noAmbiente, motivoInvalido } = await lib("segredos");
const { lerPreferencias, aplicarPreferencias, atualizarConexoes, lerConexoes, valorOuPadrao } = await lib("preferencias");
const redes = await lib("redes");
const { conexaoSegura, criarLimite, veioPorProxy, montarEstado, estadoValido, hostDiferente, VALIDADE_ESTADO_MS } = await lib("seguranca");

const pasta = () => mkdtempSync(join(tmpdir(), "estudio-conexoes-"));
const modo = (p) => statSync(p).mode & 0o777;
const resp = (status, corpo) => new Response(JSON.stringify(corpo), { status, headers: { "content-type": "application/json" } });
const TOKEN_FALSO = "IGAAFAKE_TOKEN_DE_TESTE_1234567890abcdef";
const SEGREDOS = "segredos-de-teste";

// ---------------------------------------------------------------- arquivo de segredos

test("segredos: arquivo novo nasce com 600 e a pasta com 700", () => {
  const p = pasta();
  const arq = join(p, "novo", SEGREDOS);
  gravarSegredos(arq, { A: "1", B: "2" });
  assert.equal(readFileSync(arq, "utf-8"), "A=1\nB=2\n");
  assert.equal(modo(arq), 0o600);
  assert.equal(modo(join(p, "novo")), 0o700);
});

test("segredos: preserva comentários e outras chaves, troca no lugar e acrescenta o que falta", () => {
  const arq = join(pasta(), SEGREDOS);
  writeFileSync(arq, "# meu comentário\nPAINEL_SENHA=abc=def\n\nTOKEN=velho\nOUTRA=x\nTOKEN=repetido\n", { mode: 0o644 });
  gravarSegredos(arq, { TOKEN: "novo", ID: "99" });
  assert.equal(readFileSync(arq, "utf-8"), "# meu comentário\nPAINEL_SENHA=abc=def\n\nTOKEN=novo\nOUTRA=x\nID=99\n");
  assert.equal(modo(arq), 0o600, "o arquivo antigo tinha 644 e passa a 600");
});

test("segredos: o valor é cru, tudo depois do primeiro =", () => {
  const arq = join(pasta(), SEGREDOS);
  const valor = "a=b\"c'd#e\\f $g";
  gravarSegredos(arq, { X: valor });
  assert.equal(readFileSync(arq, "utf-8"), `X=${valor}\n`);
});

test("segredos: recusa quebra de linha e não grava nada", () => {
  const arq = join(pasta(), SEGREDOS);
  writeFileSync(arq, "A=1\n", { mode: 0o600 });
  for (const ruim of ["a\nb", "a\rb", "a\x0bb", "a\x0cb", "a\x85b", "a b", "a b", "a\0b", " espaço", "fim "]) {
    assert.throws(() => gravarSegredos(arq, { B: "bom", X: ruim }), /./, JSON.stringify(ruim));
    assert.equal(readFileSync(arq, "utf-8"), "A=1\n", "nem a chave boa pode ter sido gravada");
  }
  assert.throws(() => gravarSegredos(arq, { "NOME RUIM": "1" }));
  assert.throws(() => gravarSegredos(arq, { A: "" }));
  assert.ok(motivoInvalido("A", "ok") === null);
});

test("segredos: não deixa arquivo temporário para trás", () => {
  const p = pasta();
  gravarSegredos(join(p, SEGREDOS), { A: "1" });
  gravarSegredos(join(p, SEGREDOS), { A: "2" });
  assert.deepEqual(readdirSync(p), [SEGREDOS]);
});

test("json seguro: 600, pasta 700 e conteúdo certo", () => {
  const p = pasta();
  const arq = join(p, "segredos", "t.json");
  gravarJsonSeguro(arq, { refresh_token: "r" });
  assert.deepEqual(JSON.parse(readFileSync(arq, "utf-8")), { refresh_token: "r" });
  assert.equal(modo(arq), 0o600);
  assert.equal(modo(join(p, "segredos")), 0o700);
});

// ---------------------------------------------------------------- conexoes.json

test("preferências: só valores válidos valem e o resto do toml segue", () => {
  const p = pasta();
  assert.deepEqual(lerPreferencias(p), {});
  writeFileSync(join(p, "conexoes.json"), JSON.stringify({ instagram: { ativo: "false" }, youtube: { ativo: false }, avisos: { modo: "sms" } }));
  assert.deepEqual(lerPreferencias(p), { youtube: { ativo: false } });
  writeFileSync(join(p, "conexoes.json"), "{ quebrado");
  assert.deepEqual(lerPreferencias(p), {});
  writeFileSync(join(p, "conexoes.json"), JSON.stringify({ instagram: { ativo: false }, avisos: { modo: "telegram" } }));
  const toml = { instagram: { ativo: true, var_token: "T" }, youtube: { ativo: true }, avisos: { modo: "nenhum", var_chat: "C" } };
  const ef = aplicarPreferencias(toml, lerPreferencias(p));
  assert.deepEqual(ef.instagram, { ativo: false, var_token: "T" });
  assert.deepEqual(ef.youtube, { ativo: true });
  assert.deepEqual(ef.avisos, { modo: "telegram", var_chat: "C" });
  assert.equal(toml.instagram.ativo, true, "o toml original não muda");
});

test("preferências: atualizar mantém as chaves que não tocou e grava com 600", () => {
  const p = pasta();
  atualizarConexoes(p, (a) => ({ ...a, instagram: { ativo: true }, info: { instagram: { conta: "@x" } } }));
  atualizarConexoes(p, (a) => ({ ...a, avisos: { modo: "telegram" } }));
  assert.deepEqual(lerConexoes(p), { instagram: { ativo: true }, info: { instagram: { conta: "@x" } }, avisos: { modo: "telegram" } });
  assert.equal(modo(join(p, "conexoes.json")), 0o600);
});

// ---------------------------------------------------------------- segurança

test("conexão segura: https na configuração, ou localhost direto, nunca por proxy", () => {
  const seg = (painelUrl, host, encaminhado = false) => conexaoSegura({ painelUrl, host, encaminhado });
  assert.equal(seg("https://estudio.exemplo.com", "estudio.exemplo.com"), true);
  assert.equal(seg("https://estudio.exemplo.com", "127.0.0.1:3400", true), true);
  assert.equal(seg("http://127.0.0.1:3400", "127.0.0.1:3400"), true);
  assert.equal(seg("", "localhost:3400"), true);
  assert.equal(seg("", "[::1]:3400"), true);
  assert.equal(seg("http://estudio.exemplo.com", "estudio.exemplo.com"), false);
  assert.equal(seg("http://estudio.exemplo.com", "127.0.0.1:3400", true), false, "proxy que reescreve o Host não prova nada");
  assert.equal(seg("", "localhost.evil.com"), false);
  assert.equal(seg("", "127.0.0.1.evil.com:80"), false);
});

test("proxy: o preenchimento do próprio Next não conta, endereço de fora ou outro host conta", () => {
  const h = (o) => (n) => o[n] ?? null;
  assert.equal(veioPorProxy(h({ host: "127.0.0.1:3400", "x-forwarded-host": "127.0.0.1:3400", "x-forwarded-for": "127.0.0.1" })), false);
  assert.equal(veioPorProxy(h({ host: "localhost:3400", "x-forwarded-for": "::ffff:127.0.0.1" })), false);
  assert.equal(veioPorProxy(h({ host: "127.0.0.1:3400", "x-forwarded-for": "203.0.113.9" })), true);
  assert.equal(veioPorProxy(h({ host: "127.0.0.1:3400", "x-forwarded-for": "127.0.0.1, 203.0.113.9" })), true);
  assert.equal(veioPorProxy(h({ host: "127.0.0.1:3400", "x-forwarded-host": "estudio.exemplo.test" })), true);
  assert.equal(veioPorProxy(h({})), false);
});

test("limite: 10 tentativas por 15 minutos, por conexão", () => {
  let t = 1_000_000;
  const l = criarLimite(10, 15 * 60 * 1000, () => t);
  for (let i = 0; i < 10; i++) assert.equal(l.tentar("instagram"), 0);
  assert.ok(l.tentar("instagram") >= 1, "a 11ª é recusada");
  assert.equal(l.tentar("youtube"), 0, "outra conexão tem a sua conta");
  t += 15 * 60 * 1000 + 1;
  assert.equal(l.tentar("instagram"), 0, "passada a janela, volta a valer");
});

// ---------------------------------------------------------------- redes simuladas

/** Rede de mentira: guarda cada pedido e responde pela função dada. */
function rede(responder) {
  const pedidos = [];
  const buscar = async (url, init) => {
    pedidos.push({ url, init });
    return responder(new URL(url), init);
  };
  return { buscar, pedidos };
}

const HOSTS_OK = new Set(["graph.instagram.com", "oauth2.googleapis.com", "www.googleapis.com", "api.telegram.org"]);
const soHostsFixos = (r) => r.pedidos.every((p) => HOSTS_OK.has(new URL(p.url).hostname) && p.init.redirect === "error" && p.init.signal);

test("instagram: token válido devolve conta e id, na versão do toml", async () => {
  const r = rede((u) => (u.searchParams.get("access_token") === TOKEN_FALSO ? resp(200, { username: "minhamarca", user_id: "17841400000000001" }) : resp(400, { error: { code: 190 } })));
  const ok = await redes.consultarInstagram(TOKEN_FALSO, "v22.0", r.buscar);
  assert.deepEqual(ok, { ok: true, conta: "minhamarca", id: "17841400000000001" });
  assert.match(r.pedidos[0].url, /^https:\/\/graph\.instagram\.com\/v22\.0\/me\?/);
  assert.ok(soHostsFixos(r));
});

test("instagram: erros viram frase humana e nunca repetem o token", async () => {
  const casos = [
    [resp(400, { error: { code: 190, message: `token ${TOKEN_FALSO} inválido` } }), /não aceitou esse token/],
    [resp(429, {}), /esperar/],
    [resp(403, { error: { code: 10 } }), /permissão/],
    [resp(500, "x"), /recusou/],
  ];
  for (const [resposta, padrao] of casos) {
    const r = await redes.consultarInstagram(TOKEN_FALSO, "v21.0", async () => resposta.clone());
    assert.equal(r.ok, false);
    assert.match(r.motivo, padrao);
    assert.ok(!r.motivo.includes(TOKEN_FALSO));
  }
  const queda = await redes.consultarInstagram(TOKEN_FALSO, "v21.0", async () => { throw Object.assign(new TypeError(`fetch failed ${TOKEN_FALSO}`), { cause: "x" }); });
  assert.equal(queda.ok, false);
  assert.match(queda.motivo, /Não consegui falar com o Instagram/);
  assert.ok(!queda.motivo.includes(TOKEN_FALSO));
  const demora = await redes.consultarInstagram(TOKEN_FALSO, "v21.0", async () => { throw Object.assign(new Error("t"), { name: "TimeoutError" }); });
  assert.match(demora.motivo, /demorou demais/);
  assert.equal((await redes.consultarInstagram("curto com espaço", "v21.0", async () => resp(200, {}))).ok, false);
});

test("instagram: sem número de conta na resposta, não conecta", async () => {
  const r = await redes.consultarInstagram(TOKEN_FALSO, "v21.0", async () => resp(200, { username: "x" }));
  assert.equal(r.ok, false);
});

test("google: JSON de App para computador é explicado, e o da Web passa só com os campos úteis", () => {
  const instalado = redes.lerClienteGoogle(JSON.stringify({ installed: { client_id: "a", client_secret: "b", redirect_uris: ["http://localhost"] } }));
  assert.equal(instalado.ok, false);
  assert.equal(instalado.tipo, "computador");
  assert.match(instalado.erro, /App para computador/);
  assert.match(instalado.erro, /Aplicativo da Web/);
  assert.match(instalado.erro, /youtube login/);
  assert.equal(redes.lerClienteGoogle("{ não é json").ok, false);
  assert.equal(redes.lerClienteGoogle("[]").ok, false);
  assert.equal(redes.lerClienteGoogle(JSON.stringify({ web: { client_id: "a" } })).ok, false);
  const web = redes.lerClienteGoogle(JSON.stringify({ web: { client_id: "id.apps.googleusercontent.com", client_secret: "segredo", project_id: "p", extra: "sai", redirect_uris: ["https://x.test/conexoes/youtube/retorno", 5] } }));
  assert.deepEqual(web, { ok: true, cliente: { client_id: "id.apps.googleusercontent.com", client_secret: "segredo", redirect_uris: ["https://x.test/conexoes/youtube/retorno"], project_id: "p" } });
});

test("google: o endereço de login leva os escopos e opções do motor", () => {
  const u = new URL(redes.urlAutorizarGoogle("cid", "https://x.test/conexoes/youtube/retorno", "abc"));
  assert.equal(u.origin + u.pathname, "https://accounts.google.com/o/oauth2/v2/auth");
  assert.equal(u.searchParams.get("scope"), "https://www.googleapis.com/auth/youtube");
  assert.equal(u.searchParams.get("access_type"), "offline");
  assert.equal(u.searchParams.get("prompt"), "consent");
  assert.equal(u.searchParams.get("state"), "abc");
  assert.equal(u.searchParams.get("redirect_uri"), "https://x.test/conexoes/youtube/retorno");
});

test("google: troca o código e lê o canal, sem vazar nada em caso de erro", async () => {
  const r = rede((u, init) => {
    if (u.hostname === "oauth2.googleapis.com") {
      const corpo = new URLSearchParams(String(init.body));
      if (corpo.get("grant_type") === "authorization_code") {
        return corpo.get("code") === "codigo-bom" && corpo.get("redirect_uri") === "https://x.test/r"
          ? resp(200, { access_token: "ACESSO_FALSO", refresh_token: "REFRESH_FALSO" })
          : resp(400, { error: "invalid_grant", error_description: "REFRESH_FALSO" });
      }
      return corpo.get("refresh_token") === "REFRESH_FALSO" ? resp(200, { access_token: "ACESSO_FALSO" }) : resp(400, { error: "invalid_grant" });
    }
    return init.headers.Authorization === "Bearer ACESSO_FALSO" ? resp(200, { items: [{ snippet: { title: "Canal de Teste" } }] }) : resp(401, {});
  });
  const c = { client_id: "cid", client_secret: "csec" };
  assert.deepEqual(await redes.trocarCodigoGoogle(c, "codigo-bom", "https://x.test/r", r.buscar), { ok: true, refresh: "REFRESH_FALSO", acesso: "ACESSO_FALSO" });
  const ruim = await redes.trocarCodigoGoogle(c, "outro", "https://x.test/r", r.buscar);
  assert.equal(ruim.ok, false);
  assert.match(ruim.motivo, /recusou o código/);
  assert.ok(!ruim.motivo.includes("REFRESH_FALSO"));
  assert.deepEqual(await redes.verificarYoutube(c, "REFRESH_FALSO", r.buscar), { ok: true, canal: "Canal de Teste" });
  const velho = await redes.verificarYoutube(c, "revogado", r.buscar);
  assert.equal(velho.ok, false);
  assert.ok(soHostsFixos(r));
  const semRefresh = await redes.trocarCodigoGoogle(c, "x", "u", async () => resp(200, { access_token: "A" }));
  assert.match(semRefresh.motivo, /longa duração/);
});

test("telegram: bot, chat mais recente, aviso de teste e frases sem token", async () => {
  const TG = "123456789:AAFAKE_token_de_teste_0123456789abcdefgh";
  const r = rede((u, init) => {
    if (!u.pathname.startsWith(`/bot${TG}/`)) return resp(404, {});
    if (u.pathname.endsWith("/getMe")) return resp(200, { ok: true, result: { username: "meu_bot" } });
    if (u.pathname.endsWith("/getUpdates")) {
      return resp(200, { ok: true, result: [
        { message: { chat: { id: 111, type: "private", first_name: "Antigo" }, from: { first_name: "Antigo" }, text: "oi" } },
        { message: { chat: { id: 222, type: "private", first_name: "Maria", last_name: "Souza" }, from: { first_name: "Maria", last_name: "Souza", username: "maria_s" }, text: " 482913 " } },
        { message: { chat: { id: 333, type: "private", first_name: "Intruso" }, from: { first_name: "Intruso" }, text: "qualquer coisa depois" } },
        { message: { chat: { id: -100999, type: "supergroup", title: "Grupo" }, from: { first_name: "Alguém" }, text: "482913" } },
      ] });
    }
    return String(init.body).includes("chat_id=222") ? resp(200, { ok: true }) : resp(400, { ok: false });
  });
  assert.deepEqual(await redes.consultarBot(TG, r.buscar), { ok: true, usuario: "meu_bot" });
  assert.deepEqual(await redes.detectarChat(TG, "482913", r.buscar), { ok: true, id: "222", nome: "Maria Souza", usuario: "maria_s" });
  assert.equal((await redes.detectarChat(TG, "111111", r.buscar)).ok, false, "outro código não acha ninguém");
  assert.deepEqual(await redes.enviarTeste(TG, "222", "oi", r.buscar), { ok: true });
  assert.equal((await redes.enviarTeste(TG, "999", "oi", r.buscar)).ok, false);
  assert.ok(soHostsFixos(r));
  const vazio = await redes.detectarChat(TG, "482913", async () => resp(200, { ok: true, result: [] }));
  assert.match(vazio.motivo, /mande só o código/);
  let chamouSemCodigo = false;
  assert.equal((await redes.detectarChat(TG, "12", async () => { chamouSemCodigo = true; return resp(200, {}); })).ok, false);
  assert.equal(chamouSemCodigo, false, "sem um código de 6 dígitos nem pergunta ao Telegram");
  const mau = await redes.consultarBot(TG, async () => resp(401, { ok: false }));
  assert.match(mau.motivo, /não aceitou/);
  assert.ok(!mau.motivo.includes(TG));
  // formato inválido nem chega à rede, e não deixa montar outro caminho de URL
  let chamou = false;
  const fora = await redes.consultarBot("../../etc:passwd", async () => { chamou = true; return resp(200, {}); });
  assert.equal(fora.ok, false);
  assert.equal(chamou, false);
  const queda = await redes.detectarChat(TG, "482913", async () => { throw new TypeError(`fetch failed ${TG}`); });
  assert.ok(!queda.motivo.includes(TG));
});

// ---------------------------------------------------------------- correções da revisão de segurança

test("telegram: só vale mensagem privada com exatamente o código, nunca grupo, canal ou texto parecido", async () => {
  const TG = "123456789:AAFAKE_token_de_teste_0123456789abcdefgh";
  const msgs = (lista) => async () => resp(200, { ok: true, result: lista });
  const grupo = { message: { chat: { id: -1001, type: "group", title: "G" }, from: { first_name: "X" }, text: "482913" } };
  const canal = { channel_post: { chat: { id: -1002, type: "channel", title: "C" }, text: "482913" } };
  const meu = { my_chat_member: { chat: { id: 5, type: "private", first_name: "Y" } } };
  const parecido = { message: { chat: { id: 7, type: "private", first_name: "Z" }, from: { first_name: "Z" }, text: "4829133" } };
  const semTexto = { message: { chat: { id: 8, type: "private", first_name: "W" }, from: { first_name: "W" } } };
  const nada = await redes.detectarChat(TG, "482913", msgs([grupo, canal, meu, parecido, semTexto]));
  assert.equal(nada.ok, false);
  const ok = await redes.detectarChat(TG, "482913", msgs([{ message: { chat: { id: 9, type: "private", first_name: "Ana" }, from: { first_name: "Ana", username: "ana" }, text: "482913" } }, grupo]));
  assert.deepEqual(ok, { ok: true, id: "9", nome: "Ana", usuario: "ana" });
});

test("state do Google: assinatura, validade de 10 minutos e uso só do mesmo valor", () => {
  const assinar = (t) => createHmac("sha256", "chave-de-teste").update(t).digest("hex");
  const iguais = (a, b) => a === b;
  const agora = 5_000_000;
  const estado = "ab".repeat(24);
  const cookie = montarEstado(estado, agora, assinar);
  assert.equal(estadoValido(cookie, estado, agora + 1000, assinar, iguais), true);
  assert.equal(estadoValido(cookie, estado, agora + VALIDADE_ESTADO_MS, assinar, iguais), true, "no limite ainda vale");
  assert.equal(estadoValido(cookie, estado, agora + VALIDADE_ESTADO_MS + 1, assinar, iguais), false, "venceu");
  assert.equal(estadoValido(cookie, "outro", agora, assinar, iguais), false);
  assert.equal(estadoValido(cookie.replace(/\.\d+\./, ".99999999999."), estado, agora, assinar, iguais), false, "trocar a validade quebra a assinatura");
  assert.equal(estadoValido(`${estado}.${assinar(estado)}`, estado, agora, assinar, iguais), false, "formato antigo sem validade");
  assert.equal(estadoValido(`${cookie}.extra`, estado, agora, assinar, iguais), false);
  assert.equal(estadoValido("", "", agora, assinar, iguais), false);
});

test("conexão segura: proxy que diz http recusa mesmo com https na configuração, e o cenário real do Caddy passa", () => {
  const h = (o) => (n) => o[n] ?? null;
  const real = { host: "estudio.exemplo.test", "x-forwarded-for": "203.0.113.9", "x-forwarded-proto": "https", "x-forwarded-host": "estudio.exemplo.test" };
  const dePedido = (c, painelUrl) => conexaoSegura({ painelUrl, host: c.host, encaminhado: veioPorProxy(h(c)), proto: c["x-forwarded-proto"] });
  assert.equal(dePedido(real, "https://estudio.exemplo.test"), true);
  assert.equal(dePedido({ ...real, "x-forwarded-proto": "http" }, "https://estudio.exemplo.test"), false);
  assert.equal(dePedido({ ...real, "x-forwarded-proto": "https, http" }, "https://estudio.exemplo.test"), true, "vale o primeiro valor, o do cliente final");
  assert.equal(dePedido({ ...real, "x-forwarded-proto": "http, https" }, "https://estudio.exemplo.test"), false);
  // acesso direto por 127.0.0.1: o Next preenche x-forwarded-proto sozinho, e isso não conta
  const direto = { host: "127.0.0.1:3400", "x-forwarded-for": "127.0.0.1", "x-forwarded-proto": "http", "x-forwarded-host": "127.0.0.1:3400" };
  assert.equal(dePedido(direto, "https://estudio.exemplo.test"), true);
  assert.equal(dePedido(direto, "http://127.0.0.1:3400"), true);
});

test("host aberto diferente do oficial é detectado", () => {
  assert.equal(hostDiferente("https://estudio.exemplo.test", "estudio.exemplo.test"), "");
  assert.equal(hostDiferente("https://estudio.exemplo.test/", "ESTUDIO.exemplo.test"), "");
  assert.equal(hostDiferente("https://estudio.exemplo.test", "127.0.0.1:3400"), "estudio.exemplo.test");
  assert.equal(hostDiferente("http://127.0.0.1:3400", "localhost:3400"), "127.0.0.1:3400");
  assert.equal(hostDiferente("", "localhost:3400"), "", "sem url oficial não há o que comparar");
  assert.equal(hostDiferente("https://estudio.exemplo.test", ""), "");
});

test("gravação: link simbólico mantém o link e grava no alvo", () => {
  const p = pasta();
  const alvo = join(p, "real.seg");
  writeFileSync(alvo, "A=1\n", { mode: 0o640 });
  const link = join(p, "link.seg");
  symlinkSync(alvo, link);
  gravarSegredos(link, { B: "2" });
  assert.equal(lstatSync(link).isSymbolicLink(), true, "o link continua link");
  assert.equal(readFileSync(alvo, "utf-8"), "A=1\nB=2\n");
  assert.equal(modo(alvo), 0o600);
  gravarJsonSeguro(join(p, "cadeia.json"), { x: 1 });
  symlinkSync(join(p, "cadeia.json"), join(p, "l2.json"));
  symlinkSync(join(p, "l2.json"), join(p, "l3.json"));
  gravarJsonSeguro(join(p, "l3.json"), { x: 2 });
  assert.equal(lstatSync(join(p, "l3.json")).isSymbolicLink(), true);
  assert.deepEqual(JSON.parse(readFileSync(join(p, "cadeia.json"), "utf-8")), { x: 2 });
  // link quebrado: cria o alvo
  symlinkSync(join(p, "futuro.json"), join(p, "quebrado.json"));
  gravarJsonSeguro(join(p, "quebrado.json"), { y: 1 });
  assert.equal(lstatSync(join(p, "quebrado.json")).isSymbolicLink(), true);
  assert.deepEqual(JSON.parse(readFileSync(join(p, "futuro.json"), "utf-8")), { y: 1 });
  assert.ok(!readdirSync(p).some((n) => n.endsWith(".tmp")));
});

test("gravações em fila: duas ações juntas não perdem chave", async () => {
  const arq = join(pasta(), SEGREDOS);
  const espera = () => new Promise((r) => setTimeout(r, 5));
  // lê, espera (outra ação entraria aqui) e só então grava, como uma ação que consulta a rede no meio
  const lento = (nome) => async () => {
    const antes = existsSync(arq) ? readFileSync(arq, "utf-8") : "";
    await espera();
    writeFileSync(arq, antes + `${nome}=1\n`);
  };
  await Promise.all([serializar(lento("A")), serializar(lento("B")), serializar(lento("C"))]);
  assert.deepEqual(readFileSync(arq, "utf-8").trim().split("\n").sort(), ["A=1", "B=1", "C=1"]);
  // uma que falha não trava as seguintes
  await assert.rejects(serializar(() => { throw new Error("falhou"); }), /falhou/);
  assert.equal(await serializar(() => 7), 7);
  // e o resultado das gravações reais também fecha
  const p = pasta();
  await Promise.all([
    serializar(() => gravarSegredos(join(p, SEGREDOS), { X: "1" })),
    serializar(() => gravarSegredos(join(p, SEGREDOS), { Y: "2" })),
    serializar(() => atualizarConexoes(p, (a) => ({ ...a, instagram: { ativo: true } }))),
    serializar(() => atualizarConexoes(p, (a) => ({ ...a, avisos: { modo: "telegram" } }))),
  ]);
  assert.equal(readFileSync(join(p, SEGREDOS), "utf-8"), "X=1\nY=2\n");
  assert.deepEqual(lerConexoes(p), { instagram: { ativo: true }, avisos: { modo: "telegram" } });
});

test("cliente novo e token novo vão juntos, e se um falha o antigo fica como estava", () => {
  const p = pasta();
  const cli = join(p, "cliente.json");
  const tok = join(p, "token.json");
  gravarJsonSeguro(cli, { installed: { client_id: "velho" } });
  gravarJsonSeguro(tok, { refresh_token: "r-velho" });
  gravarJsonJuntos([[cli, { web: { client_id: "novo" } }], [tok, { refresh_token: "r-novo" }]]);
  assert.deepEqual(JSON.parse(readFileSync(cli, "utf-8")), { web: { client_id: "novo" } });
  assert.deepEqual(JSON.parse(readFileSync(tok, "utf-8")), { refresh_token: "r-novo" });
  // o segundo destino fica dentro de um arquivo comum, então não dá para criar: o primeiro volta ao que era
  const bloqueio = join(p, "arquivo-comum");
  writeFileSync(bloqueio, "x");
  assert.throws(() => gravarJsonJuntos([[cli, { web: { client_id: "outro" } }], [join(bloqueio, "dentro", "t.json"), {}]]));
  assert.deepEqual(JSON.parse(readFileSync(cli, "utf-8")), { web: { client_id: "novo" } }, "voltou ao anterior");
  // sem arquivo anterior, a reversão apaga o que foi criado
  const novo = join(p, "criado.json");
  assert.throws(() => gravarJsonJuntos([[novo, { a: 1 }], [join(bloqueio, "dentro", "t.json"), {}]]));
  assert.equal(existsSync(novo), false);
});

test("ambiente e caminho padrão", () => {
  assert.deepEqual(noAmbiente(["A", "B", "C"], { A: "x", B: "", C: undefined }), ["A"]);
  assert.deepEqual(noAmbiente(["A"], {}), []);
  assert.equal(valorOuPadrao("", "/padrao/c.json"), "/padrao/c.json");
  assert.equal(valorOuPadrao("   ", "/padrao/c.json"), "/padrao/c.json");
  assert.equal(valorOuPadrao(undefined, "/padrao/c.json"), "/padrao/c.json");
  assert.equal(valorOuPadrao(" ~/meu.json ", "/padrao/c.json"), "~/meu.json");
});
