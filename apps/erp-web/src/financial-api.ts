import { fetchJson } from "@scalyns/sdk";
import { FinancialError } from "@scalyns/erp-domain";
import { erpErrorText } from "./erp-api";
import { erpText as text } from "./erp-text";

class FinancialRequestError extends Error {
  constructor(public readonly code: string, public readonly status: number) { super(code); }
}

export function financialErrorText(error: unknown): string {
  const code = error instanceof FinancialError ? error.code : error instanceof FinancialRequestError ? error.code : "network";
  switch (code) {
    case "amount_precision": return text("Use at most two decimal places for amounts and discounts.", "Use no máximo duas casas decimais nos valores e descontos.");
    case "invalid_quantity": return text("Enter a positive whole quantity for every line.", "Informe uma quantidade inteira e positiva em cada linha.");
    case "conflicting_discounts": return text("Use a fixed discount or a percentage, not both on the same line.", "Use um desconto fixo ou percentual, apenas um por linha.");
    case "discount_exceeds_subtotal": return text("The discount cannot exceed the line subtotal.", "O desconto não pode superar o subtotal da linha.");
    case "invalid_discount": return text("The percentage must be between 0 and 100.", "O percentual deve estar entre 0 e 100.");
    case "amount_out_of_range": return text("This amount exceeds the supported financial limit.", "Este valor excede o limite financeiro suportado.");
    case "amount_below_paid": return text("The new total cannot be lower than the amount already paid.", "O novo total não pode ser menor que o valor já pago.");
    case "amount_exceeds_balance": return text("The payment exceeds the current balance. Refresh and check the amount.", "O pagamento supera o saldo atual. Atualize e confira o valor.");
    case "currency_change_after_payment": return text("The currency cannot change after a payment has been recorded.", "A moeda não pode ser alterada após registrar um pagamento.");
    case "currency_change_requires_lines": return text("Changing currency requires explicitly repricing the document lines.", "Alterar a moeda exige informar novamente os preços das linhas.");
    case "paid_expense_cannot_return_to_draft": return text("An expense with payments cannot return to draft.", "Uma despesa com pagamentos não pode voltar para rascunho.");
    case "payment_details_not_editable": return text("Existing payment details are preserved. Register new payments in the payment form.", "Os dados de pagamentos existentes são preservados. Registre novos pagamentos no formulário de pagamento.");
    case "paid_expenses_cannot_be_deleted":
    case "paid_expenses_cannot_be_canceled": return text("This expense has payments and requires an appropriate reversal before cancellation or archive.", "Esta despesa possui pagamentos e exige o estorno apropriado antes de cancelar ou arquivar.");
    case "document_totals_inconsistent": return text("The saved document has inconsistent totals and needs reconciliation before this action.", "O documento salvo possui totais inconsistentes e precisa de reconciliação antes desta ação.");
    case "invalid_quote_transition":
    case "invalid_order_transition":
    case "only_draft_quotes_can_be_edited":
    case "only_draft_quotes_can_be_deleted":
    case "only_draft_orders_can_be_edited":
    case "only_draft_orders_can_be_deleted":
    case "only_unpaid_draft_invoices_can_be_deleted":
    case "only_draft_invoices_can_be_issued":
    case "invoice_not_editable":
    case "expense_already_canceled":
    case "expense_not_editable":
    case "expense_not_payable":
    case "invoice_not_payable": return text("This action is unavailable in the current state. Refresh the record.", "Esta ação está indisponível no estado atual. Atualize o registro.");
    case "paid_invoices_require_payment_reversal": return text("Reverse the recorded payments before voiding this invoice.", "Estorne os recebimentos registrados antes de anular esta cobrança.");
    default:
      if (error instanceof FinancialError) return erpErrorText("validation");
      if (error instanceof FinancialRequestError) return erpErrorText(error.status === 401 || error.status === 403 ? "permission" : error.status === 400 ? "validation" : error.status === 404 ? "missing" : "server");
      return erpErrorText("network");
  }
}

export async function financialRequest<T>(path: string, options: Parameters<typeof fetchJson>[1]): Promise<T> {
  const response = await fetchJson(path, options);
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const result = body as { message?: string; error?: string; issues?: Array<{ message?: string }> };
    throw new FinancialRequestError(result.message ?? result.issues?.[0]?.message ?? result.error ?? "server", response.status);
  }
  return body as T;
}
