# Usar a Central de integrações

Guia versão 2 — 28/10/2026. Inclui o fluxo [Quo + OpenAI](./communication-ai.md); outras fases estão em [progresso](./progress.md).

## Abrir e escolher o workspace

1. Entre no **Scalyns Workspace** como owner/admin autorizado.
2. Selecione a empresa no seletor de workspace.
3. Abra **Integrações**. Use busca, categoria ou estado para encontrar um provedor.
4. No CRM, a mesma administração está em **Integrações → Conexões compartilhadas e permissões de aplicativos**. É a mesma conexão; não é necessário cadastrar outra chave.

Se a opção não aparecer, conferir permissões, migração e a habilitação do Hub na instalação. Usuários comuns continuam usando a agenda pessoal em Preferências do CRM.

## Conectar e autorizar recursos

1. Abra **Configurar conexão** e consulte **Ajuda** e a documentação oficial.
2. Escolha um nome para a conexão e informe os campos necessários.
3. Selecione explicitamente as capacidades do CRM. Também é possível salvar sem autorizar capacidades.
4. Salve. Campos secretos salvos não voltam em texto: deixe o campo vazio para manter a credencial atual.
5. Faça o teste explícito ou a autorização OAuth disponível.
6. Abra o CRM para configurar pipelines, responsáveis, mapeamentos, importação e automações existentes.

Conectar não inicia campanhas nem novas receitas. Capacidades de projeção/envio autorizam o consumidor, mas configurações e permissões do aplicativo continuam necessárias. OpenAI está disponível para análise de comunicações CRM selecionadas; ERP pelo Hub e demais provedores IA continuam pendentes.

### Quo

- Informar a chave API da conta autorizada e salvar.
- Selecionar **Testar credenciais (somente leitura)**. O teste consulta números e não envia SMS nem importa conversas.
- Autorizar leitura, sincronização e envio separadamente, conforme a necessidade.
- Configurar criação opcional de contatos/leads e sincronizar no CRM. Inbox e SMS Marketing usam a conexão existente.
- Uma chave substituída precisa passar por teste antes de voltar a importar/enviar. Canais previamente importados incompatíveis impedem a reconexão; consultar o administrador em vez de apagar vínculos.

**Limites atuais:** o Inbox ainda usa visibilidade por workspace, sem isolamento completo por time/número. Monitoramento por opção da URA, atividade automática de chamada perdida e prazo de retorno ainda não foram entregues.

### OpenAI (opcional)

No CRM, abrir **Integrações → OpenAI → Configuração → Abrir Central de integrações** (o card aparece na categoria Inteligência Artificial desde a `1.11.1-rc.1`). No Hub, salvar e testar a chave BYOK, conceder capacidades OpenAI e `communications.analyze` do Quo, personalizar modelos em **Automações → IA de comunicação** e confirmar a conversa/lead no Inbox. Escolher **Revisão humana** para começar; configurar limites e só então ativar os modos desejados. Resumos/evidências e aprovação de mudanças aparecem no card e no Inbox. Guia completo: [IA de comunicação](./communication-ai.md).

### Jobber

- Cadastrar Client ID/Secret do app autorizado e a URI de retorno exata, ou usar a configuração da instalação.
- Selecionar **Autorizar / reconectar conta** e concluir o OAuth com a mesma sessão Scalyns.
- Autorizar importação, leitura e projeção separadamente. A projeção só funciona quando também configurada no CRM.
- Abrir as configurações do CRM e executar/conferir a sincronização. Clientes, requests, jobs, visitas e faturas continuam disponíveis conforme o conector legado.

Quotes e consumo financeiro pelo ERP ainda estão pendentes. O ganho comercial legado por job não equivale a recebimento financeiro.

### Slack

- Informar credenciais OAuth, segredo de assinatura e URI de retorno do app.
- Autorizar e configurar canais e regras no CRM.
- Receber mensagens estruturadas e enviar notificações são capacidades separadas.

O botão de teste de credenciais do Quo é somente leitura; testes de **mensagem Slack no CRM** continuam sendo envios reais explicitamente solicitados pelo usuário.

### Google Ads

