import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, type EntityManager, In } from 'typeorm';
import {
  buildCsvTemplate,
  type CsvColumn,
  CsvValidationException,
  parseCsv,
  validateCsvRows,
} from '../../shared/csv';
import {
  arrivedUploadSize,
  assertDeclaredSize,
  StorageService,
} from '../../shared/storage';
import { formatAssemblyCode } from '../assemblies/assembly-code';
import {
  Assembly,
  AssemblyStatus,
} from '../assemblies/entities/assembly.entity';
import { AuditAction, AuditEntityType } from '../audit/audit-action';
import type { AuditActor } from '../audit/audit-actor';
import { AuditService } from '../audit/audit.service';
import { Property } from '../properties/entities/property.entity';
import { propertyKey } from '../properties/property-key';
import { findTenantProperty } from '../properties/find-tenant-property';
import { UnitLocationSchemes } from '../properties/unit-location/unit-location-schemes';
import type { UnitLocationCsv } from '../properties/unit-location/unit-location-csv';
import { SanctionUploadStatus } from '../sanction-cases/entities/sanction-attachment.entity';
import { SanctionCaseFile } from '../sanction-cases/entities/sanction-case-file.entity';
import {
  assertSanctionFile,
  type DeclaredAttachment,
} from '../sanction-cases/sanction-attachments.service';
import { formatUnitLocation } from '../tenants/unit-location-scheme';
import type { ImportResultView } from '../properties/properties.views';
import {
  AddIpaBatchItemDto,
  IpaBatchRowDto,
  UpdateIpaBatchItemDto,
} from './dto/ipa-batch.dto';
import { IpaBatchItem } from './entities/ipa-batch-item.entity';
import { IpaBatch, IpaBatchStatus } from './entities/ipa-batch.entity';
import type {
  IpaAssemblyRef,
  IpaBatchItemView,
  IpaBatchSummaryView,
  IpaBatchView,
  IpaEvidenceTarget,
} from './ipa-batch.views';
import { IpaUnitAssessor } from './ipa-unit-assessment';

const REASON_COLUMN: CsvColumn = {
  key: 'motivo',
  required: true,
  description:
    'Motivo del proceso para esa unidad (p. ej. «No asistió ni envió poder»).',
};

const LOCATION_PURPOSE = 'tal como está en la estructura del conjunto';

const columnsOf = (location: UnitLocationCsv): CsvColumn[] => [
  ...location.columns(LOCATION_PURPOSE),
  REASON_COLUMN,
];

export const assemblyRefOf = (assembly: Assembly): IpaAssemblyRef => ({
  id: assembly.id,
  code: formatAssemblyCode(assembly.heldOn, assembly.number),
  heldOn: assembly.heldOn,
  type: assembly.type,
});

/**
 * Listado IPA en borrador: unidades de una asamblea cerrada con su motivo y
 * su prueba, y la tasación prevista de cada una antes de abrir expedientes.
 */
