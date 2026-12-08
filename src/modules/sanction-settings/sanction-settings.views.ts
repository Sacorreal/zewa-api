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
