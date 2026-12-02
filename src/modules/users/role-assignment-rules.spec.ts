import { RoleAssignmentStatus } from './entities/membership-role.entity';
import {
  assignmentDisplayStatus,
  isCurrent,
  isEffective,
} from './role-assignment-rules';

const TODAY = '2026-06-15';
const active = (startsOn: string, endsOn: string | null = null) => ({
  status: RoleAssignmentStatus.Active,
  startsOn,
  endsOn,
});

describe('role-assignment-rules', () => {
  it('es vigente dentro del periodo, incluidos el primer y el último día', () => {
    expect(assignmentDisplayStatus(active(TODAY), TODAY)).toBe('ACTIVE');
    expect(assignmentDisplayStatus(active('2026-01-01', TODAY), TODAY)).toBe(
      'ACTIVE',
    );
    expect(isEffective(active('2026-01-01'), TODAY)).toBe(true);
  });

  it('una asignación que empieza después está programada y no otorga permisos', () => {
    const scheduled = active('2026-07-01');
    expect(assignmentDisplayStatus(scheduled, TODAY)).toBe('SCHEDULED');
    expect(isEffective(scheduled, TODAY)).toBe(false);
    expect(isCurrent(scheduled, TODAY)).toBe(true);
  });

  it('vence el día siguiente a su fecha de finalización', () => {
    const expired = active('2026-01-01', '2026-06-14');
    expect(assignmentDisplayStatus(expired, TODAY)).toBe('EXPIRED');
    expect(isEffective(expired, TODAY)).toBe(false);
    expect(isCurrent(expired, TODAY)).toBe(false);
  });

  it('revocada prevalece sobre la vigencia', () => {
    const revoked = {
      status: RoleAssignmentStatus.Revoked,
      startsOn: '2026-01-01',
      endsOn: null,
    };
    expect(assignmentDisplayStatus(revoked, TODAY)).toBe('REVOKED');
    expect(isEffective(revoked, TODAY)).toBe(false);
  });
});
