import { type DynamicModule, Module } from '@nestjs/common';
import { NodeEnv } from '../../../shared/config/environment';
import { SanctionCasesModule } from '../sanction-cases.module';
import {
  SanctionCaseDevController,
  SanctionCaseDevService,
} from './sanction-case-dev.controller';

/** Ambientes de desarrollo donde el SUPERADMIN puede forzar estados. */
const ENABLED_ENVIRONMENTS: readonly string[] = [NodeEnv.Local, NodeEnv.Test];

@Module({
  imports: [SanctionCasesModule],
  controllers: [SanctionCaseDevController],
  providers: [SanctionCaseDevService],
})
class SanctionCaseDevControllerModule {}

/** Cambio de estado manual de expedientes: nunca en develop ni en producción. */
export class SanctionCaseDevModule {
  static forEnvironment(nodeEnv: string | undefined): DynamicModule {
    const enabled =
      nodeEnv !== undefined && ENABLED_ENVIRONMENTS.includes(nodeEnv);
    return {
      module: SanctionCaseDevModule,
      imports: enabled ? [SanctionCaseDevControllerModule] : [],
    };
  }
}
