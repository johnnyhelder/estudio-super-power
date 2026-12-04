# Painel do Estúdio

O painel é um site pequeno (Next.js) que roda na mesma máquina do motor. Ele lê e grava arquivos da pasta de dados. Não usa banco de dados nem serviço externo.

A entrada é por senha (o padrão) ou, se você preferir, por um código de 6 dígitos que chega no seu e-mail (seção "Entrar com código por e-mail").

Telas: Hoje (a grade do dia com as vagas), Aprovação, Agendadas, Publicadas, Calendário, Grade, Imagens, Conexões, Avisos, Primeiros passos e a página de cada peça (vídeo ou slides, legenda editável, aprovar, reprovar, pedir alteração, adiar, trocar capa e excluir). O modo atual (ensaio, ao vivo ou parado) aparece no topo, só para leitura. Quem muda o modo é o terminal.

## Primeiros passos e a tela Imagens

**Primeiros passos** (`/comecar`). Na primeira entrada de uma instalação nova, o painel abre esta tela de boas-vindas. Ela lista tudo o que dá para ligar, em grupos (Publicar, Avisos, Acesso, Imagens, Pesquisa, Voz, Avatar e Máquina com GPU), e TikTok e Anúncios aparecem marcados como "chega em breve". Para cada item você escolhe **Conectar agora** (abre o cartão em Conexões), **Depois** ou **Não vou usar**, e o botão **Concluir** encerra o primeiro acesso. As escolhas ficam em `conexoes.json`, na chave `primeiro_acesso`. Instalação que já tem alguma conexão feita não é levada para a tela. Dá para voltar pelo menu (**Começar**) ou por um link no fim de Conexões. Item marcado como **Não vou usar** não conta como pendência e fica recolhido em Conexões.

**Imagens** (`/imagens`). Busca fotos nos bancos gratuitos que você conectou e salva a escolhida na pasta `biblioteca` dentro da pasta de dados, com um `.json` de crédito ao lado. Os detalhes de segurança do download e dos limites estão em `docs/CONEXOES.md`. Sem nenhum banco conectado, a tela convida a conectar e não busca nada. As fotos salvas só abrem com login, em `/biblioteca/<nome>`.

## A tela Grade

A grade é só o plano do dia. Cada peça sai na hora marcada nela mesma, e a grade mostra onde cada peça cai em Hoje. Na tela Grade você vê as vagas como cartões, em ordem de hora. Em cada cartão dá para mudar a hora, o nome e os dias da semana, ou apagar a vaga. Tudo é salvo na hora, sem botão de salvar.

- Para criar uma vaga, toque em uma das ideias (Alcance, Quem sou, O que faço, O que vendo, Dica rápida ou Outra). A vaga nasce pronta, com uma hora livre, e você ajusta.
- Com a grade vazia, a tela oferece três modelos prontos, de 1, 2 ou 3 por dia.
- Regras. O nome tem de 1 a 40 caracteres, cada vaga precisa de pelo menos um dia, são no máximo 12 vagas e duas vagas não podem ter a mesma hora em um mesmo dia. Se algo não vale, o cartão diz o que ajustar e nada é gravado.
- O painel não reescreve o `estudio.toml`. Ele grava `grade.json` na pasta de dados, no formato `{"vagas":[{"hora":"09:00","rotulo":"Alcance","dias":[1,2,3,4,5]}]}`. Se esse arquivo existe e é válido, vale ele. Se não existir ou estiver inválido, valem as vagas `[[grade.vaga]]` do `estudio.toml`. Apagar o `grade.json` volta para o `estudio.toml`.

## A tela Conexões

É onde você conecta as redes e os serviços, em vez de digitar token no terminal. Há um cartão por conexão, em grupos. Publicar (Instagram e YouTube), Avisos e acesso (Telegram e Acesso por e-mail), Imagens grátis (Pexels, Pixabay e Unsplash), Pesquisa, voz e avatar (Firecrawl, ElevenLabs e HeyGen) e Máquina com GPU. O guia curto de cada um está em `docs/CONEXOES.md`. O cartão Acesso por e-mail que configura a entrada por código (veja a seção própria). O estado é **Conectado** (com o @ da conta ou o nome do canal), **Falta conectar**, **Com erro** (com o motivo e o que fazer) ou **Desligada**, com um botão para ligar. Tocar no cartão abre o passo a passo da conexão na própria página, um passo por vez, com **Já fiz, próximo**. O painel confere o estado de cada conexão com a rede, e o botão **Conferir agora** refaz a conferência na hora.

