import { v5 as uuidv5 } from 'uuid';

/**
 * Uma conta por role (2026-12-12): uma operação da pessoa (inativar, reativar, retirar vínculo) pode mexer em
 * várias contas no IAM, e cada evento de auditoria do IAM exige chave própria (`uq_iam_audit_events_idempotency_key`).
 * Deriva uma chave determinística por conta a partir da chave da operação: o replay gera as mesmas chaves.
 * A primeira conta usa a própria chave da operação, como antes do multi-conta.
 */
export function accountOperationKey(operationKey: string, userId: string, index: number): string {
  return index === 0 ? operationKey : uuidv5(userId.toLowerCase(), operationKey.toLowerCase());
}