- A instalação precisa de OAuth Google e developer token autorizados.
- Informar Customer ID e, quando necessário, Manager ID; concluir o OAuth.
- O conector existente trata desempenho publicitário. A atualização da versão legada da API e a importação individual de leads LSA ainda fazem parte de uma fase posterior.

Não há importador LSA nesta entrega.

### Google Calendar

- A configuração compartilhada contém as credenciais do **app OAuth**, não uma agenda de toda a empresa.
- Cada membro entra em **Preferências → Minha agenda**, autoriza a própria conta e escolhe a agenda de destino.
- A seção de conexões individuais do Hub mostra somente as do próprio membro.

Pausar a configuração compartilhada suspende o processamento dependente dela. Isso não concede acesso às agendas pessoais de outros membros.

## Entender os estados

- **Configuração/validação pendente:** existe um cadastro, mas não há teste/autorização recente registrado.
- **Teste/OAuth registrado:** a credencial foi testada ou autorizada naquela data. Conferir a sincronização separadamente.
- **Sincronização nunca registrada:** não há execução registrada. Conexão válida não comprova importação.
- **Requer atenção:** o último teste ou processamento registrou problema. Abrir a integração no CRM para detalhes operacionais.
- **Pausada:** novos usos operacionais ficam bloqueados; histórico continua acessível quando o grant de leitura é mantido.
- **Desconectada:** credenciais locais foram removidas. Histórico e vínculos são preservados.
- **Em breve:** não há ativação disponível.

## Criar e revisar workflows

1. Abra **CRM → Workflows**. O catálogo mostra 10 modelos prontos e os fluxos existentes.
2. Clique em **Novo workflow** ou use um modelo. Todo modelo é criado como rascunho e não executa até ser ativado.
3. No construtor guiado, escolha o **gatilho** (lead criado, etapa, ganho/perdido, campo, atividade concluída, SMS recebido ou manual) e, se necessário, filtre pipeline/etapa/canal.
4. Adicione **condições** opcionais em modo **todas** ou **qualquer uma**. Use campos como `lead.status`, `lead.source`, `lead.custom.qualname`, `contact.email` e `activity.type`.
5. Adicione **passos** na ordem: atualizar lead, mover etapa, criar atividade/nota, e-mail, SMS, Slack, webhook, IA ou encerrar. Preencha os campos exigidos de cada passo.
6. Use **Canvas visual** para arrastar e organizar os nós; clicar em um passo abre a edição. O construtor guiado e o canvas salvam a mesma definição.
7. Salve como rascunho, teste em um lead de homologação e depois ative. Usuários sem `automations.manage.workspace` apenas consultam.
8. Em **Ver execuções**, abra uma execução para ver cada passo, estado, efeito iniciado e erro. Execuções interrompidas não repetem efeitos; revise antes de executar novamente.

Workflows usam a membership que os criou/ativou e respeitam as permissões atuais do CRM. Mudanças de IA, importações CSV/Jobber não disparam workflows, e cascatas param na profundidade 3. Webhooks exigem HTTPS público; endereços privados são bloqueados.

Limitações desta entrega: sem espera/atraso, agendamento, ramificação, loops, simulação dry-run, editor de arestas ou versionamento visual. Detalhes: [workflows.md](./workflows.md).

## Alterar permissões, pausar e desconectar

Em **Gerenciar → Apps e permissões**, marcar/desmarcar capacidades e salvar. Retirar uma capacidade de leitura também retira a leitura dos dados importados por esse consumidor. O grant não altera a autorização de contatos, cards, usuários ou times.

**Pausar** permite retomar depois. **Desconectar** exige confirmação e remove os segredos locais, preservando registros. Revogar também o acesso na conta do fornecedor quando necessário; a remoção local não é uma confirmação de revogação remota.

Se a tela informar que a conexão mudou, atualizar antes de repetir. A aplicação preserva alterações administrativas mais recentes em vez de sobrescrevê-las silenciosamente.

Em **Atividade**, carregar as operações administrativas recentes. A tela não mostra valores de credenciais. O histórico detalhado de importação Jobber e as telas operacionais existentes continuam no CRM.
