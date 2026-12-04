# Painel do Estúdio

O painel é um site pequeno (Next.js) que roda na mesma máquina do motor. Ele lê e grava arquivos da pasta de dados. Não usa banco de dados nem serviço externo.

Telas: Hoje (a grade do dia com as vagas), Aprovação, Agendadas, Publicadas, Calendário, Grade, Avisos e a página de cada peça (vídeo ou slides, legenda editável, aprovar, reprovar, pedir alteração, adiar, trocar capa e excluir). O modo atual (ensaio, ao vivo ou parado) aparece no topo, só para leitura. Quem muda o modo é o terminal.

## A tela Grade

A grade é só o plano do dia. Cada peça sai na hora marcada nela mesma, e a grade mostra onde cada peça cai em Hoje. Na tela Grade você vê as vagas como cartões, em ordem de hora. Em cada cartão dá para mudar a hora, o nome e os dias da semana, ou apagar a vaga. Tudo é salvo na hora, sem botão de salvar.

- Para criar uma vaga, toque em uma das ideias (Alcance, Quem sou, O que faço, O que vendo, Dica rápida ou Outra). A vaga nasce pronta, com uma hora livre, e você ajusta.
- Com a grade vazia, a tela oferece três modelos prontos, de 1, 2 ou 3 por dia.
- Regras. O nome tem de 1 a 40 caracteres, cada vaga precisa de pelo menos um dia, são no máximo 12 vagas e duas vagas não podem ter a mesma hora em um mesmo dia. Se algo não vale, o cartão diz o que ajustar e nada é gravado.
- O painel não reescreve o `estudio.toml`. Ele grava `grade.json` na pasta de dados, no formato `{"vagas":[{"hora":"09:00","rotulo":"Alcance","dias":[1,2,3,4,5]}]}`. Se esse arquivo existe e é válido, vale ele. Se não existir ou estiver inválido, valem as vagas `[[grade.vaga]]` do `estudio.toml`. Apagar o `grade.json` volta para o `estudio.toml`.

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

O login limita as tentativas de forma global (10 erros de senha a cada 15 minutos, somando todas as origens, porque o endereço de origem informado por um cliente não é confiável). O cookie é `httpOnly` e assinado, e fica marcado como seguro quando a URL do painel é https. Toda página e toda ação do painel conferem o login, e a mídia das peças só é servida com login (links simbólicos que saem da pasta da peça são recusados). O painel manda os cabeçalhos `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff` e `Referrer-Policy: no-referrer`.

## Aplicar as ações do painel

Cada botão do painel deixa um arquivo em `<dados>/acoes/`. Quem aplica é o motor. Além do começo de cada `fila rodar`, a linha de cron abaixo (já impressa pelo instalador, com o Python do ambiente virtual) aplica as ações a cada minuto. Sem ela, um clique só vale na próxima rodada da fila.

```
* * * * * cd /caminho/do/repositorio && ESTUDIO_CONFIG=/caminho/do/estudio.toml PYTHONPATH=motor /caminho/do/repositorio/.venv/bin/python -m estudio fila acoes >> ~/estudio-dados/registros/acoes.log 2>&1
```

## Problemas comuns

- "O painel ainda não tem senha": falta a senha ou o segredo de sessão (mínimo de 16 caracteres) no arquivo de segredos.
- "Ainda não há dados": o motor não gravou o resumo. Rode `python3 -m estudio fila snapshot`.
- Aviso de resumo desatualizado: o motor parou de rodar.