- **Instagram.** Você cola o token no campo (ele é de senha). O servidor pergunta ao Instagram de quem é o token e, se valer, grava o token e o número da conta no arquivo de segredos, com os nomes de `[instagram]`. O Instagram não informa a data de vencimento, e a renovação automática depende do cron do `token-instagram renovar`.
- **YouTube.** Você cola o JSON do cliente OAuth do Google, que tem de ser do tipo **Aplicativo da Web**, e o painel grava no caminho de `arquivo_cliente`. O botão **Conectar com o Google** leva você ao Google e traz de volta para `<painel.url>/conexoes/youtube/retorno`. Essa URI tem de estar entre as URIs de redirecionamento autorizadas do cliente, e a tela mostra ela pronta para copiar. O login fica em `arquivo_token`, no mesmo formato do login pelo terminal, e o motor publica sem mudança. O painel confere o `state` do retorno e usa o cookie `estudio_yt_estado`, que é httpOnly e assinado.
- **Pexels, Pixabay e Unsplash.** Você cola a chave do banco. O servidor faz uma busca de teste no banco e, se ele aceitar, grava a chave no arquivo de segredos (`PEXELS_API_KEY`, `PIXABAY_API_KEY` e `UNSPLASH_ACCESS_KEY`, ou o nome que você pôs em `var_chave` na seção do serviço). O cartão mostra **Conectado**. Eles alimentam a tela Imagens.
- **Firecrawl, ElevenLabs e HeyGen.** Mesmo caminho. O cartão mostra os créditos restantes, os caracteres livres e o saldo. **Estes três ainda não têm função no Estúdio**, as funções chegam numa próxima versão. Por enquanto só guardam a chave. A chave não vale se o serviço recusar. O botão **Remover a chave** (com confirmação) tira a linha do arquivo de segredos.
- **Máquina com GPU.** Você informa como entrar por ssh (apelido ou `usuario@endereco`, validado por uma expressão estrita), o sistema e a pasta de trabalho, e **Testar conexão** mostra a placa, a temperatura e se o NVENC responde. Nesta versão só testa, a edição de vídeo pela placa chega depois. As escolhas ficam em `conexoes.json` (`gpu`) e valem mais que a seção `[gpu]` do `estudio.toml`, no painel e no motor. O passo a passo da chave de acesso está em `docs/GPU-SSH.md`.
- **Avisos no Telegram.** Você cria o bot com o @BotFather, cola o token, manda um oi para o bot e toca em **Detectar meu chat**. A tela mostra o nome do chat para você confirmar, e o botão **Enviar aviso de teste** manda uma mensagem de verdade.

O painel não reescreve o `estudio.toml`. Ligar ou desligar uma rede, e o modo dos avisos, ficam em `conexoes.json` na pasta de dados, no formato `{"instagram":{"ativo":true},"youtube":{"ativo":false},"avisos":{"modo":"telegram"}}`, mais um bloco `info` só com rótulos (nome da conta, canal). Se esse arquivo existe, o valor dele vale mais que `instagram.ativo`, `youtube.ativo` e `avisos.modo` do `estudio.toml`, tanto no painel quanto no motor. Apagar o `conexoes.json` volta para o `estudio.toml`.

Segurança da tela.

