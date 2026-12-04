// Testes do login por código de e-mail que rodam no node, com rede simulada e pastas temporárias.
// Rodados por testes/test_acesso.py (node --test). Nada aqui toca a rede nem arquivos reais. A chave é falsa.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, statSync, existsSync, writeFileSync, utimesSync, rmSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const lib = (n) => import(new URL(`../painel/src/lib/${n}.ts`, import.meta.url));
const a = await lib("acesso");
const redes = await lib("redes");
const { montarEmailCodigo, ASSUNTO_CODIGO } = await lib("emailAcesso");
const { lerPreferencias, atualizarConexoes, lerConexoes } = await lib("preferencias");

const pasta = () => mkdtempSync(join(tmpdir(), "estudio-acesso-"));
const CHAVE = "segredo-de-sessao-falso-0123456789";
const EMAIL = "voce@exemplo.com";
const T0 = 1_800_000_000_000;
const estado = (p) => JSON.parse(readFileSync(join(p, "acesso-codigos.json"), "utf-8"));
const NAV = "a".repeat(32);
const emitir = (p, extra = {}) => a.emitirCodigo({ pasta: p, chave: CHAVE, fin: "login", email: EMAIL, navegador: NAV, agora: T0, ...extra });
const conferir = (p, codigo, extra = {}) => a.conferirCodigo({ pasta: p, chave: CHAVE, fin: "login", email: EMAIL, codigo, navegador: NAV, agora: T0 + 1000, ...extra });
const errado = (codigo) => (codigo === "000000" ? "111111" : "000000");

test("código certo entra, e o arquivo guarda só o HMAC, com permissão 600", () => {
  const p = pasta();
  const r = emitir(p);
  assert.ok(r.ok);
  assert.match(r.codigo, /^\d{6}$/);
  const bruto = readFileSync(join(p, "acesso-codigos.json"), "utf-8");
  assert.ok(!bruto.includes(r.codigo), "o código nunca é gravado");
  assert.equal(statSync(join(p, "acesso-codigos.json")).mode & 0o777, 0o600);
  const g = estado(p).codigos[`login:${EMAIL}`];
  assert.equal(g.length, 1);
  assert.equal(g[0].h, a.hashDoCodigo(CHAVE, "login", EMAIL, r.codigo));
  assert.equal(g[0].b, a.hashDoNavegador(CHAVE, NAV));
  assert.ok(!bruto.includes(NAV), "o identificador do navegador também só entra como HMAC");
  assert.ok(!existsSync(join(p, "acesso-codigos.json.lock")), "a trava é solta");
  assert.equal(conferir(p, r.codigo), "ok");
});

test("código errado não entra e o código certo ainda vale depois de um erro", () => {
  const p = pasta();
  const { codigo } = emitir(p);
  assert.equal(conferir(p, errado(codigo)), "errado");
  assert.equal(conferir(p, codigo), "ok");
});

test("código vencido (mais de 10 minutos) não entra", () => {
  const p = pasta();
  const { codigo } = emitir(p);
  assert.equal(conferir(p, codigo, { agora: T0 + 10 * 60 * 1000 - 1 }), "ok", "aos 9min59 ainda vale");
  const { codigo: outro } = emitir(p, { agora: T0 + 3 * 60 * 1000 });
  assert.equal(conferir(p, outro, { agora: T0 + 3 * 60 * 1000 + 10 * 60 * 1000 + 1 }), "vencido");
});

test("código de uso único: a segunda vez não entra", () => {
  const p = pasta();
  const { codigo } = emitir(p);
  assert.equal(conferir(p, codigo), "ok");
  assert.equal(conferir(p, codigo), "vencido");
});

test("5 erros invalidam o código, até o certo", () => {
  const p = pasta();
  const { codigo } = emitir(p);
  for (let i = 0; i < 4; i++) assert.equal(conferir(p, errado(codigo)), "errado");
  assert.equal(conferir(p, errado(codigo)), "esgotado");
  assert.equal(conferir(p, codigo), "vencido");
});

test("código novo invalida o anterior do mesmo e-mail", () => {
  const p = pasta();
  const um = emitir(p);
  const dois = emitir(p, { agora: T0 + 61_000 });
  assert.ok(um.ok && dois.ok);
  if (um.codigo !== dois.codigo) assert.equal(conferir(p, um.codigo, { agora: T0 + 62_000 }), "errado");
  assert.equal(conferir(p, dois.codigo, { agora: T0 + 62_000 }), "ok");
});

