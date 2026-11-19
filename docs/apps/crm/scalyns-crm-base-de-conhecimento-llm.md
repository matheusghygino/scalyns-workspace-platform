# Scalyns CRM — Base de conhecimento funcional para LLMs

## Identificação e escopo

- **Produto:** Scalyns CRM, integrante da Scalyns Workspace Platform.
- **Idioma:** português do Brasil.
- **Versão deste documento:** 1.0.
- **Data da análise:** 27 de outubro de 2026.
- **Base da descrição:** código local da interface, da API, das regras de acesso, do banco de dados e do worker neste repositório.
- **Finalidade:** permitir que outra LLM explique o produto, oriente usuários e compreenda seus fluxos e regras de funcionamento.

Este documento descreve a implementação encontrada no código. A disponibilidade em uma instalação específica também depende da versão implantada, das permissões do usuário, das credenciais e dos serviços configurados.

**Convenção de leitura:** uma funcionalidade implementada pode exigir configuração; uma integração marcada como **“em breve”** no catálogo não deve ser apresentada como disponível ao cliente. Exemplos de nomes, etapas e situações neste documento são ilustrativos.

## Sumário

1. O que é o Scalyns CRM
2. Conceitos e entidades fundamentais
3. Navegação e acesso ao sistema
4. Usuários, permissões e visibilidade
5. Contatos e organizações
6. Pipelines, etapas e leads
7. Campos personalizados
8. Solicitações de trabalho e quadros operacionais
9. Atividades, tarefas e agenda
10. Sincronização com Google Calendar
11. Inbox e comunicação com clientes
12. Contas de e-mail e mensagens individuais
13. Email Marketing
14. SMS Marketing
15. Automações
16. Dashboards, indicadores e relatórios
17. Integrações e conciliação com Jobber
18. Gestão de pessoas
19. Configurações administrativas e preferências
20. Importação e exportação CSV
21. Ambiente de demonstração
22. Exemplos de fluxos completos
23. Perguntas frequentes e respostas de referência
24. Visão técnica e mapa da API
25. Regras para a LLM que consumir este documento
26. Referências de implementação

## 1. O que é o Scalyns CRM

O **Scalyns CRM** é um sistema web de gestão do relacionamento com clientes que reúne o acompanhamento comercial e parte da rotina operacional de uma empresa.

Sua função central é organizar quem são os clientes e contatos, quais oportunidades estão em andamento, quem é responsável por cada trabalho, quais ações precisam acontecer e quais resultados foram obtidos.

As principais áreas do produto são:

- **Relacionamento:** cadastro de contatos e organizações.
- **Vendas:** pipelines, etapas e leads representados por cards.
- **Operação:** solicitações de trabalho, checklists, atividades, tarefas e agenda.
- **Comunicação:** contas de e-mail, mensagens individuais e Inbox de SMS/histórico de chamadas pelo Quo.
- **Marketing:** campanhas de e-mail e SMS, templates, segmentação e acompanhamento de resultados.
- **Automação:** execução de ações a partir da mudança de etapa de um lead.
- **Análise:** dashboards personalizáveis, indicadores e relatórios.
- **Equipe:** colaboradores, times, feedbacks, presença e indicadores de pessoas.
- **Integrações:** conexões com serviços externos, como Slack, Jobber, Quo, Google Calendar e Google Ads.

O CRM pode ser utilizado em um domínio próprio como aplicação independente ou aberto pelo portal da **Scalyns Workspace Platform**. O portal concentra a entrada e a seleção do workspace; o CRM possui suas próprias telas operacionais.

O ERP é outro aplicativo da plataforma. Indicadores de negócios ganhos no CRM representam resultado comercial; não significam automaticamente emissão de fatura, recebimento ou lançamento financeiro no ERP.

## 2. Conceitos e entidades fundamentais

| Conceito | Significado no Scalyns CRM |
| --- | --- |
| Workspace | Ambiente de trabalho de uma empresa ou operação. É o principal contexto de isolamento dos dados. |
| Usuário | Pessoa que possui credenciais para entrar na plataforma. |
| Membership | Vínculo de um usuário com um workspace. Contém papel, status e configuração de visibilidade. |
| Papel ou role | Conjunto de permissões associado ao vínculo de um usuário no workspace. |
| Time | Agrupamento de membros para organização de trabalho, compartilhamento e gestão. |
| Gestor de time | Membro identificado como gerente de um time. Pode administrar recursos do time conforme suas permissões. |
| Contato | Cadastro de uma pessoa com nome e informações de relacionamento, como e-mails, telefones e endereços. |
| Organização | Cadastro de uma empresa ou entidade à qual contatos e negócios podem estar associados. |
| Pipeline | Funil ou quadro comercial composto por etapas. |
| Etapa ou stage | Posição do lead no pipeline. Possui nome, ordem e um tipo que influencia o status do negócio. |
| Lead, negócio ou card | Oportunidade comercial acompanhada dentro de um pipeline. No produto, esses termos frequentemente se referem ao mesmo registro. |
| Responsável ou owner | Membership encarregada de um registro. Responsabilidade e permissão de acesso são conceitos diferentes. |
| Solicitação de trabalho | Demanda operacional acompanhada em um quadro próprio, com status, prazo, categoria e checklist. |
| Atividade | Ação ou compromisso, como tarefa, ligação, reunião, visita ou follow-up. Pode ser vinculada a um lead. |
| Tag | Etiqueta utilizada para classificação e, em determinadas áreas, segmentação e filtros. |
| Origem ou source | Informação sobre a procedência de um lead, como indicação, campanha ou integração. |
| Campo personalizado | Informação adicional definida para contato, organização ou lead. |
| Template | Modelo reutilizável de conteúdo. Templates de e-mail e templates de SMS são recursos distintos. |
| Campanha | Envio de marketing para um público selecionado, com estado, destinatários e métricas próprios. |
| Conector | Integração com um provedor externo. Sua configuração pertence ao workspace. |
| Widget | Componente de dashboard que consulta uma métrica e a apresenta como indicador, gráfico ou tabela. |
| Worker | Processo que aciona tarefas de segundo plano, como filas de campanhas e sincronizações. |

### 2.1. Relações importantes

- Um usuário pode pertencer a mais de um workspace por meio de memberships diferentes.
- Um contato pode estar associado a uma organização.
- Um pipeline possui várias etapas e vários leads.
- Um lead tem uma etapa atual, um responsável e pode ter contato principal, organização e outros contatos vinculados.
- Contatos adicionais de um lead podem ter papéis como principal, influenciador, decisor ou outro.
- Um mesmo contato pode participar de vários negócios. Cadastrar um contato não cria necessariamente um lead.
- Atividades podem se vincular a contato, organização e lead.
- Solicitações de trabalho pertencem a quadros operacionais e podem se vincular a contatos e organizações.
- Colaboradores da área de Pessoas são registros próprios; cadastrar um colaborador não cria automaticamente um acesso de usuário.

## 3. Navegação e acesso ao sistema

### 3.1. Entrada

O usuário entra com e-mail e senha. A aplicação carrega a sessão, identifica o workspace e obtém o contexto do CRM, incluindo membership, papel, times, permissões e condição administrativa.

Quando o CRM é aberto a partir do portal, a URL pode informar o `workspaceId`. A aplicação valida se o usuário pertence àquele workspace e troca o contexto da sessão quando necessário.

O CRM também aceita convites por link. Ao abrir um endereço com o token de convite, o usuário pode preencher seus dados para aceitar o acesso.

### 3.2. Áreas da navegação

| Área | O que o usuário encontra |
| --- | --- |
| Dashboard | Indicadores, gráficos, painéis e geração de relatórios. |
| Contatos | Pessoas de relacionamento e organizações. |
| Pipeline | Funis, etapas e acompanhamento dos cards comerciais. |
| Solicitações de trabalho | Quadros de demandas operacionais. |
| Atividades | Tarefas e compromissos em lista e calendário. |
| Operação Jobber | Conciliação entre os dados importados do Jobber e os registros do CRM. Exige integração configurada para ter dados úteis. |
| Pessoas | Colaboradores, times, organograma, feedbacks, avaliações disponíveis e presença. |
| Inbox | Conversas de SMS e histórico de chamadas importados pelo Quo. |
| Contas de e-mail | Contas SMTP/IMAP, mensagens recebidas/enviadas e envio individual. |
| Email Marketing | Campanhas de e-mail, templates, relatórios e configurações de marketing. |
| SMS Marketing | Campanhas SMS, templates, relatórios e remetentes Quo. |
| Automações | Criação e acompanhamento de fluxos automáticos. |
| Preferências | Tema, idioma e conexão individual de agenda. |
| Configurações | Administração do workspace, membros, times, papéis e campos. |
| Integrações | Catálogo, configuração e gerenciamento de conexões externas. |

As telas de **Configurações** e **Integrações** são administrativas. As demais ações também podem depender de permissões específicas, mesmo que uma página esteja visível na navegação.

O tema pode ser claro, escuro ou seguir o sistema. A interface suporta inglês e português do Brasil. Algumas telas e mensagens internas ainda possuem textos em inglês. Tema e idioma são salvos no navegador.

## 4. Usuários, permissões e visibilidade

O acesso resulta da combinação de **workspace**, **identidade do membro**, **papel**, **permissão da ação** e **visibilidade do recurso**.

### 4.1. Papéis

Os papéis de sistema são `owner`, `admin`, `manager`, `member` e `viewer`.

- **Owner:** proprietário com atribuições administrativas amplas.
- **Admin:** administrador do workspace, com restrições em relação a operações reservadas ao proprietário.
- **Manager:** perfil operacional de gestão, com permissões mais amplas em áreas como trabalho em equipe e campanhas.
- **Member:** perfil operacional com permissões concentradas nas próprias ações e nos recursos aos quais tem acesso.
- **Viewer:** perfil predominantemente de leitura.

Esses nomes representam os perfis iniciais. As permissões efetivas devem ser consultadas no contexto retornado pela API, pois existem papéis personalizados e configurações por workspace.

**Acesso administrativo é uma identidade específica:** somente os papéis de sistema `owner` e `admin` são reconhecidos como administradores. Atribuir visibilidade de workspace ou uma permissão de escopo amplo a um papel personalizado não o transforma em administrador.

