import type { EmailBlock } from '../../notifications/email/templates/email-layout';

/**
 * Catálogo tipado de eventos de dominio de ZEWA.
 * Cada clave es el nombre del evento y su valor, el payload que lo acompaña.
 * Para crear un evento nuevo basta con agregarlo aquí.
 */
export interface AppEventMap {
  // 🏢 CLIENTES (conjuntos residenciales)

  'client.created': {
    tenantId: string;
    clientName: string;
    adminEmail: string;
    createdByUserId: string;
    occurredAt: Date;
  };

  // ✉️ INVITACIONES

  'invitation.created': {
    invitationId: string;
    tenantId: string;
    clientName: string;
    email: string;
    /** Nombre de la persona invitada, si se conoce (para saludarla). */
    recipientName: string | null;
    /**
     * `ADMINISTRATOR`: correo de marca ZEWA (alta del cliente).
     * `MEMBER`: correo a nombre del conjunto (p. ej. consejeros).
     */
    audience: 'ADMINISTRATOR' | 'MEMBER';
    /** Token en claro: solo viaja en el correo; en BD se guarda su hash. */
    activationToken: string;
    expiresAt: Date;
  };

  /** Resultado del envío del correo de invitación (lo emite el canal email). */
  'invitation.delivery-succeeded': {
    invitationId: string;
    occurredAt: Date;
  };

  'invitation.delivery-failed': {
    invitationId: string;
    /** Descripción técnica del fallo; nunca incluye el token. */
    reason: string;
    occurredAt: Date;
  };

  // 🔑 RECUPERACIÓN DE CONTRASEÑA

  'password-reset.requested': {
    resetId: string;
    email: string;
    /** Token en claro: solo viaja en el correo; en BD se guarda su hash. */
    resetToken: string;
    expiresAt: Date;
    audience: 'ADMINISTRATOR' | 'RESIDENT';
    /** Conjunto del acceso, si se conoce (administrador o residente de un solo conjunto). */
    tenantName: string | null;
  };

  // 🏛️ CONSEJO DE ADMINISTRACIÓN
  // Correos a nombre del conjunto: el canal resuelve su nombre y logo con `tenantId`.

  /** Nombramiento (o cambio de rol, o reenvío) que el propietario debe aceptar. */
  'council-member.appointed': {
    councilMemberId: string;
    email: string;
    memberName: string;
    tenantId: string;
    role: 'PRESIDENTE' | 'SECRETARIO' | 'MIEMBRO';
    propertyLabel: string;
    /** Token en claro: solo viaja en el correo; en BD se guarda su hash. */
    acceptanceToken: string;
    expiresAt: Date;
  };

  'council-member.removed': {
    councilMemberId: string;
    email: string;
    memberName: string;
    tenantId: string;
    role: 'PRESIDENTE' | 'SECRETARIO' | 'MIEMBRO';
  };

  /** Nuevo correo colectivo del consejo: se le confirma que quedó registrado. */
  'council.notification-email-registered': {
    tenantId: string;
    email: string;
    registeredAt: Date;
  };

  // ⚖️ PROCESOS SANCIONATORIOS
  // Correos a nombre del conjunto; el contenido ya viene resuelto por el
  // módulo de plantillas del expediente (nunca con variables vacías).

  'sanction-notice.requested': {
    /** Registro de la entrega; `null` en avisos que no se rastrean. */
    notificationId: string | null;
    tenantId: string;
    to: { name: string; email: string };
    content: {
      subject: string;
      title: string;
      blocks: EmailBlock[];
    };
    /** PDF del expediente que se adjuntan (se leen del storage del conjunto). */
    attachments: { storageKey: string; fileName: string }[];
    idempotencyKey: string;
  };

  'sanction-notice.delivery-succeeded': {
    notificationId: string;
    occurredAt: Date;
  };

  'sanction-notice.delivery-failed': {
    notificationId: string;
    reason: string;
    occurredAt: Date;
  };

  /**
   * Un acto del expediente quedó notificado (primera entrega a un destinatario
   * principal o notificación física). El flujo de su tipo avanza el estado.
   */
  'sanction-document.notified': {
    tenantId: string;
    processId: string;
    documentId: string;
    notifiedOn: string;
  };

  /**
   * No se pudo entregar un acto a un destinatario principal (responsable o
   * apoderado). El flujo de su tipo decide a quién avisar.
   */
  'sanction-document.delivery-failed': {
    tenantId: string;
    processId: string;
    documentId: string;
    recipientName: string;
  };

  // 🧑‍⚖️ ROLES DEL CONJUNTO

  /**
   * Se otorgó un rol a una persona del conjunto (ya confirmado: se emite
   * después del commit). Lo usa, p. ej., el flujo PSC para avisar al nuevo
   * miembro del comité de convivencia de las conciliaciones pendientes.
   */
  'role-assignment.granted': {
    tenantId: string;
    membershipId: string;
    /** `MembershipRoleName`. */
    role: string;
    startsOn: string;
  };

  // 🤖 AGENTES DE IA

  /** Análisis de descargos reservado (`RUNNING`); el agente corre fuera de la petición HTTP. */
  'defense-analysis.requested': {
    analysisId: string;
    tenantId: string;
  };

  /** Propuesta de tabla de tasación reservada (`RUNNING`). */
  'fine-schedule-proposal.requested': {
    proposalId: string;
    tenantId: string;
  };

  /** Clasificación PSC reservada (`RUNNING`). */
  'fine-classification.requested': {
    classificationId: string;
    tenantId: string;
  };

  /** El agente terminó la clasificación de un hecho PSC (con o sin conducta). */
  'fine-classification.completed': {
    classificationId: string;
    tenantId: string;
    processId: string;
    /** `CLASSIFIED` | `INCONCLUSIVE`. */
    outcome: string;
  };
}

export type AppEventName = keyof AppEventMap;

export type AppEventPayload<E extends AppEventName> = AppEventMap[E];