test("código de outro e-mail ou de outra finalidade não serve", () => {
  const p = pasta();
  const { codigo } = emitir(p);
  assert.equal(conferir(p, codigo, { email: "outro@exemplo.com" }), "vencido");
  assert.equal(conferir(p, codigo, { fin: "teste" }), "vencido");
  assert.equal(conferir(p, codigo, { fin: "emergencia", email: "" }), "vencido");
  assert.equal(conferir(p, codigo, { navegador: "b".repeat(32) }), "vencido", "outro navegador não vale");
  assert.equal(conferir(p, codigo), "ok");
});

test("limites de envio: 1 por minuto por navegador, 5 por hora e 15 por dia por e-mail, e um total por hora", () => {
  const p = pasta();
  assert.ok(emitir(p).ok);
  assert.deepEqual(emitir(p, { agora: T0 + 30_000 }), { ok: false, motivo: "minuto" });
  for (let i = 1; i < 5; i++) assert.ok(emitir(p, { agora: T0 + i * 61_000 }).ok, `envio ${i + 1}`);
  assert.deepEqual(emitir(p, { agora: T0 + 6 * 61_000 }), { ok: false, motivo: "hora" });
  assert.deepEqual(emitir(p, { agora: T0 + 6 * 61_000, navegador: "c".repeat(32) }), { ok: false, motivo: "hora" }, "o limite por hora vale para o e-mail, não para o navegador");
  assert.ok(emitir(p, { agora: T0 + 61 * 60_000 }).ok, "passada a hora, libera");
  // 15 por dia: 5 por hora em 3 horas, e o 16º só no dia seguinte
  const d = pasta();
  for (let h = 0; h < 3; h++) for (let i = 0; i < 5; i++) assert.ok(emitir(d, { agora: T0 + h * 61 * 60_000 + i * 61_000 }).ok);
  assert.deepEqual(emitir(d, { agora: T0 + 3 * 61 * 60_000 }), { ok: false, motivo: "dia" });
  assert.ok(emitir(d, { agora: T0 + 25 * 60 * 60_000 }).ok, "passado o dia, libera");
  const g = pasta();
  for (let i = 0; i < 20; i++) assert.ok(a.emitirCodigo({ pasta: g, chave: CHAVE, fin: "login", email: `u${i}@exemplo.com`, navegador: NAV, agora: T0 }).ok);
  assert.deepEqual(a.emitirCodigo({ pasta: g, chave: CHAVE, fin: "login", email: "novo@exemplo.com", navegador: NAV, agora: T0 }), { ok: false, motivo: "global" });
  assert.ok(a.emitirCodigo({ pasta: g, chave: CHAVE, fin: "login", email: "novo@exemplo.com", navegador: NAV, agora: T0 + 61 * 60_000 }).ok);
});

test("código preso ao navegador: quem não pediu não confere nem gasta as 5 tentativas do dono", () => {
  const p = pasta();
  const dono = emitir(p);
  const intruso = "d".repeat(32);
  for (let i = 0; i < 40; i++) assert.equal(conferir(p, errado(dono.codigo), { navegador: intruso }), "vencido");
  assert.equal(conferir(p, dono.codigo, { navegador: intruso }), "vencido", "nem com o código certo, vindo de outro navegador");
  assert.equal(conferir(p, dono.codigo, { navegador: "" }), "vencido", "sem cookie não vale");
  assert.equal(estado(p).codigos[`login:${EMAIL}`][0].erros, 0, "as tentativas do dono continuam todas lá");
  assert.equal(conferir(p, dono.codigo), "ok");
});

test("até 3 códigos vigentes por e-mail, um por navegador, e o pedido de um atacante não invalida o do dono", () => {
  const p = pasta();
  const dono = emitir(p);
  const atacante = emitir(p, { navegador: "e".repeat(32), agora: T0 + 1000 });
  assert.ok(dono.ok && atacante.ok);
  assert.equal(estado(p).codigos[`login:${EMAIL}`].length, 2);
  assert.equal(conferir(p, dono.codigo, { agora: T0 + 2000 }), "ok", "o código do dono ainda vale");
  // o mesmo navegador pedindo de novo troca o seu código, sem ocupar uma segunda vaga
  const q = pasta();
  emitir(q); emitir(q, { agora: T0 + 61_000 });
  assert.equal(estado(q).codigos[`login:${EMAIL}`].length, 1);
  // um quarto navegador tira o mais antigo
  const r = pasta();
  const navs = ["1", "2", "3", "4"].map((c) => c.repeat(32));
  const cods = navs.map((n, i) => emitir(r, { navegador: n, agora: T0 + i * 1000 }));
  assert.equal(estado(r).codigos[`login:${EMAIL}`].length, 3);
  assert.equal(conferir(r, cods[0].codigo, { navegador: navs[0] }), "vencido");
  assert.equal(conferir(r, cods[3].codigo, { navegador: navs[3] }), "ok");
});