- Nenhum segredo volta para o navegador. A tela só mostra "configurado" e o @ ou o nome.
- A tela só recebe token com o painel em HTTPS (`[painel].url` começando com `https://`) ou aberto por `localhost` ou `127.0.0.1`. Nos outros casos os campos ficam desligados e a tela explica por quê.
- Os segredos vão para o arquivo de segredos de forma atômica, com permissão 600, e as outras chaves e comentários ficam como estavam.
- O servidor só fala com `graph.instagram.com`, `oauth2.googleapis.com`, `www.googleapis.com`, `api.telegram.org`, `api.resend.com`, `api.pexels.com`, `pixabay.com`, `api.unsplash.com`, `api.firecrawl.dev`, `api.elevenlabs.io` e `api.heygen.com`, sempre por https, com tempo limite e sem seguir redirecionamento. Para baixar fotos, só `images.pexels.com`, `pixabay.com`, `cdn.pixabay.com` e `images.unsplash.com`. Nenhum endereço vem do usuário.
- Cada conexão aceita 10 tentativas a cada 15 minutos, para a tela não virar testador de tokens.
- Se o painel passa por um proxy que reescreve o `Host`, vale só o `https` da configuração. Por isso publique o painel sempre com HTTPS.

## Entrar com código por e-mail

Em vez da senha, o painel pode pedir o seu e-mail e mandar um código de 6 dígitos. O envio é pelo Resend (API HTTP, sem nenhuma biblioteca a mais). Você precisa de uma conta no Resend com um domínio seu verificado. O plano gratuito basta.

**Como ligar, de duas formas.** Pelo terminal ou pelo cartão da tela Conexões.

**1. Pelo terminal, sem precisar da senha.** Quem tem acesso ao terminal da máquina já é o dono dela. Coloque a chave do Resend no arquivo de segredos (variável `RESEND_API_KEY`, ou o nome que você pôs em `var_resend`) e rode:

```
python3 -m estudio painel acesso-email --email voce@exemplo.com --remetente "Estúdio <acesso@seudominio.com>"
```

Repita `--email` para mais de um (até 10). O comando valida os e-mails e o remetente com as mesmas regras do painel, manda um e-mail de teste de verdade pelo Resend para o primeiro e-mail (ele só avisa que o acesso foi ligado, sem código nem link) e, se o Resend aceitar, liga o modo e-mail, grava a confirmação do teste (o cartão da tela Conexões passa a mostrar o envio como testado) e encerra as sessões abertas. Se o Resend recusar ou a internet falhar, nada é ligado, e a mensagem explica o motivo sem mostrar a chave. Com `--sem-enviar` ele liga sem o e-mail de teste e avisa que nada foi testado. Nesse caso, se o código não chegar, entre com `python3 -m estudio painel codigo`. O instalador chama esta mesma lógica no fim da instalação, quando a pessoa escolhe entrar por e-mail e a chave já está no arquivo de segredos.

**2. Pelo cartão.** Abra Conexões e toque no cartão **Acesso por e-mail**. O passo a passo leva você a criar a conta no Resend, verificar o domínio, criar a chave de API, colar a chave (campo de senha, ela nunca volta ao navegador), informar o remetente (por exemplo `Estúdio <acesso@seudominio.com>`) e os e-mails com acesso (de 1 a 10). Depois você envia um código de teste para um desses e-mails e digita o que chegou. **Só depois dessa confirmação o botão de ligar aparece.** É o que impede de ficar trancado fora por um erro de domínio ou de chave. Ao ligar você continua dentro, e a partir daí a senha deixa de valer na web.

**Como entra.** Na tela de entrada você digita o e-mail e toca em **Enviar código**. A resposta é sempre a mesma ("Se este e-mail tiver acesso, o código chega em instantes"), seja o e-mail autorizado ou não, e leva o mesmo tempo. Na segunda etapa você digita os 6 dígitos. **Enviar outro código** libera depois de 60 segundos. O código fica preso ao navegador que pediu (o painel grava um cookie de 10 minutos), então ele só vale nesse aparelho e nesse navegador. Quem pede no celular e digita no computador vê "Código incorreto ou vencido". A tela da segunda etapa e o e-mail dizem isso em uma frase. O e-mail de quem entrou aparece no cabeçalho, ao lado de **Sair**.

**Regras do código.**

