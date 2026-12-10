/**
 * Mapper code → mensagem em pt-BR (spec 05 §7). A API responde em inglês; a tela nunca mostra `details`.
 * Código novo no 01 (fábricas *DomainError e FileUploadError) ou no 03 exige entrada nova aqui (ADR-027).
 */
export const ERROR_MESSAGES: Record<string, string> = {
  // Genéricos (03, Padrões Globais; ADR-022)
  VALIDATION_ERROR: 'Alguns campos estão inválidos. Confira e tente de novo.',
  UNAUTHORIZED: 'Sua sessão terminou. Entre de novo para continuar.',
  INVALID_CREDENTIALS: 'E-mail ou senha incorretos, ou conta inativa.',
  FORBIDDEN: 'Você não tem permissão para esta ação.',
  NOT_FOUND: 'O registro não foi encontrado.',
  INTERNAL_SERVER_ERROR: 'Ocorreu um erro inesperado. Tente de novo em instantes.',
  BAD_GATEWAY: 'Um serviço de apoio não respondeu como esperado. Tente de novo em instantes.',
  SERVICE_UNAVAILABLE: 'O serviço está indisponível no momento. Tente de novo em instantes.',
  GATEWAY_TIMEOUT: 'O serviço demorou demais para responder. Tente de novo em instantes.',

  // Identity & Access Management
  IAM_EMAIL_ALREADY_IN_USE: 'Já existe uma conta com este e-mail.',
  IAM_IDEMPOTENCY_KEY_CONFLICT: 'Esta ação já foi enviada com outros dados. Feche e tente de novo.',
  IAM_INVALID_STATUS_TRANSITION: 'A conta já está nesse estado.',
  IAM_SELF_INACTIVATION_FORBIDDEN: 'Você não pode revogar o próprio acesso.',
  IAM_USER_BLOCKING_FUTURE_LESSONS: 'O professor tem aulas futuras agendadas. Remaneje as aulas antes de revogar o acesso.',
  IAM_USER_INACTIVE: 'A conta está inativa. Reabilite o acesso antes de alterar as credenciais.',
  IAM_USER_NOT_FOUND: 'A conta não foi encontrada.',

  // People Management
  MEMBER_BLOCKING_FUTURE_LESSONS: 'O professor tem aulas futuras agendadas. Remaneje as aulas antes de inativá-lo.',
  MEMBER_DUPLICATE_RECORD: 'Já existe uma pessoa com este CPF, CNPJ ou e-mail.',
  MEMBER_INCOMPATIBLE_USER_ROLE: 'O perfil da conta não combina com o vínculo da pessoa.',
  MEMBER_INVALID_STATUS_TRANSITION: 'A pessoa já está nesse estado.',
  MEMBER_NOT_FOUND: 'A pessoa não foi encontrada.',
  MEMBER_USER_ALREADY_LINKED: 'Esta pessoa ou esta conta já tem vínculo.',

  // Academic Catalog
  ACADEMIC_CATALOG_CLASSROOM_NOT_FOUND: 'A turma não foi encontrada.',
  ACADEMIC_CATALOG_CLASSROOM_TRANSITION_BLOCKED: 'A turma não pode mudar de estado agora.',
  ACADEMIC_CATALOG_COURSE_NOT_FOUND: 'O curso não foi encontrado.',
  ACADEMIC_CATALOG_COURSE_OR_CLASSROOM_INVALID: 'O curso ou a turma informados não são válidos.',
  ACADEMIC_CATALOG_DUPLICATE_COURSE_NAME: 'Já existe um curso com este nome.',
  ACADEMIC_CATALOG_DUPLICATE_SUBJECT_NAME: 'Já existe uma disciplina com este nome.',
  ACADEMIC_CATALOG_INVALID_CLASSROOM_TRANSITION: 'A turma não pode passar para esse estado.',
  ACADEMIC_CATALOG_INVALID_PREREQUISITES: 'Os pré-requisitos informados não são válidos.',
  ACADEMIC_CATALOG_OPTIMISTIC_LOCK_CONFLICT: 'O registro foi alterado por outra pessoa. Os dados foram atualizados.',
  ACADEMIC_CATALOG_SCHEDULE_SLOT_CONFLICT: 'O horário conflita com outra oferta.',
  ACADEMIC_CATALOG_SUBJECT_IN_USE: 'A disciplina está em uso e não pode ser removida.',
  ACADEMIC_CATALOG_SUBJECT_NOT_FOUND: 'A disciplina não foi encontrada.',

  // Enrollments
  ENROLLMENT_CLASSROOM_OR_COURSE_UNAVAILABLE: 'O curso ou a turma não estão disponíveis para matrícula.',
  ENROLLMENT_CLOSURE_PREREQUISITES_NOT_MET: 'A matrícula ainda não cumpre os requisitos para ser encerrada.',
  ENROLLMENT_DUPLICATE_IN_TERM: 'O aluno já tem matrícula neste período.',
  ENROLLMENT_INVALID_STATE_TRANSITION: 'A matrícula não pode passar para esse estado.',
  ENROLLMENT_LOCK_REQUEST_ALREADY_PENDING: 'Já existe um pedido de trancamento aguardando análise.',
  ENROLLMENT_LOCK_REQUEST_NOT_PENDING: 'O pedido de trancamento não está mais aguardando análise.',
  ENROLLMENT_NOT_FOUND: 'A matrícula não foi encontrada.',
  ENROLLMENT_OPTIMISTIC_LOCK_CONFLICT: 'A matrícula foi alterada por outra pessoa. Os dados foram atualizados.',
  ENROLLMENT_RESOURCE_NOT_FOUND: 'Um dos registros informados não foi encontrado.',
  ENROLLMENT_STUDENT_NOT_ELIGIBLE: 'O aluno não está apto para esta matrícula.',
  ENROLLMENT_SUBJECTS_VALIDATION_FAILED: 'As disciplinas escolhidas não são válidas para esta matrícula.',

  // Lessons
  LESSON_FUTURE_LESSON_CANNOT_BE_TAUGHT: 'Uma aula futura não pode ser registrada como ministrada.',
  LESSON_INVALID_STATE_TRANSITION: 'A aula não pode passar para esse estado.',
  LESSON_INVALID_TIME_RANGE: 'O horário de término precisa ser depois do início.',
  LESSON_MATERIAL_NOT_FOUND: 'O material não foi encontrado.',
  LESSON_NOT_FOUND: 'A aula não foi encontrada.',
  LESSON_OUTSIDE_OPERATING_HOURS: 'O horário está fora do funcionamento da escola.',
  LESSON_SCHEDULE_CONFLICT: 'O horário conflita com outra aula.',

  // Attendance Tracking
  ABSENCE_JUSTIFICATION_ALREADY_DECIDED: 'Esta justificativa já foi analisada.',
  ABSENCE_JUSTIFICATION_NOT_FOUND: 'A justificativa não foi encontrada.',
  ATTENDANCE_DEADLINE_EXCEEDED: 'O prazo para alterar esta frequência terminou.',
  ATTENDANCE_INELIGIBLE_STUDENT_ENROLLMENT: 'O aluno não tem matrícula válida para esta aula.',
  ATTENDANCE_INVALID_TRANSITION: 'A frequência não pode passar para esse estado.',
  ATTENDANCE_LESSON_NOT_TAUGHT: 'A chamada só pode ser feita em aula ministrada.',
  ATTENDANCE_NOT_FOUND: 'A frequência não foi encontrada.',
  ATTENDANCE_PENDING_JUSTIFICATION_EXISTS: 'Já existe uma justificativa aguardando análise para esta falta.',

  // File Upload
  FILE_UPLOAD_ALREADY_USED: 'Este arquivo já foi usado. Envie de novo.',
  FILE_UPLOAD_EXPIRED: 'O envio do arquivo expirou. Envie de novo.',
  FILE_UPLOAD_IDEMPOTENCY_KEY_CONFLICT: 'Este envio já foi feito com outros dados. Tente de novo.',
  FILE_UPLOAD_INVALID_CONTENT: 'O conteúdo do arquivo não confere com o tipo informado.',
  FILE_UPLOAD_NOT_FOUND: 'O arquivo não foi encontrado.',
  FILE_UPLOAD_NOT_UPLOADED: 'O arquivo ainda não terminou de ser enviado.',
  FILE_UPLOAD_PURPOSE_MISMATCH: 'Este arquivo foi enviado para outra finalidade.',
  FILE_UPLOAD_TOO_LARGE: 'O arquivo passa do tamanho máximo permitido.',
  FILE_UPLOAD_TYPE_NOT_ALLOWED: 'Este tipo de arquivo não é permitido.',

  // Reports
  REPORT_EXPIRED: 'Este relatório expirou. Gere um novo.',
  REPORT_INVALID_REPORT_PARAMETERS: 'Os parâmetros do relatório não são válidos.',
  REPORT_INVALID_REPORT_TRANSITION: 'O relatório não pode passar para esse estado.',
  REPORT_NOT_FOUND: 'O relatório não foi encontrado.',
  REPORT_NOT_READY_FOR_DOWNLOAD: 'O relatório ainda está sendo gerado.',
}

/** Mensagem por `status` quando o `code` não tem entrada (nunca o `details` em inglês). */
export function messageForStatus(status: number): string {
  if (status === 0) return 'Não foi possível falar com o servidor. Confira sua conexão e tente de novo.'
  if (status === 400) return ERROR_MESSAGES.VALIDATION_ERROR
  if (status === 401) return ERROR_MESSAGES.UNAUTHORIZED
  if (status === 403) return ERROR_MESSAGES.FORBIDDEN
  if (status === 404) return ERROR_MESSAGES.NOT_FOUND
  if (status === 409) return 'O registro mudou enquanto você trabalhava. Os dados foram atualizados.'
  if (status >= 500) return ERROR_MESSAGES.INTERNAL_SERVER_ERROR
  return 'Não foi possível concluir a operação.'
}

export function messageForCode(code: string | undefined, status: number): string {
  return (code && ERROR_MESSAGES[code]) || messageForStatus(status)
}