test("a verificação do e-mail não tem bloqueio global: 100 erros de um navegador não impedem o dono nem o código de emergência", () => {
  const p = pasta();
  const dono = emitir(p);
  for (let i = 0; i < 100; i++) conferir(p, errado(dono.codigo), { navegador: "f".repeat(32) });
  assert.equal(conferir(p, dono.codigo), "ok");
});

const EMERG = "K7QM-2ZPA-X9RD-HW4T";
const hashEmerg = (cod = "K7QM2ZPAX9RDHW4T") => a.hashDoCodigo(CHAVE, "emergencia", "", cod);
const gravarEmergencia = (p, ate = T0 + 600_000) => writeFileSync(join(p, "acesso-codigos.json"), JSON.stringify({ v: 2, codigos: { emergencia: [{ h: hashEmerg(), ate, erros: 0, b: "" }] }, envios: {}, global: [] }));
const emergencia = (p, codigo, extra = {}) => a.conferirCodigo({ pasta: p, chave: CHAVE, fin: "emergencia", email: "", codigo, agora: T0 + 1000, ...extra });

test("código de emergência: aceita com ou sem hifens e sem diferenciar maiúsculas, uso único, 10 minutos, e nunca é bloqueado", () => {
  const p = pasta();
  gravarEmergencia(p);
  for (let i = 0; i < 200; i++) assert.equal(emergencia(p, i % 2 ? "AAAA-AAAA-AAAA-AAAA" : "123456"), "errado");
  assert.equal(emergencia(p, "k7qm 2zpa x9rd hw4t", { chave: CHAVE }), "ok", "minúsculas e espaços");
  assert.equal(emergencia(p, EMERG), "vencido", "uso único");
  gravarEmergencia(p);
  assert.equal(emergencia(p, "K7QM2ZPAX9RDHW4T"), "ok", "sem hifens");
  gravarEmergencia(p);
  assert.equal(emergencia(p, EMERG, { agora: T0 + 600_001 }), "vencido", "depois de 10 minutos");
  gravarEmergencia(p);
  assert.equal(emergencia(p, EMERG), "ok", "o mesmo código depois de tantos erros continua valendo");
  assert.equal(a.normalizarEmergencia("k7qm-2zpa x9rd-hw4t"), "K7QM2ZPAX9RDHW4T");
  assert.equal(a.normalizarEmergencia("K7QM-2ZPA-X9RD-HW40"), "", "0 não está no alfabeto");
  assert.equal(a.normalizarEmergencia("K7QM-2ZPA-X9RD"), "");
  assert.equal(a.normalizarEmergencia(123456), "");
});

test("código de emergência: o limite de erros e de envios do e-mail não o afetam", () => {
  const p = pasta();
  for (let i = 0; i < 20; i++) a.emitirCodigo({ pasta: p, chave: CHAVE, fin: "login", email: `u${i}@exemplo.com`, navegador: NAV, agora: T0 });
  assert.deepEqual(a.emitirCodigo({ pasta: p, chave: CHAVE, fin: "login", email: "x@exemplo.com", navegador: NAV, agora: T0 }), { ok: false, motivo: "global" });
  const e = estado(p);
  e.codigos.emergencia = [{ h: hashEmerg(), ate: T0 + 600_000, erros: 0, b: "" }];
  writeFileSync(join(p, "acesso-codigos.json"), JSON.stringify(e));
  assert.equal(emergencia(p, EMERG), "ok");
});

