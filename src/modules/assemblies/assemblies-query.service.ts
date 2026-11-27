import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type EntityManager, Repository } from 'typeorm';
import {
  pageOffset,
  type PaginatedView,
} from '../../shared/http/pagination.dto';
import { StorageService } from '../../shared/storage';
import { containsPattern } from '../../utils/like';
import { assemblyCodeSql, formatAssemblyCode } from './assembly-code';
import { missingRequired } from './assembly-document-rules';
import type {
  AssemblyDetailView,
  AssemblyDocumentView,
  AssemblyView,
} from './assemblies.views';
import type { ListAssembliesQueryDto } from './dto/assembly.dto';
import {
  AssemblyDocument,
  AssemblyUploadStatus,
} from './entities/assembly-document.entity';
import { Assembly } from './entities/assembly.entity';

export const ASSEMBLY_NOT_FOUND = 'La asamblea no existe.';

/** Lecturas de asambleas, siempre acotadas al conjunto de la sesión. */
@Injectable()
export class AssembliesQueryService {
  constructor(
    @InjectRepository(Assembly)
    private readonly assemblies: Repository<Assembly>,
    @InjectRepository(AssemblyDocument)
    private readonly documents: Repository<AssemblyDocument>,
    private readonly storage: StorageService,
  ) {}

  async list(
    tenantId: string,
    query: ListAssembliesQueryDto,
  ): Promise<PaginatedView<AssemblyView>> {
    const builder = this.assemblies
      .createQueryBuilder('assembly')
      .where('assembly.tenantId = :tenantId', { tenantId });
    if (query.search) {
      builder.andWhere(`${assemblyCodeSql('assembly')} ILIKE :search`, {
        search: containsPattern(query.search),
      });
    }
    if (query.type) {
      builder.andWhere('assembly.type = :type', { type: query.type });
    }
    if (query.status) {
      builder.andWhere('assembly.status = :status', { status: query.status });
    }

    const [items, total] = await builder
      .orderBy('assembly.heldOn', 'DESC')
      .addOrderBy('assembly.number', 'DESC')
      .skip(pageOffset(query))
      .take(query.pageSize)
      .getManyAndCount();
    const counts = await this.countUploaded(items.map(({ id }) => id));

    return {
      items: items.map((assembly) =>
        toAssemblyView(assembly, counts.get(assembly.id) ?? 0),
      ),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  async detail(tenantId: string, id: string): Promise<AssemblyDetailView> {
    const assembly = await this.findOrFail(tenantId, id);
    const documents = await this.documents.find({
      where: { tenantId, assemblyId: id },
      order: { createdAt: 'ASC', id: 'ASC' },
    });
    const uploaded = documents.filter(isUploaded);

    return {
      ...toAssemblyView(assembly, uploaded.length),
      documents: await Promise.all(
        documents.map((document) => this.toDocumentView(tenantId, document)),
      ),
      missingRequired: missingRequired(uploaded.map(({ type }) => type)),
    };
  }

  /** Asamblea del conjunto o 404 (nunca revela asambleas de otro conjunto). */
  async findOrFail(
    tenantId: string,
    id: string,
    manager?: EntityManager,
    lock = false,
  ): Promise<Assembly> {
    const repository = manager?.getRepository(Assembly) ?? this.assemblies;
    const assembly = await repository.findOne({
      where: { tenantId, id },
      ...(lock ? { lock: { mode: 'pessimistic_write' as const } } : {}),
    });
    if (!assembly) throw new NotFoundException(ASSEMBLY_NOT_FOUND);
    return assembly;
  }

  private async countUploaded(
    assemblyIds: readonly string[],
  ): Promise<Map<string, number>> {
    if (assemblyIds.length === 0) return new Map();
    const rows = await this.documents
      .createQueryBuilder('document')
      .select('document.assemblyId', 'assemblyId')
      .addSelect('COUNT(*)::int', 'count')
      .where('document.assemblyId IN (:...assemblyIds)', { assemblyIds })
      .andWhere('document.uploadStatus = :uploaded', {
        uploaded: AssemblyUploadStatus.Uploaded,
      })
      .groupBy('document.assemblyId')
      .getRawMany<{ assemblyId: string; count: number }>();
    return new Map(rows.map(({ assemblyId, count }) => [assemblyId, count]));
  }

  private async toDocumentView(
    tenantId: string,
    document: AssemblyDocument,
  ): Promise<AssemblyDocumentView> {
    return {
      id: document.id,
      type: document.type,
      name: document.name,
      fileName: document.fileName,
      contentType: document.contentType,
      sizeBytes: document.sizeBytes,
      uploadStatus: document.uploadStatus,
      uploadedAt: document.createdAt,
      url: isUploaded(document)
        ? await this.storage.getAccessUrl(
            tenantId,
            document.storageKey,
            'private',
          )
        : null,
    };
  }
}

export const isUploaded = (document: AssemblyDocument): boolean =>
  document.uploadStatus === AssemblyUploadStatus.Uploaded;

function toAssemblyView(
  assembly: Assembly,
  documentCount: number,
): AssemblyView {
  return {
    id: assembly.id,
    code: formatAssemblyCode(assembly.heldOn, assembly.number),
    type: assembly.type,
    heldOn: assembly.heldOn,
    status: assembly.status,
    documentCount,
    createdAt: assembly.createdAt,
    closedAt: assembly.closedAt,
  };
}
