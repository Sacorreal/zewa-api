import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type EntityManager, Repository } from 'typeorm';
import {
  SanctionProcess,
  SanctionProcessType,
} from '../sanction-processes/entities/sanction-process.entity';
import { SANCTION_PROCESS_NOT_FOUND } from '../sanction-processes/sanction-processes-query.service';
import type { FineCaseFile } from './case/fine-case-file';
import { FineCaseRegistry } from './case/fine-case.registry';

/** Proceso del conjunto y su expediente a tasar, desde la fuente de su tipo. */
@Injectable()
export class FineProcesses {
  constructor(
    @InjectRepository(SanctionProcess)
    private readonly processes: Repository<SanctionProcess>,
    private readonly cases: FineCaseRegistry,
  ) {}

  /** 404 si no es del conjunto (nunca revela procesos de otro conjunto). */
  async findOrFail(
    tenantId: string,
    processId: string,
    manager?: EntityManager,
  ): Promise<SanctionProcess> {
    const repository =
      manager?.getRepository(SanctionProcess) ?? this.processes;
    const process = await repository.findOneBy({ tenantId, id: processId });
    if (!process) throw new NotFoundException(SANCTION_PROCESS_NOT_FOUND);
    return process;
  }

  async findCoexistenceOrFail(
    tenantId: string,
    processId: string,
    manager?: EntityManager,
  ): Promise<SanctionProcess> {
    const process = await this.findOrFail(tenantId, processId, manager);
    if (process.type !== SanctionProcessType.Coexistence) {
      throw new ConflictException(
        'La clasificación de conductas solo aplica a procesos de convivencia (PSC).',
      );
    }
    return process;
  }

  /** 409 si el tipo de proceso aún no se puede tasar o su flujo no tiene el expediente. */
  async caseFileOf(
    tenantId: string,
    process: SanctionProcess,
    manager?: EntityManager,
  ): Promise<FineCaseFile> {
    const source = this.cases.find(process.type);
    if (!source) {
      throw new ConflictException(
        'Este tipo de proceso aún no se puede tasar: su flujo no está disponible.',
      );
    }
    const caseFile = await source.load(tenantId, process.id, manager);
    if (!caseFile) {
      throw new ConflictException(
        'El expediente de este proceso aún no tiene los datos para tasar la multa.',
      );
    }
    return caseFile;
  }
}