### 4.2. Escopos de permissão

As permissões frequentemente distinguem:

- `self`: ações sobre registros próprios, conforme a regra do módulo.
- `team`: ações no contexto de equipe.
- `workspace`: ações no contexto do workspace.

Ler, criar, editar, mover, atribuir, concluir, arquivar e excluir podem ser capacidades separadas. Poder visualizar um card não significa poder movê-lo ou trocar seu responsável.

### 4.3. Visibilidade de pipelines e quadros operacionais

Pipelines e quadros de solicitações de trabalho possuem audiência própria:

| Visibilidade | Quem pode ler o recurso, sujeitando-se às permissões do módulo |
| --- | --- |
| `personal` | Seu proprietário; administradores possuem acesso administrativo a esses recursos. |
| `team` | Membros do time associado e administradores. |
| `workspace` | Membros do workspace com a capacidade de leitura necessária. |

Os leads herdam o contexto de acesso do pipeline. Solicitações de trabalho herdam o contexto do quadro. Trocar o responsável não torna automaticamente um registro privado.

A administração desses contêineres também exige a capacidade correspondente: o proprietário pode administrar seu espaço pessoal; gestores podem administrar espaços de seus times; administradores podem administrar espaços do workspace, conforme as permissões.

Existem recursos legados com regras de compatibilidade baseadas nos responsáveis. Não se deve deduzir o acesso de um pipeline antigo apenas pelo seu rótulo de visibilidade.

### 4.4. Particularidades por módulo

- **Contatos:** as consultas aplicam escopos sobre os responsáveis dos registros.
- **Organizações:** as rotas verificam a permissão de contatos correspondente, mas o serviço atual consulta organizações por workspace; não aplica o mesmo filtro individual por responsável usado na lista de contatos.
- **Atividades vinculadas a leads:** sua leitura considera o acesso ao lead e ao pipeline. Uma atividade não deve ser usada para presumir acesso a um negócio inacessível.
- **Atividades sem lead:** usam sua própria visibilidade pessoal, de time ou de workspace. As permissões de alteração também consideram o responsável.
- **Dashboards pessoais:** o serviço atual os restringe ao membro proprietário. Essa regra é diferente da intervenção administrativa disponível em pipelines pessoais.
- **Inbox Quo:** as consultas atuais de conversas são por workspace; não utilizam o mesmo modelo de escopo individual dos contatos.
- **Pessoas:** as rotas atuais de leitura e alteração exigem permissões de workspace específicas. Ter apenas uma permissão `people.read.self` ou `people.read.team` não garante acesso às rotas que exigem `people.read.workspace`.

## 5. Contatos e organizações

### 5.1. Para que servem

Contatos representam as pessoas com quem a empresa se relaciona. Organizações representam empresas ou entidades relacionadas a esses contatos e negócios.

A página de Contatos possui áreas de pessoas e organizações, com busca, visualização de detalhes, criação e edição. Os formulários podem abrir em painéis laterais. Há seleção de registros e ações de exclusão conforme o acesso disponível.

### 5.2. Dados de um contato

Um contato pode armazenar:

- Nome e sobrenome; o nome completo é utilizado para identificação e exibição.
- E-mail e telefone principais.
- Vários e-mails e telefones, com rótulos e indicação de principal.
- Endereços, incluindo rua, cidade, estado, país e código postal.
- Organização associada.
- Responsável.
- Tags e campos personalizados.
- Dados de criação e atualização.

Na criação normal de uma pessoa, a API exige um nome e pelo menos um elemento de identificação ou contexto: e-mail, telefone, organização ou localização com rua/cidade. Não é obrigatório que todo contato tenha e-mail e telefone simultaneamente.

### 5.3. Dados de uma organização

Uma organização possui nome, domínio, e-mails, telefones, responsável e campos personalizados. Dados de endereço também podem ser guardados em seus campos personalizados.

Na criação, a organização precisa de nome e de algum identificador ou contexto: domínio, e-mail, telefone ou localização. O domínio é normalizado, retirando elementos como protocolo e `www`.

### 5.4. Fluxo de cadastro

1. Abrir Contatos e escolher pessoa ou organização.
2. Preencher os dados disponíveis.
3. Para uma pessoa, selecionar uma organização existente ou usar a criação de organização oferecida pelo formulário.
4. Informar etiquetas e campos adicionais, quando necessário.
5. Salvar e verificar o retorno da aplicação.

Contatos e organizações também podem ser criados ou associados durante o cadastro e a edição de um lead.

### 5.5. Duplicidades

O sistema procura possíveis duplicidades antes de criar determinados registros.

No caso de contatos, os critérios incluem e-mails, telefones normalizados e combinações de nome com organização ou cidade. Organizações têm verificação própria, incluindo seus identificadores.

Quando encontra correspondências, a API pode retornar `possible_duplicate` em vez de criar o registro. A interface permite revisar a situação e, em fluxos próprios, confirmar a criação mesmo assim com `forced: true`.

Essa verificação é uma indicação de possível duplicidade, não uma fusão automática de cadastros.

### 5.6. Exclusão

As operações normais de exclusão de contatos e organizações utilizam arquivamento lógico no backend. O registro deixa de aparecer nas consultas normais; isso não equivale a uma limpeza física de todo o histórico relacionado.

## 6. Pipelines, etapas e leads

### 6.1. Como funciona um pipeline

O pipeline organiza o avanço de oportunidades comerciais em etapas. Uma empresa pode ter mais de um pipeline, inclusive com finalidades e visibilidades diferentes.

Ao criar ou editar um pipeline, é possível configurar informações como nome, descrição, cor, ícone, condição de padrão, audiência e etapas.

Uma etapa possui nome, ordem, cor, probabilidade entre 0 e 100 e tipo. A probabilidade é um dado configurado; sua existência não significa que todo indicador do dashboard calcule previsão ponderada de vendas.

Exemplo ilustrativo: `Entrada → Qualificação → Proposta → Ganho / Perdido`. Os nomes reais são configuráveis.

### 6.2. Tipos de etapa e status do lead

| Tipo da etapa | Status associado ao lead | Significado |
| --- | --- | --- |
| `open` | `open` | Negócio em andamento. |
| `won` | `won` | Negócio ganho comercialmente. |
| `lost` | `lost` | Negócio perdido. |
| `archived` | `archived` | Negócio colocado em uma etapa de arquivamento. |

O **tipo**, e não apenas o nome da etapa, determina o status do negócio. Chamar uma coluna de “Ganho” sem configurá-la como `won` não produz a mesma regra.

Ao mover um lead para uma etapa de encerramento, o serviço atualiza o status e a data de fechamento. Ao retornar a uma etapa aberta, remove a data de fechamento e o motivo de perda anterior. O motivo de perda pode ser informado no movimento para uma etapa perdida.

Mover para uma etapa `archived` e usar a operação de exclusão/arquivamento do registro são operações diferentes: a exclusão normal do lead preenche seu arquivamento lógico.

### 6.3. Dados de um lead

Um lead pode conter:

- Título do negócio.
- Pipeline e etapa atual.
- Contato principal e contatos adicionais.
- Organização.
- Responsável.
- Valor e moeda.
- Origem, descrição e tags.
- Campos personalizados.
- Motivo de perda, quando aplicável.
- Notas, atividades vinculadas e anexos.
- Informações de criação, atualização, fechamento e movimentação.

Na API, a moeda padrão de criação é `BRL` quando não informada. Integrações podem definir outro padrão, como a configuração do Jobber. Isso não fixa a moeda de todos os workspaces.

### 6.4. Visualizações e movimentação

A página oferece gerenciamento dos pipelines, visualização **Kanban** e visualização em **lista**. O pipeline aberto é lembrado por workspace no navegador. A opção de voltar para todos os pipelines retorna ao gerenciamento.

No Kanban, arrastar um card para outra coluna solicita uma movimentação à API. O usuário também pode abrir o card e usar os controles de etapas.

O backend valida o pipeline da etapa, o acesso ao destino, a capacidade de movimentar e, quando necessário, as capacidades de atribuição ou arquivamento. Também registra a movimentação e a auditoria.

O modelo suporta transferência entre pipelines quando o destino, a etapa e as permissões são válidos. A opção disponível na interface deve ser conferida no fluxo utilizado.

### 6.5. Criação e detalhe do card

No cadastro, o usuário escolhe pipeline, etapa e responsável, informa os dados comerciais e associa contatos/organizações existentes ou os cria pelos fluxos oferecidos.

Ao abrir o card, encontra:

- Informações e edição do contato e da organização.
- Ações rápidas de telefone, WhatsApp, e-mail, cópia de dados e website, conforme os dados disponíveis.
- Valor, moeda, origem, descrição, tags e campos personalizados.
- Controles de movimentação de etapa.
- Notas internas que podem ser adicionadas, editadas e removidas.
- Atividades relacionadas e acesso à criação/abertura de atividades.
- Painel de anexos.

As ações rápidas de telefone, WhatsApp e e-mail podem abrir aplicativos ou URLs externos. O atalho de WhatsApp no card não representa, por si só, uma integração de conversas do WhatsApp com o Inbox.

### 6.6. Regras de configuração

- O pipeline padrão é protegido contra a exclusão normal.
- Etapas terminais criadas como protegidas não podem ser excluídas pela rotina normal de etapas.
- Uma etapa com leads ativos não pode ser removida pela rotina normal.
- Origens e tags possuem recursos próprios de cadastro; a gestão de origens é administrativa.
- Um card não se torna uma solicitação de trabalho nem uma fatura apenas por mudar de etapa.

## 7. Campos personalizados

Campos personalizados ampliam os dados de **contatos**, **organizações** e **leads**.

A definição de um campo contém chave interna, rótulo, tipo e, quando aplicável, opções, descrição, ordem, valor padrão e indicadores como obrigatório, pesquisável ou filtrável.

Os tipos aceitos pela API são:

`text`, `textarea`, `number`, `currency`, `boolean`, `date`, `datetime`, `select`, `multi_select`, `email`, `phone` e `url`.

As interfaces específicas podem disponibilizar apenas parte desses tipos. Por exemplo, o editor da página de Contatos trabalha com um subconjunto; não se deve presumir que todos os formulários renderizam todos os tipos da API.

