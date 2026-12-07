import { Injectable, type OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { StorageService } from '../../shared/storage';
import {
  type ContextDocumentRef,
  fingerprintOf,
} from '../ai-context/agent-context/agent-context.types';
import { ProcessContextSource } from '../ai-context/agent-context/process-context-source';
import { ProcessContextRegistry } from '../ai-context/agent-context/process-context.registry';
import { AssembliesQueryService } from './assemblies-query.service';
import { formatAssemblyCode } from './assembly-code';
import {
  AssemblyDocument,
  AssemblyDocumentType,
} from './entities/assembly-document.entity';
import { AssemblyUploadStatus } from './entities/assembly-upload.entity';

export const ASSEMBLY_CONTEXT_KIND = 'ASSEMBLY';

/**
 * Documentos que fijan las reglas propias de una asamblea: la convocatoria
 * (condiciones de asistencia y participación), el acta y los anexos.
 */
const REGULATORY_DOCUMENT_TYPES = [
  AssemblyDocumentType.Convocation,
  AssemblyDocumentType.Minutes,
  AssemblyDocumentType.Annex,
];

/**
 * Capa de proceso del contexto del agente: el marco particular de UNA
 * asamblea. Solo entrega documentos de la asamblea pedida y del conjunto
 * dado, para que nunca se apliquen reglas de otra reunión.
 */
@Injectable()
export class AssemblyContextSource
  extends ProcessContextSource
  implements OnModuleInit
{
  readonly kind = ASSEMBLY_CONTEXT_KIND;
  readonly title = 'Reglamento y soportes de la asamblea';

  constructor(
    private readonly registry: ProcessContextRegistry,
    private readonly assemblies: AssembliesQueryService,
    @InjectRepository(AssemblyDocument)
    private readonly documents: Repository<AssemblyDocument>,
    private readonly storage: StorageService,
  ) {
    super();
  }

  onModuleInit(): void {
    this.registry.register(this);
  }

  async loadDocuments(
    tenantId: string,
    assemblyId: string,
  ): Promise<ContextDocumentRef[]> {
    const assembly = await this.assemblies.findOrFail(tenantId, assemblyId);
    const code = formatAssemblyCode(assembly.heldOn, assembly.number);
    const documents = await this.documents.find({
      where: {
        tenantId,
        assemblyId,
        type: In(REGULATORY_DOCUMENT_TYPES),
        uploadStatus: AssemblyUploadStatus.Uploaded,
      },
      order: { createdAt: 'ASC', id: 'ASC' },
    });

    return documents.map((document) => ({
      id: document.id,
      name: `${document.name} (${code})`,
      fileName: document.fileName,
      contentType: document.contentType,
      sizeBytes: document.sizeBytes,
      fingerprint: fingerprintOf(document.storageKey),
      read: () => this.storage.read(tenantId, document.storageKey),
    }));
  }
}
