# API de clientes e interessados

Worker separado do serviço que atende às mídias no Cloudflare R2. Ele grava em D1 os interessados do formulário de financiamento, os contatos registrados manualmente pela equipe e os cards do Kanban de postagens; imóveis e sessões continuam no Supabase.

## Configuração inicial

1. No PowerShell, entre nesta pasta: `cd "C:\Users\migue\OneDrive\Desktop\descriçãoPaulino\cloudflare\leads-worker"`.
2. Faça login no Cloudflare com `npx wrangler login`.
3. Crie a base: `npx wrangler d1 create paulino-financiamento-leads`.
4. Copie o `database_id` retornado para `wrangler.toml`, substituindo o UUID zerado de exemplo.
5. Aplique as migrações pendentes: `npx wrangler d1 migrations apply paulino-financiamento-leads --remote`. O Wrangler aplica somente as migrações ainda não executadas e preserva os registros existentes.
6. Publique o Worker pela primeira vez: `npx wrangler deploy`.
7. Cadastre os segredos do Worker (cada comando solicitará o valor e publicará uma nova versão):
   - `npx wrangler secret put SUPABASE_ANON_KEY`
   - `npx wrangler secret put ADMIN_EMAILS` (um ou mais e-mails autorizados, separados por vírgula; inclua todos os administradores que devem acessar os clientes)
   - `npx wrangler secret put RATE_LIMIT_SECRET` (use um valor aleatório longo)
8. Confirme a migração com `npx wrangler d1 migrations list paulino-financiamento-leads --remote` e confira a URL do Worker no painel Cloudflare.
9. Confirme que a URL publicada corresponde a `LEADS_WORKER_URL` em `assets/config.js`.

O formulário aceita até cinco envios por endereço de rede a cada dez minutos; o endereço é guardado apenas como hash HMAC temporário. Se o deploy mostrar uma URL `workers.dev` diferente, atualize `LEADS_WORKER_URL` no arquivo `assets/config.js` e publique o site.

A migração `0005_financing_profile_and_property_offers.sql` acrescenta CPF e as novas respostas do formulário de financiamento, além do histórico manual de imóveis sinalizados como enviados para cada cliente. Ao atualizar uma instalação existente, aplique a migração pendente antes de publicar o Worker e o site: `npx wrangler d1 migrations apply paulino-financiamento-leads --remote`. O CPF é exibido apenas no editor autenticado do painel; mantenha o acesso administrativo restrito.

A migração `0006_social_post_cards.sql` cria o armazenamento dos cards do Kanban. Para ativar a nova aba, aplique as migrações pendentes e publique o Worker atualizado nesta pasta:

```powershell
npx wrangler d1 migrations apply paulino-financiamento-leads --remote
npx wrangler deploy
```

Cada card recebe um número crescente no D1. A mudança de coluna preserva o número, e a API sempre devolve os cards nessa sequência. A pesquisa e o link manual selecionam um imóvel existente do Supabase; o Worker só recebe o identificador e o título confirmados no painel autenticado.

A migração `0007_social_post_notes.sql` adiciona anotações persistentes aos cards. A interface também permite excluir cards; exclusão não reutiliza nem renumera os números anteriores.

`SUPABASE_ANON_KEY` é usada pelo Worker para validar a sessão no Supabase Auth. Nunca configure a chave `service_role` neste Worker ou no navegador.

## Rotas

- `POST /api/leads`: recebe cadastros públicos validados de financiamento e de pessoas que querem receber ofertas personalizadas; o cadastro de ofertas exige autorização específica para WhatsApp.
- `POST /api/admin/leads`: cria um contato manual classificado como compra, aluguel ou financiamento; exige sessão de administrador e confirmação de autorização do cliente.
- `GET /api/admin/leads`: lista até 500 cadastros, incluindo vendedor responsável e data de criação; exige sessão de administrador.
- `GET /api/admin/social-posts`: lista os cards numerados do Kanban de postagens; exige sessão de administrador.
- `POST /api/admin/social-posts`: adiciona um imóvel cadastrado ao Kanban; exige sessão de administrador.
- `PATCH /api/admin/social-posts/:id/status`: move um card entre Para Postar, Postado e Arquivo; exige sessão de administrador.
- `PATCH /api/admin/social-posts/:id/notes`: salva a anotação de um card; exige sessão de administrador.
- `DELETE /api/admin/social-posts/:id`: exclui um card; exige sessão de administrador.
- `PATCH /api/admin/leads/:id`: atualiza situação, observações, contato, interesse, preferências e vendedor responsável; exige sessão de administrador.
- `DELETE /api/admin/leads/:id`: exclui um cadastro mediante confirmação no painel; exige sessão de administrador.

As origens permitidas ficam em `ALLOWED_ORIGINS`. A configuração inclui o domínio público e endereços comuns de desenvolvimento local (`localhost` nas portas 5500 e 8000). Se o domínio público ou a porta local mudar, ajuste essa variável e publique novamente com `npx wrangler deploy`.

## Avisos manuais de imóveis compatíveis pelo WhatsApp

A migração `0004_consentimento_ofertas_whatsapp.sql` adiciona o campo de autorização específica, opcional e desmarcado por padrão. Depois de publicar a migração e o Worker, o painel só oferece botões de WhatsApp para clientes compatíveis que autorizaram esse tipo de aviso. O sistema não envia mensagens sozinho; cada mensagem abre no WhatsApp para a equipe revisar e enviar manualmente.