test("senha: 10 erros bloqueiam aquele IP por 15 minutos, outro IP entra, e o contador sobe antes de conferir", () => {
  const l = a.criarLimiteIp([{ max: 10, janelaMs: 15 * 60_000 }], { bloquear: true });
  // 500 pedidos "simultâneos" do mesmo IP: a reserva é síncrona, então só 10 passam
  let passaram = 0;
  for (let i = 0; i < 500; i++) if (l.reservar("203.0.113.9", T0)) passaram++;
  assert.equal(passaram, 10);
  assert.equal(l.reservar("203.0.113.9", T0 + 14 * 60_000), false, "bloqueado durante os 15 minutos");
  assert.equal(l.reservar("203.0.113.10", T0), true, "outro IP não é afetado");
  assert.equal(l.reservar("203.0.113.9", T0 + 15 * 60_000 + 1), true, "passados os 15 minutos libera");
  l.zerar("203.0.113.10");
  for (let i = 0; i < 9; i++) assert.equal(l.reservar("198.51.100.1", T0), true);
  l.zerar("198.51.100.1");
  for (let i = 0; i < 10; i++) assert.equal(l.reservar("198.51.100.1", T0 + 1), true, "depois de um acerto a contagem recomeça");
});

test("limite por IP: memória com tamanho máximo, descartando as entradas mais antigas", () => {
  const l = a.criarLimiteIp([{ max: 10, janelaMs: 15 * 60_000 }], { bloquear: true, maxIps: 100 });
  for (let i = 0; i < 1000; i++) l.reservar(`ip-${i}`, T0 + i);
  assert.ok(l.tamanho() <= 100);
  assert.equal(l.reservar("ip-999", T0 + 2000), true, "o mais recente continua na memória");
  // entradas vencidas saem na limpeza
  const m = a.criarLimiteIp([{ max: 1, janelaMs: 1000 }], { maxIps: 10 });
  for (let i = 0; i < 10; i++) m.reservar(`v-${i}`, T0);
  m.reservar("novo", T0 + 5000);
  assert.equal(m.tamanho(), 1);
});

test("pedido de código: 5 por hora e 10 por dia por IP, janela deslizante", () => {
  const l = a.criarLimiteIp([{ max: 5, janelaMs: 3_600_000 }, { max: 10, janelaMs: 86_400_000 }]);
  for (let i = 0; i < 5; i++) assert.equal(l.reservar("ip", T0 + i), true);
  assert.equal(l.reservar("ip", T0 + 10), false, "6.º na hora");
  for (let i = 0; i < 5; i++) assert.equal(l.reservar("ip", T0 + 3_600_001 + i), true);
  assert.equal(l.reservar("ip", T0 + 2 * 3_600_000), false, "11.º no dia");
  assert.equal(l.reservar("ip", T0 + 86_400_000 + 3_600_010), true, "passado o dia libera");
});

test("teto global: no máximo 5 por segundo no processo inteiro", () => {
  const t = a.criarTeto(5, 1000);
  let ok = 0;
  for (let i = 0; i < 500; i++) if (t.tentar(T0 + i % 900)) ok++;
  assert.equal(ok, 5);
  assert.equal(t.tentar(T0 + 1900), true, "a janela deslizou");
});

test("senha curta: menos de 12 caracteres é recusada", () => {
  assert.equal(a.senhaCurtaDemais("onze-chars"), true);
  assert.equal(a.senhaCurtaDemais("doze-chars-1"), false);
  assert.equal(a.senhaCurtaDemais("ção-ção-ção"), true, "conta caracteres, não bytes: 11");
  assert.equal(a.senhaCurtaDemais(""), false, "senha ausente é outro problema");
  const acao = readFileSync(new URL("../painel/src/app/acoes.ts", import.meta.url), "utf-8");
  assert.ok(/senhaCurta\(\)/.test(acao) && /12 caracteres ou mais no arquivo de segredos/.test(acao));
  assert.ok(!/setTimeout\(r, espera\)/.test(acao), "sem espera de 3 s");
  assert.ok(acao.indexOf("autorizarSenha(ip)") < acao.indexOf("conferirSenha(senha)"), "a tentativa é contada antes de conferir");
  assert.ok(/Muitas tentativas agora\. Tente de novo em alguns segundos\./.test(acao));
});

test("IP do pedido: primeiro valor de x-forwarded-for, e lixo vira um balde único", async () => {
  const { ipDoCabecalho } = await lib("seguranca");
  const cab = (v) => (n) => (n === "x-forwarded-for" ? v : null);
  assert.equal(ipDoCabecalho(cab("203.0.113.7, 10.0.0.1")), "203.0.113.7");
  assert.equal(ipDoCabecalho(cab("::ffff:203.0.113.7")), "203.0.113.7");
  assert.equal(ipDoCabecalho(cab("2001:DB8::1")), "2001:db8::1");
  assert.equal(ipDoCabecalho(cab("<script>")), "desconhecido");
  assert.equal(ipDoCabecalho(cab(null)), "desconhecido");
  assert.equal(ipDoCabecalho(cab("1".repeat(500))), "desconhecido");
});