Nos leads, as regras de visibilidade podem associar campos a um pipeline e a determinadas etapas. Isso permite mostrar informações diferentes ao longo do funil. Campos de card podem ser configurados a partir dos fluxos do pipeline/detalhe do lead, sujeitos à autorização administrativa da API.

Os valores são armazenados em `customFields`. Definir um campo como obrigatório não deve ser interpretado automaticamente como uma barreira de movimentação de etapa: essa garantia depende de validação efetiva no fluxo que grava ou move o registro.

Campos identificados como campos de sistema são protegidos contra alteração/exclusão pelas rotinas comuns.

## 8. Solicitações de trabalho e quadros operacionais

### 8.1. Finalidade

O módulo de **Solicitações de trabalho**, ou **Work Requests**, organiza demandas operacionais: pedidos de clientes, compras, materiais, agendamentos, inspeções, reparos, documentos e tarefas internas mais estruturadas.

Uma solicitação possui ciclo de acompanhamento próprio. O módulo utiliza quadros operacionais, não as etapas de vendas do pipeline.

### 8.2. Quadros

Os quadros possuem nome, descrição, cor, responsável, condição de padrão e visibilidade pessoal, de time ou de workspace.

Ao criar uma solicitação, o sistema utiliza o quadro informado ou resolve um quadro acessível de acordo com os padrões e as capacidades do usuário. Em determinadas condições, pode criar um quadro pessoal inicial.

O arquivamento de um quadro é bloqueado enquanto ele contiver solicitações ativas segundo a consulta de verificação do backend.

### 8.3. Dados da solicitação

- Título e descrição.
- Quadro, categoria e responsável.
- Criador.
- Contato e organização relacionados.
- Prioridade e status.
- Data de início e prazo.
- Motivo de espera.
- Referência de projeto, quando utilizada.
- Dados adicionais em `customFields`.
- Checklist, comentários, histórico e anexos.

As prioridades são `low`, `normal`, `high` e `urgent`.

### 8.4. Status

| Código | Interpretação |
| --- | --- |
| `new` | Nova demanda. |
| `todo` | A fazer. |
| `in_progress` | Em andamento. |
| `waiting` | Aguardando algo ou alguém. |
| `done` | Concluída. |
| `archived` | Arquivada. |
| `canceled` | Cancelada. |

Concluir registra a data de conclusão. A ação de reabrir leva a solicitação para `todo` e remove a conclusão anterior. Arquivar é diferente de excluir permanentemente; existe uma rota separada de exclusão permanente com permissão própria.

### 8.5. Uso diário

O usuário pode trabalhar em Kanban ou lista, buscar demandas e filtrar por quadro, status, prioridade, categoria, responsável, criador, contato, organização e prazo.

As visões rápidas incluem **meu trabalho**, **hoje**, **esta semana**, **atrasadas**, **aguardando** e **todas**.

No detalhe é possível editar a demanda, manter um checklist, registrar comentários e consultar a linha do tempo. A conclusão de um item de checklist registra quem o concluiu e quando. O serviço mantém eventos de mudanças relevantes, como status, atribuição e troca de quadro.

As categorias podem ser administradas conforme permissão. O sistema possui categorias iniciais, como solicitação de cliente, material, compra, orçamento, agendamento, inspeção, reparo, pagamento e documentação.

Não há uma regra geral neste módulo que transforme automaticamente uma solicitação concluída em negócio ganho ou lançamento financeiro.

## 9. Atividades, tarefas e agenda

### 9.1. O que é uma atividade

Atividade é uma ação ou compromisso acompanhável no CRM. Os tipos aceitos no cadastro atual da API são:

| Código | Uso |
| --- | --- |
| `task` | Tarefa. |
| `call` | Ligação. |
| `meeting` | Reunião. |
| `email_followup` | Acompanhamento por e-mail. |
| `note` | Registro em formato de atividade. |
| `visit` | Visita. |

Existe configuração de tipos/rótulos de atividade, mas o validador atual de criação utiliza esse conjunto fixo. Um rótulo criado no catálogo não deve ser interpretado como suporte ilimitado a novos códigos de tipo.

### 9.2. Dados e ciclo de vida

A atividade pode ter título, descrição, responsável, prioridade, tags, vencimento, horário de início/fim, fuso horário, indicação de dia inteiro, visibilidade, time e vínculos com contato, organização e lead.

As prioridades são `low`, `medium`, `high` e `urgent`. Os estados são `pending`, `completed`, `canceled` e `archived`.

O usuário pode criar, editar, concluir, cancelar, reabrir e excluir/arquivar de acordo com a capacidade disponível. O backend mantém informações de conclusão e auditoria. A atribuição de responsável possui tratamento e permissão próprios.

### 9.3. Visualizações e filtros

A página oferece lista, calendário mensal, calendário semanal e acompanhamento de tarefas abertas.

Os filtros incluem tipo, responsável, status, prioridade, vencimento, atraso, contato, organização, lead e busca textual. A visualização atual do calendário da página organiza as atividades pelo vencimento; a sincronização externa usa o agendamento explícito de início/fim.

**Vencimento e agendamento não são equivalentes:** `dueAt` informa o prazo da atividade; `startAt` e `endAt` informam o intervalo do compromisso.

### 9.4. Regras de horário

- Início e fim precisam ser informados juntos quando há agendamento.
- O fim deve ser posterior ao início.
- O fuso precisa ser válido.
- A sincronização de agenda exige início e fim explícitos.
- Lembrete pelo Google exige sincronização habilitada.
- Atividades de dia inteiro usam datas com tratamento próprio e fim exclusivo na integração de calendário.

### 9.5. Lembretes

Há configurações locais de lembretes para ligações e reuniões, com minutos de antecedência, popup do navegador e som. Dependem da página em execução, da permissão do navegador e das condições locais; não equivalem a notificações push permanentes com o navegador fechado.

O modelo de atividade também armazena canal de lembrete e minutos de antecedência. O canal Google é aplicado pela sincronização de agenda descrita a seguir. As configurações locais da página e os lembretes enviados ao Google são mecanismos diferentes.

## 10. Sincronização com Google Calendar

### 10.1. Configuração em dois níveis

1. Um administrador configura a integração Google Calendar para o workspace, com as credenciais OAuth e URLs necessárias, ou a instalação fornece essa configuração.
2. Cada usuário abre **Preferências → Minha agenda**, autoriza sua própria conta Google e escolhe uma agenda de destino.

Cada conexão de agenda pertence ao membro que a autorizou. Não basta um administrador conectar sua conta para sincronizar automaticamente as agendas de todos.

### 10.2. O que é sincronizado

São publicadas atividades do responsável correspondente à conexão, pendentes, não arquivadas, com sincronização habilitada e início/fim válidos.

A sincronização contempla título, descrição, intervalo de datas/horários e lembretes suportados. Alterações feitas no evento Google correspondente podem retornar para a atividade do CRM.

**O retorno do Google é restrito a eventos já vinculados a atividades do CRM.** Eventos pessoais sem vínculo e novos compromissos arbitrários da agenda Google não são importados como novas atividades pela rotina atual.

### 10.3. Conflitos e cancelamentos

O serviço compara a última versão sincronizada, a versão atual do CRM e a versão atual do Google. Alterações compatíveis podem ser conciliadas; mudanças divergentes no mesmo campo geram um conflito para resolução.

O usuário pode escolher, por campo em conflito, a versão do CRM ou a do Google. Eventos recorrentes não são suportados por esse fluxo. Lembretes padrão da agenda Google também não são inferidos como regras explícitas da atividade.

Excluir/cancelar um evento vinculado no Google pode cancelar a atividade correspondente, após as validações do serviço. Concluir, cancelar, arquivar ou desabilitar a publicação da atividade faz o sistema retirar o evento gerenciado conforme o fluxo de sincronização.

### 10.4. Execução

A integração utiliza tarefas em segundo plano e busca periódica. Pode receber notificações do Google quando o webhook está configurado, além de permitir solicitar sincronização manual.

Sem processamento das tarefas de calendário, não se deve prometer que uma alteração será propagada imediatamente. A conexão pode indicar seleção de agenda pendente, pausa, erro ou necessidade de reconexão.

## 11. Inbox e comunicação com clientes

### 11.1. Escopo atual

O **Inbox** apresenta conversas de clientes com base no módulo de comunicações. O provedor implementado para esse fluxo é o **Quo**, anteriormente conhecido como OpenPhone.

O fluxo importa números/canais, identidades de contatos, conversas, mensagens de SMS e histórico de chamadas.

A interface tem três áreas principais:

1. Lista de conversas e filtros.
2. Histórico de mensagens e eventos de chamadas.
3. Contexto do contato e da organização no CRM.

### 11.2. Funcionamento

- O usuário pode buscar conversas e filtrar por canal, estado, não lidas e necessidade de resposta.
- Abrir uma conversa marca as mensagens recebidas correspondentes como lidas no CRM.
- O histórico distingue mensagens recebidas/enviadas e mostra eventos de chamadas, incluindo direção, status e duração disponível.
- A aplicação procura associar dados externos a contatos, organizações e leads utilizando informações como identidade e telefone.
- Conversas sem correspondência podem ser exibidas como não associadas.

A atualização das conversas pelo Quo ocorre na sincronização acionada pelo sistema/usuário no fluxo implementado; a integração atual não deve ser descrita como recebimento universal em tempo real por webhook.

### 11.3. Respostas por SMS

É possível responder por SMS em conversas compatíveis utilizando o número/canal Quo associado. O envio depende da configuração do provedor e da liberação do número para enviar, incluindo exigências de registro da operadora quando aplicáveis.

A API de resposta aceita texto de até 1.600 caracteres. O CRM registra a mensagem enviada e os dados de retorno do provedor.

### 11.4. Automação específica do Quo

Na configuração da integração, é possível habilitar a criação de contatos a partir de identidades importadas do Quo e, opcionalmente, criar um lead para um contato novo, no pipeline/etapa configurados.

Isso é uma regra própria do conector. Não significa que qualquer ligação ou mensagem recebida sempre crie um lead, nem que cada nova conversa represente um cliente novo.

### 11.5. Limites do Inbox

