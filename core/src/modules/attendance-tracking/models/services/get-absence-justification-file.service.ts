import { HttpProblemError } from '../../../../shared/http/problem.js';
import { AttendanceTrackingDomainError } from '../domain/attendance-tracking-domain-error.js';
import { AbsenceJustificationRepository } from '../repositories/absence-justification-repository.js';
import { AttendanceRepository } from '../repositories/attendance-repository.js';

/** Arquivo vinculado (`ATTACHED`) devolvido pela porta de upload. */
export interface AttachedJustificationFile {
  fileId: string;
  objectKey: string;
  originalFileName: string;
  contentType: string;
  sizeBytes: number;
}

export interface JustificationFileLookupContract {
  findAttachedFiles(input: { fileIds: string[]; correlationId: string }): Promise<{ files: AttachedJustificationFile[] }>;
}

export interface JustificationFileDownloadContract {
  createDownloadUrl(input: {
    objectKey: string;
    expiresInSeconds: number;
    downloadFileName?: string | null;
    correlationId: string;
  }): Promise<{ url: string; expiresAt: Date }>;
}

export interface GetAbsenceJustificationFileInput {
  absenceJustificationId: string;
  actorRole: string;
  actorMemberId: string | null;
  correlationId: string;
}

export interface GetAbsenceJustificationFileOutput {
  fileId: string;
  originalFileName: string;
  contentType: string;
  sizeBytes: number;
  url: string;
  expiresAt: Date;
}

const DOWNLOAD_TTL_SECONDS = 5 * 60;

/**
 * URL assinada para abrir o comprovante de uma justificativa. Secretaria e coordenação veem
 * qualquer comprovante; o aluno, só os das próprias frequências.
 */
export class GetAbsenceJustificationFileService {
  constructor(
    private readonly deps: {
      absenceJustificationRepository: AbsenceJustificationRepository;
      attendanceRepository: AttendanceRepository;
      fileLookup: JustificationFileLookupContract;
      objectStorage: JustificationFileDownloadContract;
    },
  ) {}

  async execute(input: GetAbsenceJustificationFileInput): Promise<GetAbsenceJustificationFileOutput> {
    const justification = await this.deps.absenceJustificationRepository.findById(input.absenceJustificationId);
    if (!justification) throw AttendanceTrackingDomainError.justificationNotFound(input.absenceJustificationId);

    if (input.actorRole === 'STUDENT') {
      const attendance = await this.deps.attendanceRepository.findById(justification.attendanceId);
      if (!attendance || !input.actorMemberId || attendance.memberId !== input.actorMemberId) {
        throw HttpProblemError.forbidden('You do not have permission to view this justification file.');
      }
    } else if (input.actorRole !== 'ADMINISTRATIVE_STAFF' && input.actorRole !== 'COORDINATOR') {
      throw HttpProblemError.forbidden('You do not have permission to view this justification file.');
    }

    const fileId = justification.fileId;
    const { files } = fileId
      ? await this.deps.fileLookup.findAttachedFiles({ fileIds: [fileId], correlationId: input.correlationId })
      : { files: [] };
    const file = files[0];
    if (!file) throw AttendanceTrackingDomainError.justificationFileNotFound(input.absenceJustificationId);

    const download = await this.deps.objectStorage.createDownloadUrl({
      objectKey: file.objectKey,
      expiresInSeconds: DOWNLOAD_TTL_SECONDS,
      downloadFileName: file.originalFileName,
      correlationId: input.correlationId,
    });
    return {
      fileId: file.fileId,
      originalFileName: file.originalFileName,
      contentType: file.contentType,
      sizeBytes: file.sizeBytes,
      url: download.url,
      expiresAt: download.expiresAt,
    };
  }
}
