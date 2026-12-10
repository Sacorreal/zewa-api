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
import { compareByProperty } from '../properties/property-key';
import type {
  AssemblyDetailView,
  AssemblyProxyView,
  AssemblySummaryView,
  AssemblyView,
  UploadedFileView,
} from './assemblies.views';
import type { ListAssembliesQueryDto } from './dto/assembly.dto';
import { AssemblyDocument } from './entities/assembly-document.entity';
import { AssemblyProxy } from './entities/assembly-proxy.entity';
import {
  type AssemblyUpload,
  AssemblyUploadStatus,
  isUploaded,
} from './entities/assembly-upload.entity';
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
    @InjectRepository(AssemblyProxy)
    private readonly proxies: Repository<AssemblyProxy>,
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
    const [documents, proxies] = await Promise.all([
      this.documents.find({
        where: { tenantId, assemblyId: id },
        order: { createdAt: 'ASC', id: 'ASC' },
      }),
      this.proxiesOf(tenantId, id),
    ]);
    const uploaded = documents.filter(isUploaded);

    return {
      ...toAssemblyView(assembly, uploaded.length),
      documents: await Promise.all(
        documents.map(async (document) => ({
          ...(await this.toFileView(tenantId, document)),
          type: document.type,
          name: document.name,
        })),
      ),
      proxies: await Promise.all(
        proxies.map((proxy) => this.toProxyView(tenantId, proxy)),
      ),
      missingRequired: missingRequired(uploaded.map(({ type }) => type)),
    };
  }

  /** Poderes de la asamblea (con su inmueble), en orden de agrupación y unidad. */
  async proxiesOf(
    tenantId: string,
    assemblyId: string,
    manager?: EntityManager,
  ): Promise<AssemblyProxy[]> {
    const repository = manager?.getRepository(AssemblyProxy) ?? this.proxies;
    const proxies = await repository.find({
      where: { tenantId, assemblyId },
      relations: { property: true },
    });
    return proxies.sort((a, b) => compareByProperty(a.property!, b.property!));
  }

  /** Todas las asambleas del conjunto, de la más reciente a la más antigua. */
  async summaries(tenantId: string): Promise<AssemblySummaryView[]> {
    const assemblies = await this.assemblies.find({
      where: { tenantId },
      order: { heldOn: 'DESC', number: 'DESC' },
    });
    return assemblies.map(toAssemblySummaryView);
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

  private async toProxyView(
    tenantId: string,
    proxy: AssemblyProxy,
  ): Promise<AssemblyProxyView> {
    return {
      ...(await this.toFileView(tenantId, proxy)),
      propertyId: proxy.propertyId,
      section: proxy.property!.section,
      unit: proxy.property!.unit,
    };
  }

  private async toFileView(
    tenantId: string,
    upload: AssemblyUpload,
  ): Promise<UploadedFileView> {
    return {
      id: upload.id,
      fileName: upload.fileName,
      contentType: upload.contentType,
      sizeBytes: upload.sizeBytes,
      uploadStatus: upload.uploadStatus,
      uploadedAt: upload.createdAt,
      url: isUploaded(upload)
        ? await this.storage.getAccessUrl(
            tenantId,
            upload.storageKey,
            'private',
          )
        : null,
    };
  }
}

const toAssemblySummaryView = (assembly: Assembly): AssemblySummaryView => ({
  id: assembly.id,
  code: formatAssemblyCode(assembly.heldOn, assembly.number),
  type: assembly.type,
  heldOn: assembly.heldOn,
  status: assembly.status,
});

function toAssemblyView(
  assembly: Assembly,
  documentCount: number,
): AssemblyView {
  return {
    ...toAssemblySummaryView(assembly),
    documentCount,
    createdAt: assembly.createdAt,
    closedAt: assembly.closedAt,
  };
}