O Inbox atual não reúne automaticamente todas as conversas de e-mail, WhatsApp, redes sociais e chat em um único fluxo. As mensagens de e-mail têm sua própria área. O histórico de chamadas não deve ser descrito como um discador de voz, transcrição ou gravação de chamadas dentro do CRM.

A própria tela reserva a associação de tarefas/notas diretamente no painel da conversa para evolução futura; as atividades já existentes são gerenciadas em seu módulo próprio.

## 12. Contas de e-mail e mensagens individuais

### 12.1. Tipos de conta

| Tipo | Finalidade |
| --- | --- |
| `personal` | Conta vinculada ao membro proprietário. |
| `shared` | Conta compartilhada para uso operacional do workspace conforme as permissões. |
| `marketing` | Remetente utilizado nas campanhas de Email Marketing. |

O gerenciamento de contas pessoais e de contas do workspace utiliza permissões diferentes. Contas pessoais de outros membros não ficam automaticamente disponíveis para envio por qualquer usuário. Contas legadas pessoais sem proprietário são tratadas como compartilhadas pelo serviço atual.

### 12.2. SMTP e IMAP

- **SMTP:** utilizado para enviar mensagens.
- **IMAP:** utilizado para importar mensagens recebidas.

O usuário autorizado informa identidade de envio e configurações do servidor, como host, porta, conexão segura, usuário e senha. As credenciais sensíveis são tratadas no servidor e não retornam como senhas em claro na listagem de contas.

Há ações para testar a conexão, sincronizar e remover/arquivar uma conta. SMTP e IMAP podem estar configurados separadamente; uma conta apenas de envio não possui automaticamente uma caixa recebida sincronizada.

### 12.3. Mensagens

A área permite consultar threads, selecionar contas e pastas como recebidas, enviadas e spam, abrir mensagens, controlar leitura e compor e-mails individuais com destinatários, cópia e cópia oculta.

O envio individual pode associar a mensagem a contato, organização ou lead. A importação IMAP procura associar mensagens a contatos pelo e-mail principal e a leads relacionados.

As threads são agrupadas pela conta e por assunto normalizado, com vínculos de CRM quando identificados. Não se deve presumir uma reprodução integral de todas as regras de encadeamento de qualquer cliente de e-mail externo.

A sincronização atual importa lotes recentes de recebidas e pastas de spam suportadas; não é uma promessa de cópia histórica completa de toda a caixa postal. O controle de leitura descrito é o estado mantido no CRM.

### 12.4. Remetente Scalyns/Postal

Quando o serviço de e-mail da instalação está configurado, a aplicação permite criar uma identidade de marketing baseada no Postal da plataforma. A possibilidade depende da configuração da instalação e do domínio autorizado.

Também é possível utilizar uma conta SMTP própria do tipo marketing. A configuração de autenticação de domínio fica no provedor/infraestrutura; o CRM não fornece, neste estado, verificação individual completa de DNS de todos os domínios de clientes.

## 13. Email Marketing

### 13.1. Estrutura da área

Email Marketing reúne visão geral de desempenho, campanhas, criação guiada, templates, relatórios e configurações. Possui guia de uso dentro da aplicação.

Campanha, template e conta de envio são objetos diferentes: o template guarda o conteúdo, a conta define o remetente e a campanha combina conteúdo, público, assunto e envio.

### 13.2. Pré-requisitos

Uma campanha precisa de um remetente do tipo **marketing** e de um template válido. O envio exige SMTP operacional, autorização do usuário e configuração correta das URLs públicas para tracking e descadastro.

Ter uma conta pessoal de e-mail não satisfaz automaticamente o requisito de remetente de marketing.

### 13.3. Fluxo de criação

1. **Público:** definir os destinatários e consultar a estimativa.
2. **Conteúdo:** escolher um modelo, reutilizar um template ou iniciar do zero.
3. **Configuração:** informar nome, assunto, remetente, prévia e agendamento quando desejado.
4. **Revisão:** conferir os requisitos e o conteúdo antes de enviar ou agendar.

O fluxo oferece prévia e envio de teste. O teste valida o conteúdo com um destinatário escolhido e é registrado como teste, não como envio normal para todo o público.

### 13.4. Públicos e segmentação

O modelo permite selecionar contatos e leads individualmente, todos os contatos/leads elegíveis, tags de contato, tags de lead, pipeline, etapa, responsável e destinatários manuais nos fluxos suportados.

Para contatos e leads do CRM, o e-mail principal do contato é a referência utilizada na coleta normal de destinatários.

O servidor calcula o público, apresenta uma amostra e informa total, elegíveis e descadastrados. A seleção é materializada em registros de destinatários quando o envio é preparado.

**Regras importantes de segmentação:**

- As seleções combinadas podem somar públicos; nem toda combinação funciona como uma interseção de filtros.
- O coletor usa chaves que podem incluir o lead. O mesmo e-mail pode aparecer em contextos distintos de contato/lead ou de múltiplos leads.
- Não se deve prometer “exatamente um envio por endereço” em qualquer combinação de público.
- O resultado da estimativa e a lista efetiva de destinatários devem ser usados para conferir a seleção.
- As campanhas são recursos de workspace com permissões próprias; a coleta de público não deve ser descrita como uma repetição automática de todas as restrições individuais da tela de leads.

### 13.5. Templates e editor

O produto possui biblioteca Scalyns e templates do workspace, com organização por pasta e estados como rascunho, ativo e arquivado.

O editor visual utiliza blocos de logo, título, texto, imagem, botão, divisor, espaçamento, colunas, redes sociais e rodapé. Permite configurar elementos de apresentação como cores, alinhamento, largura e tipografia. Também existem modos HTML/código e texto simples.

Exemplos de variáveis oferecidas no editor:

```text
{{contact.firstName}}
{{contact.fullName}}
{{contact.email}}
{{unsubscribeUrl}}
```

O contexto de renderização também pode incluir identificadores de lead e workspace. Isso não significa que qualquer campo personalizado, dado financeiro ou caminho de variável arbitrário esteja disponível para substituição.

O rodapé visual pode incluir o link de descadastro. Em conteúdo próprio/HTML, é necessário preservar o link apropriado no template; o rastreamento não equivale a inserir automaticamente todo o conteúdo de rodapé.

### 13.6. Envio e fila

Os estados do fluxo incluem `draft`, `scheduled`, `sending`, `completed`, `cancelled`, `failed` e `archived`.

O envio imediato prepara os destinatários, cria jobs e processa um primeiro lote. O serviço atual tenta processar até 25 jobs nesse primeiro acionamento; o processamento restante depende da fila.

O worker aciona o envio das campanhas agendadas quando chega o horário e continua processando os jobs pendentes. Um agendamento precisa ter uma data futura válida. Sem processamento de segundo plano, não se deve prometer execução completa de campanhas grandes ou disparo automático do agendamento.

Existe limite configurável de destinatários por campanha relacionado ao aquecimento de envio. O número depende da instalação; não é um limite comercial fixo do produto.

Os jobs possuem controle de tentativas e reagendamento de falhas. Cancelar interrompe os destinatários/jobs ainda pendentes conforme a rotina implementada; não recolhe mensagens que já foram enviadas.

Campanhas em envio ou concluídas não podem ser editadas pela rotina normal. A conclusão da campanha representa o encerramento do processamento, não a comprovação de entrega e leitura por todos os destinatários.

### 13.7. Reenvio para não abertos

Existe uma ação para enfileirar reenvio aos destinatários que atendem à regra atual de não abertura. O serviço seleciona registros com status `sent`, sem abertura registrada e que não sejam, eles próprios, registros de reenvio.

Há um campo de configuração de horas para reenvio, mas o worker de campanhas inspecionado não agenda sozinho esse reenvio com base nesse campo. Não apresentar essa configuração como uma régua automática completa de reengajamento.

### 13.8. Métricas e relatórios

Os relatórios podem mostrar destinatários, evolução temporal, links e eventos, incluindo:

- Enviados e pendentes.
- Entregues e atrasados, quando há evento do provedor.
- Aberturas e cliques.
- Falhas e bounces.
- Retenções e reclamações, quando informadas pelo provedor.
- Descadastros.

As aberturas são registradas por pixel no HTML; cliques, por redirecionamento de links. O Postal pode informar eventos de entrega por webhook quando configurado.

**Enviado não é igual a entregue:** a aceitação pelo SMTP grava o envio; uma entrega confirmada depende do evento correspondente. Aberturas e cliques são sinais de tracking sujeitos ao comportamento de clientes de e-mail, proxies, bloqueios e scanners; não são prova absoluta de leitura humana.

As taxas de abertura e clique da campanha usam como referência os enviados. No retorno atual da API de campanhas, taxas são números percentuais, por exemplo, `25` para 25%.

### 13.9. Descadastro e supressões

O link de descadastro registra a preferência de não receber marketing para o endereço no workspace. O sistema utiliza essa preferência na estimativa e volta a consultá-la no envio.

As configurações permitem consultar endereços descadastrados, origem e data. A implementação descrita não deve ser apresentada como um sistema completo de gestão de consentimento nem como supressão automática de todo endereço que produziu qualquer tipo de erro.

## 14. SMS Marketing

### 14.1. Finalidade e requisito

SMS Marketing organiza campanhas de texto com estrutura semelhante à de e-mail: visão geral, campanhas, criação guiada, templates, relatório individual e configurações.

O envio utiliza números/canais do **Quo**. A empresa precisa conectar o provedor e dispor de um número autorizado a enviar. Campanhas SMS e respostas individuais do Inbox têm fluxos próprios, embora utilizem a mesma integração de comunicação.

### 14.2. Criação de campanha

1. Escolher o público.
2. Selecionar o canal e escrever a mensagem ou usar um template.
3. Conferir a prévia e a estimativa.
4. Enviar um teste quando necessário.
5. Enviar imediatamente ou agendar para uma data futura.

O público pode incluir contatos, leads, tags, filtros de pipeline e números manuais. Na coleta por contato, o serviço pode incluir telefones adicionais; na coleta por lead, utiliza o telefone principal do contato associado.

Como no e-mail, seleções combinadas podem ampliar o público e o mesmo telefone pode existir em contextos de registros diferentes. Conferir a estimativa e os destinatários efetivos.

