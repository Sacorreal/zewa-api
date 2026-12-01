import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { AuditAction } from '../audit/audit-action';
import type { AuditActor } from '../audit/audit-actor';
import { Property } from '../properties/entities/property.entity';
import { propertyLabel } from '../properties/property-key';
import { AssembliesQueryService } from './assemblies-query.service';
import type { AssemblyDetailView, UploadTargetView } from './assemblies.views';
import { assertFileAllowed } from './assembly-file-rules';
import { ASSEMBLY_PROXY_RULE } from './assembly-proxy-rules';
import { AssemblyUploads } from './assembly-uploads';
import type { RequestProxyUploadDto } from './dto/assembly.dto';
import { AssemblyProxy } from './entities/assembly-proxy.entity';
import { AssemblyUploadStatus } from './entities/assembly-upload.entity';

const PROXY_NOT_FOUND = 'El poder no existe.';

/**
 * Poderes de la asamblea, uno por inmueble (torre y apartamento del censo).
 * Se registran de a uno con su PDF; una vez verificados son de solo lectura.
 */
@Injectable()
export class AssemblyProxiesService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly queries: AssembliesQueryService,
    private readonly uploads: AssemblyUploads,
  ) {}

  /** Reserva el poder del inmueble y entrega la URL para subir su PDF. */
  requestUpload(
    tenantId: string,
    assemblyId: string,
    dto: RequestProxyUploadDto,
    actor: AuditActor,
  ): Promise<UploadTargetView> {
    return this.uploads.reserve(tenantId, assemblyId, dto, actor, {
      build: async (manager, assembly, base) => {
        assertFileAllowed(ASSEMBLY_PROXY_RULE, base);
        const property = await findProperty(manager, tenantId, dto.propertyId);
        await assertWithoutProxy(manager, assembly.id, property);
        return manager
          .getRepository(AssemblyProxy)
          .create({ ...base, propertyId: property.id });
      },
    });
  }

  async confirmUpload(
    tenantId: string,
    assemblyId: string,
    proxyId: string,
    actor: AuditActor,
  ): Promise<AssemblyDetailView> {
    const proxy = await this.findOrFail(tenantId, assemblyId, proxyId);
    const property = proxy.property!;
    await this.uploads.confirm(AssemblyProxy, proxy, actor, {
      requirePdf: true,
      assertAddable: (manager, assembly) =>
        assertWithoutProxy(manager, assembly.id, property),
      action: AuditAction.AssemblyProxyAdded,
      auditValues: {
        proxyId: proxy.id,
        propertyId: property.id,
        tower: property.tower,
        unit: property.unit,
      },
    });
    return this.queries.detail(tenantId, assemblyId);
  }

  async cancelPendingUpload(
    tenantId: string,
    assemblyId: string,
    proxyId: string,
  ): Promise<void> {
    const proxy = await this.findOrFail(tenantId, assemblyId, proxyId);
    await this.uploads.cancelPending(
      AssemblyProxy,
      proxy,
      'Un poder registrado no se puede eliminar.',
    );
  }

  private async findOrFail(
    tenantId: string,
    assemblyId: string,
    proxyId: string,
  ): Promise<AssemblyProxy> {
    const proxy = await this.dataSource.getRepository(AssemblyProxy).findOne({
      where: { tenantId, assemblyId, id: proxyId },
      relations: { property: true },
    });
    if (!proxy) throw new NotFoundException(PROXY_NOT_FOUND);
    return proxy;
  }
}

/** Unidad de la estructura del conjunto (nunca de otro conjunto). */
async function findProperty(
  manager: EntityManager,
  tenantId: string,
  id: string,
): Promise<Property> {
  const property = await manager
    .getRepository(Property)
    .findOneBy({ tenantId, id });
  if (!property) {
    throw new BadRequestException(
      'La torre y el apartamento elegidos no están en la estructura del conjunto.',
    );
  }
  return property;
}

async function assertWithoutProxy(
  manager: EntityManager,
  assemblyId: string,
  property: Property,
): Promise<void> {
  const registered = await manager.getRepository(AssemblyProxy).existsBy({
    assemblyId,
    propertyId: property.id,
    uploadStatus: AssemblyUploadStatus.Uploaded,
  });
  if (registered) {
    throw new ConflictException(
      `El inmueble ${propertyLabel(property)} ya tiene un poder registrado en esta asamblea.`,
    );
  }
}