- Vale 10 minutos, serve uma vez e é invalidado depois de 5 erros. Cada navegador tem o seu código, e um pedido novo do mesmo navegador cancela o anterior dele. Até 3 códigos ficam vigentes por e-mail, um por navegador, então o pedido de outra pessoa não invalida o seu.
- Limite de envio. Por e-mail da lista, 1 por minuto em cada navegador, 5 por hora e 15 por dia. No total, 20 envios reais por hora (protege a conta do Resend). Pedido para e-mail fora da lista não grava nada, não envia e não conta em limite nenhum. Quando um limite é atingido a tela responde igual e sugere o código de emergência.
- Limites por endereço IP, com contagem separada. Cada IP pode pedir 5 códigos por hora e 10 por dia (o pedido conta mesmo para e-mail fora da lista, e passado o limite a resposta é a mesma e nada é enviado). Na digitação do código, 10 erros em 15 minutos bloqueiam aquele IP por 15 minutos, e o contador sobe antes da conferência, então pedidos simultâneos não passam do limite. O código de emergência não tem limite de tentativas.
- O servidor guarda só o HMAC do código, com o segredo de sessão como chave, em `acesso-codigos.json` na pasta de dados (permissão 600). O código nunca é gravado. A comparação é em tempo constante.
- A proteção contra adivinhação do código de e-mail é o limite de 5 erros por código, o limite de envios e o limite por IP. Uma pessoa de fora não consegue gastar as tentativas do seu código, porque ele só vale no navegador que o pediu. Erros no código e no e-mail dão sempre a mesma mensagem, "Código incorreto ou vencido".
- No modo senha, depois de 10 erros em 15 minutos (somando todos) cada tentativa espera 3 segundos antes de ser conferida. Não há bloqueio, e a senha certa sempre entra. A senha tem pelo menos 12 caracteres, então isso basta.
- Os e-mails com acesso, o remetente e o modo ficam em `conexoes.json` (`painel.emails`, `painel.remetente` e `painel.login`). O `estudio.toml` aceita `[painel] login = "senha"` como base, e `var_resend` para mudar o nome da variável da chave (padrão `RESEND_API_KEY`). Se o `conexoes.json` pede `email` mas a lista de e-mails não vale, o painel usa a senha, para ninguém ficar sem entrada.
- Com o modo ligado, trocar a chave, o remetente ou os e-mails exige voltar ao modo senha, mudar e testar de novo. Tirar um e-mail da lista encerra a sessão dele. O teste de envio só vale com a chave do Resend e o remetente de quando ele foi feito. Se você trocar um dos dois, faça o teste de novo.

**Se o e-mail não chegar.** Se o Resend estiver fora do ar ou a chave tiver sido revogada, a tela de entrada não conta o motivo para quem tenta entrar. O erro vai para o log do servidor (sem chave e sem código). Use a saída de emergência.

**Limite conhecido.** Quem souber um e-mail da lista pode fazer o painel mandar e-mails de código para ele (até o limite de 5 por hora por e-mail e 20 por hora no total) e esgotar os envios da hora, e com isso você não recebe o seu código. O limite por IP reduz o estrago de uma pessoa só, mas quem usa vários endereços ainda consegue. O painel não vaza nada com isso, mas você fica sem o código por e-mail até a hora virar. Nesse caso entre com o código de emergência.

**Saída de emergência pelo terminal.**

```
python3 -m estudio painel codigo
```

O comando imprime um código de uso único, válido por 10 minutos, e o grava (só o HMAC) no mesmo arquivo de estado. O código tem 16 letras e números em 4 grupos de 4, por exemplo `K7QM-2ZPA-X9RD-HW4T`, sem os caracteres que se confundem (0, 1, I, L, O). Você pode digitar com ou sem hifens, em maiúsculas ou minúsculas. Ele não tem limite de tentativas e nada o bloqueia, porque ninguém adivinha 16 caracteres. Na tela de entrada, toque em **Tenho um código de emergência**, digite o código e entre. No modo senha o comando só explica onde está a senha e não gera código. Esse acesso aparece sem e-mail no cabeçalho. Quem tem acesso ao terminal da máquina já pode ler o arquivo de segredos, então isso não abre nada novo.