test("segunda etapa: um texto único para código errado, vencido, inexistente ou de outro navegador, e nada de bloqueio global", () => {
  const fonte = readFileSync(new URL("../painel/src/app/entrar/acoes.ts", import.meta.url), "utf-8");
  assert.equal((fonte.match(/Código incorreto ou vencido\. Confira ou peça outro\./g) ?? []).length, 1);
  assert.ok(!/venceu|já foi usado|bloqueado\(|registrarErro|limparErros/.test(fonte));
  assert.ok(/MSG_ERRO/.test(fonte) && !/MOTIVO\[/.test(fonte), "uma só mensagem para todos os motivos");
  // os limites por IP valem antes de olhar o e-mail, então não dependem de o e-mail estar na lista
  assert.ok(fonte.indexOf("autorizarPedidoDeCodigo") < fonte.indexOf("processarPedido("));
  assert.ok(/fin === "login" && !autorizarCodigo\(ip\)/.test(fonte), "o código de emergência não tem limite de tentativas");
});

test("pedido de código: e-mail fora da lista não envia nada, não grava nada e não gasta limite do e-mail da lista", () => {
  const p = pasta();
  const enviados = [];
  const enviar = (e, c) => enviados.push([e, c]);
  const base = { pasta: p, chave: CHAVE, emails: [EMAIL], enviar, navegador: NAV, agora: T0 };
  for (let i = 0; i < 100; i++) assert.equal(a.processarPedido({ ...base, email: `intruso${i}@exemplo.com` }), "ignorado");
  assert.equal(a.processarPedido({ ...base, email: "" }), "ignorado");
  assert.equal(enviados.length, 0);
  assert.ok(!existsSync(join(p, "acesso-codigos.json")), "nem o arquivo de estado foi criado");
  assert.equal(a.processarPedido({ ...base, email: EMAIL }), "enviado");
  assert.equal(enviados.length, 1);
  assert.equal(enviados[0][0], EMAIL);
  assert.equal(a.processarPedido({ ...base, email: EMAIL, agora: T0 + 1000 }), "ignorado", "dentro do minuto o mesmo navegador não envia de novo");
  assert.equal(enviados.length, 1);
  assert.equal(estado(p).global.length, 1, "só o envio real conta no teto global");
});

test("trava do arquivo de códigos: abertura exclusiva, espera curta, trava velha removida, solta no fim e mesmo se a tarefa falhar", () => {
  const p = pasta();
  const lock = join(p, "acesso-codigos.json.lock");
  a.comTrava(p, () => {
    assert.ok(existsSync(lock));
    assert.throws(() => a.comTrava(p, () => assert.fail("não pode entrar"), { esperaMs: 100 }), /em uso/);
    assert.ok(existsSync(lock), "quem desistiu não solta a trava do outro");
  });
  assert.ok(!existsSync(lock));
  assert.throws(() => a.comTrava(p, () => { throw new Error("falhou"); }), /falhou/);
  assert.ok(!existsSync(lock), "solta mesmo com erro");
  writeFileSync(lock, "");
  const velha = new Date(Date.now() - 60_000);
  utimesSync(lock, velha, velha);
  assert.equal(a.comTrava(p, () => "ok", { esperaMs: 100 }), "ok", "trava de processo morto é removida");
  // emitir e conferir passam pela trava: com uma trava viva e recente eles não gravam por cima
  writeFileSync(lock, "");
  assert.throws(() => emitir(p, { trava: { esperaMs: 100 } }), /em uso/);
  assert.throws(() => conferir(p, "123456", { trava: { esperaMs: 100 } }), /em uso/);
  assert.ok(!existsSync(join(p, "acesso-codigos.json")));
});

test("trava: espera no máximo 300 ms, quem solta só apaga a própria e a velha só sai se for a mesma examinada", () => {
  const p = pasta();
  const lock = join(p, "acesso-codigos.json.lock");
  writeFileSync(lock, "dono-de-fora");
  const t0 = Date.now();
  assert.throws(() => a.comTrava(p, () => assert.fail("não pode entrar")), (e) => e instanceof a.ErroTravaEmUso && /em uso/.test(e.message));
  const gasto = Date.now() - t0;
  assert.ok(gasto >= 250 && gasto < 1000, `esperou ${gasto} ms`);
  rmSync(lock);
  // a trava foi tomada por outro enquanto a tarefa rodava: ao soltar, a do outro fica
  a.comTrava(p, () => writeFileSync(lock, "outro-dono"));
  assert.equal(readFileSync(lock, "utf-8"), "outro-dono");
  // trava velha com dono: sai. Trava nova de outro, mesmo com a velha ao lado: fica
  const velha = new Date(Date.now() - 60_000);
  utimesSync(lock, velha, velha);
  assert.equal(a.comTrava(p, () => "ok", { esperaMs: 100 }), "ok");
  assert.ok(!existsSync(lock));
  assert.ok(readdirSync(p).every((n) => !n.includes(".velha.")), "não sobra arquivo temporário da remoção");
  // trava nova (não velha) nunca é removida
  writeFileSync(lock, "dono-de-fora");
  assert.throws(() => a.comTrava(p, () => 1, { esperaMs: 50 }), /em uso/);
  assert.equal(readFileSync(lock, "utf-8"), "dono-de-fora");
});

test("teste de envio vale só com a chave do Resend e o remetente de agora", () => {
  const o = { chave: CHAVE, chaveResend: "re_FALSA_chave_de_teste_0123456789", remetente: "Estúdio <acesso@exemplo.com>", emails: [EMAIL] };
  const testado = { email: EMAIL, em: "2026-01-01T00:00:00Z", h: a.seloDoTeste(o.chave, o.chaveResend, o.remetente) };
  assert.equal(a.testeVigente(testado, o), EMAIL);
  assert.equal(a.testeVigente(testado, { ...o, chaveResend: "re_OUTRA_chave_0123456789" }), "", "chave trocada");
  assert.equal(a.testeVigente(testado, { ...o, remetente: "Estúdio <outro@exemplo.com>" }), "", "remetente trocado");
  assert.equal(a.testeVigente(testado, { ...o, chave: "outro-segredo-de-sessao-0123456789" }), "", "segredo de sessão trocado");
  assert.equal(a.testeVigente({ email: EMAIL }, o), "", "teste sem selo");
  assert.equal(a.testeVigente(testado, { ...o, emails: ["outro@exemplo.com"] }), "", "e-mail saiu da lista");
  assert.equal(a.testeVigente(undefined, o), "");
});

test("época das sessões: sempre maior que a atual e nunca menor que o tempo em segundos", () => {
  const AGORA = 1_800_000_000;
  assert.equal(a.proximaEpoca(undefined, AGORA), AGORA);
  assert.equal(a.proximaEpoca({}, AGORA), AGORA);
  assert.equal(a.proximaEpoca({ epoca: 4 }, AGORA), AGORA, "época antiga e pequena: vale o tempo");
  assert.equal(a.proximaEpoca({ epoca: AGORA }, AGORA), AGORA + 1, "duas vezes no mesmo segundo ainda cresce");
  assert.equal(a.proximaEpoca({ epoca: AGORA + 500 }, AGORA), AGORA + 501);
  for (const ruim of [-3, "7", 1.5, null, NaN, 1e20, true, [], {}]) assert.equal(a.proximaEpoca({ epoca: ruim }, AGORA), AGORA, `inválida: ${String(ruim)}`);
  const p = pasta();
  assert.equal(lerPreferencias(p).painel, undefined);
  atualizarConexoes(p, () => ({ painel: { login: "senha", epoca: AGORA } }));
  assert.equal(lerPreferencias(p).painel.epoca, AGORA, "épocas na casa dos bilhões valem");
  atualizarConexoes(p, (c) => ({ ...c, painel: { ...c.painel, epoca: "x" } }));
  assert.equal(lerPreferencias(p).painel.epoca, undefined);
});

test("época: o estudio.toml é ignorado, só vale a do conexoes.json", async () => {
  const p = pasta();
  writeFileSync(join(p, "estudio.toml"), `[pastas]\ndados = "${p}"\n[painel]\nepoca = 777\n`);
  const antes = process.env.ESTUDIO_CONFIG;
  process.env.ESTUDIO_CONFIG = join(p, "estudio.toml");
  try {
    const { painel } = await lib("config");
    assert.equal(painel().epoca, 0, "o toml sozinho não vale");
    atualizarConexoes(p, () => ({ painel: { epoca: 42 } }));
    assert.equal(painel().epoca, 42);
    atualizarConexoes(p, () => ({ painel: { epoca: -5 } }));
    assert.equal(painel().epoca, 0, "valor inválido vale 0, não o do toml");
  } finally {
    if (antes === undefined) delete process.env.ESTUDIO_CONFIG; else process.env.ESTUDIO_CONFIG = antes;
  }
});

test("conexoes.json é gravado com a mesma trava do motor", () => {
  const p = pasta();
  const lock = join(p, "conexoes.json.lock");
  writeFileSync(lock, "dono-de-fora");
  assert.throws(() => atualizarConexoes(p, () => ({ painel: { epoca: 1 } })), /em uso/);
  assert.ok(!existsSync(join(p, "conexoes.json")), "com a trava de outro, nada é gravado");
  rmSync(lock);
  atualizarConexoes(p, () => ({ painel: { epoca: 1 } }));
  assert.ok(!existsSync(lock), "solta ao terminar");
});

test("e-mails: minúsculas, sem espaços, de 1 a 10, sem repetidos", () => {
  assert.equal(a.normalizarEmail("  Voce@Exemplo.COM "), EMAIL);
  assert.equal(a.normalizarEmail("sem-arroba"), "");
  assert.deepEqual(a.listaDeEmails([" A@x.com", "a@X.com", "b@x.com"]), ["a@x.com", "b@x.com"]);
  assert.equal(a.listaDeEmails([]), null);
  assert.equal(a.listaDeEmails(["ruim"]), null);
  assert.equal(a.listaDeEmails(Array.from({ length: 11 }, (_, i) => `u${i}@x.com`)), null);
  assert.equal(a.listaDeEmails(Array.from({ length: 10 }, (_, i) => `u${i}@x.com`)).length, 10);
  assert.deepEqual(a.lerEmailsDoTexto("a@x.com\nB@x.com, c@x.com"), { ok: true, emails: ["a@x.com", "b@x.com", "c@x.com"] });
  assert.equal(a.lerEmailsDoTexto("a@x.com\nruim").ok, false);
  assert.equal(a.lerEmailsDoTexto("   ").ok, false);
  assert.ok(a.remetenteValido("Estúdio <acesso@exemplo.com>"));
  assert.ok(a.remetenteValido("acesso@exemplo.com"));
  assert.ok(!a.remetenteValido("Estúdio <acesso>"));
  assert.ok(!a.remetenteValido("Estúdio <acesso@exemplo.com>\nBcc: x@y.com"));
});

test("o modo e-mail só liga depois da confirmação do código de teste", () => {
  const ok = { testado: EMAIL, emails: [EMAIL], chaveSalva: true, remetente: "Estúdio <acesso@exemplo.com>" };
  assert.equal(a.podeLigarModoEmail(ok), null);
  assert.match(a.podeLigarModoEmail({ ...ok, testado: "" }), /código de teste/);
  assert.match(a.podeLigarModoEmail({ ...ok, testado: "outro@exemplo.com" }), /código de teste/);
  assert.match(a.podeLigarModoEmail({ ...ok, chaveSalva: false }), /chave/);
  assert.match(a.podeLigarModoEmail({ ...ok, remetente: "" }), /remetente/);
  assert.match(a.podeLigarModoEmail({ ...ok, emails: [] }), /remetente/);
});

test("senha: vale só no modo senha, e o modo e-mail exige e-mail autorizado", () => {
  assert.equal(a.senhaValeNaWeb("senha"), true);
  assert.equal(a.senhaValeNaWeb("email"), false);
  assert.equal(a.modoEfetivo("email", [EMAIL]), "email");
  assert.equal(a.modoEfetivo("email", []), "senha", "sem e-mail autorizado ninguém ficaria sem entrada");
  assert.equal(a.modoEfetivo(undefined, [EMAIL]), "senha");
  assert.equal(a.modoEfetivo("qualquer", [EMAIL]), "senha");
});

test("preferências do painel: só valores válidos, e login e-mail exige a lista", () => {
  const p = pasta();
  atualizarConexoes(p, () => ({ painel: { login: "email", emails: ["ruim"], remetente: "X <x@exemplo.com>" } }));
  assert.deepEqual(lerPreferencias(p).painel, { remetente: "X <x@exemplo.com>" });
  atualizarConexoes(p, (c) => ({ ...c, instagram: { ativo: false }, painel: { login: "email", emails: ["A@exemplo.com"] } }));
  assert.deepEqual(lerPreferencias(p).painel, { emails: ["a@exemplo.com"], login: "email" });
  assert.deepEqual(lerPreferencias(p).instagram, { ativo: false }, "as outras chaves seguem");
  atualizarConexoes(p, (c) => ({ ...c, painel: { ...c.painel, login: "senha" } }));
  assert.equal(lerPreferencias(p).painel.login, "senha");
  assert.deepEqual(lerConexoes(p).painel.emails, ["A@exemplo.com"]);
});

test("e-mail do código: assunto, texto simples, HTML com o código e sem link", () => {
  const m = montarEmailCodigo("Marca <b>", "123456");
  assert.equal(m.assunto, "Seu código de acesso ao Estúdio");
  assert.equal(m.assunto, ASSUNTO_CODIGO);
  assert.ok(m.texto.includes("123456") && m.texto.includes("10 minutos") && m.texto.includes("Se não foi você, ignore"));
  assert.ok(/só no aparelho e no navegador em que você o pediu/.test(m.texto) && /só no aparelho e no navegador em que você o pediu/.test(m.html), "o código vale só onde foi pedido");
  assert.ok(m.html.includes("123456") && m.html.includes("Marca &lt;b&gt;") && !m.html.includes("Marca <b>"));
  assert.ok(!/href=|https?:\/\//i.test(m.html + m.texto), "sem link de login");
  assert.ok(!/—/.test(m.html + m.texto));
});

// ---------------------------------------------------------------- Resend com rede simulada

const resp = (status, corpo) => new Response(JSON.stringify(corpo), { status, headers: { "content-type": "application/json" } });
const CHAVE_RESEND = "re_FALSA_chave_de_teste_0123456789";
const conteudo = { assunto: "a", texto: "b", html: "<p>c</p>" };

test("resend: envia pela API com a chave no cabeçalho, host fixo, sem seguir redirecionamento", async () => {
  const chamadas = [];
  const buscar = async (url, init) => { chamadas.push({ url, init }); return resp(200, { id: "abc" }); };
  const r = await redes.enviarEmail(CHAVE_RESEND, "Estúdio <acesso@exemplo.com>", EMAIL, conteudo, buscar);
  assert.deepEqual(r, { ok: true });
  assert.equal(chamadas.length, 1);
  assert.equal(chamadas[0].url, "https://api.resend.com/emails");
  assert.equal(chamadas[0].init.headers.Authorization, `Bearer ${CHAVE_RESEND}`);
  assert.equal(chamadas[0].init.redirect, "error");
  const corpo = JSON.parse(chamadas[0].init.body);
  assert.deepEqual(corpo.to, [EMAIL]);
  assert.equal(corpo.from, "Estúdio <acesso@exemplo.com>");
});

test("resend: erros viram frases humanas e nunca repetem a resposta nem a chave", async () => {
  const casos = [
    [401, { name: "invalid_api_key", message: `chave ${CHAVE_RESEND} ruim` }, /não aceitou essa chave/],
    [403, { name: "validation_error", message: "The exemplo.com domain is not verified" }, /domínio/],
    [422, { name: "invalid_from_address", message: "Invalid `from` field" }, /remetente/],
    [429, { name: "rate_limit_exceeded", message: "x" }, /esperar/],
    [500, { name: "internal_server_error", message: "SEGREDO-NA-RESPOSTA" }, /recusou/],
  ];
  for (const [status, corpo, esperado] of casos) {
    const r = await redes.enviarEmail(CHAVE_RESEND, "acesso@exemplo.com", EMAIL, conteudo, async () => resp(status, corpo));
    assert.equal(r.ok, false);
    assert.match(r.motivo, esperado);
    assert.ok(!r.motivo.includes(CHAVE_RESEND) && !r.motivo.includes("SEGREDO-NA-RESPOSTA") && !r.motivo.includes("exemplo.com domain"));
  }
  const semRede = await redes.enviarEmail(CHAVE_RESEND, "acesso@exemplo.com", EMAIL, conteudo, async () => { throw new TypeError("falhou"); });
  assert.match(semRede.motivo, /Não consegui falar com o Resend/);
  const feia = await redes.enviarEmail("qualquer coisa", "acesso@exemplo.com", EMAIL, conteudo, async () => { throw new Error("não devia chamar"); });
  assert.match(feia.motivo, /não parece uma chave/);
});
