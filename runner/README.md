# dulihub-conversas

O serviço que responde a aba **Conversas** do processo. Roda nesta VPS, fora do
app (não entra no `tsc`, no lint nem na montagem do Next), com `bun`.

Ele entra no Supabase como o usuário-robô (só pela RLS, sem chave mestra), pega
as mensagens pendentes e responde com o Claude pelo Agent SDK, usando o login
do plano que já está na máquina. O Claude lê a pasta do cliente no espelho do
OneDrive e só escreve em `_Claude`. O plano inteiro, com as decisões, está em
`docs/superpowers/plans/2026-12-15-conversas-com-o-claude.md`; o que o SDK faz
de verdade está provado em `PROVAS.md`.

## Peças

| Arquivo | O que faz |
|---|---|
| `src/config.ts` | Lê o ambiente; não sobe com chave de API ou outro provedor no ambiente |
| `src/pasta.ts` | Valida o nome da pasta (a regra do banco) e acha o cliente nas quatro pastas de status |
| `src/cerca.ts` | O que cada ferramenta do Claude pode tocar, decidido pelo `realpath` |
| `src/texto.ts` | Junta o texto da resposta enquanto ele chega |
| `src/instrucoes.ts` | O que vai ao fim do prompt de sistema |
| `src/banco.ts` | Entra como o robô; reserva a pergunta, grava a resposta, a sessão e o sinal de vida |
| `src/disco.ts` | Lista o espelho e troca o atalho `cliente` da conversa, de forma atômica |
| `src/plugin.ts` | Monta o plugin local com as skills sincronizadas (`duli:<nome>`) |
| `src/claude.ts` | Uma resposta pelo Agent SDK, com as opções da D12, a conferência da assinatura (D16) e o limite de 30 min |
| `src/processar.ts` | Uma pergunta do começo ao fim; nunca lança, para a fila não travar |
| `src/main.ts` | O laço: uma pergunta por vez, sinal de vida a cada 30 s, desliga com calma no `SIGTERM` |
| `dulihub-conversas.service` | A unidade systemd do usuário |

## Como ele trabalha

- **Na partida:** recusa chave de API, Bedrock, Vertex ou outro endereço da
  API no ambiente (sai com 78, e a unidade não insiste); entra como o robô;
  toda mensagem que ficou `running` vira `error` com "Resposta interrompida —
  envie de novo.", e o texto parcial fica; monta o plugin das skills em
  `~/.local/share/dulihub-conversas/plugin-duli/`.
- **A fila:** pega a pergunta `pending` mais antiga, reservando-a com
  `update … where status = 'pending'` (dois serviços nunca respondem a mesma);
  sem fila, espera 2 s.
- **Cada conversa** tem uma pasta fixa,
  `~/.local/share/dulihub-conversas/conversas/<id>/`, com o atalho `cliente`
  refeito a cada mensagem. Se o cliente mudar de status no OneDrive, o atalho
  muda e a sessão continua.
- **O texto** vai ao banco no máximo uma vez por segundo. A resposta passa
  de 30 min: é encerrada, e o que chegou fica.
- **Sessão que não retoma** (apagada do `~/.claude`): começa outra, com um
  aviso no começo da resposta.
- **Fora da assinatura:** se o `accountInfo()` do Claude não disser
  `firstParty` com um plano, a mensagem vira erro e o serviço para (sai com 78).
- **Terminada a resposta**, dispara `clientes-duli-sync.service`, que gera o
  `.docx` e sobe a `_Claude`. Se ele já estiver rodando, sobe na rodada seguinte.
- **No `SIGTERM`**, para de pegar perguntas e espera a atual até 25 s. O que
  ficar no meio vira "Resposta interrompida" na próxima partida.

## Cuidado com a `_Claude` no OneDrive

O sincronizador (`~/.local/share/clientes-duli/sincronizar.sh`, fora deste
repositório) faz, a cada rodada: traz as `_Claude` do OneDrive para a VPS e
sobe as da VPS para o OneDrive, as duas com `rclone copy --update` (vence o
arquivo mais novo, e nada se apaga); depois traz todo o resto do OneDrive,
sem a `_Claude`. Por isso:

- **Editar um arquivo da `_Claude` pelo OneDrive funciona**, e a edição chega
  à VPS na rodada seguinte (até 10 min). O risco é o mesmo arquivo mudar dos
  dois lados na mesma rodada: o mais novo vence, e a outra edição se perde.
  Não edite pelo OneDrive enquanto o Claude estiver respondendo naquele cliente.
- **Um arquivo apagado na `_Claude` pelo OneDrive volta**, porque a cópia da
  VPS sobe de novo. Para apagar, peça ao Claude na conversa.
- Os arquivos **fora** da `_Claude` nunca sobem: o que vale é o OneDrive, e a
  mudança chega ao espelho em até 10 min.

## Instalar (uma vez, na VPS)

```sh
git clone <repositório> ~/servicos/dulihub
cd ~/servicos/dulihub/runner && bun install --frozen-lockfile

# Segredos (D14): SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, ROBO_EMAIL, ROBO_SENHA.
# Digitados no terminal, nunca no repositório nem numa conversa.
mkdir -p ~/.config/dulihub-conversas
$EDITOR ~/.config/dulihub-conversas/ambiente
chmod 600 ~/.config/dulihub-conversas/ambiente

mkdir -p ~/.config/systemd/user
ln -s ~/servicos/dulihub/runner/dulihub-conversas.service ~/.config/systemd/user/
systemctl --user daemon-reload
systemctl --user enable --now dulihub-conversas
```

Opcionais no arquivo de ambiente: `ESPELHO` (padrão
`~/projetos/clientes-duli/Clientes`), `TRABALHO` (padrão
`~/.local/share/dulihub-conversas`) e `VERSAO`, que vai no sinal de vida.

## Publicar versão nova

À mão:

```sh
cd ~/servicos/dulihub && git pull
cd runner && bun install --frozen-lockfile
systemctl --user restart dulihub-conversas
```

O `restart` manda `SIGTERM`: a resposta em andamento tem até 25 s para
terminar. Para acompanhar: `journalctl --user -u dulihub-conversas -f`.

Se o serviço saiu com 78, ele não volta sozinho: o motivo está no
`journalctl` (chave de API no ambiente ou Claude fora da assinatura). Corrija
e rode `systemctl --user restart dulihub-conversas`.

## Rodar os testes

```sh
cd runner
bun install --frozen-lockfile
bun x tsc --noEmit
bun test
```

Os testes não falam com o Claude, com o Supabase nem com a rede: a cerca, o
atalho e o plugin são testados com pastas e atalhos de verdade num diretório
temporário; o DNS, o `query()` e o cliente do Supabase são falsos.