Trocar o modo pelo terminal.

```
python3 -m estudio painel modo senha
python3 -m estudio painel modo email
```

Para encerrar a sessão de todos os aparelhos (por exemplo, se um celular se perdeu), use `python3 -m estudio painel sair-de-todos`, ou o botão **Sair de todos os aparelhos** no cartão Acesso por e-mail da tela Conexões. Isso sobe a época das sessões (`painel.epoca` em `conexoes.json`, e só ali, o `estudio.toml` é ignorado), e toda sessão aberta deixa de valer, a de emergência inclusive. A nova época é sempre maior que a atual e nunca menor que o horário em segundos, então nenhum número já usado volta. Valor ausente ou inválido vale 0. Trocar de modo faz o mesmo. Instalações antigas em modo senha não são desconectadas pela atualização, só no primeiro desses eventos.

`modo senha` exige a senha do painel salva. `modo email` só liga se o teste de envio já foi confirmado, seja pela tela Conexões, seja pelo comando `painel acesso-email`. Os dois gravam em `conexoes.json` sem mexer nas outras chaves, e as sessões abertas deixam de valer. Se o `conexoes.json` estiver ilegível, o comando guarda uma cópia em `conexoes.json.invalido` antes de gravar um novo e avisa na saída que as preferências foram perdidas (redes, e-mails, remetente e modo) e que o painel volta ao modo do `estudio.toml`. O motor e o painel gravam esse arquivo com a mesma trava (`conexoes.json.lock`, criada com abertura exclusiva), então os dois não se atropelam. Se a trava ficar presa por mais de 10 segundos, ela é tratada como de um processo que morreu e removida. O painel espera até 300 ms por ela e, se não conseguir, mostra "Tente de novo". O `python3 -m estudio conferir` mostra uma linha com o modo de entrada e, no modo e-mail, se a chave e os e-mails estão configurados (sem chamar a rede).

## Como funciona

- O painel lê `<dados>/estado/fila.json`, que o motor atualiza a cada rodada (`python3 -m estudio fila snapshot`).
- Cada botão grava um arquivo JSON em `<dados>/acoes/`. O motor aplica na próxima rodada. Por isso a tela só muda depois dela.
- O modo vem direto dos arquivos `AO_VIVO` e `PARADO` da pasta da fila.
- A mídia das peças é servida só com login, a partir de `<dados>/fila/<id>/`.
- A rota `/midia/<nome>` serve os links assinados do modo "pasta" (para o Instagram buscar o arquivo). Ela não tem login. Confere a assinatura e a validade com o segredo de `[midia.pasta].var_segredo`.

## Requisitos

Node 20 ou mais novo e o motor já instalado e configurado.

## Configuração

O painel usa o mesmo `estudio.toml` do motor. Confira estas partes.

```
[projeto]
nome = "Minha Marca"
perfil = "@minhamarca"
fuso = "America/Sao_Paulo"

[pastas]
dados = "~/estudio-dados"
env = "~/estudio-dados/.env"   # arquivo de segredos, no formato NOME=valor

[painel]
url = "https://estudio.exemplo.com"
porta = 3400
var_senha = "PAINEL_SENHA"
var_segredo_sessao = "PAINEL_SEGREDO"
```

No arquivo de segredos indicado na chave `env` da seção `[pastas]`, defina a senha do painel e um segredo de sessão com pelo menos 16 caracteres aleatórios, usando os nomes escolhidos acima. Para gerar o segredo, rode `openssl rand -hex 32`. Quem digita a senha é você, direto no arquivo. Mantenha o arquivo com permissão 600. Trocar a senha encerra todas as sessões abertas.

O formato do arquivo é o mesmo do motor. Cada linha é `NOME=valor`, e o valor é tudo o que vem depois do primeiro `=`, sem aspas e sem escape. A senha do painel precisa ter pelo menos 12 caracteres. Se a chave `env` faltar na seção `[pastas]`, o painel usa o mesmo padrão do motor, o arquivo `.env` dentro da pasta de dados.

## Instalar e rodar