@Injectable()
export class IpaBatchesService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly storage: StorageService,
    private readonly audit: AuditService,
    private readonly schemes: UnitLocationSchemes,
    private readonly units: IpaUnitAssessor,
  ) {}

  /** Asambleas cerradas del conjunto: las únicas desde las que se abre un listado. */
  async eligibleAssemblies(tenantId: string): Promise<IpaAssemblyRef[]> {
    const assemblies = await this.dataSource.getRepository(Assembly).find({
      where: { tenantId, status: AssemblyStatus.Closed },
      order: { heldOn: 'DESC', number: 'DESC' },
    });
    return assemblies.map(assemblyRefOf);
  }

  async list(tenantId: string): Promise<IpaBatchSummaryView[]> {
    const batches = await this.dataSource.getRepository(IpaBatch).find({
      where: { tenantId },
      relations: { assembly: true },
      order: { createdAt: 'DESC' },
    });
    const counts = await this.dataSource
      .getRepository(IpaBatchItem)
      .createQueryBuilder('item')
      .select('item.batchId', 'batchId')
      .addSelect('COUNT(*)::int', 'count')
      .where('item.tenantId = :tenantId', { tenantId })
      .groupBy('item.batchId')
      .getRawMany<{ batchId: string; count: number }>();
    const countOf = new Map(
      counts.map(({ batchId, count }) => [batchId, count]),
    );
    return batches.map((batch) => ({
      id: batch.id,
      status: batch.status,
      assembly: assemblyRefOf(batch.assembly!),
      itemCount: countOf.get(batch.id) ?? 0,
      createdAt: batch.createdAt,
      confirmedAt: batch.confirmedAt,
    }));
  }

  async create(
    tenantId: string,
    assemblyId: string,
    actor: AuditActor,
  ): Promise<IpaBatchView> {
    const batch = await this.dataSource.transaction(async (manager) => {
      const assembly = await manager
        .getRepository(Assembly)
        .findOneBy({ id: assemblyId, tenantId });
      if (!assembly) {
        throw new BadRequestException('La asamblea no pertenece al conjunto.');
      }
      if (assembly.status !== AssemblyStatus.Closed) {
        throw new ConflictException(
          'Solo se abren procesos de una asamblea cerrada (con su expediente completo).',
        );
      }
      const repository = manager.getRepository(IpaBatch);
      const draft = await repository.findOneBy({
        tenantId,
        assemblyId,
        status: IpaBatchStatus.Draft,
      });
      if (draft) return draft;
      const saved = await repository.save(
        repository.create({
          tenantId,
          assemblyId,
          createdById: actor.actorUserId,
        }),
      );
      await this.audit.record(
        {
          actorUserId: actor.actorUserId,
          tenantId,
          action: AuditAction.IpaBatchCreated,
          entityType: AuditEntityType.IpaBatch,
          entityId: saved.id,
          newValues: { assemblyId },
          meta: actor.meta,
        },
        manager,
      );
      return saved;
    });
    return this.detail(tenantId, batch.id);
  }

  async detail(tenantId: string, batchId: string): Promise<IpaBatchView> {
    const manager = this.dataSource.manager;
    const batch = await this.findBatch(manager, tenantId, batchId);
    const scheme = await this.schemes.of(tenantId, manager);
    const items = await manager.getRepository(IpaBatchItem).find({
      where: { tenantId, batchId },
      relations: { property: true, sanctionProcess: true },
    });
    const views: IpaBatchItemView[] = [];
    for (const item of items) {
      const property = item.property!;
      const draft = batch.status === IpaBatchStatus.Draft;
      const unit = draft
        ? await this.units.assess(
            manager,
            tenantId,
            batch.assembly!,
            property.id,
          )
        : null;
      views.push({
        id: item.id,
        propertyId: property.id,
        section: property.section,
        unit: property.unit,
        unitLocation: formatUnitLocation(scheme, property),
        reason: item.reason,
        ownerNames: unit?.owners.map(({ name }) => name) ?? [],
        evidence:
          item.evidenceFileName && item.evidenceStatus
            ? { fileName: item.evidenceFileName, status: item.evidenceStatus }
            : null,
        assessment: unit?.assessment ?? null,
        process: item.sanctionProcess
          ? { id: item.sanctionProcess.id, code: item.sanctionProcess.code }
          : null,
      });
    }
    views.sort((a, b) =>
      propertyKey(a).localeCompare(propertyKey(b), 'es', { numeric: true }),
    );
    return {
      id: batch.id,
      status: batch.status,
      assembly: assemblyRefOf(batch.assembly!),
      createdAt: batch.createdAt,
      confirmedAt: batch.confirmedAt,
      items: views,
      blockedCount: views.filter(
        ({ assessment }) => assessment && assessment.kind !== 'ASSESSED',
      ).length,
      totalAmount: views.reduce(
        (sum, { assessment }) =>
          sum + (assessment?.kind === 'ASSESSED' ? assessment.amount : 0),
        0,
      ),
    };
  }

  async addItem(
    tenantId: string,
    batchId: string,
    { propertyId, reason }: AddIpaBatchItemDto,
  ): Promise<IpaBatchView> {
    await this.dataSource.transaction(async (manager) => {
      const batch = await this.findDraft(manager, tenantId, batchId);
      await findTenantProperty(manager, tenantId, propertyId);
      await this.assertNoCase(manager, tenantId, batch.assemblyId, [
        propertyId,
      ]);
      const repository = manager.getRepository(IpaBatchItem);
      if (await repository.existsBy({ batchId, propertyId })) {
        throw new ConflictException('La unidad ya está en el listado.');
      }
      await repository.save(
        repository.create({ tenantId, batchId, propertyId, reason }),
      );
    });
    return this.detail(tenantId, batchId);
  }

  async updateItem(
    tenantId: string,
    batchId: string,
    itemId: string,
    { reason }: UpdateIpaBatchItemDto,
  ): Promise<IpaBatchView> {
    await this.dataSource.transaction(async (manager) => {
      await this.findDraft(manager, tenantId, batchId);
      const item = await this.findItem(manager, tenantId, batchId, itemId);
      await manager
        .getRepository(IpaBatchItem)
        .update({ id: item.id }, { reason });
    });
    return this.detail(tenantId, batchId);
  }

  async removeItem(
    tenantId: string,
    batchId: string,
    itemId: string,
  ): Promise<IpaBatchView> {
    const key = await this.dataSource.transaction(async (manager) => {
      await this.findDraft(manager, tenantId, batchId);
      const item = await this.findItem(manager, tenantId, batchId, itemId);
      await manager.getRepository(IpaBatchItem).delete({ id: item.id });
      return item.evidenceKey;
    });
    if (key) await this.storage.removeQuietly(tenantId, key);
    return this.detail(tenantId, batchId);
  }

  async template(tenantId: string): Promise<Buffer> {
    return buildCsvTemplate(columnsOf(await this.schemes.csvOf(tenantId)));
  }

  /** Carga masiva: todo o nada; una unidad ya listada actualiza su motivo. */
  async import(
    tenantId: string,
    batchId: string,
    content: Buffer,
  ): Promise<ImportResultView> {
    const location = await this.schemes.csvOf(tenantId);
    const rows = parseCsv(content, columnsOf(location));
    const validated = validateCsvRows(rows, {
      dto: IpaBatchRowDto,
      columns: { ...location.mapping, reason: REASON_COLUMN.key },
    });
    const { valid, errors } = location.normalize(validated.valid, {
      unique: true,
    });
    errors.unshift(...validated.errors);
    if (errors.length > 0) throw new CsvValidationException(errors);

    return this.dataSource.transaction(async (manager) => {
      const batch = await this.findDraft(manager, tenantId, batchId);
      const properties = await manager.getRepository(Property).findBy({
        tenantId,
        unit: In([...new Set(valid.map(({ value }) => value.unit))]),
      });
      const byKey = new Map(properties.map((p) => [propertyKey(p), p]));
      const outside = valid
        .filter(({ value }) => !byKey.has(propertyKey(value)))
        .map(({ line, value }) => location.outsideStructure(line, value));
      if (outside.length > 0) throw new CsvValidationException(outside);

      const propertyIds = valid.map(
        ({ value }) => byKey.get(propertyKey(value))!.id,
      );
      await this.assertNoCase(manager, tenantId, batch.assemblyId, propertyIds);
      const repository = manager.getRepository(IpaBatchItem);
      const existing = await repository.findBy({
        batchId,
        propertyId: In(propertyIds),
      });
      const existingOf = new Map(
        existing.map((item) => [item.propertyId, item]),
      );
      let created = 0;
      for (const { value } of valid) {
        const propertyId = byKey.get(propertyKey(value))!.id;
        const current = existingOf.get(propertyId);
        if (current) {
          await repository.update({ id: current.id }, { reason: value.reason });
        } else {
          await repository.save(
            repository.create({
              tenantId,
              batchId,
              propertyId,
              reason: value.reason,
            }),
          );
          created += 1;
        }
      }
      return { created, updated: valid.length - created };
    });
  }

  /** Descarta un borrador (con sus pruebas). Un listado confirmado no se borra. */
  async discard(
    tenantId: string,
    batchId: string,
    actor: AuditActor,
  ): Promise<void> {
    const keys = await this.dataSource.transaction(async (manager) => {
      const batch = await this.findDraft(manager, tenantId, batchId);
      const items = await manager
        .getRepository(IpaBatchItem)
        .findBy({ tenantId, batchId });
      await manager.getRepository(IpaBatch).delete({ id: batch.id });
      await this.audit.record(
        {
          actorUserId: actor.actorUserId,
          tenantId,
          action: AuditAction.IpaBatchDiscarded,
          entityType: AuditEntityType.IpaBatch,
          entityId: batch.id,
          previousValues: { assemblyId: batch.assemblyId, items: items.length },
          meta: actor.meta,
        },
        manager,
      );
      return items.flatMap(({ evidenceKey }) =>
        evidenceKey ? [evidenceKey] : [],
      );
    });
    await this.storage.removeAllQuietly(tenantId, keys);
  }

  /** Reserva la prueba de una unidad (reemplaza la anterior, si la hay). */
  async reserveEvidence(
    tenantId: string,
    batchId: string,
    itemId: string,
    file: DeclaredAttachment,
  ): Promise<IpaEvidenceTarget> {
    assertSanctionFile(file);
    const { target, previousKey } = await this.dataSource.transaction(
      async (manager) => {
        await this.findDraft(manager, tenantId, batchId);
        const item = await this.findItem(manager, tenantId, batchId, itemId);
        const target = await this.storage.createUploadTarget({
          tenantId,
          category: 'sanction-processes',
          fileName: file.fileName,
          contentType: file.contentType,
        });
        await manager.getRepository(IpaBatchItem).update(
          { id: item.id },
          {
            evidenceKey: target.key,
            evidenceFileName: file.fileName,
            evidenceContentType: file.contentType,
            evidenceSizeBytes: file.sizeBytes,
            evidenceStatus: SanctionUploadStatus.Pending,
          },
        );
        return { target, previousKey: item.evidenceKey };
      },
    );
    if (previousKey) await this.storage.removeQuietly(tenantId, previousKey);
    return { uploadUrl: target.uploadUrl, contentType: file.contentType };
  }

  /** Verifica que la prueba llegó como se declaró. Idempotente. */
  async confirmEvidence(
    tenantId: string,
    batchId: string,
    itemId: string,
  ): Promise<void> {
    const manager = this.dataSource.manager;
    assertDraft(await this.findBatch(manager, tenantId, batchId));
    const item = await this.findItem(manager, tenantId, batchId, itemId);
    if (!item.evidenceKey)
      throw new NotFoundException('La unidad no tiene prueba reservada.');
    if (item.evidenceStatus === SanctionUploadStatus.Uploaded) return;
    const declared = {
      tenantId,
      storageKey: item.evidenceKey,
      sizeBytes: item.evidenceSizeBytes!,
    };
    const size = await arrivedUploadSize(this.storage, declared);
    try {
      assertDeclaredSize(declared, size);
    } catch (error) {
      await this.removeEvidence(tenantId, batchId, itemId);
      throw error;
    }
    await manager
      .getRepository(IpaBatchItem)
      .update(
        { id: item.id },
        { evidenceStatus: SanctionUploadStatus.Uploaded },
      );
  }

  /** Quita la prueba de una unidad (en borrador, cargada o no). */
  async removeEvidence(
    tenantId: string,
    batchId: string,
    itemId: string,
  ): Promise<void> {
    const key = await this.dataSource.transaction(async (manager) => {
      await this.findDraft(manager, tenantId, batchId);
      const item = await this.findItem(manager, tenantId, batchId, itemId);
      await manager.getRepository(IpaBatchItem).update(
        { id: item.id },
        {
          evidenceKey: null,
          evidenceFileName: null,
          evidenceContentType: null,
          evidenceSizeBytes: null,
          evidenceStatus: null,
        },
      );
      return item.evidenceKey;
    });
    if (key) await this.storage.removeQuietly(tenantId, key);
  }

  /** Una unidad no puede tener dos procesos IPA por la misma asamblea (409). */
  async assertNoCase(
    manager: EntityManager,
    tenantId: string,
    assemblyId: string,
    propertyIds: readonly string[],
  ): Promise<void> {
    if (!propertyIds.length) return;
    const existing = await manager
      .getRepository(SanctionCaseFile)
      .createQueryBuilder('file')
      .innerJoinAndSelect('file.sanctionProcess', 'process')
      .where('file.tenantId = :tenantId', { tenantId })
      .andWhere('file.assemblyId = :assemblyId', { assemblyId })
      .andWhere('process.propertyId IN (:...propertyIds)', { propertyIds })
      .getMany();
    if (existing.length) {
      throw new ConflictException(
        `Ya existe un proceso por esta asamblea para: ${existing
          .map(
            ({ unitLocation, sanctionProcess }) =>
              `${unitLocation} (${sanctionProcess!.code})`,
          )
          .join(', ')}.`,
      );
    }
  }

  async findBatch(
    manager: EntityManager,
    tenantId: string,
    batchId: string,
    lock = false,
  ): Promise<IpaBatch> {
    const repository = manager.getRepository(IpaBatch);
    // `FOR UPDATE` no admite el LEFT JOIN de la relación: se bloquea la fila sola.
    const batch = lock
      ? await repository.findOne({
          where: { id: batchId, tenantId },
          lock: { mode: 'pessimistic_write' },
        })
      : await repository.findOne({
          where: { id: batchId, tenantId },
          relations: { assembly: true },
        });
    if (!batch) throw new NotFoundException('Listado no encontrado.');
    batch.assembly ??= await manager
      .getRepository(Assembly)
      .findOneByOrFail({ id: batch.assemblyId, tenantId });
    return batch;
  }

  /** Borrador bloqueado para escribir: solo dentro de una transacción. */
  async findDraft(
    manager: EntityManager,
    tenantId: string,
    batchId: string,
  ): Promise<IpaBatch> {
    const batch = await this.findBatch(manager, tenantId, batchId, true);
    assertDraft(batch);
    return batch;
  }

  private async findItem(
    manager: EntityManager,
    tenantId: string,
    batchId: string,
    itemId: string,
  ): Promise<IpaBatchItem> {
    const item = await manager
      .getRepository(IpaBatchItem)
      .findOneBy({ id: itemId, tenantId, batchId });
    if (!item)
      throw new NotFoundException('Unidad no encontrada en el listado.');
    return item;
  }
}

function assertDraft(batch: IpaBatch): void {
  if (batch.status !== IpaBatchStatus.Draft) {
    throw new ConflictException(
      'El listado ya fue confirmado y no se puede modificar.',
    );
  }
}
