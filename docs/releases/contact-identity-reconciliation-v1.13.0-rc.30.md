# Reconciliação por identidade de contato - v1.13.0-rc.30

## Objetivo

Eliminar contatos e cards duplicados sem inferir identidade por informações fracas.

## Identidade comprovada

- A mesma pessoa requer telefone normalizado idêntico, e-mail idêntico ou ID externo Jobber.
- Telefone prevalece sobre e-mail quando os dois identificadores apontam para contatos diferentes.
- Nome, nome aproximado, empresa e endereço não criam sugestão nem autorização de vínculo.
- Telefones com formatações diferentes, como `+1 617 840-0466` e `(617) 840-0466`, são a mesma identidade.
- Rótulos técnicos como `New Call [+telefone]`, `Cliente +telefone` e telefone puro não são tratados como nomes humanos.

## Mesclagem

- `POST /reconciliation/merge-contact-group` consolida um grupo revisado somente quando todos os contatos estão conectados por telefone ou e-mail exatos.
- `POST /connectors/jobber/actions/merge-contact-group` consolida o grupo e vincula o sobrevivente ao cliente Jobber na mesma ação.
- A reconciliação global normaliza rótulos técnicos, mescla grupos de contato e então consolida cards operacionais.
- Sales preserva histórico `won` e `lost`; mantém no máximo uma oportunidade aberta. Clientes mantém no máximo um card operacional por pessoa.

## Interface

- Jobber Ops mostra somente candidatos com ID Jobber, telefone ou e-mail exatos.
- Quando vários contatos têm a mesma identidade, a lateral permite `Mesclar todos e vincular Jobber`.
- A página Conciliação do CRM descreve explicitamente o critério de identidade e oferece `Mesclar identidades confirmadas`.

## Validação

- Typecheck e ESLint da API e do CRM passaram.
- Testes unitários de telefone e identidade Quo passaram.
- Testes de integração cobrem a prioridade do telefone, o placeholder `New Call` e grupos por e-mail quando `LIFECYCLE_TEST_DATABASE_URL` e `JOBBER_RECONCILIATION_TEST_DATABASE_URL` estão configurados.

## Imagens

- API/worker: `matheushygino/scalyns-api:v1.13.0-rc.30`
  - digest `sha256:5ef205b6e65a43a691cddd61ffde3c9c15c7f7ca54c40f5189d7fbaa997e5702`
- CRM: `matheushygino/scalyns-crm-web:v1.13.0-rc.30`
  - digest `sha256:4a9ca6ed36ab8da5f52c89b09024e4313c60c62f38e7d95c9421e6834a947dee`

Os manifests `deploy/jsm/docker-compose.yml` e `deploy/scalyns-crm/docker-compose.yml` apontam para rc.30.