```
cd painel
npm install
npm run build
ESTUDIO_CONFIG=/caminho/do/estudio.toml npm start
```

`npm start` sobe o painel em 127.0.0.1 na porta de `[painel].porta`. Ele nunca escuta em outra interface. Se `ESTUDIO_CONFIG` não for definida, o painel procura `estudio.toml` na pasta de onde foi iniciado.

## Serviço systemd de usuário

Arquivo `~/.config/systemd/user/estudio-painel.service` (ajuste os caminhos).

```
[Unit]
Description=Painel do Estudio
After=network.target

[Service]
WorkingDirectory=%h/estudio/painel
Environment=ESTUDIO_CONFIG=%h/estudio/estudio.toml
Environment=NODE_ENV=production
ExecStart=/usr/bin/npm start
Restart=on-failure

[Install]
WantedBy=default.target
```

```
systemctl --user daemon-reload
systemctl --user enable --now estudio-painel
loginctl enable-linger "$USER"    # mantém o serviço depois que você sai da sessão
```

## HTTPS com Caddy

Com um domínio apontando para o servidor, este é o `Caddyfile` completo. O Caddy cuida do certificado sozinho.

```
estudio.exemplo.com {
    encode gzip
    reverse_proxy 127.0.0.1:3400
}
```

Use o mesmo domínio em `[painel].url` e em `[midia.pasta].url_base` (`https://estudio.exemplo.com/midia`).

## Segurança

Sem HTTPS o painel não deve ser exposto à internet. A senha e o cookie de sessão viajariam em texto aberto. Deixe o painel só em 127.0.0.1 e publique apenas pelo proxy com HTTPS.

O login por senha limita as tentativas por endereço IP. Dez erros em 15 minutos bloqueiam aquele IP por 15 minutos (a senha certa vinda de outro IP entra normalmente), e o contador sobe antes de a senha ser conferida, então pedidos simultâneos não passam do limite. O IP vem do primeiro valor de `X-Forwarded-For`, que o Next preenche com o endereço da conexão e que, atrás do Caddy, traz o IP real. Como quem fala direto com o painel pode falsificar esse cabeçalho, há também um teto global de 5 conferências de senha por segundo no processo inteiro. O que passa disso é recusado na hora, com "Muitas tentativas agora", sem conferir. O teto também protege contra quem usa muitos IPs, ao custo de que um ataque contínuo pode atrasar o seu próprio login por alguns segundos. A senha configurada precisa ter 12 caracteres ou mais, senão o login por senha é recusado com uma mensagem na tela e uma linha no log, e `python3 -m estudio conferir` acusa ERRO. Os contadores ficam na memória do processo (até 10 mil IPs, descartando os mais antigos) e zeram ao reiniciar o painel. Endereços IPv6 contam um a um, sem agrupar por rede. O cookie é `httpOnly` e assinado, e fica marcado como seguro quando a URL do painel é https. Toda página e toda ação do painel conferem o login, e a mídia das peças só é servida com login (links simbólicos que saem da pasta da peça são recusados). O painel manda os cabeçalhos `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff` e `Referrer-Policy: no-referrer`.

## Aplicar as ações do painel

Cada botão do painel deixa um arquivo em `<dados>/acoes/`. Quem aplica é o motor. Além do começo de cada `fila rodar`, a linha de cron abaixo (já impressa pelo instalador, com o Python do ambiente virtual) aplica as ações a cada minuto. Sem ela, um clique só vale na próxima rodada da fila.

```
* * * * * cd /caminho/do/repositorio && ESTUDIO_CONFIG=/caminho/do/estudio.toml PYTHONPATH=motor /caminho/do/repositorio/.venv/bin/python -m estudio fila acoes >> ~/estudio-dados/registros/acoes.log 2>&1
```

## Problemas comuns

- "O painel ainda não tem senha": falta a senha ou o segredo de sessão (mínimo de 16 caracteres) no arquivo de segredos.
- "Ainda não há dados": o motor não gravou o resumo. Rode `python3 -m estudio fila snapshot`.
- Aviso de resumo desatualizado: o motor parou de rodar.