### 14.3. Conteúdo e variáveis

Templates e mensagens de campanha aceitam até 1.600 caracteres no modelo atual. Variáveis implementadas na renderização incluem:

```text
{{contact.firstName}}
{{contact.fullName}}
{{contact.phone}}
{{lead.id}}
{{workspace.id}}
```

O CRM estima um segmento até 160 caracteres e segmentos de 153 caracteres para textos maiores. Essa é a regra simplificada implementada, não uma simulação completa da cobrança do provedor para todos os alfabetos e codificações.

Links podem ser reescritos para registrar cliques. A substituição por URLs de tracking pode alterar o tamanho final da mensagem; a prévia de caracteres não deve ser apresentada como uma fatura exata de SMS.

### 14.4. Processamento e estados

O envio prepara os destinatários, cria jobs e processa um primeiro lote. O worker dispara campanhas agendadas e processa a fila restante. Há controle de tentativas e falhas.

Os estados incluem rascunho, agendada, enviando, concluída, cancelada, falha e arquivada. O cancelamento trata os itens pendentes; não desfaz SMS já enviados. Campanhas em envio ou concluídas não podem ser editadas normalmente.

### 14.5. Resultados

Os relatórios possuem indicadores de enviados, entregues, falhas, cliques, respostas e descadastros, além de informações por destinatário.

O job de envio grava o aceite como `sent`. A existência de um campo de entrega no relatório não significa que todo envio receba automaticamente confirmação de entrega: a rotina de envio analisada não preenche `deliveredAt` apenas porque o Quo aceitou a mensagem.

O tracking permite contar destinatários que clicaram e quantidade de cliques. Respostas são identificadas a partir das mensagens recebidas já presentes no módulo de comunicações.

### 14.6. Respostas e opt-out

Abrir o relatório/analytics de uma campanha executa a rotina que procura respostas e pedidos de descadastro entre as mensagens recebidas sincronizadas.

O backend reconhece palavras como `STOP`, `SAIR`, `PARAR`, `CANCELAR`, `UNSUBSCRIBE`, `PARE` e `REMOVE`, após normalização. A regra atual compara o conteúdo normalizado com essas palavras; não é interpretação livre de qualquer frase que contenha intenção de descadastro.

Quando reconhece o pedido, registra a preferência de opt-out do número no workspace. Essa preferência é consultada para campanhas futuras e antes do envio.

Portanto, o registro local de opt-out depende de a resposta ter sido importada e processada pela rotina. Não deve ser descrito como um processamento universal instantâneo de respostas no momento em que chegam ao provedor.

## 15. Automações

### 15.1. Finalidade

Automações permitem executar ações a partir de eventos do CRM. A área oferece lista de fluxos, criação, edição, duplicação, ativação, pausa, exclusão/arquivamento, modelos de receita e histórico de execuções.

O editor representa o fluxo por nós e conexões. A disponibilidade visual de um tipo de nó não comprova que o backend execute esse tipo.

### 15.2. Gatilho executado atualmente

O gatilho implementado pelo motor é **mudança de etapa**, identificado como `lead.moved`.

A configuração pode filtrar o pipeline, a etapa de origem e a etapa de destino. O executor procura fluxos ativos compatíveis e percorre as ações conectadas ao gatilho correspondente.

No código atual, o serviço normal de movimentação chama esse executor após a movimentação, inclusive quando o destino muda o status para ganho, perdido ou arquivado. Isso continua sendo o evento `lead.moved`, e não suporte a gatilhos independentes `lead.won` ou `lead.lost`.

Alguns fluxos internos podem desabilitar efeitos posteriores com uma opção técnica. Não se deve assumir que qualquer atualização direta de banco ou qualquer rotina de integração dispara automaticamente o motor.

### 15.3. Ações executadas

| Ação | Funcionamento |
| --- | --- |
| `move_lead` | Move o lead para a etapa configurada, atualizando pipeline/status quando aplicável e registrando movimentação. |
| `send_email` | Envia um e-mail utilizando a conta configurada e o e-mail principal do contato principal do lead. |

Para enviar e-mail, é necessário configurar uma conta de envio e um template ou assunto/corpo. O lead precisa ter contato principal com e-mail principal. Ausência desses dados pode gerar falha na execução.

A ação de mover utiliza uma rotina própria de atualização e não chama recursivamente o serviço normal de movimentação; não se deve prometer encadeamento ilimitado de automações geradas por outras automações.

### 15.4. Fluxo de configuração

1. Criar uma automação.
2. Configurar o gatilho de mudança de etapa.
3. Adicionar e configurar as ações suportadas.
4. Salvar e ativar.
5. Mover um lead real para uma situação compatível.
6. Consultar o histórico e o resultado efetivo da ação.

Somente fluxos ativos rodam. Pausar mantém o fluxo cadastrado, interrompendo novos disparos.

### 15.5. Histórico e limites

As execuções registram entrada, saída, status e erro quando aplicável. O executor é síncrono no fluxo de movimentação e não possui a mesma política de retentativas dos jobs de campanhas.

Condições, esperas, chamada genérica de webhook e outros gatilhos do catálogo não são executados pelo motor atual. O cadastro técnico de endpoints de webhook não transforma a ação `call_webhook` em funcional.

O status da execução deve ser analisado junto ao resultado da ação. Em e-mail, também é importante verificar o status da mensagem, porque o serviço de envio pode registrar uma mensagem como falha mesmo tendo retornado um registro para o chamador.

As regras específicas de Slack, Quo e Jobber são integrações próprias; não devem ser confundidas com suporte genérico a esses eventos no editor de automações.

## 16. Dashboards, indicadores e relatórios

### 16.1. Painéis

O usuário pode consultar painéis do workspace e criar painéis pessoais. Há modelos iniciais de **vendas**, **operação** e **mínimo**.

Um painel pessoal é associado ao seu proprietário. Painéis de workspace usam a capacidade de edição de dashboard. Somente um painel compartilhado pode ser definido como padrão do workspace; o painel padrão é protegido contra exclusão normal.

O modo de personalização permite adicionar, editar e remover widgets, ajustar largura/tamanho e reorganizar os componentes por arraste. Há restauração do layout padrão.

A página oferece atualização manual e atualização periódica; o intervalo configurado no frontend analisado é de 60 segundos enquanto a página está em execução.

### 16.2. Widgets e fontes

Os formatos são KPI, gráfico de linhas, gráfico de barras, gráfico de rosca e tabela.

Um widget referencia um dataset e uma métrica. As fontes incluem vendas, desempenho de pipeline, origens, atividades, contatos/organizações e dados externos suportados, como Jobber e Google Ads.

Os filtros globais incluem período e opções como pipeline, etapa, responsável, origem e tag. A aplicação de cada filtro depende da métrica: um filtro de pipeline não deve ser presumido como aplicável a uma métrica externa ou a todos os cadastros. Filtros próprios de um widget também podem complementar/sobrepor a consulta global.

É possível comparar o período com o anterior em métricas compatíveis. A consulta respeita os escopos e as regras de acesso utilizados para os dados de origem do CRM.

### 16.3. Definições dos principais indicadores comerciais

| Indicador | Regra de interpretação |
| --- | --- |
| Novos leads | Leads criados no período selecionado, conforme os filtros. |
| Leads abertos | Saldo atual de negócios abertos; não é limitado ao período selecionado. |
| Leads ganhos | Negócios atualmente ganhos cuja data de fechamento se enquadra no período. |
| Leads perdidos | Negócios atualmente perdidos cuja data de fechamento se enquadra no período. |
| Taxa de ganho | Ganhos ÷ (ganhos + perdidos), considerando os negócios encerrados no período. |
| Conversão dos leads criados | Proporção atualmente ganha entre a coorte de leads criados no período. |
| Receita ganha | Soma do valor comercial dos negócios ganhos, usando a data de fechamento. |
| Valor do pipeline aberto | Soma atual dos valores de negócios abertos, sem recorte temporal de criação. |
| Ticket médio | Média dos valores preenchidos dos negócios ganhos no período de fechamento, por moeda. |
| Ciclo médio de vendas | Média de dias entre criação e fechamento dos negócios ganhos considerados. |
| Leads sem atualização | Negócios abertos sem atualização há mais de 14 dias, conforme a regra atual. |

No catálogo, `conversion_rate` é tratado como alias da taxa de ganho. A conversão por coorte utiliza a métrica separada `cohort_conversion_rate`.

Nas consultas analíticas de CRM, taxas como win rate podem retornar frações, por exemplo, `0.25` para 25%. Isso é diferente dos números percentuais retornados pelas métricas de campanhas; a LLM deve observar o contrato de cada resposta antes de formatar valores.

### 16.4. Valores, datas e interpretação

As métricas comerciais monetárias citadas são agrupadas por moeda. Valores em BRL e USD não devem ser somados como se fossem uma única unidade, nem existe conversão cambial implícita nessa regra.

“Receita ganha” significa valor comercial dos negócios ganhos, não dinheiro faturado, recebido ou conciliado em banco. O fechamento comercial não comprova a execução do serviço.

Os indicadores são calculados sobre os registros e estados disponíveis no momento da consulta. Não constituem, por si só, um balanço histórico imutável do negócio como ele era em uma data passada.

Atividades concluídas usam a data de conclusão nas métricas correspondentes; atrasos e outros indicadores de saldo possuem regras próprias. Algumas consultas atuais de atraso utilizam a condição técnica de vencimento e status diferente de concluído; não se deve substituir essa regra por uma classificação inventada pela LLM.

### 16.5. Pontos de atenção

O dashboard gera pontos de atenção a partir de regras verificáveis, como leads parados, atividades vencidas, alteração relevante na taxa de ganho, principal motivo de perda e origens com baixa conversão.

Esses pontos são calculados por regras do backend. Não devem ser apresentados como análise preditiva ou texto gerado por inteligência artificial.

### 16.6. Consulta dos dados e relatórios

Ao abrir os dados de um widget, a tela apresenta as linhas retornadas pela consulta analítica. Podem ser dados agregados, como totais por etapa, e não necessariamente uma lista completa dos registros individuais que formaram o total.

