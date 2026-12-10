import type { CouncilAuthorityBasis } from './council-authority';
import type { IpaFineSettingValues } from './ipa-fine-setting';
import type { SanctionSchedule } from './sanction-schedule';

export interface SanctionScheduleView extends SanctionSchedule {
  /** `true` si el conjunto usa los valores por defecto. */
  isDefault: boolean;
  defaults: SanctionSchedule;
  updatedAt: Date | null;
}

export interface IpaFineSettingView {
  setting: IpaFineSettingValues | null;
  updatedAt: Date | null;
}

export interface CouncilAuthorityView {
  basis: CouncilAuthorityBasis | null;
  /** Redacción para mostrar y citar; `null` si no está registrada. */
  text: string | null;
  updatedAt: Date | null;
}
