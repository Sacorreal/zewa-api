import { buildUrl } from '../../../../utils/url';

/** Ruta del frontend donde se activa una cuenta con el enlace del correo. */
export const ACTIVATION_PATH = '/activar';

/** Login de la zona del conjunto; `?modo=residente` abre el acceso por correo y contraseña. */
export const TENANT_LOGIN_PATH = '/iniciar-sesion';

/**
 * Acceso de residentes, propietarios y consejeros. Los correos que invitan a
 * entrar a la plataforma enlazan aquí y no a una ruta de `/conjunto/...`,
 * porque el login abre por defecto la pestaña del administrador.
 */
export const residentLoginUrl = (appWebUrl: string): string =>
  buildUrl(appWebUrl, TENANT_LOGIN_PATH, { modo: 'residente' });