O produto possui geração de relatórios estruturados no servidor, com prévia e exportação em **PDF** e **Excel**. Existem modelos executivo, vendas, operações, origens, equipe e marketing, conforme as métricas disponíveis.

Também existem rotas de exportação de dashboard em CSV, HTML e Excel. Os relatórios utilizam o contexto autorizado e os filtros aplicáveis. Não se deve afirmar que um relatório de modelo reproduz exatamente todos os widgets personalizados de qualquer painel.

## 17. Integrações e conciliação com Jobber

### 17.1. Área de Integrações

A área funciona como um catálogo com busca, categorias, destaques, detalhes do aplicativo, explicação de funcionamento, configuração, ajuda e tutoriais. A visão de integrações conectadas permite administrar as conexões do workspace.

Estados visuais podem indicar disponibilidade, conexão ativa, configuração pendente, necessidade de atenção, erro ou recurso em breve.

### 17.2. Catálogo atual

| Integração | Situação no registro atual | Capacidade principal |
| --- | --- | --- |
| Jobber | Disponível, dependente de configuração/OAuth | Importar dados operacionais, conciliar com o CRM e executar projeções opcionais para o CRM. |
| Slack | Disponível, dependente de configuração/OAuth | Criar leads por mensagens estruturadas e notificar ganhos. |
| Quo | Disponível, dependente de chave de API | Conversas de SMS, histórico de chamadas e envio de SMS. |
| Google Calendar | Disponível, dependente de configuração e autorização individual | Sincronizar atividades vinculadas com agendas pessoais. |
| Google Ads | Disponível, dependente de OAuth e configuração da API | Consultar/importar desempenho de campanhas para analytics. |
| Google Analytics 4 | Em breve | Não apresentar como liberado para clientes só porque existem trechos de implementação. |
| Meta Ads | Em breve | Não apresentar importação operacional como disponível. |
| CSV/JSON como conector de analytics | Em breve | Diferente da importação CSV já existente para contatos e leads. |
| Banco de dados externo | Em breve | Não apresentar conexão genérica a bancos SQL como recurso liberado. |

### 17.3. Slack

A integração usa um app Slack, credenciais, assinatura de eventos e OAuth. Após conectar, o administrador escolhe canais, pipeline, etapa inicial, responsável padrão e rótulos esperados nas mensagens.

**Entrada:** uma mensagem estruturada no canal configurado é interpretada para criar um lead e tratar os dados relacionados de contato/campos. Rótulos como nome, telefone e endereço dependem do mapeamento salvo.

**Saída:** o serviço normal de movimentação pode publicar uma notificação quando um lead é movido para etapa ganha. Existe ação de teste de notificação e pode haver confirmação de criação de lead conforme a configuração.

Não se trata de monitoramento irrestrito de todas as mensagens do Slack, nem de um chatbot conversacional genérico. O bot precisa ter acesso ao canal utilizado.

### 17.4. Google Ads

O usuário configura o Customer ID e, quando aplicável, uma conta gerenciadora, e autoriza a conta Google. A plataforma também precisa do developer token necessário à API.

A integração disponibiliza desempenho como investimento, cliques, impressões, conversões, CTR e CPC médio nos fluxos analíticos suportados. Há suporte a múltiplas configurações de contas.

A importação de sincronização descrita no catálogo trabalha com dados recentes, incluindo a janela dos últimos 30 dias. Atualização de analytics não equivale a criar, editar ou publicar campanhas publicitárias pelo CRM.

### 17.5. Jobber: importação

O conector importa **clientes**, **requests**, **jobs**, **visitas** e **faturas** do Jobber como dados externos de leitura.

A Scalyns não escreve alterações de volta no Jobber nesse fluxo. As ações de conciliação alteram os registros internos do CRM e seus vínculos, não os objetos de origem no Jobber.

A conexão exige configuração do app Jobber e autorização OAuth. A sincronização pode ser manual ou agendada. O serviço possui tratamento de importação parcial e continuidade, sujeito aos limites do provedor.

### 17.6. Jobber: conciliação operacional

A página de conciliação compara registros importados com contatos e leads e apresenta filas de revisão, como:

- Clientes do Jobber sem contato correspondente no CRM.
- Jobs sem lead associado.
- Jobs concluídos cujo lead comercial continua aberto.
- Cards do CRM com atividade identificada no Jobber.
- Visitas que sugerem atualização da etapa operacional configurada.
- Sinais de recorrência a partir do histórico de jobs.

As ações incluem criar um contato/lead, vincular a um registro existente, revisar/mover etapa e aplicar tag de recorrência, com movimentação opcional para a etapa configurada.

As correspondências utilizam estratégias e sinais disponíveis; registros ambíguos precisam de revisão. Uma sugestão de recorrência baseada em histórico não deve ser confundida com um contrato recorrente confirmado.

### 17.7. Jobber: projeção automática opcional para o CRM

A automação específica do Jobber fica desabilitada até ser configurada/ativada. Quando habilitada, pode:

1. Criar leads a partir de requests importados, reutilizando vínculos existentes para evitar repetir a mesma projeção.
2. Procurar ou criar um contato quando existem dados suficientes e correspondência adequada.
3. Associar o primeiro job pertinente a um lead e mover um lead aberto para a etapa ganha configurada.
4. Preencher valor, moeda e metadados com base no job.
5. Criar um lead para um job direto quando não há request correspondente, conforme a regra do serviço.

Se houver mais de um candidato compatível, o serviço pode registrar ambiguidade. Jobs adicionais de um cliente com trabalho já vinculado podem ser ignorados como novas aquisições, conforme a regra implementada.

Datas externas consideradas válidas podem ser usadas na criação/fechamento desses registros. Isso ajuda a manter o período comercial relacionado à origem importada.

O ganho projetado pelo Jobber está associado à criação do job pertinente na regra implementada; não exige, por definição geral, que o serviço já esteja concluído ou a fatura paga.

### 17.8. Indicadores do Jobber

Existem métricas específicas de requests, conversão em primeiro job vinculado, valor fechado e trabalhos/clientes classificados como recorrentes.

Essas métricas têm regras próprias e são calculadas sobre os dados importados e seus vínculos. Não se deve equipará-las automaticamente às métricas comerciais nativas, aos filtros individuais de leads ou à separação por moeda de todos os widgets nativos. A recorrência analítica explícita usa a classificação do job importado, enquanto a fila de conciliação pode sugerir recorrência pelo histórico.

## 18. Gestão de pessoas

### 18.1. Escopo

A área de Pessoas mantém colaboradores e informações operacionais de equipe. Suas abas incluem visão geral, colaboradores, times, organograma, feedbacks, avaliações disponíveis e presença.

Ela é distinta de Contatos e da administração de usuários. Um colaborador pode estar vinculado a um contato ou usuário, mas os registros não são automaticamente equivalentes.

### 18.2. Colaboradores e times

O cadastro inclui nome, e-mail, telefone, cargo, departamento, tipo de vínculo, status, data de admissão, time principal, supervisor e score-base de desempenho.

Os tipos de vínculo incluem tempo integral, parcial, contratado, temporário, estágio, sazonal e outro. Os estados incluem ativo, inativo, férias, afastamento e desligado.

A interface permite buscar e filtrar colaboradores, abrir o perfil, atualizar dados, consultar a distribuição em times e visualizar a hierarquia por supervisor. A disponibilidade das ações depende das permissões efetivamente exigidas pela API.

O time usado para agrupar colaboradores e as memberships usadas para autorizar usuários se relacionam à organização interna, mas não devem ser tratados como uma concessão automática de acesso por cadastrar um empregado em um time.

### 18.3. Feedback e presença

Há feedbacks de colaboradores e de times, com texto, data e tipo: positivo, construtivo, advertência ou nota. É possível criar, editar e remover feedbacks nos fluxos autorizados.

O cadastro oferece valores de visibilidade como privado, apenas gestor, diretores e visível ao colaborador. No serviço atual, as consultas analisadas usam workspace/empregado e não implementam toda uma filtragem por cada um desses rótulos. Esses valores não devem ser apresentados como garantia completa de confidencialidade individual.

Presença permite registrar data, observação e estados como presente, ausente, atrasado, férias, licença médica, folga e feriado.

Existe armazenamento e exibição de avaliações (`reviews`), mas as rotas analisadas não oferecem um ciclo completo de criação, aprovação e gestão de avaliações periódicas. A aba não comprova esse fluxo completo.

### 18.4. Score de pessoas

O score exibido é calculado por regras da interface, limitado ao intervalo de 0 a 100. Combina:

- Score-base manual.
- Feedbacks positivos, com acréscimo de 4 por ocorrência até 20.
- Feedback construtivo, com redução de 5; advertência, com redução de 12, com piso conjunto de -35.
- Presença, com +1 para presente, -4 para atraso e -10 para ausência, limitada entre -30 e +10.

O cálculo utiliza os registros carregados pela tela, que possuem limites de consulta. Portanto, não deve ser apresentado como avaliação de IA ou cálculo garantidamente acumulado sobre todo o histórico da empresa.

## 19. Configurações administrativas e preferências

### 19.1. Administração do workspace

As configurações oferecem:

- Edição dos dados gerais do workspace, como nome e slug.
- Membros e acessos.
- Criação de convites para entrada por link.
- Alteração autorizada de papel, status e visibilidade de membership.
- Times e associação de membros, incluindo a função de gestor.
- Papéis personalizados e seleção de permissões do catálogo.
- Acesso à gestão de pipelines.
- Criação e gestão de campos personalizados.
- Orientação para as áreas dedicadas de integrações e automações.

As operações administrativas são verificadas no servidor. Existem proteções para papéis reservados e atribuições privilegiadas. Um administrador não deve ser apresentado como autorizado a mudar livremente o próprio papel ou promover qualquer membro a proprietário.

Gerar um convite não deve ser confundido automaticamente com comprovação de entrega de um e-mail de convite ao destinatário; o fluxo de acesso utiliza o token/link gerado.

### 19.2. Preferências pessoais

Qualquer membro autorizado a entrar no CRM pode acessar suas preferências pessoais, mesmo sem ser administrador do workspace.

As preferências incluem aparência, idioma e conexão de sua agenda quando a integração está disponível. Preferências salvas no navegador podem diferir entre dispositivos.

## 20. Importação e exportação CSV

