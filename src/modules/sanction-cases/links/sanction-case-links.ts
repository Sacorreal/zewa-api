import { createHmac, timingSafeEqual } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { buildUrl } from '../../../utils/url';
import {
  type EnvReader,
  readRequired,
} from '../../../shared/config/env-reader';

export const SANCTION_LINK_OPTIONS = Symbol('SANCTION_LINK_OPTIONS');

export interface SanctionLinkOptions {
  secret: string;
  /** URL base del frontend (`ENDPOINT_APP_WEB`). */
  appWebUrl: string;
}

export const buildSanctionLinkOptions = (
  read: EnvReader,
): SanctionLinkOptions => ({
  secret: readRequired(read, 'SANCTION_LINK_SECRET'),
  appWebUrl: readRequired(read, 'ENDPOINT_APP_WEB'),
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PURPOSE = 'zewa:sanction-case';

/** Rutas públicas del frontend para cada expediente. */
export const CASE_PUBLIC_PATHS = {
  status: (token: string) => `/expedientes/${token}`,
  defenseForm: (token: string) => `/expedientes/${token}/descargos`,
  appealForm: (token: string) => `/expedientes/${token}/reposicion`,
} as const;

/** Formulario público de renuncia a la conciliación previa (`?token=`). */
export const CONCILIATION_WAIVER_PATH = '/conciliacion/renuncia';

/** Ficha del expediente en la zona del conjunto (con sesión). */
export const caseWorkspacePath = (processId: string) =>
  `/conjunto/procesos-sancionatorios/${processId}`;

export interface CaseUrls {
  caseStatusUrl: string;
  defenseFormUrl: string;
  appealFormUrl: string;
}

/**
 * Enlace público único por expediente: `<processId>.<firma>`. No se guarda:
 * se recalcula para cada correo y se verifica sin consultar la BD, así todos
 * los correos del expediente llevan el mismo enlace durante todo el trámite.
 */
@Injectable()
export class SanctionCaseLinks {
  constructor(
    @Inject(SANCTION_LINK_OPTIONS)
    private readonly options: SanctionLinkOptions,
  ) {}

  /** Enlaces públicos completos del expediente (consulta y formularios). */
  urlsFor(processId: string): CaseUrls {
    const token = this.tokenFor(processId);
    const url = (path: string) => buildUrl(this.options.appWebUrl, path);
    return {
      caseStatusUrl: url(CASE_PUBLIC_PATHS.status(token)),
      defenseFormUrl: url(CASE_PUBLIC_PATHS.defenseForm(token)),
      appealFormUrl: url(CASE_PUBLIC_PATHS.appealForm(token)),
    };
  }

  /**
   * [ENLACE RENUNCIA CONCILIACION]: formulario público de renuncia a la
   * conciliación previa PSC, con el token de un solo uso del destinatario.
   */
  conciliationWaiverUrlFor(token: string): string {
    return buildUrl(this.options.appWebUrl, CONCILIATION_WAIVER_PATH, {
      token,
    });
  }

  /** [ENLACE EXPEDIENTE ZEWA]: ficha interna, solo para avisos al personal. */
  workspaceUrlFor(processId: string): string {
    return buildUrl(this.options.appWebUrl, caseWorkspacePath(processId));
  }

  tokenFor(processId: string): string {
    return `${processId}.${this.sign(processId)}`;
  }

  /** `processId` del token, o `null` si no es auténtico. */
  processIdOf(token: string): string | null {
    const [processId, signature, ...rest] = token.split('.');
    if (rest.length || !processId || !signature || !UUID.test(processId)) {
      return null;
    }
    const expected = Buffer.from(this.sign(processId));
    const received = Buffer.from(signature);
    return expected.length === received.length &&
      timingSafeEqual(expected, received)
      ? processId.toLowerCase()
      : null;
  }

  private sign(processId: string): string {
    return createHmac('sha256', this.options.secret)
      .update(`${PURPOSE}:${processId.toLowerCase()}`)
      .digest('base64url');
  }
}
