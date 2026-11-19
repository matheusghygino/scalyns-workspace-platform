import { fetchJson } from "@scalyns/sdk";
import { crmText as text } from "../../use-crm-locale";

export async function aiRequest<T>(workspaceId: string, path: string, options: { method?: "GET" | "POST" | "PATCH"; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  const response = await fetchJson(path, { workspaceId, ...options, csrf: options.method !== undefined && options.method !== "GET" });
  const payload = await response.json().catch(() => ({})) as { message?: string; error?: string };
  if (!response.ok) throw new Error(payload.message ?? payload.error ?? "ai_request_failed");
  return payload as T;
}
export function aiError(failure: unknown): string {
  const code = failure instanceof Error ? failure.message : "";
  const labels: Record<string, [string, string]> = {
    ai_report_not_ready: ["Wait for the report to finish consolidating before applying actions or exporting.", "Aguarde a consolidação do relatório para aplicar ações ou exportar."],
    ai_report_scope_denied: ["Your current access does not include all CRM records used in this report.", "Seu acesso atual não inclui todos os registros do CRM usados neste relatório."],
    ai_report_output_invalid: ["The report response did not pass validation. Review the failed items and retry them.", "A resposta do relatório não passou na validação. Consulte os itens com falha e retome-os."],
    ai_scan_still_running: ["Wait for processing to finish or cancel it before archiving.", "Aguarde o processamento terminar ou cancele antes de arquivar."],
    ai_report_not_retryable: ["This report does not have a failed or paused checkpoint to resume.", "Este relatório não tem uma etapa com falha ou pausada para retomar."],
    permission_denied: ["Your current role cannot perform this operation.", "Seu perfil atual não pode executar esta operação."],
    workspace_admin_required: ["A workspace administrator must configure this recipe.", "Um administrador do workspace precisa configurar esta receita."],
    ai_rule_changed: ["The recipe changed. Refresh and request a new analysis.", "A receita mudou. Atualize e solicite uma nova análise."],
    integration_changed: ["The connection changed. Refresh and request a new analysis.", "A conexão mudou. Atualize e solicite uma nova análise."],
    ai_lead_changed: ["The lead was edited after this analysis. Your changes were preserved; analyze it again.", "O lead foi editado após esta análise. Suas alterações foram preservadas; analise novamente."],
    ai_sources_changed: ["The conversation or its content changed. Refresh and analyze again.", "A conversa ou seu conteúdo mudou. Atualize e analise novamente."],
    ai_analysis_changed: ["This analysis has already been reviewed or changed. Refresh its status.", "Esta análise já foi revisada ou alterada. Atualize o estado."],
    ai_conversation_binding_required: ["Confirm this conversation's lead binding before analyzing.", "Confirme o vínculo desta conversa com o lead antes de analisar."],
    ai_conversation_not_linked: ["Link the conversation to this lead first.", "Vincule primeiro a conversa a este lead."],
    ai_source_binding_ambiguous: ["Some interactions point to a different lead. Review the source binding before analyzing.", "Algumas interações apontam para outro lead. Revise o vínculo na origem antes de analisar."],
    ai_daily_limit_reached: ["The shared daily token/request limit was reached. Review limits and known/held usage.", "O limite diário compartilhado de tokens/requisições foi atingido. Confira os limites e o uso conhecido/reservado."],
    ai_queue_limit_reached: ["This connection already has 100 pending analyses. Wait for processing.", "Esta conexão já possui 100 análises pendentes. Aguarde o processamento."],
    ai_no_content_available: ["No eligible text is available. Import SMS or wait for an authorized completed transcript/summary.", "Nenhum texto elegível está disponível. Importe SMS ou aguarde uma transcrição/resumo concluído e autorizado."],
    ai_request_uncertain: ["The provider outcome is uncertain. The reservation is retained; no automatic repeat was made.", "O resultado no provedor é incerto. A reserva foi mantida; não houve repetição automática."],
    ai_human_review_required: ["Automatic application was limited; review the proposals explicitly.", "A aplicação automática foi limitada; revise as propostas explicitamente."],
    ai_evidence_invalid: ["The model cited evidence that did not match the authorized sources. No change was applied.", "O modelo citou evidências que não correspondem às fontes autorizadas. Nenhuma mudança foi aplicada."],
    ai_output_invalid: ["The model output did not pass validation. No change was applied.", "A resposta do modelo não passou na validação. Nenhuma mudança foi aplicada."],
    ai_field_value_invalid: ["A proposed or edited value is incompatible with the CRM field.", "Um valor proposto ou editado é incompatível com o campo do CRM."],
    ai_work_request_board_required: ["Choose an accessible Work Requests board in the recipe. You need permission to create requests there.", "Escolha na receita um quadro de Solicitações de trabalho acessível e com permissão para criar solicitações."],
    ai_planner_not_authorized: ["Enable the required planner proposals in this recipe.", "Habilite as propostas necessárias do planner nesta receita."],
    ai_activity_create_denied: ["Your role cannot create activities.", "Seu perfil não pode criar atividades."],
    ai_activity_target_invalid: ["The target activity no longer belongs to this lead or is unavailable. Analyze again.", "A atividade de destino não pertence mais a este lead ou está indisponível. Analise novamente."],
    ai_work_request_target_invalid: ["The target work request is no longer linked to this lead or is unavailable. Analyze again.", "A solicitação de destino não está mais vinculada a este lead ou está indisponível. Analise novamente."],
    ai_work_request_waiting_reason_required: ["A waiting work request needs a waiting reason.", "Uma solicitação em espera precisa de um motivo."],
    ai_transition_not_authorized: ["This movement is outside the recipe's forward, open-stage transitions.", "Esta movimentação não está entre as transições de avanço entre etapas abertas da receita."],
    ai_evidence_predates_stage: ["The cited content predates the latest stage movement. Review current communications.", "O conteúdo citado é anterior à última movimentação de etapa. Revise as comunicações atuais."],
    ai_rule_disabled: ["This recipe is paused.", "Esta receita está pausada."],
    ai_access_denied: ["The provider denied access. Review the API key and model permissions.", "O provedor negou acesso. Revise a chave API e as permissões do modelo."],
    ai_request_rejected: ["The provider rejected this request. Check the model, context size and account permissions, then retry the item.", "O provedor recusou esta requisição. Confira o modelo, o tamanho do contexto e as permissões da conta; depois retome o item."],
    ai_response_invalid: ["The provider returned an unreadable response.", "O provedor retornou uma resposta ilegível."],
    ai_rate_limited: ["The current model reached a provider limit. Switch models and resume the report, or wait for the retry window.", "O modelo atual atingiu o limite do provedor. Troque o modelo e retome o relatório, ou aguarde a janela de retentativa."],
    ai_model_unavailable: ["This model is not available for the connection. Choose another enabled model and resume.", "Este modelo não está disponível para a conexão. Escolha outro modelo habilitado e retome."],
    ai_source_rate_limited: ["Quo requested a wait before fetching call content.", "O Quo solicitou espera antes de consultar o conteúdo das ligações."],
    ai_provider_unavailable: ["The provider is temporarily unavailable.", "O provedor está temporariamente indisponível."],
    ai_response_refused: ["The provider declined this analysis. No CRM change was made.", "O provedor recusou esta análise. Nenhuma mudança foi feita no CRM."],
    ai_response_incomplete: ["The response was incomplete. Usage is recorded separately.", "A resposta foi incompleta. O consumo é registrado separadamente."],
    integration_runtime_disabled: ["Enable INTEGRATION_RUNTIME_ENABLED in the API installation to process analyses.", "Habilite INTEGRATION_RUNTIME_ENABLED na instalação da API para processar análises."],
    integration_capability_denied: ["Authorize the required OpenAI and Quo CRM capabilities in the Integration Hub.", "Autorize as capacidades necessárias de OpenAI e Quo para o CRM na Central de integrações."],
    integration_credential_test_required: ["Test the saved API key in the Integration Hub first.", "Teste primeiro a chave API salva na Central de integrações."],
    integration_paused: ["The connection is paused. Historical results remain available with read access.", "A conexão está pausada. Os resultados históricos permanecem disponíveis com acesso de leitura."],
    integration_disconnected: ["Reconnect and test the integration before using it.", "Reconecte e teste a integração antes de utilizá-la."],
    ai_context_truncated: ["Only a bounded recent excerpt was analyzed; human review is required.", "Somente um trecho recente limitado foi analisado; é necessária revisão humana."],
  };
  if (labels[code]) return text(...labels[code]);
  if (/^quo_(transcript|summary)_/.test(code) || code === "quo_call_content_unavailable") return text("Some call content is unavailable, pending or not authorized by the Quo account/plan. It was not invented; review the available excerpt.", "Parte do conteúdo das ligações está indisponível, pendente ou sem autorização na conta/plano Quo. Ele não foi inventado; revise o trecho disponível.");
  return text("Could not complete this operation. Check permissions, recipe fields, connections and provider availability, then refresh.", "Não foi possível concluir esta operação. Confira permissões, campos da receita, conexões e disponibilidade do provedor; depois atualize.");
}