### 20.1. Contatos

A interface permite selecionar um CSV, identificar cabeçalhos e mapear colunas, inclusive para campos personalizados suportados pelo fluxo. O conteúdo mapeado é enviado à API como JSON com a propriedade `csv`.

O formato base das rotinas de contatos é:

```csv
type,first_name,last_name,full_name,email,phone,organization_id,tags,street,city,state,country,postal_code,custom_fields
```

Regras principais:

- Tags aceitam separação por `;` ou `|`.
- `custom_fields` aceita um objeto JSON serializado; a célula precisa estar corretamente escapada no CSV.
- O processamento é por linha e retorna criados, ignorados, falhas e erros com número da linha.
- Possíveis duplicados são ignorados na importação normal; ela não força a criação automaticamente.
- A exportação utiliza dados principais e não deve ser interpretada como cópia de todos os e-mails, telefones e relacionamentos possíveis.

**Distinção do modelo:** a rotina `/contacts/import` pode aceitar `type=organization` para a estrutura de `contacts`. O cadastro dedicado de organizações está em `/organizations`. Não se deve assumir que importar uma linha `type=organization` executa automaticamente o mesmo cadastro dedicado de uma organização.

### 20.2. Leads de um pipeline

A importação e a exportação de leads ocorrem no contexto do pipeline selecionado. O cabeçalho de exportação atual é:

```csv
title,stage,status,value,currency,source,description,lost_reason,owner,contact_id,contact_name,contact_first_name,contact_last_name,contact_email,contact_phone,organization_id,organization_name,tags,custom_fields,created_at,updated_at,closed_at
```

A importação procura a etapa pelo nome, sem diferenciar maiúsculas/minúsculas. Também aceita `column` como alias de `stage`. Se não houver correspondência, pode usar uma etapa do tipo de status informado ou a primeira etapa do pipeline.

O importador aceita aliases comuns para título, valor, moeda e dados de contato. Pode localizar um contato existente por e-mail, telefone ou nome, ou criar um contato usando os dados disponíveis.

Há detecção de registros já importados por chaves/assinaturas de título e contato, para ignorar prováveis duplicatas dentro daquele contexto. Não é uma rotina genérica de atualização em massa de todos os registros existentes.

### 20.3. Cuidados de interpretação do formato

- `owner` representa o identificador da membership, não necessariamente o nome visível da pessoa.
- Referências como `organization_id` precisam apontar para registros válidos do workspace.
- A coluna `organization_name` na exportação não implica criação automática de uma organização pelo nome no importador de leads atual.
- Datas `created_at`, `updated_at` e `closed_at` estão no arquivo de exportação, mas o importador CSV de leads analisado não restaura essas três datas a partir das colunas. Exportar e reimportar não é uma restauração histórica integral.
- Notas, anexos, atividades e histórico de movimentação não são reconstruídos por esse CSV.
- Rotinas de exportação e listagem possuem limites técnicos; não devem ser apresentadas como um backup ilimitado de toda a instalação.
- A importação CSV de cadastros é diferente do conector CSV/JSON de analytics, ainda marcado como em breve.

## 21. Ambiente de demonstração

O sistema possui modo de demonstração com sessão temporária, dados de exemplo e ambiente isolado. A duração é informada pela configuração da instalação, e a interface mostra a expiração.

A demonstração permite explorar áreas operacionais e montar conteúdos nos fluxos liberados, com restrições próprias. Administração, convites, conexões externas e envio real de e-mails/SMS são restringidos.

Contas de e-mail e operação Jobber não são disponibilizadas como áreas operacionais completas da demonstração. A conexão individual de agenda também não deve ser apresentada como disponível nesse ambiente.

O worker em modo demo executa a limpeza do ambiente temporário, em vez de operar as integrações e filas reais de produção.

## 22. Exemplos de fluxos completos

### 22.1. Acompanhar uma oportunidade comercial

1. Cadastrar a pessoa em Contatos e associá-la a uma organização, se fizer sentido.
2. Criar um lead no pipeline apropriado.
3. Definir responsável, valor, moeda, origem e etapa inicial.
4. Registrar notas e informações adicionais no card.
5. Criar uma ligação, reunião ou tarefa vinculada ao lead.
6. Movimentar o card conforme o avanço comercial.
7. Ao encerrar, mover para a etapa configurada como ganha ou perdida.
8. Consultar os resultados no dashboard, observando período de fechamento, moeda e escopo.

### 22.2. Organizar uma demanda operacional

1. Abrir Solicitações de trabalho e escolher um quadro acessível.
2. Criar uma demanda com descrição, categoria, responsável e prazo.
3. Vincular contato/organização quando necessário.
4. Adicionar checklist e anexos.
5. Acompanhar a execução por status, comentários e histórico.
6. Registrar o motivo de espera quando a demanda depender de uma ação externa.
7. Concluir ao terminar; reabrir se for necessário retomar o trabalho.

### 22.3. Enviar uma campanha de e-mail

1. Configurar e testar um remetente de marketing.
2. Criar/reutilizar um template com conteúdo e variáveis suportadas.
3. Escolher o público e conferir a estimativa, inclusive descadastros e contextos repetidos.
4. Definir assunto, conteúdo e horário.
5. Enviar um teste e revisar.
6. Disparar ou agendar; o processamento completo depende da fila/worker.
7. Consultar o relatório, distinguindo enviados, entregues, aberturas e cliques.

### 22.4. Receber contatos e mensagens pelo Quo

1. Um administrador conecta o Quo com uma chave válida.
2. Testa a conexão e disponibiliza os números do provedor.
3. Configura, se desejado, a criação de contatos e leads para novos contatos importados.
4. Sincroniza as conversas.
5. A equipe consulta o histórico no Inbox e responde por SMS quando autorizado.
6. Para campanhas SMS, utiliza a área própria de marketing e acompanha resultados/opt-outs após sincronização e processamento das respostas.

### 22.5. Automatizar um e-mail após mudança de etapa

1. Criar uma automação com gatilho `lead.moved`.
2. Selecionar o pipeline e a etapa de destino desejada.
3. Adicionar `send_email` com conta e conteúdo válidos.
4. Ativar o fluxo.
5. Mover um lead que tenha contato principal com e-mail principal.
6. Consultar o histórico da automação e o status da mensagem criada.

### 22.6. Trabalhar com Jobber e CRM

1. Conectar o Jobber e executar a sincronização.
2. Consultar as filas de conciliação.
3. Vincular registros existentes antes de criar novos quando houver correspondência.
4. Revisar sugestões de etapa e recorrência.
5. Se desejar projeção automática, configurar e ativar a automação específica do conector.
6. Acompanhar os resultados no CRM, mantendo a distinção entre dados importados do Jobber e registros comerciais internos.

## 23. Perguntas frequentes e respostas de referência

**“Contato e lead são a mesma coisa?”**

Não. Contato é o cadastro de relacionamento; lead é o negócio acompanhado no pipeline. Um contato pode participar de vários negócios.

**“Um colaborador cadastrado em Pessoas já consegue entrar no sistema?”**

Não automaticamente. O acesso depende de usuário, membership ativa e permissões no workspace.

**“Se eu enxergar um card, posso editar e mover?”**

Não necessariamente. Leitura, edição, movimentação e atribuição são capacidades diferentes.

**“Como recebo lembretes no celular?”**

Configure a conexão individual com Google Calendar e uma atividade elegível com sincronização e lembrete Google habilitados. Lembretes locais do navegador têm outro funcionamento.

**“Uma campanha concluída significa que todos receberam a mensagem?”**

Não. Conclusão é o término do processamento. Verifique entregas e falhas; aceite de envio não comprova entrega final.

**“Posso automatizar esperas, condições e webhooks?”**

O motor atual executa mudança de etapa com ações de mover lead e enviar e-mail. Os outros recursos do catálogo não devem ser prometidos como executados.

**“Receita do dashboard é o dinheiro que entrou?”**

Não. No CRM, receita ganha é o valor comercial dos negócios ganhos. Recebimento e faturamento exigem seus registros e fluxos financeiros próprios.

**“O Google Calendar traz todos os meus compromissos para o CRM?”**

Não. O retorno de alterações considera eventos já vinculados às atividades do CRM.

**“O Jobber muda meus cards assim que conecto?”**

A importação mantém dados externos de leitura. Alterações no CRM ocorrem por ações de conciliação ou pela projeção automática opcional quando ativada e configurada.

**“O CRM tem WhatsApp integrado porque há um botão no contato?”**

O atalho pode abrir o WhatsApp externamente. Isso não comprova sincronização de conversas no Inbox.

## 24. Visão técnica e mapa da API

### 24.1. Arquitetura

- **Interface:** React e TypeScript em `apps/crm-web`.
- **API compartilhada:** aplicação modular em `apps/api`.
- **Banco:** PostgreSQL, com schema e migrações em `packages/db` e uso de Drizzle ORM.
- **Cliente HTTP e idioma:** utilitários compartilhados em `packages/sdk`.
- **Envio/renderização de e-mail:** pacote `packages/email`.
- **Processamento periódico:** `apps/worker` chama os jobs internos da API.

As chamadas operacionais utilizam cookie de sessão e contexto de workspace. O SDK envia `x-workspace-id` e trata token CSRF nas mutações autenticadas. Em instalações no mesmo domínio, a API costuma estar sob `/api`; os caminhos abaixo são relativos à base da API.

O endpoint `GET /crm/context` informa o contexto autorizado do usuário. Os identificadores de responsáveis geralmente são de membership, não de usuário global.

### 24.2. Principais grupos de endpoints

| Área | Exemplos de rotas existentes |
| --- | --- |
| Sessão | `/auth/login`, `/auth/logout`, `/auth/me`, `/auth/csrf` |
| Workspace e acesso | `/workspaces/switch`, `/crm/context`, `/crm/directory` |
| Contatos | `/contacts`, `/contacts/search`, `/contacts/import`, `/contacts/export.csv` |
| Organizações | `/organizations` |
| Campos | `/fields` |
| Pipelines | `/pipelines`, `/pipelines/:id/stages`, `/pipelines/:id/import`, `/pipelines/:id/export.csv` |
| Leads | `/leads`, `/leads/:id/move`, `/leads/:id/notes`, `/lead-notes/:id` |
| Operação | `/work-request-boards`, `/work-requests`, `/work-requests/categories`, `/work-request-checklist/:id` |
| Atividades | `/activities`, `/activity-types`, `/activity-tags` |
| Calendário | `/calendar/connections`, `/calendar/oauth/start`, `/calendar/conflicts`, `/calendar/sync` |
| Comunicação | `/communications/channels`, `/communications/conversations`, `/communications/messages/send-sms` |
| E-mail individual | `/email/accounts`, `/email/threads`, `/email/messages/send` |
| Email Marketing | `/email/templates`, `/email/campaigns`, `/email/reports/overview`, `/email/marketing/suppressions` |
| SMS Marketing | `/sms/templates`, `/sms/campaigns`, `/sms/reports/overview`, `/sms/marketing/suppressions` |
| Dashboard | `/dashboards`, `/dashboard`, `/dashboard/widgets`, `/dashboard/reports/:template/pdf`, `/dashboard/reports/:template/xlsx` |
| Analytics | `/analytics/datasets`, `/analytics/query` |
| Automação | `/automations`, `/automations/:id/activate`, `/automations/:id/runs` |
| Integrações | `/connectors/registry`, `/connectors/configs`, `/connectors/configs/:id/sync` |
| Jobber | `/connectors/jobber/reconciliation`, `/connectors/jobber/actions/...` |
| Pessoas | `/people`, `/people/:id/feedbacks`, `/people/:id/attendance`, `/teams/:id/feedbacks` |
| Administração | `/memberships`, `/teams`, `/roles`, `/permissions` e rotas de convite do workspace |
| Arquivos | `/files`, `/files/:id/content` |

Esses exemplos não substituem os contratos de método, payload e permissão definidos nas rotas e validadores.

### 24.3. Anexos privados

O CRM possui anexos para **leads**, **atividades** e **solicitações de trabalho**. O painel permite upload, consulta, download, prévia de tipos compatíveis e remoção autorizada.

Os arquivos herdam a autorização do registro ao qual estão vinculados. Consultar conteúdo exige leitura do registro; upload e exclusão exigem a autorização de alteração correspondente. O armazenamento privado não deve ser confundido com os assets públicos usados em conteúdo de campanhas.

Os tipos aceitos incluem imagens JPG/PNG/GIF/WebP, PDF, TXT, CSV, DOCX, XLSX e PPTX, sujeitos à validação de conteúdo.

Os padrões atuais são até 50 anexos por entidade, 10.000 por workspace, 25 MiB por arquivo e quota de 1 GiB por workspace para os valores configuráveis de tamanho/quota. A instalação pode alterar os limites configuráveis; não são definições de plano comercial.

### 24.4. Processos de segundo plano

O worker aciona rotinas de Jobber, calendário, fila de e-mail, fila de SMS e limpeza de demonstrações. As filas possuem armazenamento próprio no banco.

O motor de automações por mudança de etapa é executado no serviço da API; não deve ser confundido com uma execução geral de todos os fluxos pelo worker.

### 24.5. Histórico e auditoria

O sistema registra auditoria em diversas operações, além de históricos específicos, como movimentações de leads, alterações de solicitações, execuções de automações e eventos de campanhas.

A existência desses registros não implica uma tela universal de auditoria ou uma timeline única que reúna automaticamente todo evento de todos os módulos.

## 25. Regras para a LLM que consumir este documento

1. Use este documento como referência funcional da versão analisada e mantenha os nomes dos módulos consistentes.
2. Ao orientar uma ação, considere workspace, integração necessária e permissão efetiva do usuário.
3. Diferencie cadastro de contato, negócio comercial, solicitação operacional, atividade, colaborador e usuário de acesso.
4. Diferencie recurso implementado, configuração obrigatória e item marcado como em breve.
5. Não prometa execução de um nó de automação apenas porque ele aparece no catálogo ou pode ser salvo pela API.
6. Não generalize as regras de privacidade de um módulo para outro. Pipelines, contatos, atividades, Inbox, dashboards e Pessoas têm particularidades.
7. Ao interpretar resultados, identifique período, data utilizada, moeda, filtros, população e definição da métrica.
8. Não some moedas diferentes nem trate valor comercial ganho como recebimento financeiro.
9. Diferencie enviado, entregue, aberto e clicado. Diferencie execução registrada de ação efetivamente concluída.
10. Para campanhas, use a estimativa e os destinatários materializados; não invente garantia universal de deduplicação.
11. Diferencie sincronização de dados externos, ação manual de conciliação e automação específica do conector.
12. Não apresente exemplos de etapas e categorias como configuração obrigatória de todos os clientes.
13. Não invente preço, planos, quotas comerciais, SLA ou prazo de suporte a partir dos limites técnicos.
14. Para perguntas sobre uma instalação concreta, use o contexto e os dados fornecidos dessa instalação; este documento não contém o estado real de suas conexões ou registros.
15. Caso outra documentação antiga conflite com as regras detalhadas aqui, confira a implementação indicada na próxima seção. Particularmente, documentos anteriores podem citar GA4 como disponível, restringir `lead.moved` apenas a etapas abertas ou descrever o worker como estrutural; essas descrições não refletem integralmente o código analisado.

## 26. Referências de implementação

Os caminhos abaixo são relativos à raiz do repositório e permitem revisar as informações quando o software evoluir.

| Assunto | Fontes principais |
| --- | --- |
| Entrada e páginas do CRM | `apps/crm-web/src/app.tsx`, `apps/crm-web/src/navigation.ts`, `apps/crm-web/src/crm-layout.tsx` |
| Guias internos | `apps/crm-web/src/guides.ts` |
| Contexto do usuário | `apps/api/src/modules/access/access.routes.ts` |
| Autenticação e validação de workspace | `apps/api/src/modules/auth/auth.routes.ts`, `apps/api/src/shared/http/middleware.ts` |
| Identidade administrativa e papéis | `apps/api/src/shared/rbac/permissions.ts`, `apps/api/src/shared/rbac/admin-policy.ts`, `packages/db/src/seeds/role-permissions.ts` |
| Audiência de recursos | `apps/api/src/shared/rbac/resource-policy.ts`, `apps/api/src/shared/rbac/resource-access.ts`, `apps/api/src/shared/rbac/container-access.ts` |
| Contatos e organizações | `apps/crm-web/src/pages/contacts-page.tsx`, `apps/api/src/modules/contacts/`, `apps/api/src/modules/organizations/` |
| Pipelines e leads | `apps/crm-web/src/pages/pipeline-page.tsx`, `apps/crm-web/src/pages/lead-create-modal.tsx`, `apps/crm-web/src/pages/lead-detail-modal.tsx`, `apps/api/src/modules/pipelines/` |
| Campos personalizados | `apps/api/src/modules/fields/` |
| Solicitações de trabalho | `apps/crm-web/src/pages/work-requests-page.tsx`, `apps/api/src/modules/work-requests/` |
| Atividades e acesso | `apps/crm-web/src/pages/activities-page.tsx`, `apps/api/src/modules/activities/`, `apps/api/src/shared/rbac/activity-scope.ts` |
| Agenda Google | `apps/crm-web/src/pages/calendar-settings.tsx`, `apps/api/src/modules/calendar/calendar.routes.ts`, `apps/api/src/modules/calendar/calendar.mapping.ts`, `apps/api/src/modules/calendar/calendar.sync.ts` |
| Inbox e Quo | `apps/crm-web/src/pages/inbox-page.tsx`, `apps/api/src/modules/communications/` |
| E-mail operacional | `apps/crm-web/src/pages/email-accounts-page.tsx`, `apps/api/src/modules/email/` |
| Email Marketing | `apps/crm-web/src/pages/email-marketing/`, `apps/api/src/modules/email/email.service.ts`, `apps/api/src/modules/email/email.validators.ts` |
| SMS Marketing | `apps/crm-web/src/pages/sms-marketing/`, `apps/api/src/modules/sms-marketing/` |
| Automações | `apps/crm-web/src/pages/automations-page.tsx`, `apps/api/src/modules/automations/automation.service.ts`, `apps/api/src/modules/pipelines/pipeline.service.ts` |
| Dashboards | `apps/crm-web/src/pages/dashboard/`, `apps/api/src/modules/dashboard/` |
| Definições de métricas | `apps/api/src/modules/analytics/analytics.catalog.ts`, `apps/api/src/modules/analytics/analytics.query-engine.ts` |
| Catálogo de integrações | `apps/crm-web/src/pages/integrations/catalog.ts`, `apps/api/src/modules/connectors/connector.registry.ts` |
| Jobber e conciliação | `apps/crm-web/src/pages/jobber-reconciliation-page.tsx`, `apps/api/src/modules/connectors/connector.routes.ts`, `apps/api/src/modules/connectors/jobber-crm.service.ts` |
| Pessoas | `apps/crm-web/src/pages/people-page.tsx`, `apps/api/src/modules/people/` |
| Configurações e preferências | `apps/crm-web/src/pages/settings-page.tsx`, `apps/crm-web/src/pages/preferences-page.tsx` |
| Arquivos privados | `apps/api/src/modules/files/files.types.ts`, `apps/api/src/modules/files/files.validation.ts`, `apps/api/src/modules/files/files.service.ts`, `apps/api/src/modules/files/files.authorization.ts` |
| CSV | `apps/api/src/modules/contacts/contacts.routes.ts`, `apps/api/src/modules/pipelines/pipeline.routes.ts` |
| Demonstração | `apps/api/src/modules/demo/demo.policy.ts`, `apps/crm-web/src/app.tsx` |
| Worker | `apps/worker/src/index.ts` |
| Modelo de dados | `packages/db/src/schema/` e `packages/db/migrations/` |

**Resumo final para recuperação de contexto:** o Scalyns CRM organiza relacionamento, vendas, operação, comunicação, marketing e equipe em workspaces. Contatos identificam pessoas; leads acompanham negócios em pipelines; solicitações acompanham demandas em quadros; atividades acompanham ações e agenda. Integrações e permissões definem o que cada instalação e usuário consegue utilizar. As explicações devem respeitar as regras reais de execução, acesso e cálculo, especialmente em automações, campanhas e indicadores.
